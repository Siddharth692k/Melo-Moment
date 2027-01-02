// Where the last tap was, so a pop-up can grow out of it (the Glass style).
import type { GestureResponderEvent } from 'react-native';

/** Longer ago than this, the pop-up isn't the answer to that tap (an update message, say). */
const FRESH_MS = 900;
let last: { x: number; y: number; at: number } | null = null;

export function noteTouch(e: GestureResponderEvent): void {
  const { pageX: x, pageY: y } = e.nativeEvent;
  // A screen reader's tap has no place.
  last = typeof x === 'number' && typeof y === 'number' && (x > 0 || y > 0) ? { x, y, at: Date.now() } : null;
}

export function lastTouch(): { x: number; y: number } | null {
  return last && Date.now() - last.at < FRESH_MS ? last : null;
}
