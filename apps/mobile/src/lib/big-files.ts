// Reading and writing files in pieces. An app may only use a small part of the phone's memory
// for one block of data, and a memory with videos can be bigger than that part.

import { File, FileMode } from 'expo-file-system';

export const PIECE = 4 * 1024 * 1024;

/** Joins what `read` gives for each piece into one array (which JavaScript keeps outside that limit). */
export async function inPieces(length: number, read: (at: number, n: number) => Promise<Uint8Array> | Uint8Array): Promise<Uint8Array> {
  if (length <= PIECE) return read(0, length);
  const out = new Uint8Array(length);
  for (let at = 0; at < length; at += PIECE) {
    const n = Math.min(PIECE, length - at);
    const piece = await read(at, n);
    if (piece.length !== n) throw new Error('The file could not be read completely.');
    out.set(piece, at);
  }
  return out;
}

/** Part of a file. */
export async function readPart(f: File, offset: number, length: number): Promise<Uint8Array> {
  const h = f.open(FileMode.ReadOnly);
  try {
    h.offset = offset;
    return await inPieces(length, (_, n) => h.readBytesSync(n));
  } finally {
    h.close();
  }
}

/** Like `f.bytes()`, for files of any size. */
export async function readAll(f: File): Promise<Uint8Array> {
  return f.size <= PIECE ? f.bytes() : readPart(f, 0, f.size);
}

/** Like `f.write()`, for data of any size; replaces what was there. */
export function writeAll(f: File, bytes: Uint8Array): void {
  if (bytes.length <= PIECE) {
    if (!f.exists) f.create();
    f.writeSync(bytes);
    return;
  }
  if (f.exists) f.delete();
  f.create();
  const h = f.open(FileMode.ReadWrite);
  try {
    for (let at = 0; at < bytes.length; at += PIECE) h.writeBytesSync(bytes.slice(at, at + PIECE));
  } finally {
    h.close();
  }
}
