import { space } from '@melo/design';
import { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { MenuAnchor } from './GlassMenu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { tap } from '@/lib/feedback';
import { useHand } from '@/lib/hand';
import { useTheme } from '@/theme/theme';
import { GLASS_BENDS, Glass, GlassButton } from './Glass';
import { Icon, type IconName } from './Icon';
import { Pressable } from './Pressable';
import { Text } from './ui';

// The floating bar of the Glass style: the three main pages, with + beside it. Classic has none.
//
// A lens lifts off the bar under the finger and can be slid from page to page. It magnifies the
// bar itself, so it must sit outside the backdrop that holds the bar: <TabBar> goes inside that
// backdrop, <TabLens> after it. Both get the same `useTabBar()`.

export interface Tab<K extends string> {
  key: K;
  icon: IconName;
  label: string;
}

export const BAR_HEIGHT = 64;
const EDGE = 18;
const GAP = 10;
const PAD = 4;
/** How far the lens reaches past its page's place on the bar. */
const OVER_X = 7;
const OVER_Y = 6;

const SETTLE = { damping: 19, stiffness: 240, mass: 0.9 };
const FOLLOW = { damping: 26, stiffness: 520, mass: 0.6 };

/** The bar's distance from the bottom of the screen. */
export function useBarBottom(): number {
  return Math.max(useSafeAreaInsets().bottom, space.sm) + space.sm;
}

/** `at`: the page shown now. `onPick` may get the page that is already open. */
export function useTabBar(count: number, at: number, onPick: (i: number) => void) {
  const { width } = useWindowDimensions();
  const hand = useHand();
  const bottom = useBarBottom();
  const dock = Math.min(width - EDGE * 2, 420);
  const full = dock - BAR_HEIGHT - GAP;
  const tab = (full - PAD * 2) / count;
  const side = (width - dock) / 2;

  /** Where the lens is, in points from the first page's place. */
  const x = useSharedValue(at * tab);
  /** 0 lying in the bar, 1 lifted off it. */
  const lift = useSharedValue(0);
  /** Pulled longer by a quick slide. */
  const stretch = useSharedValue(0);
  /** 0 the whole bar, 1 only the open page's icon (while scrolling down). */
  const small = useSharedValue(0);
  const wantSmall = useSharedValue(false);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    x.set(withSpring(at * tab, SETTLE));
  }, [at, tab, x]);

  const fold = (on: boolean) => {
    'worklet';
    if (wantSmall.get() === on) return;
    wantSmall.set(on);
    small.set(withSpring(on ? 1 : 0, { damping: 22, stiffness: 240 }));
    scheduleOnRN(setFolded, on);
  };

  const pick = (i: number) => {
    fold(false);
    onPick(i);
  };

  const from = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: (e) => {
      from.set(e.contentOffset.y);
    },
    onScroll: (e) => {
      const y = e.contentOffset.y;
      // Near the top, and when the page is too short to scroll much, the whole bar stays.
      if (y < 40) {
        from.set(y);
        fold(false);
        return;
      }
      const moved = y - from.get();
      if (moved > 24) fold(true);
      else if (moved < -12) fold(false);
      // Measure from the last turning point.
      if ((wantSmall.get() && moved > 0) || (!wantSmall.get() && moved < 0)) from.set(y);
    },
  });

  return { count, at, onPick: pick, tab, full, side, bottom, leftHand: hand === 'left', x, lift, stretch, small, folded, unfold: () => fold(false), onScroll };
}

type Bar = ReturnType<typeof useTabBar>;

