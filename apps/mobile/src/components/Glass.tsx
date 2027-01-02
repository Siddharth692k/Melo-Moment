import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { useEffect, useId, useSyncExternalStore, type ReactNode, useRef } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type HostInstance, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useLook } from '@/lib/look';
import { useTheme } from '@/theme/theme';
import { Icon, type IconName } from './Icon';
import { Pressable } from './Pressable';

// Glass for the Glass style (Settings › Appearance). The work is in modules/melo-store:
// GlassBackdrop.kt and GlassView.kt. A piece of glass must sit outside the backdrop it looks through.

/** How the glass looks; sizes in dp. See GlassLook in GlassView.kt. */
interface Look {
  corner?: number;
  blur?: number;
  bevel?: number;
  bend?: number;
  split?: number;
  zoom?: number;
  saturation?: number;
  tint?: string;
  tintAmount?: number;
  base?: string;
  rim?: number;
  shadow?: number;
}

export type GlassKind =
  /** Bars and buttons over the app's own screens. */
  | 'light'
  | 'dark'
  /** Bars and buttons over photos and videos: clearer, a little shaded so white icons read. */
  | 'media'
  /** Menus and pop-ups: more blur and body, because there is text on them. */
  | 'lightPanel'
  | 'darkPanel'
  /** A light panel over a memory: its black edges would make the small grey text hard to read. */
  | 'lightOverDark'
  /** The player over a photo: clearer than a pop-up, dark enough for white text on a white photo. */
  | 'player'
  /** Coloured glass that floats, for the one main button: + beside the bottom bar. */
  | 'accent'
  /** The lens that lifts off the bar under a finger: no blur at all. */
  | 'lens'
  /** Over the whole page, behind a picture that's lifted off it. */
  | 'veil'
  /** Coloured glass lying on the page, with nothing behind it to bend: main buttons. */
  | 'bead'
  /** The same in a row that scrolls sideways, which would cut its shadow off. */
  | 'chip';

const LOOKS: Record<GlassKind, Look> = {
  light: { blur: 5, bevel: 22, bend: 30, split: 0.07, saturation: 1.5, tint: '#FFFFFF', tintAmount: 0.6, base: '#F6F4F8', rim: 0.75, shadow: 0.15 },
  dark: { blur: 5, bevel: 22, bend: 30, split: 0.07, saturation: 1.5, tint: '#17151A', tintAmount: 0.66, base: '#000000', rim: 0.34, shadow: 0.34 },
  media: { blur: 3, bevel: 22, bend: 32, split: 0.09, saturation: 1.25, tint: '#0C090F', tintAmount: 0.46, base: '#000000', rim: 0.42, shadow: 0.24 },
  lightPanel: { blur: 14, bevel: 24, bend: 34, split: 0.05, saturation: 1.5, tint: '#FFFFFF', tintAmount: 0.84, base: '#F6F4F8', rim: 0.8, shadow: 0.24 },
  lightOverDark: { blur: 14, bevel: 24, bend: 34, split: 0.05, saturation: 1.5, tint: '#FFFFFF', tintAmount: 0.92, base: '#F6F4F8', rim: 0.8, shadow: 0.24 },
  darkPanel: { blur: 14, bevel: 24, bend: 34, split: 0.05, saturation: 1.3, tint: '#18161B', tintAmount: 0.86, base: '#000000', rim: 0.34, shadow: 0.42 },
  player: { blur: 14, bevel: 24, bend: 34, split: 0.05, saturation: 1.4, tint: '#120D17', tintAmount: 0.7, base: '#000000', rim: 0.38, shadow: 0.34 },
  veil: { blur: 11, bevel: 1, bend: 0, split: 0, saturation: 1.1, tint: '#000000', tintAmount: 0.24, base: '#000000', rim: 0, shadow: 0 },
  bead: { blur: 0, bevel: 14, bend: 0, split: 0, saturation: 1, tintAmount: 0, rim: 0.5, shadow: 0.13 },
  chip: { blur: 0, bevel: 12, bend: 0, split: 0, saturation: 1, tintAmount: 0, rim: 0.5, shadow: 0.03 },
  accent: { blur: 5, bevel: 22, bend: 30, split: 0.05, saturation: 1.3, tintAmount: 0.9, rim: 0.5, shadow: 0.2 },
  lens: { blur: 0, bevel: 14, bend: 20, split: 0.05, zoom: 1.05, saturation: 1.1, tint: '#FFFFFF', tintAmount: 0.04, base: '#000000', rim: 0.6, shadow: 0.2 },
};

