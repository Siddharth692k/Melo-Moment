// Temporary files the app makes, and keeping them small (ARCHITECTURE.md §4).
// Everything here lives in the cache folder and is safe to delete: memories, locked
// memories and recordings are elsewhere and are never touched.

import { Image } from 'expo-image';
import { Directory, File, Paths } from 'expo-file-system';
import { privateDir } from './storage-paths';

/** Audio copied out of memories for playback is kept up to this size, oldest removed first. */
const PLAYBACK_LIMIT = 100 * 1024 * 1024;

/**
 * Cache folders that only matter while the app is running: songs picked in the editor
 * (copied by the picker), photos from the photo picker and converter, files opened from
 * other apps, copies made for sharing, and decrypted locked memories.
 */
const SESSION_FOLDERS = ['share', 'unlocked', 'DocumentPicker', 'ImagePicker', 'ImageManipulator'];
/** Files opened from other apps may be copied in just before start-up finishes: keep recent ones. */
const RECENT_MS = 60 * 60 * 1000;

function removeQuietly(entry: File | Directory) {
  try {
    if (entry.exists) entry.delete();
  } catch (e) {
    console.warn(`Couldn’t remove ${entry.uri}`, e);
  }
}

/**
 * Runs once when the app starts, before anything uses these files: removes leftovers of
 * the last session and trims the playback copies.
 */
export function cleanCacheAtStart(): void {
  for (const name of SESSION_FOLDERS) removeQuietly(new Directory(Paths.cache, name));
  const old = (f: File) => Date.now() - (f.modificationTime ?? 0) > RECENT_MS;
  for (const entry of new Directory(Paths.cache).list()) {
    if (entry instanceof File && /^(plain|song)-/.test(entry.name) && old(entry)) removeQuietly(entry);
  }
  const opened = new Directory(Paths.cache, 'opened');
  if (opened.exists) for (const e of opened.list()) if (e instanceof File && old(e)) removeQuietly(e);
  trimPlaybackCache();
}

/** Keeps playback copies under the limit, removing the least recently written first. */
function trimPlaybackCache(): void {
  const dir = new Directory(Paths.cache, 'playback');
  if (!dir.exists) return;
  const files = dir
    .list()
    .filter((e): e is File => e instanceof File)
    .map((f) => ({ f, size: f.size, at: f.modificationTime ?? 0 }))
    .sort((a, b) => b.at - a.at);
  let total = 0;
  for (const x of files) {
    total += x.size;
    if (total > PLAYBACK_LIMIT) removeQuietly(x.f);
  }
}

/** Deletes everything in the cache, including the photo thumbnail cache. */
export async function clearCache(): Promise<void> {
  for (const entry of new Directory(Paths.cache).list()) removeQuietly(entry);
  await Image.clearDiskCache().catch(() => false);
}

function dirSize(d: Directory): number {
  if (!d.exists) return 0;
  return d.size ?? 0;
}

export interface StorageUse {
  cache: number;
  locked: number;
  recordings: number;
}

/** Space used by the app's own folders (memories in the gallery are counted separately). */
export function storageUse(): StorageUse {
  return {
    cache: dirSize(new Directory(Paths.cache)),
    locked: dirSize(new Directory(privateDir(), 'vault')),
    recordings: dirSize(new Directory(privateDir(), 'recordings')),
  };
}
