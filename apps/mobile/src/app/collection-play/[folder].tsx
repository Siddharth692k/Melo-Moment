import { space } from '@melo/design';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { ClipView } from '@/components/ClipView';
import { Icon } from '@/components/Icon';
import { BehindGlass, Glass, GlassButton, useGlass } from '@/components/Glass';
import { IconButton, Text } from '@/components/ui';
import { holdFocus, releaseFocus } from '@/lib/audio-focus';
import { getCollectionSong } from '@/lib/collection-song';
import { formatMemoryDate } from '@/lib/format';
import { firstPhotoKey, useFirstPhotos } from '@/lib/first-photo';
import { extractClip, extractPhoto, photoIds, versionedSource, type VideoFile } from '@/lib/library';
import { useLibrary } from '@/lib/library-store';
import { listFor } from '@/lib/memory-lists';
import { loadSettings } from '@/lib/settings';
import { memoryName } from '@/lib/sorting';

/** How long after a move lands before the page or photo beyond is made. */
const SETTLE_MS = 250;
/** A flick this fast (points per second) is enough to move on, like Reels. */
const FLICK = 600;

/**
 * Play collection: the collection's memories with its own song playing throughout (their own
 * sounds stay silent). Swipe left and right through a memory's photos, up and down between
 * memories; both follow the finger. Left alone, photos move on sideways and the next memory
 * comes up from below. A short video plays to its end first. Tap to pause.
 */
