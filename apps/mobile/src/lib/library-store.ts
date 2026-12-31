import { File } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { cleanCacheAtStart } from './cache';
import { buildCollections, type Collection } from './collections';
import { loadFavorites, saveFavorites } from './favorites';
import { IS_SUPPORTED, listLibrary, migrateToPublicLibrary, type Memory } from './library';
import type { StoredFile } from './backend';
import { backend } from './backend';
import { readAll } from './big-files';
import { finishInterruptedWrites } from './safe-write';
import { isUnlocked, listVault, lockEverything, openItem, removeEmptyMemoryLocks, removeOldOpenCopies, type LockSummary } from './vault';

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
  /** Memories opened from other apps and not (yet) in the library. Kept until the app restarts. */
  opened: Memory[];
  /** Plain photos in the library folder (no sound), e.g. a memory edited in a gallery app. */
  plain: StoredFile[];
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
          try {
            cleanCacheAtStart();
          } catch (e) {
            console.warn('Cache clean-up failed', e);
          }
          await finishInterruptedWrites().catch((e) => console.warn('Could not check interrupted changes', e));
          const n = await migrateToPublicLibrary();
          if (n) console.log(`Moved ${n} memories to Pictures/Melo Moment`);
        }
        // A deleted locked memory must not leave an empty "Locked memory" tile behind.
        if (IS_SUPPORTED) {
          const empty = removeEmptyMemoryLocks();
          if (empty) console.log(`Removed ${empty} empty locks`);
          removeOldOpenCopies();
        }
        const listed = await listLibrary();
        let memories = listed.memories;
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
        // A memory must never show both locked and unlocked. If a public copy of a locked
        // memory exists (left by an older version), hide it; once its lock is open and the
        // copy matches the locked one exactly, remove it from the gallery.
        const lockedIds = new Set(locks.flatMap((l) => l.items.map((i) => i.memoryId)));
        const leftovers = memories.filter((m) => lockedIds.has(m.id));
        for (const m of leftovers) {
          const twin = unlocked.find((u) => u.id === m.id);
          if (!twin) continue;
          try {
            const [a, b] = await Promise.all([
              readAll(new File(twin.uri)),
              backend.readRange(m.file, 0, await backend.size(m.file)),
            ]);
            if (a.length === b.length && a.every((x, i) => x === b[i])) await backend.remove(m.file);
          } catch (e) {
            console.warn('Could not remove a leftover copy of a locked memory', e);
          }
        }
        memories = memories.filter((m) => !lockedIds.has(m.id));
        const lockedCollections = locks
          .filter((l) => l.target.type === 'collection')
          .map((l) => ({ folder: l.target.id, lockId: l.lockId, count: l.items.length }));
        // Memories locked one by one still belong to their collection (and count there).
        const lockedOneByOne = locks.filter((l) => l.target.type === 'memory').flatMap((l) => l.items.map((i) => i.folder));
        const collections = IS_SUPPORTED ? await buildCollections(memories, lockedCollections, lockedOneByOne) : [];
        const openLocks = locks.filter((l) => isUnlocked(l.lockId)).map((l) => l.lockId);
        state = {
          memories,
          collections,
          favorites: IS_SUPPORTED ? loadFavorites() : [],
          locks,
          unlocked,
          openLocks,
          opened: state?.opened ?? [],
          plain: listed.plain,
        };
      } catch (e) {
        console.warn('Could not read the library:', e);
        state = state ?? { memories: [], collections: [], favorites: [], locks: [], unlocked: [], openLocks: [], opened: [], plain: [] };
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
/** A memory that is still locked: only where it belongs is known, nothing else. */
export interface LockedEntry {
  lockId: string;
  memoryId: string;
  folder: string;
}

/**
 * Memories whose lock isn't open, optionally only those filed in one collection.
 * (Open ones are in `unlocked`, as normal memories.)
 */
export function stillLocked(s: LibraryState | null, folder?: string): LockedEntry[] {
  if (!s) return [];
  return s.locks
    .filter((l) => !s.openLocks.includes(l.lockId))
    .flatMap((l) =>
      l.items
        .filter((i) => folder === undefined || i.folder === folder)
        .map((i) => ({ lockId: l.lockId, memoryId: i.memoryId, folder: i.folder })),
    );
}

export function favoriteMemories(s: LibraryState): Memory[] {
  // Locked favourites show only while their lock is open.
  const byId = new Map([...s.memories, ...s.unlocked].map((m) => [m.id, m]));
  return s.favorites.map((id) => byId.get(id)).filter((m): m is Memory => !!m);
}

/** In a lock that isn't open right now. */
export const isStillLocked = (id: string) => stillLocked(state).some((e) => e.memoryId === id);

export function findMemory(id: string): Memory | undefined {
  return memoryIn(state, id);
}

/** A memory by id: in the library, unlocked from the vault, or opened from another app. */
export function memoryIn(s: LibraryState | null, id: string): Memory | undefined {
  return s?.memories.find((m) => m.id === id) ?? s?.unlocked.find((m) => m.id === id) ?? s?.opened.find((m) => m.id === id);
}

/** Keeps a memory opened from another app available to the player (until the app restarts). */
export function addOpened(m: Memory): void {
  if (!state) return;
  state = { ...state, opened: [...state.opened.filter((o) => o.id !== m.id), { ...m, opened: true }] };
  emit();
}

export function forgetOpened(id: string): void {
  if (!state) return;
  state = { ...state, opened: state.opened.filter((o) => o.id !== id) };
  emit();
}

/** Locks everything (app left the foreground) and refreshes so locked memories disappear. */
/** True while any lock is open in this session. */
export function hasOpenLocks(): boolean {
  return (state?.openLocks.length ?? 0) > 0;
}

export function relockAll(): void {
  lockEverything();
  if (state && state.openLocks.length) refreshLibrary();
}
