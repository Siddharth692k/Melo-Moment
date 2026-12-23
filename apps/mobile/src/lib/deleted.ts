// Ids of memories deleted in the app since the last Google Drive backup, so the backup can
// tell "deleted by you" from "the phone didn't list it just now".

import { File } from 'expo-file-system';
import { privateDir } from './storage-paths';

const file = () => new File(privateDir(), 'deleted.json');

export function deletedIds(): Set<string> {
  try {
    const f = file();
    if (f.exists) return new Set(JSON.parse(f.textSync()) as string[]);
  } catch (e) {
    console.warn('deleted.json unreadable', e);
  }
  return new Set();
}

function save(ids: Set<string>): void {
  const f = file();
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify([...ids]));
}

/** Never fails: the memory is already deleted, this is only a note for the backup. */
export function noteDeleted(id: string): void {
  try {
    save(deletedIds().add(id));
  } catch (e) {
    console.warn('Could not note a deleted memory', e);
  }
}

export function forgetDeleted(ids: Iterable<string>): void {
  const all = deletedIds();
  const before = all.size;
  for (const id of ids) all.delete(id);
  if (all.size !== before) save(all);
}
