import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '@/theme/theme';
import { decorative } from './decorative';
import { Icon, type IconName } from './Icon';

/** What the app is busy with. Each has its own icon and its own small movement. */
export type LoaderKind = 'sound' | 'record' | 'photo' | 'search' | 'pin' | 'lock' | 'update';

const ICON: Record<Exclude<LoaderKind, 'sound'>, IconName> = {
  record: 'record',
  photo: 'photo',
  search: 'search',
  pin: 'pin',
  lock: 'lock',
  update: 'arrowDown',
};

/** One full movement, in ms. */
const LOOP: Record<LoaderKind, number> = { sound: 1100, record: 2000, photo: 1400, search: 1600, pin: 900, lock: 1200, update: 1200 };

/**
 * The moving icon shown while something loads (instead of a spinning circle). It says nothing
 * to screen readers: put words next to it (see Loading), or a busy state on the button it's in.
 * With "remove animations" on, it stays still.
 */
export function Loader({ kind, size = 22, color }: { kind: LoaderKind; size?: number; color?: string }) {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const t = useSharedValue(still ? 0.5 : 0);

  useEffect(() => {
    if (still) return;
    t.set(0);
    t.set(withRepeat(withTiming(1, { duration: LOOP[kind], easing: Easing.linear }), -1));
  }, [t, kind, still]);

  const ink = color ?? colors.primary;
  const moving = useAnimatedStyle(() => {
    const p = t.get();
    const swell = 0.5 - 0.5 * Math.cos(2 * Math.PI * p);
    switch (kind) {
      case 'record':
        return { opacity: 1, transform: [{ rotate: `${p * 360}deg` }] };
      case 'search':
        return {
          opacity: 1,
          transform: [{ translateX: -Math.cos(2 * Math.PI * p) * size * 0.12 }, { translateY: Math.cos(2 * Math.PI * p) * size * 0.07 }],
        };
      case 'pin':
        return { opacity: 1, transform: [{ translateY: -Math.sin(Math.PI * p) * size * 0.18 }] };
      case 'update':
        return { opacity: Math.sin(Math.PI * p), transform: [{ translateY: (p - 0.5) * size * 0.4 }] };
      default: // photo, lock
        return { opacity: 0.55 + 0.45 * swell, transform: [{ scale: 0.88 + 0.16 * swell }] };
    }
  });

  if (kind === 'sound')
    return (
      <View {...decorative} style={[styles.bars, { width: size, height: size }]}>
        {BARS.map((shift) => (
          <Bar key={shift} t={t} shift={shift} size={size} color={ink} />
        ))}
      </View>
    );
  return (
    <Animated.View {...decorative} style={[{ width: size, height: size }, moving]}>
      <Icon name={ICON[kind]} size={size} color={ink} />
    </Animated.View>
  );
}

/** Where in the loop each bar starts, so they don't move together. */
const BARS = [0, 0.55, 0.2, 0.75];

function Bar({ t, shift, size, color }: { t: SharedValue<number>; shift: number; size: number; color: string }) {
  const height = useAnimatedStyle(() => ({
    transform: [{ scaleY: 0.625 + 0.375 * Math.sin(2 * Math.PI * (t.get() + shift)) }],
  }));
  const width = size * 0.15;
  return <Animated.View style={[{ width, height: size * 0.85, borderRadius: width / 2, backgroundColor: color }, height]} />;
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
