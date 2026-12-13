// "Back up locked memories" (ARCHITECTURE.md §6.5). The vault and saved recordings live in
// the app's private folder, which uninstalling deletes. A backup file keeps a copy you can
// save anywhere (Drive, Files, a computer) and restore later, on this phone or another.
//
// Locked memories stay encrypted inside the backup exactly as in the vault. On this phone
// they open with the PIN / pattern / password as before; on another phone, with each lock's
// recovery code (then you can set a new PIN there).

import { backupHeaderLength, decodeBackupHeader, encodeBackupHeader, isSafeBackupPath, type BackupEntry } from '@melo/core';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { privateDir } from './storage-paths';

function collect(): { entry: BackupEntry; file: File }[] {
  const out: { entry: BackupEntry; file: File }[] = [];
  const add = (path: string, file: File) => {
    if (isSafeBackupPath(path)) out.push({ entry: { path, length: file.size }, file });
  };
  const vault = new Directory(privateDir(), 'vault');
  if (vault.exists) {
    for (const lock of vault.list()) {
      if (!(lock instanceof Directory)) continue;
      for (const f of lock.list()) {
        // Wrong-try counts aren't worth keeping.
        if (f instanceof File && f.name !== 'attempts.json') add(`vault/${lock.name}/${f.name}`, f);
      }
    }
  }
  const recordings = new Directory(privateDir(), 'recordings');
  if (recordings.exists) for (const f of recordings.list()) if (f instanceof File) add(`recordings/${f.name}`, f);
  return out;
}

/** What a backup would hold, for the Settings screen. */
export function backupSummary(): { locks: number; recordings: number; bytes: number } {
  const items = collect();
  return {
    locks: new Set(items.filter((i) => i.entry.path.startsWith('vault/')).map((i) => i.entry.path.split('/')[1])).size,
    recordings: items.filter((i) => i.entry.path.startsWith('recordings/') && !i.entry.path.endsWith('.json')).length,
    bytes: items.reduce((n, i) => n + i.entry.length, 0),
  };
}

/** Writes the backup file (one file at a time, so big vaults don't fill the memory), then opens the share sheet. */
export async function exportBackup(): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
  const items = collect();
  if (items.length === 0) throw new Error('There’s nothing to back up yet: no locked memories or saved recordings.');
  const dir = new Directory(Paths.cache, 'share');
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true, idempotent: true });
  const day = new Date().toISOString().slice(0, 10);
  const out = new File(dir, `Melo Moment backup ${day}.melobackup`);
  out.create();
  const h = out.open();
  try {
    h.writeBytesSync(encodeBackupHeader(items.map((i) => i.entry)));
    for (const i of items) h.writeBytesSync(i.file.bytesSync());
  } finally {
    h.close();
  }
  await Sharing.shareAsync(out.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save your backup' });
}

interface RecordingsIndex {
  version: 1;
  recordings: { id: string }[];
}

/**
 * Restores a backup file. Nothing already on the phone is overwritten: locks and
 * recordings that exist are kept, missing ones are added. Returns how many locks and
 * recordings were added.
 */
export function restoreBackup(uri: string): { locks: number; recordings: number } {
  const src = new File(uri);
  const h = src.open();
  let locks = 0;
  let recordings = 0;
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
    for (const e of index.entries) {
      const bytes = h.readBytesSync(e.length);
      if (bytes.length !== e.length) throw new Error('This backup file is incomplete.');
      const [top, a, b] = e.path.split('/');
      if (top === 'vault') {
        if (existingLocks.has(a!)) continue; // that lock is already on this phone
        writeNew(new Directory(privateDir(), 'vault', a!), b!, bytes);
        addedLocks.add(a!);
      } else if (a === 'recordings.json') {
        mergeRecordings(bytes);
      } else if (writeNew(new Directory(privateDir(), 'recordings'), a!, bytes)) {
        recordings++;
      }
    }
    locks = addedLocks.size;
  } finally {
    h.close();
  }
  return { locks, recordings };
}

function writeNew(dir: Directory, name: string, bytes: Uint8Array): boolean {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const f = new File(dir, name);
  if (f.exists) return false;
  f.create();
  f.writeSync(bytes);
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
