// Backup file (ARCHITECTURE.md §6.5): a full copy of the library in one file you can keep
// anywhere (WhatsApp, Drive, a USB stick, a computer) and restore later, on this phone or
// another. It holds the memories (photos with their songs), the locked memories (still
// encrypted, as in the vault), saved recordings, favourites, collections and settings.
//
// Locked memories restored after reinstalling, or on another phone, open with each lock's
// recovery code (the PIN also needs the phone's own key, which a backup can't carry).

import { backupHeaderLength, backupMemoryPath, decodeBackupHeader, encodeBackupHeader, isSafeBackupPath, readMelo, type BackupEntry } from '@melo/core';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { backend } from './backend';
import { listMemories, readMemory, storeFor } from './library';
import { askPhotoAccess, findOrphans, recoverOrphans } from './recover';
import { setLook } from './look';
import { loadSettings, saveSettings, type Settings } from './settings';
import { mergeSortingBackup } from './sorting';
import { mergeCollectionSongsBackup } from './collection-song';
import { privateDir } from './storage-paths';
import { listVault } from './vault';
import { inPieces, PIECE, readPart, writeAll } from './big-files';

interface Item {
  entry: BackupEntry;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** Everything a backup holds. Memories are left out for the Drive backup (Drive keeps them as photos). */
async function collect(withMemories: boolean): Promise<Item[]> {
  const out: Item[] = [];
  const addFile = (path: string, file: File) => {
    if (isSafeBackupPath(path)) out.push({ entry: { path, length: file.size }, read: (at, n) => readPart(file, at, n) });
  };
  if (withMemories) {
    for (const m of await listMemories()) {
      const path = m.folder ? `memories/${m.folder}/${m.file.name}` : `memories/${m.file.name}`;
      if (!isSafeBackupPath(path)) continue;
      const store = storeFor(m.file);
      const size = await store.size(m.file);
      out.push({ entry: { path, length: size }, read: (at, n) => store.readRange(m.file, at, n) });
    }
  }
  // Favourites, collection details (covers, empty collections), settings, sort choices and
  // collection songs (their list, and the songs themselves below).
  for (const name of ['favorites.json', 'collections.json', 'settings.json', 'sorting.json', 'collection-songs.json']) {
    const f = new File(privateDir(), name);
    if (f.exists) addFile(name, f);
  }
  const vault = new Directory(privateDir(), 'vault');
  if (vault.exists) {
    for (const lock of vault.list()) {
      if (!(lock instanceof Directory)) continue;
      for (const f of lock.list()) {
        // Wrong-try counts aren't worth keeping.
        if (f instanceof File && f.name !== 'attempts.json') addFile(`vault/${lock.name}/${f.name}`, f);
      }
    }
  }
  const recordings = new Directory(privateDir(), 'recordings');
  if (recordings.exists) for (const f of recordings.list()) if (f instanceof File) addFile(`recordings/${f.name}`, f);
  const songs = new Directory(privateDir(), 'collection-songs');
  if (songs.exists) for (const f of songs.list()) if (f instanceof File) addFile(`collection-songs/${f.name}`, f);
  return out;
}

export interface BackupSummary {
  memories: number;
  locks: number;
  recordings: number;
  bytes: number;
}

/** What a backup file would hold, for the Settings screen. */
export async function backupSummary(): Promise<BackupSummary> {
  const items = await collect(true);
  return {
    memories: items.filter((i) => i.entry.path.startsWith('memories/')).length,
    locks: new Set(items.filter((i) => i.entry.path.startsWith('vault/')).map((i) => i.entry.path.split('/')[1])).size,
    recordings: items.filter((i) => i.entry.path.startsWith('recordings/') && !i.entry.path.endsWith('.json')).length,
    bytes: items.reduce((n, i) => n + i.entry.length, 0),
  };
}

/** True when there are locked memories (the backup warns about recovery codes then). */
export function hasLockedMemories(): boolean {
  return listVault().some((l) => l.items.length > 0);
}

/** Writes the backup file, one item at a time, so a big library doesn't fill the memory. */
export async function writeBackupFile(out: File, options: { memories: boolean } = { memories: true }): Promise<void> {
  const items = await collect(options.memories);
  if (out.exists) out.delete();
  out.create();
  const h = out.open();
  try {
    h.writeBytesSync(encodeBackupHeader(items.map((i) => i.entry)));
    for (const i of items) {
      for (let at = 0; at < i.entry.length; at += PIECE) {
        const n = Math.min(PIECE, i.entry.length - at);
        const bytes = await i.read(at, n);
        if (bytes.length !== n) throw new Error(`${i.entry.path} changed while backing up. Try again.`);
        h.writeBytesSync(bytes);
      }
    }
  } finally {
    h.close();
  }
}

/** Makes a backup file and opens the share sheet (WhatsApp, Drive, Files, email…). */
export async function exportBackup(): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
  const dir = new Directory(Paths.cache, 'share');
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true, idempotent: true });
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); // the phone’s date, not UTC
  const out = new File(dir, `Melo Moment backup ${day}.melobackup`);
  await writeBackupFile(out);
  await Sharing.shareAsync(out.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save your backup' });
}

