import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { privateDir } from './storage-paths';

export type Appearance = 'system' | 'light' | 'dark';

export interface Settings {
  appearance: Appearance;
}

const DEFAULTS: Settings = { appearance: 'system' };

function settingsFile(): File {
  return new File(privateDir(), 'settings.json');
}

export function loadSettings(): Settings {
  if (Platform.OS === 'web') return DEFAULTS;
  try {
    const f = settingsFile();
    if (!f.exists) return DEFAULTS;
    const raw = JSON.parse(f.textSync()) as Partial<Settings>;
    return {
      appearance: raw.appearance === 'light' || raw.appearance === 'dark' ? raw.appearance : 'system',
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings): void {
  if (Platform.OS === 'web') return;
  settingsFile().writeSync(JSON.stringify(s, null, 2));
}