type NativeGlassProps = Look & ViewProps & { backdrop: string; glows?: boolean };
const android = Platform.OS === 'android';
/** Android 13 and newer. Before that glass is nearly solid. */
export const GLASS_BENDS = android && requireOptionalNativeModule<{ bends: boolean }>('MeloGlass')?.bends === true;
const NativeBackdrop = android ? requireNativeView<ViewProps & { name: string; active: boolean }>('MeloGlass', 'GlassBackdrop') : null;
const NativeGlass = android ? requireNativeView<NativeGlassProps>('MeloGlass', 'GlassView') : null;

/** Everything that should show through the glass looking at `name`. */
export function GlassBackdrop({ name, active = true, style, children }: { name: string; /** Off: an ordinary view, so switching style doesn't rebuild the screen. */ active?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  if (!NativeBackdrop) return <View style={style}>{children}</View>;
  return (
    <NativeBackdrop name={name} active={active} style={style} collapsable={false}>
      {children}
    </NativeBackdrop>
  );
}

export function Glass({
  backdrop,
  kind,
  color,
  corner = 999,
  glows,
  style,
  children,
}: {
  backdrop: string;
  kind: GlassKind;
  /** For a bead or accent. For a veil: the page's colour, which the blur runs into at the screen's edges. */
  color?: string;
  corner?: number;
  /** Lights up under a finger. */
  glows?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const look = !color ? LOOKS[kind] : kind === 'veil' ? { ...LOOKS.veil, base: color } : { ...LOOKS[kind], base: color, tint: color };
  if (!NativeGlass) return <View style={[style, { borderRadius: corner, backgroundColor: look.tint }]}>{children}</View>;
  return (
    <NativeGlass backdrop={backdrop} {...look} corner={corner} glows={!!glows} style={style} collapsable={false}>
      {children}
    </NativeGlass>
  );
}

/** A name for this screen's backdrop, when the Glass style is on. Screens underneath have their own. */
export function useGlass(): string | null {
  const id = useId();
  return useLook() === 'glass' ? id : null;
}

/** What the glass on a screen looks through. In the Classic style it adds nothing at all. */
export function BehindGlass({ glass, color, children }: { glass: string | null; color: string; children: ReactNode }) {
  if (!glass) return <>{children}</>;
  return (
    <GlassBackdrop name={glass} style={StyleSheet.absoluteFill}>
      <View style={{ flex: 1, backgroundColor: color }} collapsable={false}>
        {children}
      </View>
    </GlassBackdrop>
  );
}

/** Swells a little under the finger and springs back. */
export function useSwell(by = 0.1) {
  const down = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 + down.get() * by }] }));
  return {
    style,
    onPressIn: () => down.set(withSpring(1, { damping: 17, stiffness: 260, mass: 0.9 })),
    onPressOut: () => down.set(withSpring(0, { damping: 10, stiffness: 260 })),
  };
}

