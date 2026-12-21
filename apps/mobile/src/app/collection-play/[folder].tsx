import { space } from '@melo/design';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon } from '@/components/Icon';
import { IconButton, Text } from '@/components/ui';
import { holdFocus, releaseFocus } from '@/lib/audio-focus';
import { getCollectionSong } from '@/lib/collection-song';
import { formatMemoryDate } from '@/lib/format';
import { extractPhoto, photoIds, type Memory } from '@/lib/library';
import { useLibrary } from '@/lib/library-store';
import { listFor } from '@/lib/memory-lists';
import { memoryName } from '@/lib/sorting';

/** How long each photo shows when playing on its own. */
const SLIDE_MS = 5000;
/** A flick this fast (points per second) is enough to move on, like Reels. */
const FLICK = 600;

const cacheKey = (m: Memory) => `${m.id}:${m.manifest.updatedAt ?? m.manifest.createdAt}`;

/**
 * Play collection: the collection's memories with its own song playing throughout (their own
 * sounds stay silent). Swipe left and right through a memory's photos, up and down between
 * memories; both follow the finger. Left alone, photos move on sideways and the next memory
 * comes up from below. Tap to pause.
 */
export default function PlayCollection() {
  const { folder, start } = useLocalSearchParams<{ folder: string; start?: string }>();
  const library = useLibrary();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const [song] = useState(() => getCollectionSong(folder));
  const memories = library ? listFor(library, `c:${folder}`) : [];
  const count = memories.length;
  const [mi, setMi] = useState(() => Math.max(0, memories.findIndex((m) => m.id === start)));
  const [pi, setPi] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string[]>>({});

  const memory = count ? memories[((mi % count) + count) % count] : undefined;
  const prevMemory = count > 1 ? memories[(((mi - 1) % count) + count) % count] : undefined;
  const nextMemory = count > 1 ? memories[(mi + 1) % count] : undefined;
  const shots = memory ? (photos[memory.id] ?? [memory.uri]) : [];
  const photoAt = Math.min(pi, Math.max(0, shots.length - 1));

  // Each memory's photos, copied out of its file when it comes up (cover first, at once).
  const memoryId = memory?.id;
  useEffect(() => {
    if (!memoryId || photos[memoryId]) return;
    const m = memories.find((x) => x.id === memoryId);
    if (!m) return;
    let live = true;
    Promise.all(photoIds(m).map((id) => extractPhoto(m, id))).then(
      (uris) => live && setPhotos((p) => ({ ...p, [m.id]: uris })),
      (e) => console.warn('Could not open the photos', e),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryId]);

  // The song: plays throughout, holds audio focus (other music pauses; a call pauses it).
  const player = useAudioPlayer(song?.uri ?? null);
  const status = useAudioPlayerStatus(player);
  useEffect(() => {
    if (!song || !status.isLoaded) return;
    const pause = () => setPaused(true);
    if (paused) {
      player.pause();
      releaseFocus(pause);
    } else {
      holdFocus(pause);
      player.play();
    }
    return () => releaseFocus(pause);
  }, [song, status.isLoaded, paused, player]);
  useEffect(() => {
    if (status.didJustFinish && !paused) {
      player.seekTo(0);
      player.play();
    }
  }, [status.didJustFinish, paused, player]);

  // Swiping: sideways for photos, up and down for memories.
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const axis = useSharedValue(0); // 0 not decided, 1 sideways, 2 up and down
  const canPrevPhoto = photoAt > 0;
  const canNextPhoto = photoAt < shots.length - 1;
  const canMemory = count > 1;

  const commitPhoto = (by: 1 | -1) => setPi(photoAt + by);
  const commitMemory = (by: 1 | -1) => {
    setMi((m) => (((m + by) % count) + count) % count);
    setPi(0);
  };
  // The new photo or memory is already where the old one was: put the tracks back at rest.
  useLayoutEffect(() => {
    dragX.set(0);
    dragY.set(0);
  }, [mi, pi, dragX, dragY]);

  const pan = usePanGesture({
    onBegin: () => {
      axis.set(0);
      scheduleOnRN(setHolding, true);
    },
    onUpdate: (e) => {
      if (axis.get() === 0 && (Math.abs(e.translationX) > 8 || Math.abs(e.translationY) > 8)) {
        axis.set(Math.abs(e.translationX) > Math.abs(e.translationY) ? 1 : 2);
      }
      if (axis.get() === 1) {
        const free = e.translationX < 0 ? canNextPhoto : canPrevPhoto;
        dragX.set(free ? e.translationX : e.translationX * 0.2);
      } else if (axis.get() === 2) {
        dragY.set(canMemory ? e.translationY : e.translationY * 0.2);
      }
    },
    onDeactivate: (e) => {
      if (axis.get() === 1) {
        const dir = e.translationX < 0 ? 1 : -1;
        const allowed = dir > 0 ? canNextPhoto : canPrevPhoto;
        const far = Math.abs(e.translationX) > W * 0.15 || (Math.abs(e.velocityX) > FLICK && Math.sign(e.velocityX) === Math.sign(e.translationX));
        if (allowed && far) {
          dragX.set(withSpring(-dir * W, { velocity: e.velocityX, damping: 32, stiffness: 320, overshootClamping: true }, (done) => done && scheduleOnRN(commitPhoto, dir)));
        } else dragX.set(withSpring(0, { velocity: e.velocityX, damping: 24, stiffness: 300 }));
      } else if (axis.get() === 2) {
        const dir = e.translationY < 0 ? 1 : -1;
        const far = Math.abs(e.translationY) > H * 0.12 || (Math.abs(e.velocityY) > FLICK && Math.sign(e.velocityY) === Math.sign(e.translationY));
        if (canMemory && far) {
          dragY.set(withSpring(-dir * H, { velocity: e.velocityY, damping: 32, stiffness: 320, overshootClamping: true }, (done) => done && scheduleOnRN(commitMemory, dir)));
        } else dragY.set(withSpring(0, { velocity: e.velocityY, damping: 24, stiffness: 300 }));
      }
    },
    onFinalize: () => {
      scheduleOnRN(setHolding, false);
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: () => setPaused((p) => !p) });
  const gesture = useCompetingGestures(pan, tap);

  // Left alone: the next photo slides in sideways; after the last, the next memory comes up.
  useEffect(() => {
    if (paused || holding || !memory) return;
    const timer = setTimeout(() => {
      if (photoAt < shots.length - 1) {
        dragX.set(withTiming(-W, { duration: 450 }, (done) => done && scheduleOnRN(commitPhoto, 1)));
      } else if (count > 1) {
        dragY.set(withTiming(-H, { duration: 500 }, (done) => done && scheduleOnRN(commitMemory, 1)));
      }
    }, SLIDE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, holding, mi, photoAt, shots.length, count, W, H]);

  const vStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.get() }] }));
  const hStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dragX.get() }] }));

  if (!song || !memory) {
    return (
      <View style={[styles.fill, styles.center, { padding: space.xxl, gap: space.md }]}>
        <StatusBar style="light" />
        <Text style={{ color: '#fff', textAlign: 'center' }}>
          {!song ? 'Choose a song for this collection first.' : 'This collection has no memories to play.'}
        </Text>
        <IconButton icon="close" label="Close" onPress={() => router.back()} color="#fff" background="#ffffff26" />
      </View>
    );
  }

  const name = memoryName(memory);

  return (
    <View style={styles.fill}>
      <StatusBar style="light" hidden />
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} accessibilityLabel={paused ? 'Paused. Tap to play' : 'Playing. Tap to pause'}>
          <Animated.View style={[StyleSheet.absoluteFill, vStyle]}>
            {prevMemory && <Shot uri={prevMemory.uri} cache={cacheKey(prevMemory)} y={-H} />}
            <Animated.View style={[StyleSheet.absoluteFill, hStyle]}>
              {canPrevPhoto && <Shot uri={shots[photoAt - 1]!} x={-W} />}
              <Shot uri={shots[photoAt]!} cache={photoAt === 0 ? cacheKey(memory) : undefined} label={name || 'Photo'} />
              {canNextPhoto && <Shot uri={shots[photoAt + 1]!} x={W} />}
            </Animated.View>
            {nextMemory && <Shot uri={nextMemory.uri} cache={cacheKey(nextMemory)} y={H} />}
          </Animated.View>
        </View>
      </GestureDetector>

      <View style={[styles.top, { paddingTop: insets.top + space.sm }]} pointerEvents="box-none">
        <IconButton icon="close" label="Close" onPress={() => router.back()} color="#fff" background="#0006" />
        <Text variant="caption" style={styles.counter}>
          {mi + 1} / {count}
        </Text>
      </View>
      {shots.length > 1 && (
        <View pointerEvents="none" style={[styles.dots, { top: insets.top + space.sm + 56 }]}>
          {shots.map((u, i) => (
            <View key={`${u}-${i}`} style={[styles.dot, { backgroundColor: i === photoAt ? '#fff' : '#ffffff59', width: i === photoAt ? 16 : 6 }]} />
          ))}
        </View>
      )}

      {paused && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={styles.pausedBadge}>
            <Icon name="play" size={34} color="#fff" />
          </View>
        </View>
      )}

      <View pointerEvents="none" style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]}>
        {name ? (
          <Text variant="title" style={styles.white} numberOfLines={2}>
            {name}
          </Text>
        ) : null}
        <Text variant="caption" style={styles.muted}>
          {formatMemoryDate(memory)}
          {memory.manifest.location ? ` · ${memory.manifest.location.name}` : ''}
        </Text>
        <Text variant="caption" style={styles.muted} numberOfLines={1}>
          ♪ {song.title}
          {song.artist ? ` · ${song.artist}` : ''}
        </Text>
      </View>
    </View>
  );
}

function Shot({ uri, cache, x = 0, y = 0, label }: { uri: string; cache?: string; x?: number; y?: number; label?: string }) {
  return (
    <Image
      source={cache ? { uri, cacheKey: cache } : { uri }}
      style={[StyleSheet.absoluteFill, { transform: [{ translateX: x }, { translateY: y }] }]}
      contentFit="contain"
      accessible={!!label}
      accessibilityLabel={label}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.md },
  counter: { color: '#fff', backgroundColor: '#0006', paddingHorizontal: space.md, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { height: 6, borderRadius: 3 },
  pausedBadge: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: space.xl, gap: 2, backgroundColor: '#0000008C' },
  white: { color: '#fff' },
  muted: { color: '#ffffffb3' },
});
