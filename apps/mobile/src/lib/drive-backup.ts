// Back up to Google Drive (ARCHITECTURE.md §14). Off until the user connects Google Drive.
//
// In the user's Drive:
//   Melo Moment/                     memories in Unsorted (the same JPEGs, song inside)
//   Melo Moment/<collection>/        memories in that collection
//   Melo Moment/.backup/private.melobackup
//                                    locked memories (still encrypted), saved recordings,
//                                    favourites and collection details, in the backup-file format
//
// It's a backup, not live sync: each run uploads what changed since the last run (new,
// edited, moved) and moves memories deleted (or locked) on the phone to Drive's trash.
// Locked memories only ever leave the phone encrypted. A local index (drive.json) remembers what was sent.

import { File, Paths } from 'expo-file-system';
import { getNetworkStateAsync, NetworkStateType } from 'expo-network';
import { useSyncExternalStore } from 'react';
import { backend, type StoredFile } from './backend';
import { restoreBackup, writeBackupFile } from './backup';
import { downloadFile, ensureFolder, findRootFolder, FOLDER_MIME, listFolder, trashFile, uploadFile, type DriveFile } from './drive';
import { isGoogleConnected } from './google';
import { listMemories, readMemory, storeFor, type Memory } from './library';
import { refreshLibrary } from './library-store';
import { loadSettings } from './settings';
import { privateDir } from './storage-paths';
import { findOrphans } from './recover';
import { deletedIds, forgetDeleted } from './deleted';
import { listVault } from './vault';
import { writeAll } from './big-files';

const ROOT = 'Melo Moment';
const PRIVATE_FOLDER = '.backup';
const PRIVATE_FILE = 'private.melobackup';
/** Automatic backups run at most once a day. */
const AUTO_EVERY_MS = 24 * 60 * 60 * 1000;

// ---- What was sent (drive.json) ---------------------------------------------------

interface SentMemory {
  fileId: string;
  /** Drive folder it's in. */
  parent: string;
  /** name|folder|size|updatedAt: if this changes, it's uploaded again. */
  signature: string;
}

interface DriveIndex {
  version: 1;
  rootId?: string;
  folders: Record<string, string>; // collection folder name → Drive folder id ("" = root)
  memories: Record<string, SentMemory>; // memory id → its Drive file
  privateId?: string;
  lastBackupAt?: string;
}

const indexFile = () => new File(privateDir(), 'drive.json');

function loadIndex(): DriveIndex {
  try {
    const f = indexFile();
    if (f.exists) {
      const d = JSON.parse(f.textSync()) as DriveIndex;
      if (d?.version === 1) return { ...d, folders: d.folders ?? {}, memories: d.memories ?? {} };
    }
  } catch (e) {
    console.warn('drive.json unreadable', e);
  }
  return { version: 1, folders: {}, memories: {} };
}

function saveIndex(d: DriveIndex) {
  const f = indexFile();
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(d, null, 2));
}

/** Forget everything about the Drive backup on this phone (after disconnecting). Drive keeps its files. */
export function forgetDriveIndex(): void {
  const f = indexFile();
  if (f.exists) f.delete();
  set({ lastBackupAt: null, error: null });
}

// ---- Status, for the Settings screen ------------------------------------------------

export interface DriveStatus {
  running: 'backup' | 'restore' | null;
  /** e.g. "Uploading 3 of 12" */
  progress: string | null;
  lastBackupAt: string | null;
  error: string | null;
}

let status: DriveStatus = { running: null, progress: null, lastBackupAt: null, error: null };
let statusLoaded = false;
const listeners = new Set<() => void>();

function set(patch: Partial<DriveStatus>) {
  status = { ...status, ...patch };
  for (const l of listeners) l();
}

function current(): DriveStatus {
  if (!statusLoaded) {
    statusLoaded = true;
    status = { ...status, lastBackupAt: loadIndex().lastBackupAt ?? null };
  }
  return status;
}

export function useDriveStatus(): DriveStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    current,
  );
}

// ---- Back up --------------------------------------------------------------------------

async function signatureOf(m: Memory): Promise<string> {
  const size = await storeFor(m.file).size(m.file);
  return [m.file.name, m.folder, size, m.manifest.updatedAt ?? m.createdAt].join('|');
}

/** Library files can be content:// addresses: copy one to the cache for uploading. */
async function stage(f: StoredFile): Promise<File> {
  const store = storeFor(f);
  const bytes = await store.readRange(f, 0, await store.size(f));
  const out = new File(Paths.cache, `drive-upload-${Date.now()}.jpg`);
  writeAll(out, bytes);
  return out;
}

