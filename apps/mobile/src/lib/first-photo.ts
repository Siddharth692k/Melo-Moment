import { hasSeparateCover } from '@melo/core';
import { useEffect, useState } from 'react';
import { coverNeedsCopy, coverUri, extractPhoto, photoIds, versionOf, type Memory } from './library';

/** The picture cache key for what a player shows first: the tile's key while it is the file itself. */
export function firstPhotoKey(m: Memory, uri: string | undefined): string | undefined {
  return uri === m.uri ? versionOf(m) : undefined;
}

/** The cover shows the first photo too (only with the Melo mark on it). */
const coverIsFirst = (m: Memory) => !hasSeparateCover(m.manifest) || m.manifest.cover?.from === m.manifest.photos[0]?.id;

/**
 * The first photo of each memory, for players that show memories next to each other. Usually
 * that is the file itself, at once; with a cover chosen separately it is copied out of the
 * file ahead of the swipe. Until then: the cover if it is the same photo, else "", so a
 * different picture never flashes by.
 */
export function useFirstPhotos(memories: (Memory | undefined)[]): (m: Memory) => string {
  const [ready, setReady] = useState<Record<string, string>>({});
  const separate = memories.filter((m): m is Memory => !!m && (hasSeparateCover(m.manifest) || coverNeedsCopy(m)));
  const key = separate.map(versionOf).join('|');
  useEffect(() => {
    let live = true;
    for (const m of separate) {
      extractPhoto(m, photoIds(m)[0]!).then(
        (uri) => live && setReady((r) => (r[versionOf(m)] === uri ? r : { ...r, [versionOf(m)]: uri })),
        (e) => console.warn('Could not open the first photo', e),
      );
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (m) => (hasSeparateCover(m.manifest) ? (ready[versionOf(m)] ?? (coverIsFirst(m) ? coverUri(m) : '')) : (ready[versionOf(m)] ?? coverUri(m)));
}
