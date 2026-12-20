// Audio focus for playing memories. expo-audio plays without asking for focus (set once at
// start-up), so Android never blocks it, including during a phone or WhatsApp call. The
// native module holds focus instead while a memory plays: outside a call that pauses other
// music, and when focus is lost (a call starts, another app plays) the memory pauses. During
// a call it asks for nothing, so the memory plays mixed over the call.
import { MeloStore } from '../../modules/melo-store';

let onLost: (() => void) | null = null;
MeloStore?.addListener?.('onAudioFocusLost', () => onLost?.());

/** Call when a memory starts playing; `pause` runs if another app or a call takes the sound. */
export function holdFocus(pause: () => void): void {
  onLost = pause;
  try {
    MeloStore?.holdAudioFocus?.();
  } catch {
    // focus is a nicety; playback goes on without it
  }
}

/** Call when it stops. */
export function releaseFocus(pause: () => void): void {
  if (onLost === pause) onLost = null;
  try {
    MeloStore?.releaseAudioFocus?.();
  } catch {
    // nothing to release
  }
}