async function folderFor(index: DriveIndex, rootId: string, folder: string): Promise<string> {
  if (!folder) return rootId;
  const known = index.folders[folder];
  if (known) return known;
  const id = await ensureFolder(folder, rootId);
  index.folders[folder] = id;
  return id;
}

/**
 * Uploads everything that changed since the last backup. Safe to run again after a
 * failure: what was already sent is remembered and skipped.
 */
export async function backUpNow(): Promise<void> {
  if (status.running) return;
  set({ running: 'backup', progress: 'Getting ready…', error: null });
  try {
    const index = loadIndex();
    const rootId = await ensureFolder(ROOT, null);
    if (index.rootId !== rootId) {
      // A different (or new) Drive folder: send everything again.
      index.rootId = rootId;
      index.folders = {};
      index.memories = {};
      index.privateId = undefined;
    }

    const memories = await listMemories();
    let done = 0;
    for (const m of memories) {
      done++;
      const sig = await signatureOf(m);
      const sent = index.memories[m.id];
      if (sent?.signature === sig) continue;
      set({ progress: `Backing up memories: ${done} of ${memories.length}` });
      const parent = await folderFor(index, rootId, m.folder);
      const staged = await stage(m.file);
      try {
        const up = await uploadFile(
          staged,
          { name: m.file.name, parent, mimeType: 'image/jpeg', appProperties: { meloId: m.id } },
          sent ? { id: sent.fileId, parent: sent.parent } : undefined,
        ).catch(async (e) => {
          // The Drive copy was deleted there: upload it as a new file.
          if (sent && (e as { status?: number }).status === 404) {
            return uploadFile(staged, { name: m.file.name, parent, mimeType: 'image/jpeg', appProperties: { meloId: m.id } });
          }
          throw e;
        });
        index.memories[m.id] = { fileId: up.id, parent, signature: sig };
        saveIndex(index); // progress survives a failure later on
      } finally {
        if (staged.exists) staged.delete();
      }
    }

    // Memories deleted on this phone go to Drive's trash. So do memories locked since the
    // last backup: their open copy must not stay in Drive (they're in the encrypted private
    // file now).
    // One that merely isn't listed (unreadable just now, or the phone listed nothing) stays.
    const here = new Set(memories.map((m) => m.id));
    const locked = new Set(listVault().flatMap((l) => l.items.map((i) => i.memoryId)));
    const deleted = deletedIds();
    const names = new Set((await backend.list()).map((f) => f.name));
    const gone = Object.entries(index.memories).filter(([id]) => !here.has(id) && !locked.has(id) && !deleted.has(id));
    // Deleted outside the app (gallery, file manager): a few at a time is normal, most of the library isn't.
    const lostMost = here.size === 0 || (gone.length > 3 && gone.length > here.size);
    for (const [id, sent] of Object.entries(index.memories)) {
      if (here.has(id)) continue;
      const known = locked.has(id) || deleted.has(id);
      if (!known && (lostMost || names.has(sent.signature.split('|')[0]!))) continue;
      set({ progress: 'Tidying up…' });
      await trashFile(sent.fileId);
      delete index.memories[id];
      saveIndex(index);
    }
    saveIndex(index);
    forgetDeleted(deleted); // in the trash now, or back in the library

    // Locked memories, recordings, favourites, collections: one private file.
    set({ progress: 'Backing up locked memories and recordings…' });
    const privateDirId = await ensureFolder(PRIVATE_FOLDER, rootId);
    const file = new File(Paths.cache, `drive-${PRIVATE_FILE}`);
    // Memories are already in Drive as photos; the private file holds the rest.
    await writeBackupFile(file, { memories: false });
    try {
      const meta = { name: PRIVATE_FILE, parent: privateDirId, mimeType: 'application/octet-stream' };
      const up = index.privateId
        ? await uploadFile(file, meta, { id: index.privateId }).catch((e) => {
            if ((e as { status?: number }).status === 404) return uploadFile(file, meta);
            throw e;
          })
        : await uploadFile(file, meta);
      index.privateId = up.id;
    } finally {
      if (file.exists) file.delete();
    }

    index.lastBackupAt = new Date().toISOString();
    saveIndex(index);
    set({ running: null, progress: null, lastBackupAt: index.lastBackupAt });
  } catch (e) {
    set({ running: null, progress: null, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/**
 * Runs a backup by itself when it's due: Drive connected, automatic backup on, the last
 * one over a day ago, and on Wi-Fi if the user asked for that. Errors are only shown in
 * Settings.
 */
export async function maybeAutoBackup(): Promise<void> {
  const s = loadSettings();
  if (!s.driveAuto || status.running || !isGoogleConnected()) return;
  const last = Date.parse(loadIndex().lastBackupAt ?? '');
  if (Number.isFinite(last) && Date.now() - last < AUTO_EVERY_MS) return;
  if (s.driveWifiOnly) {
    const net = await getNetworkStateAsync().catch(() => null);
    if (net?.type !== NetworkStateType.WIFI) return;
  }
  await backUpNow().catch((e) => console.warn('Automatic Drive backup failed', e));
}

// ---- Restore ------------------------------------------------------------------------

export interface DriveRestoreResult {
  memories: number;
  locks: number;
  recordings: number;
}

/**
 * Brings back what's in the Drive backup: memories missing on this phone are downloaded
 * into their collections, and the private file restores locked memories (they open with
 * their PIN on this phone, or their recovery code on a new one), recordings, favourites
 * and collections. Nothing on the phone is overwritten.
 */
export async function restoreFromDrive(): Promise<DriveRestoreResult> {
  if (status.running) throw new Error('A backup is running. Try again when it finishes.');
  set({ running: 'restore', progress: 'Looking for your backup…', error: null });
  try {
    const rootId = await findRootFolder(ROOT);
    if (!rootId) throw new Error('No Melo Moment backup was found in this Google account.');
    const index = loadIndex();
    if (index.rootId !== rootId) {
      index.rootId = rootId;
      index.folders = {};
      index.memories = {};
      index.privateId = undefined;
    }

    // What's in Drive: memories in the root (Unsorted) and in each collection folder.
    const top = await listFolder(rootId);
    const found: { file: DriveFile; folder: string; parent: string }[] = [];
    let privateFile: DriveFile | undefined;
    for (const f of top) {
      if (f.mimeType === FOLDER_MIME) {
        const inside = await listFolder(f.id);
        if (f.name === PRIVATE_FOLDER) {
          privateFile = inside.find((x) => x.name === PRIVATE_FILE);
        } else {
          index.folders[f.name] = f.id;
          for (const x of inside) if (x.mimeType === 'image/jpeg') found.push({ file: x, folder: f.name, parent: f.id });
        }
      } else if (f.mimeType === 'image/jpeg') {
        found.push({ file: f, folder: '', parent: rootId });
      }
    }

    const have = new Set([
      ...(await listMemories()).map((m) => m.id),
      ...listVault().flatMap((l) => l.items.map((i) => i.memoryId)),
    ]);
    // Memories still in the gallery from before a reinstall (visible with photo permission):
    // don't download them again; Settings › Import memories brings them back.
    for (const o of await findOrphans().catch(() => [])) {
      const m = await readMemory({ uri: o.uri, name: o.name, folder: '' }).catch(() => null);
      if (m) have.add(m.id);
    }
    let added = 0;
    let n = 0;
    for (const { file, folder, parent } of found) {
      n++;
      const id = file.appProperties?.meloId;
      if (id && have.has(id)) continue;
      set({ progress: `Restoring memories: ${n} of ${found.length}` });
      const tmp = await downloadFile(file.id, new File(Paths.cache, `drive-download-${Date.now()}.jpg`));
      try {
        const stored = await backend.createFrom(folder, file.name, tmp.uri);
        const m = await readMemory(stored);
        if (m) {
          have.add(m.id);
          index.memories[m.id] = { fileId: file.id, parent, signature: await signatureOf(m) };
          added++;
        }
      } finally {
        if (tmp.exists) tmp.delete();
      }
    }
    saveIndex(index);

    let locks = 0;
    let recordings = 0;
    if (privateFile) {
      set({ progress: 'Restoring locked memories and recordings…' });
      const tmp = await downloadFile(privateFile.id, new File(Paths.cache, `drive-${PRIVATE_FILE}`));
      try {
        const r = await restoreBackup(tmp.uri);
        ({ locks, recordings } = r);
        added += r.memories; // locked ones that were missing
        index.privateId = privateFile.id;
        saveIndex(index);
      } finally {
        if (tmp.exists) tmp.delete();
      }
    }

    await refreshLibrary();
    set({ running: null, progress: null });
    return { memories: added, locks, recordings };
  } catch (e) {
    set({ running: null, progress: null, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
