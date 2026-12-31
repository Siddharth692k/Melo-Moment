import { radius, space } from '@melo/design';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useId, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { success, warning } from '@/lib/feedback';
import { useHand } from '@/lib/hand';
import { useTheme } from '@/theme/theme';
import { usePanel } from './Glass';
import { Icon } from './Icon';
import { IconButton, Text } from './ui';

// A short message at the bottom of the screen: something worked, or it didn't. It goes away by
// itself, with its cross, or with a swipe to either side or down.
//
// Use it for the outcome of something the user asked for that the screen doesn't show clearly.
// Questions, and outcomes with details to read (a restore, an import), stay in showDialog.
// It sits under open sheets (they are Modals), so close the sheet first.

interface Toast {
  id: number;
  kind: 'done' | 'failed';
  title: string;
  message?: string;
}

let current: Toast | null = null;
let lastId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => current;

/** One at a time: the newest replaces the one showing, so they never pile up. */
function show(kind: Toast['kind'], title: string, message?: string) {
  current = { id: ++lastId, kind, title, message };
  emit();
  if (kind === 'done') success();
  else warning();
  AccessibilityInfo.announceForAccessibility(message ? `${title}. ${message}` : title);
}

export function toastDone(title: string, message?: string): void {
  show('done', title, message);
}

/** `error` is what was caught; its text says why. */
export function toastFailed(title: string, error?: unknown): void {
  show('failed', title, error === undefined ? undefined : error instanceof Error ? error.message : String(error));
}

function close(id: number) {
  if (current?.id !== id) return; // a newer one took its place
  current = null;
  emit();
}

// ---- Staying clear of a screen's own buttons ------------------------------------------

const lifts = new Map<string, number>();
const liftNow = () => [...lifts.values()].at(-1) ?? 0;

/** While this screen is in front, toasts sit above `px` (from the bottom edge of the screen). */
export function useToastLift(px: number): void {
  const key = useId();
  useFocusEffect(
    useCallback(() => {
      lifts.set(key, px);
      emit();
      return () => {
        lifts.delete(key);
        emit();
      };
    }, [key, px]),
  );
}

// ---- The toast -------------------------------------------------------------------------

/** A flick this fast (points per second) closes it. */
const FLICK = 500;
/** Downwards, slower is enough. */
const FLICK_DOWN = 250;
/** How far it slides when swiped down, fading out on the way. */
const DOWN = 120;

/** Render once, near the root of the app. */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribe, snapshot, snapshot);
  const lift = useSyncExternalStore(subscribe, liftNow, liftNow);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  if (!toast) return null;
  const bottom = Math.min(Math.max(insets.bottom, lift) + space.md, height * 0.6);
  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom }]}>
      <ToastCard key={toast.id} toast={toast} />
    </View>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const { colors } = useTheme();
  const hand = useHand();
  const panel = usePanel(colors.surfaceRaised, 28);
  const { width } = useWindowDimensions();
  const [held, setHeld] = useState(false);
  const shown = useSharedValue(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const axis = useSharedValue(0); // 0 not decided, 1 sideways, 2 down
  const failed = toast.kind === 'failed';
  const { id, message } = toast;

  useEffect(() => {
    shown.set(withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }));
  }, [shown]);

  const leave = useCallback(() => {
    shown.set(
      withTiming(0, { duration: 160 }, (done) => {
        if (done) scheduleOnRN(close, id);
      }),
    );
  }, [shown, id]);

  // Failures stay longer, as there is a reason to read. A finger on the toast holds it.
  useEffect(() => {
    if (held) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const wanted = failed ? 8000 : message ? 5000 : 3500;
    const start = (ms: number) => {
      if (!gone) timer = setTimeout(leave, ms);
    };
    // Longer for people who asked their phone for more time to read messages.
    AccessibilityInfo.getRecommendedTimeoutMillis(wanted).then(start, () => start(wanted));
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [held, failed, message, leave]);

  const swipe = usePanGesture({
    activeOffsetX: [-8, 8],
    activeOffsetY: 8, // down only
    failOffsetY: -20,
    onBegin: () => {
      axis.set(0);
      scheduleOnRN(setHeld, true);
    },
    onUpdate: (e) => {
      // The distances start again from 0 when the swipe is recognised, so the first ones say
      // nothing about its direction: wait for a real movement before choosing.
      if (axis.get() === 0 && Math.hypot(e.translationX, e.translationY) > 4) {
        axis.set(Math.abs(e.translationY) > Math.abs(e.translationX) ? 2 : 1);
      }
      if (axis.get() === 1) x.set(e.translationX);
      else if (axis.get() === 2) y.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      // A very quick flick can end before a direction was chosen: its speed tells.
      const down = axis.get() === 2 || (axis.get() === 0 && e.velocityY > Math.abs(e.velocityX));
      if (down) {
        // Little is asked for, as there's little room between the toast and the edge of the screen.
        if (e.translationY > 20 || e.velocityY > FLICK_DOWN) {
          y.set(
            withTiming(DOWN, { duration: 180, easing: Easing.out(Easing.quad) }, (done) => {
              if (done) scheduleOnRN(close, id);
            }),
          );
        } else {
          y.set(withSpring(0, { velocity: e.velocityY, damping: 24, stiffness: 300 }));
        }
        return;
      }
      const flick = Math.abs(e.velocityX) > FLICK && (e.translationX === 0 || Math.sign(e.velocityX) === Math.sign(e.translationX));
      if (flick || Math.abs(e.translationX) > width * 0.25) {
        x.set(
          withTiming(Math.sign(e.translationX || e.velocityX) * width, { duration: 180, easing: Easing.out(Easing.quad) }, (done) => {
            if (done) scheduleOnRN(close, id);
          }),
        );
      } else {
        x.set(withSpring(0, { velocity: e.velocityX, damping: 24, stiffness: 300 }));
      }
    },
    onFinalize: () => {
      scheduleOnRN(setHeld, false);
    },
  });

  const moving = useAnimatedStyle(() => ({
    opacity: shown.get() * (1 - Math.min(1, Math.abs(x.get()) / width) * 0.6) * (1 - Math.min(1, y.get() / DOWN)),
    transform: [{ translateX: x.get() }, { translateY: y.get() + (1 - shown.get()) * 24 }],
  }));

  return (
    <GestureDetector gesture={swipe}>
      <Animated.View
        collapsable={false}
        style={[
          styles.card,
          // The cross goes where the thumb is (Settings › Appearance › Buttons for).
          { flexDirection: hand === 'left' ? 'row-reverse' : 'row', borderColor: colors.border },
          panel.box,
          moving,
        ]}
      >
        {panel.back}
        <View style={[styles.badge, { backgroundColor: failed ? colors.alertFill : colors.primary }]}>
          <Icon name={failed ? 'alert' : 'check'} size={18} color={failed ? '#FFFFFF' : colors.onPrimary} />
        </View>
        <View style={styles.words}>
          <Text variant="label" numberOfLines={2}>
            {toast.title}
          </Text>
          {message ? (
            <Text variant="caption" muted numberOfLines={4}>
              {message}
            </Text>
          ) : null}
        </View>
        <IconButton icon="close" label="Close message" size={40} color={colors.textMuted} onPress={leave} />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  card: {
    width: '100%',
    maxWidth: 480,
    minHeight: 56,
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#1B1420',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  badge: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
});
