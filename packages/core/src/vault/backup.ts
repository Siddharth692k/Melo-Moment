// Backup file: a full copy of the library (memories, locked memories, recordings,
// favourites, collections, settings), ARCHITECTURE.md §6.5.
//
//   "MELOBAK1" (8 bytes) | index length (u32 LE) | index JSON (UTF-8) | file bytes, in index order
//
// The locked memories inside stay encrypted exactly as in the vault; on another phone they
// open with each lock's recovery code. The container itself adds no encryption.

import { asciiBytes, bytesEqual, readU32LE, utf8Decode, utf8Encode, writeU32LE } from '../bytes';

export const BACKUP_MAGIC = asciiBytes('MELOBAK1');

export interface BackupEntry {
  /** Relative path inside the app's private folder, e.g. "vault/<lockId>/lock.json". */
  path: string;
  length: number;
}

export interface BackupIndex {
  format: 'melo-backup';
  version: 1;
  createdAt: string;
  entries: BackupEntry[];
}

export class BackupError extends Error {
  override name = 'BackupError';
}

/** Only these folders are ever written when restoring, and never outside them. */
const ALLOWED = /^(favorites\.json|collections\.json|settings\.json|sorting\.json|collection-songs\.json|collection-songs\/[A-Za-z0-9._-]+|vault\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+|recordings\/[A-Za-z0-9._ -]+)$/;
/** memories/<file>.jpg (Unsorted) or memories/<collection>/<file>.jpg */
const MEMORY = /^memories\/(?:([^/]+)\/)?([^/]+\.jpe?g)$/i;
// No control characters or Windows-reserved characters in names restored to disk.
const BAD_NAME = /[\u0000-\u001f\\:*?"<>|]/;

export function isSafeBackupPath(path: string): boolean {
  if (path.split('/').some((p) => p === '..' || p === '.' || p === '')) return false;
  if (ALLOWED.test(path)) return true;
  const m = MEMORY.exec(path);
  return !!m && !BAD_NAME.test(path) && path.length < 400;
}

/** The collection folder ("" = Unsorted) and file name of a memory entry, or null. */
export function backupMemoryPath(path: string): { folder: string; name: string } | null {
  if (!isSafeBackupPath(path)) return null;
  const m = MEMORY.exec(path);
  return m ? { folder: m[1] ?? '', name: m[2]! } : null;
}

/** The bytes before the files: magic, index length and index. */
export function encodeBackupHeader(entries: BackupEntry[], now = new Date()): Uint8Array {
  for (const e of entries) if (!isSafeBackupPath(e.path)) throw new BackupError(`Not allowed in a backup: ${e.path}`);
  const index: BackupIndex = { format: 'melo-backup', version: 1, createdAt: now.toISOString(), entries };
  const json = utf8Encode(JSON.stringify(index));
  const out = new Uint8Array(12 + json.length);
  out.set(BACKUP_MAGIC, 0);
  writeU32LE(out, 8, json.length);
  out.set(json, 12);
  return out;
}

/** Length of the header to read, from the first 12 bytes. */
export function backupHeaderLength(first12: Uint8Array): number {
  if (first12.length < 12 || !bytesEqual(first12.subarray(0, 8), BACKUP_MAGIC)) {
    throw new BackupError('This isn’t a Melo Moment backup file.');
  }
  return 12 + readU32LE(first12, 8);
}

/** Reads the index from the header bytes, checking every path. */
export function decodeBackupHeader(header: Uint8Array): BackupIndex {
  const len = backupHeaderLength(header.subarray(0, 12));
  let index: BackupIndex;
  try {
    index = JSON.parse(utf8Decode(header.subarray(12, len))) as BackupIndex;
  } catch {
    throw new BackupError('This backup file is damaged.');
  }
  if (index.format !== 'melo-backup') throw new BackupError('This isn’t a Melo Moment backup file.');
  if (index.version > 1) throw new BackupError('This backup was made by a newer version of Melo Moment. Update the app to restore it.');
  for (const e of index.entries) {
    if (!isSafeBackupPath(e.path) || !Number.isInteger(e.length) || e.length < 0) {
      throw new BackupError('This backup file is damaged.');
    }
  }
  return index;
}
