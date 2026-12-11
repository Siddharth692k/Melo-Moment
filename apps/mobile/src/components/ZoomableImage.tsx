import { Image } from 'expo-image';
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
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;

interface Props {
  uri: string;
  accessibilityLabel: string;
  /** Single tap (after ruling out a double tap): show or hide the controls. */
  onTap?(): void;
}

/**
 * A full-screen photo you can pinch to zoom, drag when zoomed, and double-tap to zoom
 * in at that spot (or back out). Gestures run on the UI thread.
 */
export function ZoomableImage({ uri, accessibilityLabel, onTap }: Props) {
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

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
    onUpdate: (e) => {
      const s = scale.get();
      if (s <= 1) return; // nothing to move when not zoomed
      tx.set(clamp(savedTx.get() + e.translationX, bound(s, width)));
      ty.set(clamp(savedTy.get() + e.translationY, bound(s, height)));
    },
    onDeactivate: () => {
      savedTx.set(tx.get());
      savedTy.set(ty.get());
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
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint="Pinch or double-tap to zoom"
        />
      </Animated.View>
    </GestureDetector>
  );
}