interface RecordingsIndex {
  version: 1;
  recordings: { id: string }[];
}

export interface RestoreResult {
  memories: number;
  locks: number;
  recordings: number;
  /** Memories hidden by a reinstall that were brought back. */
  recovered?: number;
  /** Hidden memories found, but the user didn't allow taking them back. */
  declined?: boolean;
}

/**
 * The whole restore: first the memories still on the phone but hidden by a reinstall are
 * brought back (Android asks to allow it), then whatever else the backup has is added.
 */
export class RestoreCancelled extends Error {
  override name = 'RestoreCancelled';
}

export async function restoreEverything(
  uri: string,
  onProgress?: (text: string) => void,
  /** Shown when memories from before a reinstall are found; resolve false to cancel. */
  confirmFound?: (count: number) => Promise<boolean>,
): Promise<RestoreResult> {
  let recovered = 0;
  let declined = false;
  if (await askPhotoAccess().catch(() => false)) {
    const found = (await findOrphans().catch(() => [])).length;
    if (found > 0) {
      if (confirmFound && !(await confirmFound(found))) throw new RestoreCancelled('Restore cancelled.');
      onProgress?.('Bringing back the memories already on this phone…');
      const r = await recoverOrphans(onProgress);
      recovered = r.recovered;
      declined = r.declined;
    }
  }
  const r = await restoreBackup(uri, onProgress);
  return { ...r, recovered, declined };
}

/** The memory in a locked file's name (`<memory id>.mvlt`); undefined for the lock's own file. */
const lockedId = (file: string) => (file.endsWith('.mvlt') ? file.slice(0, -'.mvlt'.length) : undefined);

/** Ids of the memories already on this phone (also those hidden by a reinstall, with photo permission). */
async function memoriesHere(): Promise<Set<string>> {
  const ids = new Set((await listMemories()).map((m) => m.id));
  for (const l of listVault()) for (const i of l.items) ids.add(i.memoryId);
  for (const o of await findOrphans().catch(() => [])) {
    const m = await readMemory({ uri: o.uri, name: o.name, folder: '' }).catch(() => null);
    if (m) ids.add(m.id);
  }
  return ids;
}

/**
 * Restores a backup file. Nothing already on the phone is overwritten: memories, locks and
 * recordings that exist are kept, missing ones are added (memories into their collections).
 */
