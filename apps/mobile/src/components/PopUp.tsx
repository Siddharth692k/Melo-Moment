import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { lastTouch } from '@/lib/last-touch';
import { useLook } from '@/lib/look';
import { GLASS_DIM } from './Glass';

// A pop-up in the middle of the screen. In Classic it fades in. In the Glass style its card grows
// out of the spot that was tapped (or the middle, when nothing was) and shrinks back into it.
//   <PopUp open onRequestClose><View style={backdrop}><PopDim /> … <PopCard>…</PopCard></View></PopUp>

interface Motion {
  /** 0: gone, 1: open. */
  p: SharedValue<number>;
  /** From the card's place to where it grows from. */
  dx: SharedValue<number>;
  dy: SharedValue<number>;
  /** "Remove animations" is on: it only fades. */
  still: boolean;
  onCard(e: LayoutChangeEvent): void;
}
const MotionContext = createContext<Motion | null>(null);

/** What a window shows, kept until it has finished closing. */
export function useKept(open: boolean, children: ReactNode) {
  const [shown, setShown] = useState(open);
  const [kept, setKept] = useState<ReactNode>(open ? children : null);
  if (open && !shown) setShown(true);
  if (open && kept !== children) setKept(children);
  return { shown: shown || open, content: open ? children : kept, gone: () => setShown(false) };
}

interface Props {
  open: boolean;
  /** Changes when a different pop-up takes the place of this one, which then grows anew. */
  id?: unknown;
  onRequestClose(): void;
  statusBarTranslucent?: boolean;
  children: ReactNode;
}

export function PopUp(props: Props) {
  const glass = useLook() === 'glass';
  if (glass) return <GlassPopUp {...props} />;
  return (
    <Modal visible={props.open} transparent animationType="fade" statusBarTranslucent={props.statusBarTranslucent} onRequestClose={props.onRequestClose}>
      {props.open && props.children}
    </Modal>
  );
}

function GlassPopUp({ open, id, onRequestClose, statusBarTranslucent, children }: Props) {
  const { shown, content, gone } = useKept(open, children);
  const still = useReducedMotion();
  const p = useSharedValue(0);
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const middle = useRef<{ x: number; y: number } | null>(null);
  const waiting = useRef(false);

  /** Once the card has its place: before that there is nothing to see yet. */
  const grow = () => {
    if (!waiting.current || !middle.current) return;
    waiting.current = false;
    p.set(0);
    p.set(still ? withTiming(1, { duration: 160, reduceMotion: ReduceMotion.Never }) : withSpring(1, { damping: 24, stiffness: 300, mass: 0.9 }));
  };
  const aim = () => {
    const from = touch.current;
    const to = middle.current;
    dx.set(from && to ? from.x - to.x : 0);
    dy.set(from && to ? from.y - to.y : 0);
  };
  const onCard = (e: LayoutChangeEvent) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    middle.current = { x: x + width / 2, y: y + height / 2 };
    // Later changes (the keyboard, a longer text) don't throw it off while it's still growing.
    if (waiting.current) aim();
    grow();
  };

  const closed = () => {
    middle.current = null;
    gone();
  };

  useEffect(() => {
    if (open) {
      touch.current = lastTouch();
      waiting.current = true;
      aim();
      grow();
      return;
    }
    waiting.current = false;
    p.set(
      withTiming(0, { duration: still ? 120 : 150, reduceMotion: ReduceMotion.Never }, (done) => {
        if (done) scheduleOnRN(closed);
      }),
    );
    // Only opening and closing move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);
  return (
    <Modal visible={shown} transparent animationType="none" statusBarTranslucent={statusBarTranslucent} onRequestClose={open ? onRequestClose : undefined}>
      <MotionContext value={{ p, dx, dy, still, onCard }}>
        {/* A second tap while it shrinks doesn't count. */}
        <View style={{ flex: 1 }} pointerEvents={open ? 'auto' : 'none'}>
          {content}
        </View>
      </MotionContext>
    </Modal>
  );
}

/** Darkens the page behind the card. Only in the Glass style: Classic's backdrop has its own colour. */
export function PopDim() {
  const motion = use(MotionContext);
  return motion && <Dim p={motion.p} />;
}

export function Dim({ p }: { p: SharedValue<number> }) {
  const fade = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, p.get())) }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: GLASS_DIM }, fade]} />;
}

/** The card itself. Put it straight inside the full-screen backdrop: its place is measured there. */
export function PopCard(props: ViewProps & { style: StyleProp<ViewStyle> }) {
  const motion = use(MotionContext);
  return motion ? <GrowingCard {...props} motion={motion} /> : <View {...props} />;
}

function GrowingCard({ motion: { p, dx, dy, still, onCard }, style, ...rest }: ViewProps & { motion: Motion }) {
  const grow = useAnimatedStyle(() => {
    const v = p.get();
    if (still) return { opacity: v };
    return {
      opacity: Math.min(1, v * 3),
      transform: [{ translateX: dx.get() * (1 - v) }, { translateY: dy.get() * (1 - v) }, { scale: 0.2 + v * 0.8 }],
    };
  });
  return <Animated.View {...rest} onLayout={onCard} style={[style, grow]} />;
}
