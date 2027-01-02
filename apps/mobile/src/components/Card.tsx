import { radius, space } from '@melo/design';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useLook } from '@/lib/look';
import { useTheme } from '@/theme/theme';
import { Pressable } from './Pressable';
import { Text } from './ui';

// The parts Settings is built from, in both styles. Classic: outlined cards, lists with a tick,
// small switches. Glass: soft cards, pills for short choices, wide switches. Cards are always
// solid, in Glass too: only what floats over the page is see-through.

/** A card on the page. */
export function Card({ style, children, ...rest }: { style?: StyleProp<ViewStyle>; children: ReactNode; accessible?: boolean; accessibilityLabel?: string; accessibilityRole?: 'radiogroup' }) {
  const glass = useLook() === 'glass';
  const { colors } = useTheme();
  return (
    <View {...rest} style={[glass ? styles.soft : styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>
      {children}
    </View>
  );
}

/** How far titles and notes sit in from the edge of the card they belong to. */
export function useNoteInset(): number {
  return useLook() === 'glass' ? space.lg : space.xs;
}

/** The line above a row in a card: edge to edge in Classic, from the words onwards in Glass. */
export function RowLine({ from = space.lg }: { from?: number }) {
  const glass = useLook() === 'glass';
  const { scheme } = useTheme();
  if (!glass) return null;
  return <View pointerEvents="none" style={[styles.line, { left: from, backgroundColor: scheme === 'dark' ? '#FFFFFF1F' : '#1B14201A' }]} />;
}

/** Classic's line, drawn as the row's own border. */
export function useRowBorder(): ViewStyle | undefined {
  const glass = useLook() === 'glass';
  const { colors } = useTheme();
  return glass ? undefined : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border };
}

const PAD = 4;
const SLIDE = { damping: 22, stiffness: 280, mass: 0.8 };

/** Whether these words fit side by side; if not (large text, a narrow screen) a list is used. */
export function usePillFits(labels: string[]): boolean {
  const { width, fontScale } = useWindowDimensions();
  const room = (Math.min(width, 600) - space.lg * 2 - PAD * 2) / labels.length;
  return Math.max(...labels.map((l) => l.length)) * 8 * Math.min(fontScale, 1.6) + space.sm <= room;
}

/** Short choices side by side in one pill (Glass). The chosen one's note is shown under it. */
export function PillChoice<T extends string>({ options, value, onChange, label, feedback }: { options: { value: T; label: string; detail?: string }[]; value: T; onChange(v: T): void; label: string; feedback?: boolean }) {
  const { scheme } = useTheme();
  const inset = useNoteInset();
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const x = useSharedValue(at);
  useEffect(() => {
    x.set(withSpring(at, SLIDE));
  }, [at, x]);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: `${x.get() * 100}%` }] }));
  const detail = options[at]?.detail;
  const dark = scheme === 'dark';
  return (
    <View style={{ gap: space.sm }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.pill, { backgroundColor: dark ? '#FFFFFF24' : '#1B142017' }]}>
        <View style={styles.track}>
          <Animated.View style={[styles.thumb, { width: `${100 / options.length}%`, backgroundColor: dark ? '#4A4451' : '#FFFFFF' }, thumb]} />
          {options.map((o) => (
            <Pressable
              key={o.value}
              feedback={feedback}
              accessibilityRole="radio"
              accessibilityState={{ checked: o.value === value }}
              accessibilityLabel={o.detail ? `${o.label}. ${o.detail}` : o.label}
              onPress={() => onChange(o.value)}
              style={({ pressed }) => [styles.choice, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text variant="label" numberOfLines={1}>
                {o.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      {detail ? (
        <Text variant="caption" muted style={{ paddingHorizontal: inset }} accessible={false} importantForAccessibility="no">
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

/** The switch itself; its row takes the tap. */
export function Switch({ on }: { on: boolean }) {
  const glass = useLook() === 'glass';
  const { colors } = useTheme();
  if (glass) return <WideSwitch on={on} />;
  return (
    <View style={[styles.small, { backgroundColor: on ? colors.primary : colors.border }]}>
      <View style={[styles.smallKnob, { alignSelf: on ? 'flex-end' : 'flex-start' }]} />
    </View>
  );
}

function WideSwitch({ on }: { on: boolean }) {
  const { scheme, colors } = useTheme();
  const at = useSharedValue(on ? 1 : 0);
  const fill = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.set(withSpring(on ? 1 : 0, SLIDE));
    fill.set(withTiming(on ? 1 : 0, { duration: 220 }));
  }, [on, at, fill]);
  // Solid colours, so the switch never turns murky on its way from one to the other.
  const off = scheme === 'dark' ? '#3A363F' : '#DDD9E1';
  const back = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(fill.get(), [0, 1], [off, colors.primary]) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * 21 }] }));
  return (
    <Animated.View style={[styles.wide, back]}>
      <Animated.View style={[styles.wideKnob, knob]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  soft: { borderRadius: 26, overflow: 'hidden' },
  line: { position: 'absolute', top: 0, right: space.lg, height: 1 },
  pill: { borderRadius: radius.pill, padding: PAD },
  track: { flexDirection: 'row' },
  thumb: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: radius.pill, boxShadow: '0 2px 9px rgba(0, 0, 0, 0.12)' },
  choice: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  small: { width: 44, height: 26, borderRadius: 13, padding: 3, justifyContent: 'center' },
  smallKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
  wide: { width: 62, height: 30, borderRadius: 15, padding: 2 },
  wideKnob: { width: 37, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF', boxShadow: '0 2px 5px rgba(0, 0, 0, 0.2)' },
});