export async function restoreBackup(uri: string, onProgress?: (text: string) => void): Promise<RestoreResult> {
  const src = new File(uri);
  const h = src.open(FileMode.ReadOnly); // it may be the user's own file
  let locks = 0;
  let recordings = 0;
  let memories = 0;
  const have = await memoriesHere();
  try {
    const first = h.readBytesSync(12);
    const total = backupHeaderLength(first);
    h.offset = 0;
    const index = decodeBackupHeader(h.readBytesSync(total));
    const existingLocks = new Set(
      (new Directory(privateDir(), 'vault').exists ? new Directory(privateDir(), 'vault').list() : [])
        .filter((d) => d instanceof Directory)
        .map((d) => d.name),
    );
    const addedLocks = new Set<string>();
    // Locks with something to bring back: one removed since the backup doesn't lock its memories again.
    const neededLocks = new Set<string>();
    for (const e of index.entries) {
      const [top, lock, file] = e.path.split('/');
      const locked = top === 'vault' && file ? lockedId(file) : undefined;
      if (locked && !have.has(locked)) neededLocks.add(lock!);
    }
    const memoryCount = index.entries.filter((e) => e.path.startsWith('memories/')).length;
    let n = 0;
    for (const e of index.entries) {
      const bytes = await inPieces(e.length, (_, n) => h.readBytesSync(n));
      if (bytes.length !== e.length) throw new Error('This backup file is incomplete.');
      const memory = backupMemoryPath(e.path);
      if (memory) {
        n++;
        onProgress?.(`Restoring memories: ${n} of ${memoryCount}`);
        let id: string | undefined;
        try {
          id = readMelo(bytes)?.manifest.id;
        } catch {
          id = undefined; // damaged trailer: still a photo, restore it as it is
        }
        if (id && have.has(id)) continue; // already on this phone
        await backend.create(memory.folder, memory.name, bytes);
        if (id) have.add(id);
        memories++;
        continue;
      }
      const [top, a, b] = e.path.split('/');
      if (top === 'settings.json') {
        mergeSettings(bytes);
      } else if (top === 'favorites.json') {
        mergeFavorites(bytes);
      } else if (top === 'collections.json') {
        mergeCollections(bytes);
      } else if (top === 'vault') {
        const locked = lockedId(b!);
        if (locked) {
          // A locked memory missing here comes back under its lock (a lock keeps its key for life).
          if (have.has(locked) || !(existingLocks.has(a!) || neededLocks.has(a!))) continue;
          if (writeNew(new Directory(privateDir(), 'vault', a!), b!, bytes)) memories++;
          have.add(locked);
        } else if (!existingLocks.has(a!) && neededLocks.has(a!)) {
          writeNew(new Directory(privateDir(), 'vault', a!), b!, bytes);
          addedLocks.add(a!);
        }
      } else if (top === 'sorting.json') {
        mergeSortingBackup(bytes);
      } else if (top === 'collection-songs.json') {
        mergeCollectionSongsBackup(bytes);
      } else if (top === 'collection-songs' && a) {
        writeNew(new Directory(privateDir(), 'collection-songs'), a, bytes);
      } else if (top === 'recordings' && a === 'recordings.json') {
        mergeRecordings(bytes);
      } else if (top === 'recordings' && a && writeNew(new Directory(privateDir(), 'recordings'), a, bytes)) {
        recordings++;
      }
    }
    locks = addedLocks.size;
  } finally {
    h.close();
  }
  return { memories, locks, recordings };
}

/** The alert before bringing back memories found on the phone (see restoreEverything). */
export const FOUND_TITLE = 'Memories found on this phone';
export function foundMessage(count: number): string {
  return `We found ${count} Melo Moment ${count === 1 ? 'memory' : 'memories'} already on this phone, from before Melo Moment was reinstalled. We’ll bring ${count === 1 ? 'it' : 'them'} back instead of restoring ${count === 1 ? 'it' : 'them'} again, so nothing is duplicated.\n\nAndroid will ask you to allow this next.`;
}

