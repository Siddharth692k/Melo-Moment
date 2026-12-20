// Which hand the main buttons are placed for (Settings › Appearance). 'both' is the standard
// layout: + on the right, play on the left. 'right' and 'left' put both on that side.
import { useSyncExternalStore } from 'react';
import { loadSettings, saveSettings, type Hand } from './settings';

let current: Hand = loadSettings().hand;
const listeners = new Set<() => void>();

export function setHand(h: Hand): void {
  current = h;
  saveSettings({ ...loadSettings(), hand: h });
  listeners.forEach((l) => l());
}

export function useHand(): Hand {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => current,
  );
}

/** Where the round + button sits. */
export function fabSide(h: Hand): { left?: number; right?: number } {
  if (h === 'left') return { left: 24 };
  return { right: 24 };
}