export default function PlayCollection() {
  const { folder, start } = useLocalSearchParams<{ folder: string; start?: string }>();
  const library = useLibrary();
  const insets = useSafeAreaInsets();
  const glass = useGlass();
  const { width: W, height: H } = useWindowDimensions();
  const [song] = useState(() => getCollectionSong(folder));
  const memories = library ? listFor(library, `c:${folder}`) : [];
  const count = memories.length;
  const empty = count === 0;
  const lockId = library?.collections.find((c) => c.folder === folder)?.lockId;
  const closed = !!lockId && !library?.openLocks.includes(lockId);
  // Memories advance on a running step (it wraps round the collection); photos by index.
  const [startIndex] = useState(() => Math.max(0, memories.findIndex((m) => m.id === start)));
  const [step, setStep] = useState(0);
  const [pi, setPi] = useState(0);
  const wrap = (n: number) => (count ? ((n % count) + count) % count : 0);
  const at = (s: number) => (count ? memories[wrap(startIndex + s)] : undefined);
  const mi = wrap(startIndex + step);
  /** How long each photo shows when playing on its own (Settings › Slideshow). */
  const [slideMs] = useState(() => loadSettings().slideSeconds * 1000);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string[]>>({});
  /** Short videos of the memory in view, by photo. Not kept for later: old copies are cleaned up. */
  const [clips, setClips] = useState<{ id: string; files: Record<number, VideoFile> } | null>(null);

  const memory = at(step);
  const firstPhoto = useFirstPhotos([at(step - 1), memory, at(step + 1)]);
  const shots = memory ? (photos[memory.id] ?? [firstPhoto(memory)]) : [];
  const photoAt = Math.min(pi, Math.max(0, shots.length - 1));

  // Each memory's photos, copied out of its file when it comes up (the first at once).
  const memoryId = memory?.id;
  useEffect(() => {
    if (!memoryId || photos[memoryId]) return;
    const m = memories.find((x) => x.id === memoryId);
    if (!m) return;
    let live = true;
    Promise.all(photoIds(m).map((id) => extractPhoto(m, id))).then(
      (uris) => live && setPhotos((p) => ({ ...p, [m.id]: uris })),
      (e) => {
        console.warn('Could not open the photos', e);
        // The cover alone, so the slideshow still moves on.
        if (live) setPhotos((p) => ({ ...p, [m.id]: [firstPhoto(m)] }));
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryId]);

  // Its short videos, one at a time (they are big). A photo whose video can't be read stays a photo.
  useEffect(() => {
    if (!memoryId) return;
    const m = memories.find((x) => x.id === memoryId);
    if (!m?.manifest.clips?.length) return;
    let live = true;
    void (async () => {
      const found: Record<number, VideoFile> = {};
      for (const { slide } of m.manifest.clips ?? []) {
        const file = live ? await extractClip(m, slide) : null;
        if (file) found[slide] = file;
      }
      if (live) setClips({ id: m.id, files: found });
    })();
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
    // Nothing to show (a locked collection closed again): no song over an empty screen.
    if (paused || empty) {
      player.pause();
      releaseFocus(pause);
    } else {
      holdFocus(pause);
      player.play();
    }
    return () => releaseFocus(pause);
  }, [song, status.isLoaded, paused, empty, player]);
  useEffect(() => {
    if (status.didJustFinish && !paused && !empty) {
      player.seekTo(0);
      player.play();
    }
  }, [status.didJustFinish, paused, empty, player]);

  // Swiping: sideways for photos, up and down for memories. Each photo has a fixed place on
  // its strip (photo k at k widths, memory page n at n heights); only the strips move. A
  // finished move shifts the strip's resting place (base) in the same frame on the UI thread,
  // so nothing has to be put back afterwards (that gap showed a black frame).
  const baseX = useSharedValue(0);
  const baseY = useSharedValue(0);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const axis = useSharedValue(0); // 0 not decided, 1 sideways, 2 up and down
  const canPrevPhoto = photoAt > 0;
  const canNextPhoto = photoAt < shots.length - 1;
  const canMemory = count > 1;

  // Where the last move came from: that page or photo is already on screen, so it stays.
  const [from, setFrom] = useState<{ step?: number; photo?: number }>({});
  const landPhoto = (next: number, prev: number) => {
    setFrom({ photo: prev });
    setPi(next);
  };
  const landMemory = (next: number, prev: number) => {
    setFrom({ step: prev });
    setStep(next);
    setPi(0);
  };
  /** A sideways move finished: the strip rests one photo further, in this same frame. */
  const finishPhoto = (dir: 1 | -1) => {
    'worklet';
    const prev = Math.round(-baseX.get() / W);
    baseX.set(-(prev + dir) * W);
    dragX.set(0);
    scheduleOnRN(landPhoto, prev + dir, prev);
  };
  /** An up or down move finished: the next page rests in place, and its photos start at the first. */
  const finishMemory = (dir: 1 | -1) => {
    'worklet';
    const prev = Math.round(-baseY.get() / H);
    baseY.set(-(prev + dir) * H);
    dragY.set(0);
    baseX.set(0);
    dragX.set(0);
    scheduleOnRN(landMemory, prev + dir, prev);
  };
  // Right after a move lands nothing new is built: the page or photo beyond comes a moment later.
  const position = `${step}:${photoAt}`;
  const [settled, setSettled] = useState(position);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(position), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [position]);
  const calm = settled === position;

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
          dragX.set(withSpring(-dir * W, { velocity: e.velocityX, damping: 32, stiffness: 320, overshootClamping: true }, (done) => done && finishPhoto(dir)));
        } else dragX.set(withSpring(0, { velocity: e.velocityX, damping: 24, stiffness: 300 }));
      } else if (axis.get() === 2) {
        const dir = e.translationY < 0 ? 1 : -1;
        const far = Math.abs(e.translationY) > H * 0.12 || (Math.abs(e.velocityY) > FLICK && Math.sign(e.velocityY) === Math.sign(e.translationY));
        if (canMemory && far) {
          dragY.set(withSpring(-dir * H, { velocity: e.velocityY, damping: 32, stiffness: 320, overshootClamping: true }, (done) => done && finishMemory(dir)));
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
  // Waits for the memory's photos: until they're out of the file it seems to have only one.
  // A photo with a video waits for that too, then stays until the video has played.
  const hasClips = !!memory?.manifest.clips?.length;
  const files = clips && clips.id === memoryId ? clips.files : undefined;
  const opened = !!memoryId && !!photos[memoryId] && (!hasClips || !!files);
  const clip = files?.[photoAt];
  const showMs = clip ? Math.max(slideMs, clip.durationMs + SETTLE_MS) : slideMs;
  // How much of it was seen before a pause, so a video doesn't start its time again.
  const seen = useRef({ position: '', ms: 0 });
  useEffect(() => {
    if (paused || holding || !opened) return;
    if (seen.current.position !== position) seen.current = { position, ms: 0 };
    const since = Date.now();
    const timer = setTimeout(() => {
      if (photoAt < shots.length - 1) {
        dragX.set(withTiming(-W, { duration: 450 }, (done) => done && finishPhoto(1)));
      } else if (count > 1 || shots.length > 1) {
        // A collection of one memory starts again from its first photo.
        dragY.set(withTiming(-H, { duration: 500 }, (done) => done && finishMemory(1)));
      }
    }, Math.max(1000, showMs - seen.current.ms));
    return () => {
      clearTimeout(timer);
      if (seen.current.position === position) seen.current.ms += Date.now() - since;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, holding, opened, step, photoAt, shots.length, count, W, H, showMs]);

  const vStyle = useAnimatedStyle(() => ({ transform: [{ translateY: baseY.get() + dragY.get() }] }));
  const hStyle = useAnimatedStyle(() => ({ transform: [{ translateX: baseX.get() + dragX.get() }] }));

  if (!song || !memory) {
    return (
      <View style={[styles.fill, styles.center, { padding: space.xxl, gap: space.md }]}>
        <StatusBar style="light" />
        <Text style={{ color: '#fff', textAlign: 'center' }}>
          {!song
            ? 'Choose a song for this collection first.'
            : closed
              ? 'This collection locked again when you left the app. Close this and unlock it to play.'
              : 'This collection has no memories to play.'}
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
          {/* Pages and photos are kept by what they show (memory id, photo number), so after a
              move the one coming in becomes the current one: nothing is rebuilt or reloaded. */}
          <BehindGlass glass={glass} color="#000">
          <Animated.View style={[StyleSheet.absoluteFill, vStyle]}>
            {[step - 1, step, step + 1].map((s) => {
              const m = s === step ? memory : count > 1 || shots.length > 1 ? at(s) : undefined;
              if (!m || (s !== step && !calm && s !== from.step)) return null;
              const current = s === step;
              const pics = current ? shots : [firstPhoto(m)];
              const centre = current ? photoAt : 0;
              return (
                <View key={`${m.id}@${s}`} style={[StyleSheet.absoluteFill, { transform: [{ translateY: s * H }] }]}>
                  <Animated.View style={[StyleSheet.absoluteFill, current ? hStyle : null]}>
                    {[centre - 1, centre, centre + 1].map((k) =>
                      k >= 0 && k < pics.length && (k === centre || (current && (calm || k === from.photo))) ? (
                        <Shot
                          key={`${m.id}-${k}`}
                          uri={pics[k]!}
                          cache={k === 0 ? firstPhotoKey(m, pics[k]) : undefined}
                          x={k * W}
                          label={current && k === centre ? name || 'Photo' : undefined}
                        >
                          {/* Only the one in view moves, once the swipe has settled. */}
                          {clip && current && k === centre && calm ? <ClipView key={clip.uri} uri={clip.uri} with={paused ? null : 'alone'} /> : null}
                        </Shot>
                      ) : null,
                    )}
                  </Animated.View>
                </View>
              );
            })}
          </Animated.View>
          </BehindGlass>
        </View>
      </GestureDetector>

      <View style={[styles.top, { paddingTop: insets.top + space.sm }]} pointerEvents="box-none">
        {glass ? (
          <>
            <GlassButton glass={glass} kind="media" icon="close" label="Close" onPress={() => router.back()} color="#fff" />
            <Glass backdrop={glass} kind="media" style={styles.glassCounter}>
              <Text variant="caption" style={styles.white}>
                {mi + 1} / {count}
              </Text>
            </Glass>
          </>
        ) : (
          <>
            <IconButton icon="close" label="Close" onPress={() => router.back()} color="#fff" background="#0006" />
            <Text variant="caption" style={styles.counter}>
              {mi + 1} / {count}
            </Text>
          </>
        )}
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
          {glass ? (
            <Glass backdrop={glass} kind="media" style={[styles.pausedBadge, { backgroundColor: undefined }]}>
              <Icon name="play" size={34} color="#fff" />
            </Glass>
          ) : (
            <View style={styles.pausedBadge}>
              <Icon name="play" size={34} color="#fff" />
            </View>
          )}
        </View>
      )}

      <View pointerEvents="none" style={[styles.bottom, glass ? [styles.glassBottom, { bottom: Math.max(insets.bottom, space.sm) }] : { paddingBottom: insets.bottom + space.lg }]}>
        {glass && <Glass backdrop={glass} kind="darkPanel" corner={28} style={StyleSheet.absoluteFill} />}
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

function Shot({ uri, cache, x = 0, y = 0, label, children }: { uri: string; cache?: string; x?: number; y?: number; label?: string; children?: ReactNode }) {
  return (
    <View style={[StyleSheet.absoluteFill, { transform: [{ translateX: x }, { translateY: y }] }]}>
      <Image
        source={!uri ? null : cache ? versionedSource(uri, cache) : { uri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        accessible={!!label}
        accessibilityLabel={label}
      />
      {children}
    </View>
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
  glassCounter: { height: 36, justifyContent: 'center', paddingHorizontal: space.lg },
  glassBottom: { left: space.sm, right: space.sm, paddingTop: space.lg, paddingBottom: space.lg, backgroundColor: 'transparent' },
  white: { color: '#fff' },
  muted: { color: '#ffffffb3' },
});