/** One sentence saying what a restore added. */
export function restoredText(r: RestoreResult): string {
  const back = r.recovered ? `${r.recovered} ${r.recovered === 1 ? 'memory' : 'memories'} back from your gallery` : '';
  const parts = [
    back,
    r.memories ? `${r.memories} ${r.memories === 1 ? 'memory' : 'memories'} from the backup` : '',
    r.locks ? `${r.locks} ${r.locks === 1 ? 'lock' : 'locks'}` : '',
    r.recordings ? `${r.recordings} ${r.recordings === 1 ? 'recording' : 'recordings'}` : '',
  ].filter(Boolean);
  if (r.declined) {
    return 'Your memories are still in your gallery, but Android wasn’t allowed to give them back to Melo Moment. Restore again and tap Allow, or go to Settings › Import memories.';
  }
  if (parts.length === 0) return 'Everything in this backup is already in Melo Moment.';
  return (
    `Added ${parts.join(', ')}.` +
    (r.locks ? ' Locked memories open with their recovery code the first time; then you can set a new PIN.' : '')
  );
}

/** Preferences from the backup (not the app lock or fingerprint: those stay with the phone). */
function mergeSettings(bytes: Uint8Array) {
  let incoming: Partial<Settings>;
  try {
    incoming = JSON.parse(new TextDecoder().decode(bytes)) as Partial<Settings>;
  } catch {
    return;
  }
  const keep: (keyof Settings)[] = ['appearance', 'look', 'autoLockMinutes', 'rotation', 'driveAuto', 'driveWifiOnly', 'shareTipSeen', 'vibration', 'clickSound', 'galleryMark', 'hand', 'slideSeconds', 'updateCheck'];
  const next: Settings = { ...loadSettings() };
  for (const k of keep) if (incoming[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = incoming[k];
  saveSettings(next);
  setLook(loadSettings().look, false);
}

function writeNew(dir: Directory, name: string, bytes: Uint8Array): boolean {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const f = new File(dir, name);
  if (f.exists) return false;
  writeAll(f, bytes);
  return true;
}

/** Adds the backup's recordings to the list on this phone, keeping the ones already here. */
function mergeRecordings(bytes: Uint8Array) {
  const dir = new Directory(privateDir(), 'recordings');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const f = new File(dir, 'recordings.json');
  let incoming: RecordingsIndex;
  try {
    incoming = JSON.parse(new TextDecoder().decode(bytes)) as RecordingsIndex;
  } catch {
    return;
  }
  let current: RecordingsIndex = { version: 1, recordings: [] };
  try {
    if (f.exists) current = JSON.parse(f.textSync()) as RecordingsIndex;
  } catch {
    /* start fresh */
  }
  const have = new Set(current.recordings.map((r) => r.id));
  const merged = { ...current, recordings: [...current.recordings, ...incoming.recordings.filter((r) => !have.has(r.id))] };
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(merged, null, 2));
}

function readJson<T>(f: File): T | null {
  try {
    return f.exists ? (JSON.parse(f.textSync()) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(f: File, value: unknown) {
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(value, null, 2));
}

/** Favourites: the backup's are added to the ones on this phone. */
function mergeFavorites(bytes: Uint8Array) {
  const f = new File(privateDir(), 'favorites.json');
  let incoming: { ids?: string[] };
  try {
    incoming = JSON.parse(new TextDecoder().decode(bytes)) as { ids?: string[] };
  } catch {
    return;
  }
  const current = readJson<{ ids?: string[] }>(f)?.ids ?? [];
  const ids = [...new Set([...current, ...(incoming.ids ?? [])])];
  writeJson(f, { version: 1, ids });
}

/** Collections: ones missing on this phone are added; existing ones are kept as they are. */
function mergeCollections(bytes: Uint8Array) {
  const f = new File(privateDir(), 'collections.json');
  let incoming: { collections?: Record<string, { madeHere?: boolean }> };
  try {
    incoming = JSON.parse(new TextDecoder().decode(bytes)) as typeof incoming;
  } catch {
    return;
  }
  // Made in the install the backup came from, not in this one.
  for (const v of Object.values(incoming.collections ?? {})) delete v.madeHere;
  const current = readJson<{ collections?: Record<string, unknown> }>(f)?.collections ?? {};
  writeJson(f, { version: 1, collections: { ...(incoming.collections ?? {}), ...current } });
}
