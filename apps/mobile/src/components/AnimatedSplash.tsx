import { fonts, motion, palette, sunsetGradient, sunsetSolid } from '@melo/design';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { ColorScheme } from '@melo/design';
import { SunMark } from './SunMark';

const easeOut = Easing.bezier(...motion.easeOut);

/**
 * The first frame matches the native splash exactly (solid colour + sun), then:
 * the Sunset gradient blooms in (light mode), the sun turns like a record and settles
 * with its stripes level, the name fades in, and the overlay fades away.
 */
export function AnimatedSplash({ scheme, onDone }: { scheme: ColorScheme; onDone(): void }) {
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const dark = scheme === 'dark';
  // Same size as the native splash: a 200pt image whose mark fills 960/1024 of it.
  const markSize = 200 * (960 / 1024);

  const bloom = useSharedValue(reduceMotion ? 1 : 0);
  const turn = useSharedValue(reduceMotion ? 1 : 0);
  const word = useSharedValue(reduceMotion ? 1 : 0);
  const exit = useSharedValue(1);

  useEffect(() => {
    const finish = () => {
      exit.set(
        withDelay(
          reduceMotion ? 400 : 350,
          withTiming(0, { duration: 280 }, (done) => {
            if (done) scheduleOnRN(onDone);
          }),
        ),
      );
    };
    if (reduceMotion) {
      finish();
      return;
    }
    bloom.set(withDelay(100, withTiming(1, { duration: motion.splashBloom })));
    turn.set(withDelay(150, withTiming(1, { duration: motion.splashTurn, easing: easeOut })));
    word.set(
      withDelay(
        950,
        withTiming(1, { duration: 500, easing: easeOut }, (done) => {
          if (done) scheduleOnRN(finish);
        }),
      ),
    );
    // Shared values are stable; run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: exit.get() }));
  const bloomStyle = useAnimatedStyle(() => ({ opacity: bloom.get() }));
  const markStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-200 * (1 - turn.get())}deg` }, { scale: 0.82 + 0.18 * turn.get() }],
  }));
  const wordStyle = useAnimatedStyle(() => ({
    opacity: word.get(),
    transform: [{ translateY: 10 * (1 - word.get()) }],
  }));

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: dark ? palette.dusk : sunsetSolid }, overlayStyle]}
      pointerEvents="none"
      accessibilityLabel="Melo Moment"
    >
      {!dark && (
        <Animated.View style={[StyleSheet.absoluteFill, bloomStyle]}>
          <LinearGradient colors={[...sunsetGradient]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      )}
      <Animated.View style={markStyle}>
        <SunMark size={markSize} color={dark ? undefined : '#FFFFFF'} />
      </Animated.View>
      <Animated.View style={wordStyle}>
        <Text style={[styles.word, { fontSize: Math.min(34, width * 0.085) }]}>Melo Moment</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  word: { fontFamily: fonts.semiBold, color: '#FFFFFF', letterSpacing: -0.6, marginTop: -6 },
});
