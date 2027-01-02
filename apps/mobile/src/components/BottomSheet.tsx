import { radius, space } from '@melo/design';
import { createContext, use, useEffect, useRef, type ReactNode } from 'react';
import { Modal, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useLook } from '@/lib/look';
import { useTheme } from '@/theme/theme';
import { usePanel } from './Glass';
import { Dim, useKept } from './PopUp';
import { Pressable } from './Pressable';

const RISE = { damping: 26, stiffness: 250, mass: 0.95 };

interface Motion {
  /** How far down the panel is, and how far is out of sight. */
  y: SharedValue<number>;
  away: SharedValue<number>;
  /** "Remove animations" is on: it only fades. */
  fade: SharedValue<number>;
  onPanel(e: LayoutChangeEvent): void;
}
const MotionContext = createContext<Motion | null>(null);

interface ModalProps {
  visible: boolean;
  onClose(): void;
  children: ReactNode;
}

/**
 * The window a BottomSheet goes in. In Classic all of it slides up; in the Glass style the panel
 * springs up while the page behind it darkens, and it can be pulled down to close.
 */
export function SheetModal(props: ModalProps) {
  const glass = useLook() === 'glass';
  if (glass) return <GlassSheetModal {...props} />;
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      {props.children}
    </Modal>
  );
}

function GlassSheetModal({ visible, onClose, children }: ModalProps) {
  const { shown, content, gone } = useKept(visible, children);
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const y = useSharedValue(height);
  const away = useSharedValue(height);
  const fade = useSharedValue(still ? 0 : 1);
  const waiting = useRef(false);

  useEffect(() => {
    if (visible) {
      // It rises once it has its height (onPanel).
      waiting.current = true;
      return;
    }
    waiting.current = false;
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(gone);
    };
    if (still) fade.set(withTiming(0, { duration: 120, reduceMotion: ReduceMotion.Never }, done));
    else y.set(withTiming(away.get(), { duration: 210 }, done));
    // Only opening and closing move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const onPanel = (e: LayoutChangeEvent) => {
    const far = e.nativeEvent.layout.height + 60;
    away.set(far);
    if (!waiting.current) return;
    waiting.current = false;
    if (still) {
      y.set(0);
      fade.set(0);
      fade.set(withTiming(1, { duration: 160, reduceMotion: ReduceMotion.Never }));
      return;
    }
    y.set(far);
    y.set(withSpring(0, RISE));
  };

  return (
    <Modal visible={shown} transparent animationType="none" onRequestClose={visible ? onClose : undefined}>
      {/* Gestures need a root of their own in every window. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <MotionContext value={{ y, away, fade, onPanel }}>
          <View style={{ flex: 1 }} pointerEvents={visible ? 'auto' : 'none'}>
            {content}
          </View>
        </MotionContext>
      </GestureHandlerRootView>
    </Modal>
  );
}

/** A sheet from the bottom, inside a SheetModal. Tap above it to close. In the Glass style it floats. */
export function BottomSheet({ onClose, style, handle, children }: { onClose(): void; style?: StyleProp<ViewStyle>; /** Classic's sheet has a small bar at its top; the Glass style's always has. */ handle?: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { glass, box, back } = usePanel(colors.surface, CORNER);
  const motion = use(MotionContext);
  const bar = handle && <View style={[styles.handle, { backgroundColor: colors.border }]} />;
  if (glass && motion) {
    return (
      <GlassPanel motion={motion} onClose={onClose} style={[styles.sheet, style, box, { marginHorizontal: space.sm, marginBottom: Math.max(insets.bottom, space.sm), paddingBottom: space.lg }]}>
        {back}
        {handle ? bar : <View style={[styles.handle, styles.floating, { backgroundColor: colors.border }]} />}
        {children}
      </GlassPanel>
    );
  }
  return (
    <>
      <Pressable feedback={false} style={{ flex: 1, backgroundColor: '#0006' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, style, box, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
        {bar}
        {children}
      </View>
    </>
  );
}

function GlassPanel({ motion: { y, away, fade, onPanel }, onClose, style, children }: { motion: Motion; onClose(): void; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const pull = usePanGesture({
    activeOffsetY: [-8, 8],
    onUpdate: (e) => {
      // Upwards it gives only a little.
      y.set(e.translationY > 0 ? e.translationY : e.translationY / 8);
    },
    onDeactivate: (e) => {
      if (e.translationY > 90 || (e.velocityY > 800 && e.translationY > 16)) scheduleOnRN(onClose);
    },
    onFinalize: () => {
      // Back up; closing then moves it from where it is.
      y.set(withSpring(0, RISE));
    },
  });
  const move = useAnimatedStyle(() => ({ opacity: fade.get(), transform: [{ translateY: y.get() }] }));
  const dark = useDerivedValue(() => fade.get() * (1 - y.get() / away.get()));
  return (
    <>
      <Dim p={dark} />
      <Pressable feedback={false} style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <Animated.View onLayout={onPanel} style={[style, move]} accessibilityViewIsModal>
        {children}
        {/* Its top: the bar and the title, where there is nothing to tap. */}
        <GestureDetector gesture={pull}>
          <View collapsable={false} style={styles.grip} />
        </GestureDetector>
      </Animated.View>
    </>
  );
}

const CORNER = 34;

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: space.sm },
  floating: { position: 'absolute', top: 9, marginBottom: 0 },
  grip: { position: 'absolute', top: 0, left: 0, right: 0, height: 56 },
});
