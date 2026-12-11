import { useSyncExternalStore } from 'react';
import { buildCollections, type Collection } from './collections';
import { loadFavorites, saveFavorites } from './favorites';
import { IS_SUPPORTED, listMemories, migrateToPublicLibrary, type Memory } from './library';
import { isUnlocked, listVault, lockEverything, openItem, type LockSummary } from './vault';

// A tiny shared store so every screen sees the same library and updates together.

export interface LibraryState {
  memories: Memory[];
  collections: Collection[];
  /** Ids of favourite memories. */
  favorites: string[];
  /** Every lock and its (still encrypted) memories. */
  locks: LockSummary[];
  /** Memories from locks unlocked in this session (decrypted copies). */
  unlocked: Memory[];
  /** Ids of locks unlocked in this session. */
  openLocks: string[];
}

let state: LibraryState | null = null;
let migrated = false;
let running: Promise<void> | null = null;
let again = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/**
 * Rescans the library folders. Called at start-up, after every change made in the app,
 * and when the app comes back to the foreground (the user may have moved files in a
 * file manager meanwhile). Overlapping calls are merged.
 */
export function refreshLibrary(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      try {
        if (IS_SUPPORTED && !migrated) {
          migrated = true;
          const n = await migrateToPublicLibrary();
          if (n) console.log(`Moved ${n} memories to Pictures/Melo Moment`);
        }
        const memories = await listMemories();
        const locks = IS_SUPPORTED ? listVault() : [];
        const unlocked: Memory[] = [];
        for (const lock of locks) {
          if (!isUnlocked(lock.lockId)) continue;
          for (const item of lock.items) {
            const m = await openItem(item).catch((e) => {
              console.warn('Could not open a locked memory', e);
              return null;
            });
            if (m) unlocked.push(m);
          }
        }
        const lockedCollections = locks
          .filter((l) => l.target.type === 'collection')
          .map((l) => ({ folder: l.target.id, lockId: l.lockId, count: l.items.length }));
        const collections = IS_SUPPORTED ? await buildCollections(memories, lockedCollections) : [];
        const openLocks = locks.filter((l) => isUnlocked(l.lockId)).map((l) => l.lockId);
        state = { memories, collections, favorites: IS_SUPPORTED ? loadFavorites() : [], locks, unlocked, openLocks };
      } catch (e) {
        console.warn('Could not read the library:', e);
        state = state ?? { memories: [], collections: [], favorites: [], locks: [], unlocked: [], openLocks: [] };
      }
      emit();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const snapshot = () => state;

/** null until the first scan has finished. */
export function useLibrary(): LibraryState | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useMemories(): Memory[] | null {
  return useLibrary()?.memories ?? null;
}

/** Adds or removes a favourite. Saved straight away; no rescan needed. */
export function toggleFavorite(id: string): void {
  if (!state) return;
  const favorites = state.favorites.includes(id) ? state.favorites.filter((f) => f !== id) : [id, ...state.favorites];
  saveFavorites(favorites);
  state = { ...state, favorites };
  emit();
}

/** Favourite memories that are in the library right now, most recently added first. */
export function favoriteMemories(s: LibraryState): Memory[] {
  const byId = new Map(s.memories.map((m) => [m.id, m]));
  return s.favorites.map((id) => byId.get(id)).filter((m): m is Memory => !!m);
}

export function findMemory(id: string): Memory | undefined {
  return state?.memories.find((m) => m.id === id) ?? state?.unlocked.find((m) => m.id === id);
}

/** A memory by id, whether it's in the library or an unlocked locked memory. */
export function memoryIn(s: LibraryState | null, id: string): Memory | undefined {
  return s?.memories.find((m) => m.id === id) ?? s?.unlocked.find((m) => m.id === id);
}

/** Locks everything (app left the foreground) and refreshes so locked memories disappear. */
export function relockAll(): void {
  lockEverything();
  if (state && state.openLocks.length) refreshLibrary();
}
