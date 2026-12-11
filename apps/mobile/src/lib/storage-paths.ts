import { Directory, Paths } from 'expo-file-system';

// Private app folders. The public library is handled by ./backend.ts.

/** Private app data. The leading dot keeps it out of the iOS Files app listing. */
export function privateDir(): Directory {
  const dir = new Directory(Paths.document, '.melo');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Temporary audio extracted from memories for playback. Safe to delete at any time. */
export function playbackCacheDir(): Directory {
  const dir = new Directory(Paths.cache, 'playback');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
