import { space } from '@melo/design';
import { useNavigationState } from 'expo-router/react-navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { READABLE_WIDTH } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { GLASS_DIM, Glass } from './Glass';
import { Pressable } from './Pressable';

/** The backdrops of the pages a sheet can open over. Each page wraps itself in its own. */
export const PAGE_BACKDROPS: Record<string, string> = {
  index: 'page-index',
  'collection/[folder]': 'page-collection',
  'memory/[id]': 'page-memory',
};

const RISE = { damping: 26, stiffness: 230, mass: 0.95 };

/**
 * A page as a glass panel over the page before it (the Glass style). Its screen must be a
 * transparent one. Pull its top down, or tap above it, to ask to leave. To leave, set `leaving`:
 * the panel slides away and then calls `onGone`. Two panels that follow each other (loading, then
 * the page itself) share `y`, how far down it is, so the second goes on where the first was.
 */
export function GlassSheet({ head, leaving, onAskToLeave, onGone, y: shared, children }: { head: ReactNode; leaving: boolean; onAskToLeave(): void; onGone(): void; y?: SharedValue<number>; children: ReactNode }) {
  const { scheme, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useSafeAreaFrame();
  // Which page is underneath doesn't change while this is open (it does while this is leaving).
  const below = useNavigationState((s) => s?.routes.at(-2)?.name);
  const [under] = useState(below);
  const own = useSharedValue(height);
  const y = shared ?? own;

  useEffect(() => {
    if (!leaving) {
      y.set(withSpring(0, RISE));
      return;
    }
    y.set(
      withTiming(height, { duration: 210 }, () => {
        scheduleOnRN(onGone);
      }),
    );
    // Only coming and going move it; not a new onGone or a turned screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  const pull = usePanGesture({
    enabled: !leaving,
    activeOffsetY: [-8, 8],
    onUpdate: (e) => {
      // Upwards it gives only a little.
      y.set(e.translationY > 0 ? e.translationY : e.translationY / 8);
    },
    onDeactivate: (e) => {
      if (e.translationY > 130 || (e.velocityY > 900 && e.translationY > 20)) scheduleOnRN(onAskToLeave);
    },
    onFinalize: () => {
      // Back up: whether it leaves is decided by then, and leaving moves it from where it is.
      y.set(withSpring(0, RISE));
    },
  });

  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const dim = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - y.get() / height) }));
  const side = Math.max(space.sm, (width - READABLE_WIDTH) / 2);

  return (
    <View style={[{ flex: 1 }, !under && { backgroundColor: colors.background }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: GLASS_DIM }, dim]}>
        <Pressable feedback={false} style={{ flex: 1 }} onPress={onAskToLeave} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[{ flex: 1, marginTop: insets.top + space.xl, marginHorizontal: side, marginBottom: Math.max(insets.bottom, space.sm) }, move]}
      >
        <Glass backdrop={(under && PAGE_BACKDROPS[under]) ?? ''} kind={scheme === 'dark' ? 'darkPanel' : under === 'memory/[id]' ? 'lightOverDark' : 'lightPanel'} color={colors.background} corner={CORNER} style={StyleSheet.absoluteFill} />
        <GestureDetector gesture={pull}>
          <View collapsable={false}>
            <View style={[styles.grab, { backgroundColor: colors.textMuted }]} />
            {head}
          </View>
        </GestureDetector>
        {children}
      </Animated.View>
    </View>
  );
}

const CORNER = 40;

const styles = StyleSheet.create({
  grab: { width: 38, height: 5, borderRadius: 3, opacity: 0.45, alignSelf: 'center', marginTop: 9, marginBottom: 5 },
});
