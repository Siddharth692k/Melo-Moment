// Collections are folders inside the library (ARCHITECTURE.md §5). The folders are
// the source of truth; collections.json only remembers what a folder can't hold:
// collections that are still empty (MediaStore has no empty folders) and the cover photo.

import { uniqueFolderName } from '@melo/core';
import { File } from 'expo-file-system';
import { backend } from './backend';
import { deleteMemory, moveMemory, type Memory } from './library';
import { privateDir } from './storage-paths';

export interface Collection {
  /** Folder name, also shown as the collection's name. */
  folder: string;
  name: string;
  count: number;
  /** Photo shown on the collection's card. */
  cover: Memory | null;
  /** Set when the whole collection is locked. */
  lockId?: string;
  /** Made in this install. A folder without it may hold memories from before a reinstall. */
  madeHere?: boolean;
}

interface SavedCollection {
  createdAt: string;
  coverId?: string;
  /** Not kept by a backup (see Collection.madeHere). */
  madeHere?: boolean;
}

interface CollectionsFile {
  version: 1;
  collections: Record<string, SavedCollection>;
}

function file(): File {
  return new File(privateDir(), 'collections.json');
}

function load(): CollectionsFile {
  try {
    const f = file();
    if (f.exists) {
      const data = JSON.parse(f.textSync()) as CollectionsFile;
      if (data && data.version === 1 && data.collections) return data;
    }
  } catch (e) {
    console.warn('collections.json unreadable, starting fresh', e);
  }
  return { version: 1, collections: {} };
}

function save(data: CollectionsFile): void {
  const f = file();
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(data, null, 2));
}

/**
 * Every collection: folders found on disk, empty ones the user created, and locked ones
 * (whose memories are in the vault). Sorted by name.
 */
export async function buildCollections(
  memories: Memory[],
  lockedCollections: { folder: string; lockId: string; count: number }[] = [],
  /** The collection of each memory locked on its own (it still counts there, but is never a cover). */
  lockedMemoryFolders: string[] = [],
): Promise<Collection[]> {
  const saved = load().collections;
  const folders = new Set<string>([...(await backend.folders()), ...Object.keys(saved)]);
  for (const m of memories) if (m.folder) folders.add(m.folder);
  for (const l of lockedCollections) folders.add(l.folder);
  for (const f of lockedMemoryFolders) if (f) folders.add(f);

  return [...folders]
    .map((folder) => {
      const inside = memories.filter((m) => m.folder === folder);
      const coverId = saved[folder]?.coverId;
      const locked = lockedCollections.find((l) => l.folder === folder);
      if (locked) {
        // Never show a locked collection's photos on its card.
        return { folder, name: folder, count: locked.count + lockedMemoryFolders.filter((f) => f === folder).length, cover: null, lockId: locked.lockId };
      }
      return {
        folder,
        name: folder,
        count: inside.length + lockedMemoryFolders.filter((f) => f === folder).length,
        cover: inside.find((m) => m.id === coverId) ?? inside[0] ?? null,
        madeHere: saved[folder]?.madeHere,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Creates an empty collection. Returns its folder name (made safe and unique). */
export async function createCollection(name: string, existing: string[]): Promise<string> {
  const folder = uniqueFolderName(name, existing);
  await backend.createFolder(folder);
  const data = load();
  data.collections[folder] = { createdAt: new Date().toISOString(), madeHere: true };
  save(data);
  return folder;
}

/** Renames a collection: the folder on disk is renamed too. Returns the new folder name. */
export async function renameCollection(from: string, name: string, existing: string[]): Promise<string> {
  const to = uniqueFolderName(name, existing.filter((e) => e !== from));
  if (to === from) return from;
  await backend.renameFolder(from, to);
  const data = load();
  data.collections[to] = data.collections[from] ?? { createdAt: new Date().toISOString() };
  delete data.collections[from];
  save(data);
  return to;
}

/**
 * Deletes a collection. Its memories are either moved to Unsorted ("keep") or deleted ("delete").
 */
export async function deleteCollection(folder: string, memories: Memory[], mode: 'keep' | 'delete'): Promise<void> {
  for (const m of memories.filter((x) => x.folder === folder)) {
    if (mode === 'keep') await moveMemory(m, '');
    else await deleteMemory(m);
  }
  await backend.removeFolder(folder);
  const data = load();
  delete data.collections[folder];
  save(data);
}

/** Makes sure a collection is remembered even when its folder is empty (e.g. after locking it). */
export function rememberCollection(folder: string): void {
  const data = load();
  if (!data.collections[folder]) {
    data.collections[folder] = { createdAt: new Date().toISOString(), madeHere: true };
    save(data);
  }
}

export function setCollectionCover(folder: string, memoryId: string): void {
  const data = load();
  data.collections[folder] = { ...(data.collections[folder] ?? { createdAt: new Date().toISOString() }), coverId: memoryId };
  save(data);
}