/** A round glass button. */
export function GlassButton({
  glass,
  kind,
  icon,
  label,
  onPress,
  color,
  fill,
  size = 48,
  iconSize = Math.round(size * 0.48),
  style,
}: {
  glass: string;
  kind: GlassKind;
  icon: IconName;
  label: string;
  /** `at` is where the button is, for a menu that grows out of it. */
  onPress(at: { x: number; y: number; width: number; height: number }): void;
  color: string;
  /** The glass's own colour, with the kind 'accent'. */
  fill?: string;
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const swell = useSwell(size > 56 ? 0.1 : 0.14);
  const box = useRef<HostInstance>(null);
  return (
    <Animated.View style={[{ width: size, height: size }, style, swell.style]}>
      <View ref={box} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />
      <Glass backdrop={glass} kind={kind} color={fill} glows style={StyleSheet.absoluteFill}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          hitSlop={8}
          onPress={() => box.current?.measureInWindow((x, y, width, height) => onPress({ x, y, width, height }))}
          onPressIn={swell.onPressIn}
          onPressOut={swell.onPressOut}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name={icon} size={iconSize} color={color} />
        </Pressable>
      </Glass>
    </Animated.View>
  );
}

/** Buttons that belong together share one piece of glass, like a toolbar. */
export function GlassGroup({ glass, kind, gap = 0, children }: { glass: string; kind: GlassKind; gap?: number; children: ReactNode }) {
  return (
    <Glass backdrop={glass} kind={kind} glows>
      <View style={{ flexDirection: 'row', gap }}>{children}</View>
    </Glass>
  );
}

/** A quiet button on the photo editor's black. */
export const DARK_BEAD = '#2F2A34';

/** Gives a solid button the light of glass. Put it first inside the button; Classic shows nothing. */
export function Bead({ color, corner, chip }: { color?: string; corner?: number; chip?: boolean }) {
  const { colors } = useTheme();
  if (useLook() !== 'glass') return null;
  return (
    // One point larger, so it also covers the thin outline the button has in Classic.
    <View pointerEvents="none" style={{ position: 'absolute', top: -1, left: -1, right: -1, bottom: -1 }}>
      <Glass backdrop="" kind={chip ? 'chip' : 'bead'} color={color ?? colors.surface} corner={corner} style={StyleSheet.absoluteFill} />
    </View>
  );
}

// ---- Pop-ups and sheets ------------------------------------------------------------------
//
// They are windows of their own (Modals), and their glass looks at what lies under them: the
// app, or the full-screen window opened last (a song picker, the photo editor).

const APP = 'app';
let windows: string[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const top = () => windows.at(-1) ?? APP;

/** Around the app's screens, once. */
export function GlassApp({ children }: { children: ReactNode }) {
  return (
    <GlassBackdrop name={APP} active={useLook() === 'glass'} style={{ flex: 1 }}>
      {children}
    </GlassBackdrop>
  );
}

/** Around what a full-screen Modal shows, so a pop-up over it bends that and not the app far below. */
export function GlassWindow({ children }: { children: ReactNode }) {
  const id = useId();
  const on = useLook() === 'glass';
  useEffect(() => {
    windows = [...windows, id];
    emit();
    return () => {
      windows = windows.filter((w) => w !== id);
      emit();
    };
  }, [id]);
  return (
    <GlassBackdrop name={id} active={on} style={{ flex: 1 }}>
      {children}
    </GlassBackdrop>
  );
}

/** For the box of a pop-up, sheet or message: its look, and the glass to put first inside it. */
export function usePanel(solid: string, corner: number): { glass: boolean; box: ViewStyle; back: ReactNode } {
  const under = useSyncExternalStore(subscribe, top, top);
  const { scheme } = useTheme();
  if (useLook() !== 'glass') return { glass: false, box: { backgroundColor: solid }, back: null };
  return {
    glass: true,
    box: { backgroundColor: 'transparent', borderWidth: 0, elevation: 0, shadowOpacity: 0 },
    back: (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Glass backdrop={under} kind={scheme === 'dark' ? 'darkPanel' : 'lightPanel'} corner={corner} style={StyleSheet.absoluteFill} />
      </View>
    ),
  };
}

/** Blurs all of what's under a pop-up. Before Android 13 it only dims it. */
export function GlassVeil() {
  const { colors } = useTheme();
  const under = useSyncExternalStore(subscribe, top, top);
  if (!GLASS_BENDS) return <View style={[StyleSheet.absoluteFill, { backgroundColor: '#00000080' }]} />;
  return <Glass backdrop={under} kind="veil" color={colors.background} corner={0} style={StyleSheet.absoluteFill} />;
}

/** Behind a pop-up. Glass needs less of it: what's behind should still shine through. */
export const GLASS_DIM = '#00000047';
