import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { noteShape } from '@/lib/photo-shape';
import { versionedSource } from '@/lib/library';

const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;

interface Props {
  uri: string;
  /** Changes when the picture behind the same uri changes (an edited memory keeps its file). */
  cacheKey?: string;
  accessibilityLabel: string;
  /** Shown over the photo, moving and zooming with it (its short video). */
  children?: ReactNode;
  /** Single tap (after ruling out a double tap): show or hide the controls. */
  onTap?(): void;
  /** A sideways swipe while not zoomed: +1 = next photo, -1 = previous. */
  onSwipe?(direction: 1 | -1): void;
  /** An up (+1) or down (-1) swipe while not zoomed: the next or previous memory. */
  onSwipeVertical?(direction: 1 | -1): void;
  /**
   * Follows the finger up and down (the player moves the photos with it, Reels-style).
   * When a swipe is far enough it slides the rest of the way, then onSwipeVertical runs.
   */
  dragY?: SharedValue<number>;
  /**
   * The strip's resting place. A finished swipe moves it one screen in the same frame (and
   * clears dragY), so the pages never have to be put back afterwards.
   */
  baseY?: SharedValue<number>;
  /** Set to 0 when a swipe lands (the player hides its controls until the next memory's arrive). */
  landed?: SharedValue<number>;
  /** Whether there's a memory before or after; without one the drag only gives a little. */
  hasPrev?: boolean;
  hasNext?: boolean;
  /**
   * The sideways photo strip, like a carousel: dragX follows the finger, baseX is where the
   * strip rests (photo k at k widths). A finished swipe moves baseX one width in the same
   * frame, then onSwipe runs. Without these, onSwipe runs after a plain swipe.
   */
  dragX?: SharedValue<number>;
  baseX?: SharedValue<number>;
  /** Whether there's a photo before or after in this memory. */
  hasPrevPhoto?: boolean;
  hasNextPhoto?: boolean;
}

/** A flick this fast (points per second) is enough to move on. */
const FLICK = 600;

/** How far (in points) a sideways swipe must go to change the photo. */
const SWIPE_DISTANCE = 60;

/**
 * A full-screen photo you can pinch to zoom, drag when zoomed, and double-tap to zoom
 * in at that spot (or back out). Gestures run on the UI thread.
 */
