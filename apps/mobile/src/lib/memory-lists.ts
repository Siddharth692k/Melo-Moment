// The list a memory was opened from (All memories, a collection, Favourites), in the order
// shown there, so the player can swipe up and down to the next and previous memory.
import { favoriteMemories, type LibraryState } from './library-store';
import type { Memory } from './library';
import { collectionSort, homeSort, sortMemories } from './sorting';

/** 'all', 'fav', or 'c:<collection folder>'. */
export type ListKey = string;

export function listFor(library: LibraryState, key: ListKey | undefined): Memory[] {
  if (key === 'fav') return favoriteMemories(library);
  if (key?.startsWith('c:')) {
    const folder = key.slice(2);
    const lockId = library.collections.find((c) => c.folder === folder)?.lockId;
    const inside = lockId
      ? library.unlocked.filter((m) => m.lock?.lockId === lockId || (m.folder === folder && m.lock))
      : [...library.memories.filter((m) => m.folder === folder), ...library.unlocked.filter((m) => m.folder === folder && m.lock)];
    const { sort, order } = collectionSort(folder);
    return sortMemories(inside, sort, order);
  }
  return sortMemories([...library.memories, ...library.unlocked], homeSort());
}

/** The memory one step away (+1 next, -1 previous) in that list, if any. */
export function neighbour(library: LibraryState | null, key: ListKey | undefined, id: string, by: 1 | -1): Memory | undefined {
  if (!library) return undefined;
  const list = listFor(library, key);
  const i = list.findIndex((m) => m.id === id);
  return i < 0 ? undefined : list[i + by];
}
