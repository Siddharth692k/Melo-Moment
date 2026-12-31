// The app's style (Settings › Appearance): Classic, or Glass for the buttons and controls that
// float over photos. Both work with light and dark, and every button stays in the same place.
import { useSyncExternalStore } from 'react';
import { loadSettings, saveSettings, type Look } from './settings';

let current: Look = loadSettings().look;
const listeners = new Set<() => void>();

/** Changes what's on screen; `save: false` when the settings were just restored from a backup. */
export function setLook(l: Look, save = true): void {
  current = l;
  if (save) saveSettings({ ...loadSettings(), look: l });
  listeners.forEach((x) => x());
}

export function useLook(): Look {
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
