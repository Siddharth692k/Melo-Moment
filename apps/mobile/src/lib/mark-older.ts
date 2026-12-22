// Puts the Melo mark on the memories made before it existed (or takes it off again), in one go.
// It keeps running when you leave the page; every screen sees the same progress.

import { useSyncExternalStore } from 'react';
import { listMemories, needsMarkChange, setGalleryMark } from './library';
import { refreshLibrary } from './library-store';

let progress: { done: number; total: number } | null = null;
const listeners = new Set<() => void>();
const set = (p: typeof progress) => {
  progress = p;
  listeners.forEach((l) => l());
};

/** How far the marking is, or null when it isn't running. */
export function useMarkProgress() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => progress,
  );
}

/** Marks (or unmarks) every memory that needs it. Null when it is already running. */
export async function markOlder(on: boolean): Promise<{ done: number; failed: number } | null> {
  if (progress) return null;
  set({ done: 0, total: 0 });
  let done = 0;
  let failed = 0;
  try {
    const list = (await listMemories()).filter((m) => needsMarkChange(m, on));
    set({ done: 0, total: list.length });
    for (const m of list) {
      try {
        await setGalleryMark(m, on);
        done++;
      } catch (e) {
        console.warn('Could not change the mark', e);
        failed++;
      }
      set({ done: done + failed, total: list.length });
      // The changed files have new contents: tell the open screens now and then, and at the end.
      if ((done + failed) % 5 === 0) await refreshLibrary();
    }
    return { done, failed };
  } finally {
    await refreshLibrary();
    set(null);
  }
}

/** The outcome for a pop-up. */
export function markedText(on: boolean, r: { done: number; failed: number }): { title: string; message: string } {
  const n = `${r.done} ${r.done === 1 ? 'memory' : 'memories'}`;
  return {
    title: r.done === 0 ? 'Nothing was changed' : on ? 'Your memories are marked' : 'The mark is gone',
    message: [
      r.done === 0 ? '' : on ? `${n} now show the small, faint sun in your gallery.` : `${n} look as before in your gallery.`,
      r.failed ? `${r.failed} couldn’t be changed and ${r.failed === 1 ? 'is' : 'are'} as before. Check the free space on your phone and try again.` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}
