// Melo Moment design tokens, shared by the mobile (React Native) and desktop (Tauri) apps.
//
// Brand idea: the "Sunset record". One circle that is both a setting sun and a record.
// Sunset (gold → orange → pink) = the brand, photos and music. Violet = your voice.

export const palette = {
  /** The Sunset gradient, top-left to bottom-right. */
  sunsetGold: '#FFC23D',
  sunsetOrange: '#FF7A45',
  sunsetPink: '#FF3D7F',
  /** Darker orange for icons, waveforms and large text on white (3:1). */
  ember: '#E5531A',
  /** Voice notes and recording. */
  violet: '#8B5CF6',
  violetSoft: '#C9B5FF',
  /** Light surfaces. */
  white: '#FFFFFF',
  cloud: '#F6F4F8',
  line: '#E8E4EC',
  /** Text. */
  ink: '#1B1420',
  inkSoft: '#6B6272',
  /** Dark surfaces (dark mode). The page is true black, so an AMOLED screen switches those pixels off. */
  dusk: '#000000',
  duskRaised: '#141217',
  duskLine: '#2B2730',
  /** Errors, wrong PIN. */
  alert: '#E5484D',
} as const;

/** The brand gradient as stops. Only for the logo, app icon and splash, never for UI controls. */
export const sunsetGradient = [palette.sunsetGold, palette.sunsetOrange, palette.sunsetPink] as const;
/** Where a gradient can't be shown (Android 12 splash background). */
export const sunsetSolid = palette.sunsetOrange;

export type ColorScheme = 'light' | 'dark';

export const colors = {
  light: {
    background: palette.cloud,
    surface: palette.white,
    surfaceRaised: palette.white,
    text: palette.ink,
    textMuted: palette.inkSoft,
    border: palette.line,
    /** Buttons, the + button, play and progress: always solid, never the gradient. */
    primary: palette.sunsetOrange,
    /** Labels on orange are ink: white fails contrast on gold and orange. */
    onPrimary: palette.ink,
    /** Large text and icons only (3:1). */
    accentText: palette.ember,
    music: palette.ember,
    voice: palette.violet,
    locked: palette.ink,
    alert: palette.alert,
    /** Behind white: the Delete button, a failed message's badge. */
    alertFill: palette.alert,
    focus: palette.violet,
  },
  dark: {
    background: palette.dusk,
    surface: palette.duskRaised,
    surfaceRaised: '#1E1B22',
    text: '#FBF8FD',
    textMuted: '#B3A8BC',
    border: palette.duskLine,
    primary: palette.sunsetOrange,
    onPrimary: palette.ink,
    accentText: palette.sunsetGold,
    music: palette.sunsetGold,
    /** Also a fill (the record button), so not the soft violet, which looks washed out on black. */
    voice: '#A27CFF',
    locked: palette.violetSoft,
    /** Red words and icons, a little lighter so they read on black. Never a fill: it looks washed out. */
    alert: '#F2555A',
    alertFill: '#DA383E',
    focus: palette.violetSoft,
  },
} as const;

/** One family, used in several weights: clean and geometric, like the mark. */
export const fonts = {
  regular: 'Onest-Regular',
  medium: 'Onest-Medium',
  semiBold: 'Onest-SemiBold',
  bold: 'Onest-Bold',
} as const;

/** Type scale (px / dp). Ratio ≈ 1.25 from a 16 base. */
export const type = {
  caption: { fontSize: 13, lineHeight: 18, fontFamily: fonts.regular },
  body: { fontSize: 16, lineHeight: 24, fontFamily: fonts.regular },
  bodyLarge: { fontSize: 18, lineHeight: 26, fontFamily: fonts.regular },
  label: { fontSize: 15, lineHeight: 20, fontFamily: fonts.medium },
  title: { fontSize: 20, lineHeight: 26, fontFamily: fonts.semiBold },
  heading: { fontSize: 25, lineHeight: 30, fontFamily: fonts.semiBold },
  display: { fontSize: 31, lineHeight: 36, fontFamily: fonts.bold },
  hero: { fontSize: 39, lineHeight: 44, fontFamily: fonts.bold },
} as const;

/** 4-point spacing scale. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

/**
 * Radius follows the object: photos are prints (small radius), sheets are soft,
 * controls are pills, the record is a circle.
 */
export const radius = { photo: 6, card: 16, sheet: 28, pill: 999 } as const;

export const motion = {
  /** UI responses to a tap. */
  quick: 160,
  standard: 240,
  /** Splash: gradient blooms in, the sun turns once like a record and settles. */
  splashBloom: 600,
  splashTurn: 1000,
  /** A record turns once every 1.8 s at 33⅓ rpm. Used for the "now playing" indicator. */
  recordTurnMs: 1800,
  easeOut: [0.22, 1, 0.36, 1] as const,
  easeInOut: [0.65, 0, 0.35, 1] as const,
} as const;
