// Opens a screen once. A quick double tap reaches a button twice before the new screen
// covers it, which would open two copies (and Back would have to be pressed twice).
import { router, type Href } from 'expo-router';

const AGAIN_MS = 600;
let last = 0;

export function openScreen(href: Href): void {
  const now = Date.now();
  if (now - last < AGAIN_MS) return;
  last = now;
  router.push(href);
}
