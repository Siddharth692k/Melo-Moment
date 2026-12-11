// Favourite memories, kept by memory id in the private app area. A memory's id lives
// inside its own file, so a favourite survives moving between collections or renaming.

import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { privateDir } from './storage-paths';

interface FavoritesFile {
  version: 1;
  ids: string[];
}

const file = () => new File(privateDir(), 'favorites.json');

export function loadFavorites(): string[] {
  if (Platform.OS === 'web') return [];
  try {
    const f = file();
    if (f.exists) {
      const data = JSON.parse(f.textSync()) as FavoritesFile;
      if (data?.version === 1 && Array.isArray(data.ids)) return data.ids;
    }
  } catch (e) {
    console.warn('favorites.json unreadable', e);
  }
  return [];
}

export function saveFavorites(ids: string[]): void {
  if (Platform.OS === 'web') return;
  const f = file();
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify({ version: 1, ids } satisfies FavoritesFile, null, 2));
}
