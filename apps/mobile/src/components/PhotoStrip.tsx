import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ClipView } from './ClipView';
import { Pressable } from './Pressable';

/** A flick this fast (points per second) is enough to move on. */
const FLICK = 600;

/**
 * The chosen photos side by side, swiped like a memory's photos in the player: the strip
 * follows the finger, the next photo slides in with it, and it settles at the finger's speed.
 * Photo k sits at k widths; `base` is where the strip rests and `drag` the finger.
 */
export function PhotoStrip({
  uris,
  videos,
  still = false,
  index,
  onIndex,
  onPress,
  radius,
}: {
  uris: string[];
  /** Each photo's short video, if it has one: the one in view plays. */
  videos?: (string | undefined)[];
  /** No video plays now (one is being prepared, which needs the phone's video chip). */
  still?: boolean;
  index: number;
  onIndex(i: number): void;
  onPress(): void;
  radius: number;
}) {
  const [width, setWidth] = useState(0);
  const base = useSharedValue(0);
  const drag = useSharedValue(0);
  /** Where this drag began, so catching a strip that is still moving doesn't make it jump. */
  const from = useSharedValue(0);
  const count = uris.length;
  const what = (k: number) => (videos?.[k] ? 'Video' : 'Photo');

  // A tap on a small photo, moving or removing one, or a new screen width.
  useEffect(() => {
    base.set(-index * width);
  }, [index, width, base]);

  const swipe = usePanGesture({
    activeOffsetX: [-10, 10],
    failOffsetY: [-15, 15],
    onActivate: (e) => {
      from.set(drag.get() - e.translationX);
    },
    onUpdate: (e) => {
      if (width <= 0) return;
      const at = Math.round(-base.get() / width);
      const dx = Math.min(width, Math.max(-width, from.get() + e.translationX));
      // Past the first or last photo it only gives a little.
      drag.set((dx < 0 ? at < count - 1 : at > 0) ? dx : dx * 0.2);
    },
    onDeactivate: (e) => {
      if (width <= 0) return;
      const at = Math.round(-base.get() / width);
      const dx = drag.get();
      const dir = dx < 0 ? 1 : -1;
      const next = at + dir;
      const flick = Math.abs(e.velocityX) > FLICK && Math.sign(e.velocityX) === Math.sign(dx);
      if (next >= 0 && next < count && (flick || Math.abs(dx) > width * 0.15)) {
        drag.set(
          withSpring(-dir * width, { velocity: e.velocityX, damping: 32, stiffness: 320, mass: 1, overshootClamping: true }, (done) => {
            if (!done) return;
            // Same frame, so nothing has to be put back afterwards.
            base.set(-next * width);
            drag.set(0);
            scheduleOnRN(onIndex, next);
          }),
        );
      } else {
        drag.set(withSpring(0, { velocity: e.velocityX, damping: 24, stiffness: 300 }));
      }
    },
  });

  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: base.get() + drag.get() }] }));

  return (
    <GestureDetector gesture={swipe}>
      <View collapsable={false} style={[styles.window, { borderRadius: radius }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={count > 1 ? `${what(index)} ${index + 1} of ${count}. View full screen; swipe for the others` : `Chosen ${what(index).toLowerCase()}. View full screen`}
          onPress={onPress}
          style={StyleSheet.absoluteFill}
        >
          <Animated.View style={[StyleSheet.absoluteFill, strip]}>
            {width > 0 &&
              uris.map((uri, k) =>
                Math.abs(k - index) <= 1 ? (
                  <View key={`${uri}-${k}`} style={[StyleSheet.absoluteFill, { transform: [{ translateX: k * width }] }]}>
                    <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
                    {k === index && !still && videos?.[k] ? <ClipView key={videos[k]} uri={videos[k]} with="alone" /> : null}
                  </View>
                ) : null,
              )}
          </Animated.View>
        </Pressable>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  window: { flex: 1, width: '100%', overflow: 'hidden' },
});
