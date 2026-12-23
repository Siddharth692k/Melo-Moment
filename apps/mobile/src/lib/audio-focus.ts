// Audio focus for playing memories. expo-audio plays without asking for focus (set once at
// start-up), so Android never blocks it, including during a phone or WhatsApp call. The
// native module holds focus instead while a memory plays: outside a call that pauses other
// music, and when focus is lost (a call starts, another app plays) the memory pauses. During
// a call it asks for nothing, so the memory plays mixed over the call.
import { MeloStore } from '../../modules/melo-store';

/** Whoever has the sound now: how to pause it. One at a time in the whole app. */
let onLost: (() => void) | null = null;
MeloStore?.addListener?.('onAudioFocusLost', () => onLost?.());

/**
 * Call when a memory starts playing; `pause` runs if another app, a call or something else in
 * Melo Moment takes the sound. A screen underneath stays alive (a memory left open while a file
 * from WhatsApp opens over it), so whatever was playing before is paused here.
 */
export function holdFocus(pause: () => void): void {
  const before = onLost;
  onLost = pause;
  if (before && before !== pause) before();
  try {
    MeloStore?.holdAudioFocus?.();
  } catch {
    // focus is a nicety; playback goes on without it
  }
}

/** Pauses whatever is playing in the app. */
export function pausePlaying(): void {
  onLost?.();
}

/** Call when it stops. Does nothing if something else has the sound by now. */
export function releaseFocus(pause: () => void): void {
  if (onLost !== pause) return;
  onLost = null;
  try {
    MeloStore?.releaseAudioFocus?.();
  } catch {
    // nothing to release
  }
}
