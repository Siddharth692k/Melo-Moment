import { colors, type ColorScheme } from '@melo/design';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { loadSettings, saveSettings, type Appearance } from '@/lib/settings';

export type Palette = { [K in keyof (typeof colors)['light']]: string };

interface ThemeValue {
  /** The scheme in use right now. */
  scheme: ColorScheme;
  colors: Palette;
  /** The user's setting: follow the system, or always light / dark. */
  appearance: Appearance;
  setAppearance(a: Appearance): void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [appearance, setAppearanceState] = useState<Appearance>(() => loadSettings().appearance);

  const setAppearance = useCallback((a: Appearance) => {
    setAppearanceState(a);
    saveSettings({ ...loadSettings(), appearance: a });
  }, []);

  const scheme: ColorScheme = appearance === 'system' ? (system === 'dark' ? 'dark' : 'light') : appearance;
  const value = useMemo<ThemeValue>(
    () => ({ scheme, colors: colors[scheme], appearance, setAppearance }),
    [scheme, appearance, setAppearance],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const v = useContext(ThemeContext);
  if (!v) throw new Error('useTheme must be used inside AppThemeProvider');
  return v;
}

/** The player is always dark, whatever the app's appearance (ARCHITECTURE.md §11.1). */
export const playerColors: Palette = colors.dark;