export function ZoomableImage({
  uri,
  cacheKey,
  accessibilityLabel,
  children,
  onTap,
  onSwipe,
  onSwipeVertical,
  dragY,
  baseY,
  landed,
  hasPrev = false,
  hasNext = false,
  dragX,
  baseX,
  hasPrevPhoto = false,
  hasNextPhoto = false,
}: Props) {
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);
  const swipeX = useSharedValue(0);
  const swipeY = useSharedValue(0);
  // Which way this drag goes, decided by the first clear movement: 0 not yet, 1 sideways, 2 up and down.
  const axis = useSharedValue(0);
  const canSwipe = onSwipe !== undefined;
  const swipe = (direction: 1 | -1) => onSwipe?.(direction);
  const canSwipeVertical = onSwipeVertical !== undefined;
  const swipeVertical = (direction: 1 | -1) => onSwipeVertical?.(direction);

  // How far the zoomed photo may move before an edge comes into view.
  const bound = (s: number, size: number) => {
    'worklet';
    return (size * (s - 1)) / 2;
  };
  const clamp = (v: number, lim: number) => {
    'worklet';
    return Math.min(lim, Math.max(-lim, v));
  };

  const pinch = usePinchGesture({
    onUpdate: (e) => {
      const s = Math.min(MAX_SCALE, Math.max(1, savedScale.get() * e.scale));
      scale.set(s);
      tx.set(clamp(tx.get(), bound(s, width)));
      ty.set(clamp(ty.get(), bound(s, height)));
    },
    onDeactivate: () => {
      savedScale.set(scale.get());
      savedTx.set(tx.get());
      savedTy.set(ty.get());
    },
  });

  const pan = usePanGesture({
    minPointers: 1,
    maxPointers: 2,
    onBegin: () => {
      axis.set(0);
    },
    onUpdate: (e) => {
      const s = scale.get();
      swipeX.set(e.translationX);
      swipeY.set(e.translationY);
      if (s <= 1 && axis.get() === 0 && (Math.abs(e.translationX) > 8 || Math.abs(e.translationY) > 8)) {
        axis.set(Math.abs(e.translationX) > Math.abs(e.translationY) ? 1 : 2);
      }
      if (s <= 1 && axis.get() === 1 && dragX && canSwipe) {
        // The photo strip follows the finger; past the first or last photo it only gives a little.
        const dx = e.translationX;
        dragX.set((dx < 0 ? hasNextPhoto : hasPrevPhoto) ? dx : dx * 0.2);
      }
      if (s <= 1 && axis.get() === 2 && dragY && canSwipeVertical) {
        // Up shows the next memory, down the previous; past the ends it only gives a little.
        const dy = e.translationY;
        const free = dy < 0 ? hasNext : hasPrev;
        dragY.set(free ? dy : dy * 0.2);
      }
      if (s <= 1) return; // nothing else to move when not zoomed
      tx.set(clamp(savedTx.get() + e.translationX, bound(s, width)));
      ty.set(clamp(savedTy.get() + e.translationY, bound(s, height)));
    },
    onDeactivate: (e) => {
      savedTx.set(tx.get());
      savedTy.set(ty.get());
      // Not zoomed: a clear sideways swipe changes the photo.
      const dx = swipeX.get();
      const dy = swipeY.get();
      swipeX.set(0);
      swipeY.set(0);
      if (dragX && canSwipe && axis.get() === 1) {
        const dir = dx < 0 ? 1 : -1;
        const allowed = dir > 0 ? hasNextPhoto : hasPrevPhoto;
        const flick = Math.abs(e.velocityX) > FLICK && Math.sign(e.velocityX) === Math.sign(dx);
        if (scale.get() <= 1 && allowed && (flick || Math.abs(dx) > width * 0.15)) {
          // Carry on at the finger's speed into place; the strip then rests one photo on.
          dragX.set(
            withSpring(-dir * width, { velocity: e.velocityX, damping: 32, stiffness: 320, mass: 1, overshootClamping: true }, (done) => {
              if (!done) return;
              if (baseX) {
                baseX.set(baseX.get() - dir * width);
                dragX.set(0);
              }
              scheduleOnRN(swipe, dir);
            }),
          );
        } else {
          dragX.set(withSpring(0, { velocity: e.velocityX, damping: 24, stiffness: 300 }));
        }
      } else if (!dragX && canSwipe && scale.get() <= 1 && Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) {
        scheduleOnRN(swipe, dx < 0 ? 1 : -1);
      } else if (dragY && canSwipeVertical && axis.get() === 2) {
        const dir = dy < 0 ? 1 : -1;
        const allowed = dir > 0 ? hasNext : hasPrev;
        // Like Reels: a quick flick is enough, or a slower drag past about an eighth of the screen.
        const flick = Math.abs(e.velocityY) > FLICK && Math.sign(e.velocityY) === Math.sign(dy);
        if (scale.get() <= 1 && allowed && (flick || Math.abs(dy) > height * 0.12) && Math.abs(dy) > Math.abs(dx)) {
          // Finish the slide, then hand over to the next memory (already on screen).
          // Carry on at the finger's speed into place, like Reels: a spring that starts from
          // the flick's velocity and doesn't overshoot (no slow start, no bounce).
          dragY.set(
            withSpring(-dir * height, { velocity: e.velocityY, damping: 32, stiffness: 320, mass: 1, overshootClamping: true }, (done) => {
              if (!done) return;
              if (baseY) {
                baseY.set(baseY.get() - dir * height);
                dragY.set(0);
              }
              // The next memory starts at its first photo.
              baseX?.set(0);
              dragX?.set(0);
              landed?.set(0);
              scheduleOnRN(swipeVertical, dir);
            }),
          );
        } else {
          dragY.set(withSpring(0, { velocity: e.velocityY, damping: 24, stiffness: 300 }));
        }
      }
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: (e) => {
      if (scale.get() > 1) {
        scale.set(withTiming(1));
        tx.set(withTiming(0));
        ty.set(withTiming(0));
        savedScale.set(1);
        savedTx.set(0);
        savedTy.set(0);
      } else {
        const s = DOUBLE_TAP_SCALE;
        // Keep the tapped point under the finger.
        const nx = clamp((width / 2 - e.x) * (s - 1), bound(s, width));
        const ny = clamp((height / 2 - e.y) * (s - 1), bound(s, height));
        scale.set(withTiming(s));
        tx.set(withTiming(nx));
        ty.set(withTiming(ny));
        savedScale.set(s);
        savedTx.set(nx);
        savedTy.set(ny);
      }
    },
  });

  const singleTap = useTapGesture({
    numberOfTaps: 1,
    runOnJS: true,
    onActivate: () => onTap?.(),
  });

  const taps = useExclusiveGestures(doubleTap, singleTap);
  const zoom = useSimultaneousGestures(pinch, pan);
  const gesture = useCompetingGestures(zoom, taps);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[StyleSheet.absoluteFill, style]}>
        <Image
          source={!uri ? null : cacheKey ? versionedSource(uri, cacheKey) : { uri }}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          transition={250}
          onLoad={uri ? noteShape(uri) : undefined}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint="Pinch or double-tap to zoom"
        />
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