export function TabBar<K extends string>({ bar, glass, tabs, onAdd }: { bar: Bar; glass: string; tabs: Tab<K>[]; onAdd(at: MenuAnchor): void }) {
  const { scheme, colors } = useTheme();
  const { tab, full, side, bottom, leftHand, x, lift, stretch, small, count, at, onPick } = bar;

  const slid = (i: number) => {
    tap();
    onPick(i);
  };
  const slide = usePanGesture({
    enabled: !bar.folded,
    activeOffsetX: [-6, 6],
    onBegin: (e) => {
      lift.set(withTiming(1, { duration: 140 }));
      x.set(withSpring(Math.min(Math.max(e.x - PAD - tab / 2, 0), tab * (count - 1)), FOLLOW));
    },
    onUpdate: (e) => {
      x.set(withSpring(Math.min(Math.max(e.x - PAD - tab / 2, 0), tab * (count - 1)), FOLLOW));
      stretch.set(withTiming(Math.min(Math.abs(e.velocityX) / 7000, 0.16), { duration: 90 }));
    },
    onDeactivate: (e) => {
      const i = Math.min(Math.max(Math.round((e.x - PAD - tab / 2) / tab), 0), count - 1);
      x.set(withSpring(i * tab, SETTLE));
      if (i !== at) scheduleOnRN(slid, i);
    },
    onFinalize: (e) => {
      const done = !e.canceled;
      lift.set(withTiming(0, { duration: 260 }));
      stretch.set(withSpring(0, SETTLE));
      // Not a slide: a tap (its button answers), or a touch that became something else.
      const near = Math.min(Math.max(Math.round((e.x - PAD - tab / 2) / tab), 0), count - 1);
      const on = e.y > -12 && e.y < BAR_HEIGHT + 12;
      if (!done && !on) x.set(withSpring(at * tab, SETTLE));
      else if (!done) x.set(withSpring(near * tab, SETTLE));
    },
  });

  const box = useAnimatedStyle(() => ({ width: interpolate(small.get(), [0, 1], [full, BAR_HEIGHT]) }));
  const pill = useAnimatedStyle(() => ({
    opacity: (1 - lift.get() * (GLASS_BENDS ? 1 : 0)) * Math.max(0, 1 - small.get() * 2),
    transform: [{ translateX: x.get() }],
  }));

  return (
    <View pointerEvents="box-none" style={[styles.dock, { left: side, right: side, bottom, flexDirection: leftHand ? 'row-reverse' : 'row' }]}>
      <GestureDetector gesture={slide}>
        <Animated.View style={[{ height: BAR_HEIGHT }, box]} accessibilityRole="tablist" collapsable={false}>
          {/* No light under the finger: a slide takes the touch away, so it would never go out. */}
          <Glass backdrop={glass} kind={scheme} style={StyleSheet.absoluteFill}>
            <Animated.View pointerEvents="none" style={[styles.pill, { width: tab, backgroundColor: scheme === 'dark' ? '#FFFFFF24' : '#1B142017' }, pill]} />
            {tabs.map((t, i) => (
              <TabButton key={t.key} tab={t} i={i} on={i === at} width={tab} small={small} onPress={() => onPick(i)} />
            ))}
            {bar.folded && (
              <Pressable accessibilityRole="button" accessibilityLabel={`${tabs[at]?.label}. Show all pages`} onPress={bar.unfold} style={StyleSheet.absoluteFill} />
            )}
          </Glass>
        </Animated.View>
      </GestureDetector>
      <GlassButton glass={glass} kind="accent" fill={colors.primary} icon="plus" label="Add a memory" onPress={onAdd} color={colors.onPrimary} size={BAR_HEIGHT} iconSize={30} />
    </View>
  );
}

function TabButton<K extends string>({ tab, i, on, width, small, onPress }: { tab: Tab<K>; i: number; on: boolean; width: number; small: SharedValue<number>; onPress(): void }) {
  const { colors } = useTheme();
  // Folding: the open page's icon moves to the middle of what becomes a round button; the others fade.
  const place = useAnimatedStyle(() => ({
    opacity: on ? 1 : Math.max(0, 1 - small.get() * 1.8),
    transform: [{ translateX: on ? small.get() * (BAR_HEIGHT / 2 - (PAD + i * width + width / 2)) : 0 }],
  }));
  const icon = useAnimatedStyle(() => ({ transform: [{ translateY: small.get() * 8 }] }));
  const name = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - small.get() * 2.5) }));
  return (
    <Animated.View style={[styles.tab, { left: PAD + i * width, width }, place]}>
      <Pressable accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: on }} onPress={onPress} style={styles.press}>
        <Animated.View style={icon}>
          <Icon name={tab.icon} size={24} color={on ? colors.accentText : colors.text} />
        </Animated.View>
        <Animated.View style={name}>
          <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.name}>
            {tab.label}
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/** The lens over the bar. `backdrop` is the one that holds the page and the bar. */
export function TabLens({ bar, backdrop }: { bar: Bar; backdrop: string }) {
  const { tab, full, side, bottom, leftHand, x, lift, stretch } = bar;
  const { width } = useWindowDimensions();
  const left = (leftHand ? width - side - full : side) + PAD - OVER_X;
  const style = useAnimatedStyle(() => ({
    opacity: lift.get(),
    transform: [{ translateX: x.get() }, { scaleX: 0.9 + lift.get() * 0.1 + stretch.get() }, { scaleY: 0.84 + lift.get() * 0.16 - stretch.get() * 0.6 }],
  }));
  // Older phones can't bend light: a lens there would only cover the icon.
  if (!GLASS_BENDS) return null;
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, bottom: bottom - OVER_Y, width: tab + OVER_X * 2, height: BAR_HEIGHT + OVER_Y * 2 }, style]}>
      <Glass backdrop={backdrop} kind="lens" style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', height: BAR_HEIGHT, justifyContent: 'space-between' },
  pill: { position: 'absolute', left: PAD, top: PAD, bottom: PAD, borderRadius: 999 },
  tab: { position: 'absolute', top: 0, bottom: 0 },
  press: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1 },
  name: { fontSize: 11.5, lineHeight: 15 },
});
