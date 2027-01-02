// The shapes (width by height) of pictures seen so far, by memory id (its cover) or file, so a
// picture can fly to its place on a page before that page has loaded it.
import type { ImageLoadEventData } from 'expo-image';

const shapes = new Map<string, number>();

export const noteShape = (key: string) => (e: ImageLoadEventData) => {
  if (e.source.width > 0 && e.source.height > 0) shapes.set(key, e.source.width / e.source.height);
};

export const shapeOf = (key: string): number | undefined => shapes.get(key);
