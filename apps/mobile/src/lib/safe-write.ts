// Rewriting a memory in place: if the app is closed halfway, the file would be cut off and the
// memory lost. So the old version is kept in private storage until the new one is written, and
// put back at the next start if needed.

import { readMelo } from '@melo/core';
import * as Crypto from 'expo-crypto';
import { Directory, File } from 'expo-file-system';
import { backend, type StoredFile } from './backend';
import { privateDir } from './storage-paths';

function rescueDir(): Directory {
  const d = new Directory(privateDir(), 'rescue');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

function put(name: string, data: Uint8Array | string): File {
  const f = new File(rescueDir(), name);
  f.create();
  f.writeSync(data);
  return f;
}

/** Replaces a library file's contents; the old contents come back if that fails. */
export async function overwriteSafely(file: StoredFile, bytes: Uint8Array): Promise<void> {
  if (!readMelo(bytes)) throw new Error('The changed memory could not be checked, so nothing was changed.');
  const before = await backend.readRange(file, 0, await backend.size(file));
  const id = Crypto.randomUUID();
  const kept = put(`${id}.jpg`, before);
  // Written last: its presence means the copy above is complete.
  const note = put(`${id}.json`, JSON.stringify({ uri: file.uri, name: file.name, folder: file.folder }));
  try {
    await backend.overwrite(file, bytes);
  } catch (e) {
    await backend.overwrite(file, before); // if this fails too, the copy stays for the next start
    note.delete();
    kept.delete();
    throw e;
  }
  note.delete();
  kept.delete();
}

/** At start-up: puts back memories whose rewrite was cut off. */
export async function finishInterruptedWrites(): Promise<void> {
  const entries = rescueDir().list().filter((e): e is File => e instanceof File);
  for (const note of entries.filter((f) => f.name.endsWith('.json'))) {
    const kept = new File(rescueDir(), note.name.replace(/\.json$/, '.jpg'));
    try {
      const file = JSON.parse(note.textSync()) as StoredFile;
      if (kept.exists) {
        let whole = false;
        let there = true;
        try {
          whole = readMelo(await backend.readRange(file, 0, await backend.size(file))) !== null;
        } catch {
          there = await backend.size(file).then(() => true, () => false);
        }
        if (!whole) {
          const before = kept.bytesSync();
          if (there) await backend.overwrite(file, before);
          else await backend.create(file.folder, file.name, before);
        }
        kept.delete();
      }
      note.delete();
    } catch (e) {
      console.warn('Could not finish an interrupted change; trying again next time', e);
    }
  }
  // A copy without its note was never needed: the rewrite hadn't started.
  for (const f of entries) {
    if (f.name.endsWith('.jpg') && f.exists && !new File(rescueDir(), f.name.replace(/\.jpg$/, '.json')).exists) f.delete();
  }
}
