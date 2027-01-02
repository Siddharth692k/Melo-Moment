import { motion, radius, space } from '@melo/design';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import { Pressable } from '@/components/Pressable';
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from '@/components/Dialog';
import { toastDone, toastFailed, useToastLift } from '@/components/Toast';
import { CollectionPicker } from '@/components/CollectionPicker';
import { Caption } from '@/components/Caption';
import { Icon } from '@/components/Icon';
import { noFlightBack, useArriving, useFlightBack } from '@/components/PhotoFlight';
import { LockSetupSheet, UnlockSheet } from '@/components/LockSheets';
import { Slider } from '@/components/Slider';
import { SunMark } from '@/components/SunMark';
import { ClipView } from '@/components/ClipView';
import { ZoomableImage } from '@/components/ZoomableImage';
import { BehindGlass, Glass, GlassBackdrop, GlassButton, GlassGroup, useGlass } from '@/components/Glass';
import { PAGE_BACKDROPS } from '@/components/GlassSheet';
import { GlassMenu, anchorOf, type MenuAnchor, type MenuItem } from '@/components/GlassMenu';
import { IconButton, PrimaryButton, Text } from '@/components/ui';
import { formatDuration, formatMemoryDate } from '@/lib/format';
import { openScreen } from '@/lib/open-screen';
import { noteDeleted } from '@/lib/deleted';
import { creditLine } from '@/lib/free-music';
import { deleteMemory, extractClip, extractPhoto, extractTrack, moveMemory, photoIds, saveOpenedMemory, versionedSource, type Memory } from '@/lib/library';
import { findMemory, forgetOpened, memoryIn, refreshLibrary, stillLocked, toggleFavorite, useLibrary } from '@/lib/library-store';
import { deleteLockedItem, isUnlocked, lockForCollection, lockMemory, moveLockedItem, removeLock } from '@/lib/vault';
import { useMixPlayer, type MixPlayer, type MixTrack } from '@/lib/mix-player';
import { shareWithChoice } from '@/components/ShareMemory';
import { centredInset } from '@/theme/layout';
import { useHand } from '@/lib/hand';
import { firstPhotoKey, useFirstPhotos } from '@/lib/first-photo';
import { listFor } from '@/lib/memory-lists';
import { playerColors as c } from '@/theme/theme';

/** How long after a swipe lands before the next page and the controls are made. */
const SETTLE_MS = 250;

/** The player's mute button, kept while the app runs. */
let sessionMuted = false;

/** Changes when a memory's file is rewritten (edited), so its audio and photos are copied out again. */
function contentKeyOf(memory: Memory): string {
  return `${memory.id}:${memory.manifest.updatedAt ?? ''}:${memory.trailerStart}:${memory.manifest.tracks.map((t) => `${t.offset}/${t.length}`).join(',')}:${memory.manifest.photos.map((p) => `${p.offset}/${p.length}`).join(',')}`;
}

/**
 * The player screen. The photos live here, in a strip of three pages (previous, current,
 * next memory), each kept by its memory's id: swiping up or down moves the strip, and the
 * next memory's page simply becomes the current one, so its photo is never rebuilt or
 * reloaded. The controls and sound (Player) are made fresh for each memory, on top.
 */
export default function PlayerScreen() {
  const { id, list, from } = useLocalSearchParams<{ id: string; list?: string; from?: string }>();
  // Read from the subscribed list (not a module lookup) so the React Compiler sees it change.
  const library = useLibrary();
  const memory = memoryIn(library, id);
  // Worked out once per memory (not on every redraw while the song plays).
  const { prevMemory, nextMemory, place } = useMemo(() => {
    if (!library || !memory) return { prevMemory: undefined, nextMemory: undefined, place: 0 };
    const all = listFor(library, list);
    const i = all.findIndex((m) => m.id === memory.id);
    return { prevMemory: i > 0 ? all[i - 1] : undefined, nextMemory: i >= 0 ? all[i + 1] : undefined, place: Math.max(0, i) };
  }, [library, list, memory]);
  const screenH = useWindowDimensions().height;
  // Each memory's page has a fixed place (its place in the list times the screen height) and
  // only the strip moves: base is its resting place, drag the finger. A finished swipe moves
  // base in the same frame, so nothing is put back afterwards (no black frame in between).
  const base = useSharedValue(-place * screenH);
  const drag = useSharedValue(0);
  const landed = useSharedValue(1);
  useEffect(() => {
    base.set(-place * screenH);
  }, [place, screenH, base]);
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: base.get() + drag.get() }] }));
  const panelFade = useAnimatedStyle(() => ({ opacity: landed.get() * (1 - Math.min(1, Math.abs(drag.get()) / 160)) }));
  // Tap the photo to hide the controls for a full-screen view (kept from memory to memory).
  const [chrome, setChrome] = useState(true);

  // Slides: the memory's photos, copied out of the file when needed.
  const memoryId = memory?.id;
  const contentKey = memory ? contentKeyOf(memory) : '';
  const [slides, setSlides] = useState<{ key: string; uris: string[] } | null>(null);
  useEffect(() => {
    const m = memoryId ? findMemory(memoryId) : undefined;
    if (!m) return;
    let cancelled = false;
    Promise.all(photoIds(m).map((pid) => extractPhoto(m, pid))).then(
      (uris) => !cancelled && setSlides({ key: contentKey, uris }),
      (e) => console.warn('Could not open the extra photos', e),
    );
    return () => {
      cancelled = true;
    };
  }, [memoryId, contentKey]);
  // Short videos of these photos, by slide. They come after the photos: until then, and if one
  // can't be read, the slide is its photo.
  const [clips, setClips] = useState<{ key: string; uris: Record<number, string> } | null>(null);
  useEffect(() => {
    const m = memoryId ? findMemory(memoryId) : undefined;
    if (!m?.manifest.clips?.length) return;
    let cancelled = false;
    void Promise.all(m.manifest.clips.map(async (v) => [v.slide, (await extractClip(m, v.slide))?.uri] as const)).then((found) => {
      if (!cancelled) setClips({ key: contentKey, uris: Object.fromEntries(found.filter((f): f is [number, string] => !!f[1])) });
    });
    return () => {
      cancelled = true;
    };
  }, [memoryId, contentKey]);
  /** The sound of the memory in view, which its videos follow. */
  const [sound, setSound] = useState<MixPlayer | null>(null);
  // Which photo shows. Like a carousel: you change it by swiping; the music just keeps going.
  const [slidePick, setSlidePick] = useState<{ id: string; index: number; from?: number }>({ id, index: 0 });
  const firstPhoto = useFirstPhotos([prevMemory, memory, nextMemory]);
  const slideUris = memory ? (slides?.key === contentKey ? slides.uris : [firstPhoto(memory)]) : [];
  const slideCount = slideUris.length;
  const slide = Math.min(slideCount - 1, Math.max(0, slidePick.id === id ? slidePick.index : 0));
  /** Swiping changes only the photo (stops at the first and last, like Instagram); the audio is untouched. */
  function goToSlide(k: number) {
    setSlidePick({ id, index: Math.min(slideCount - 1, Math.max(0, k)), from: slide });
  }

  // The sideways photo strip: base is where it rests (photo k at k widths), photoDrag the finger.
  const screenW = useWindowDimensions().width;
  const photoBase = useSharedValue(0);
  const photoDrag = useSharedValue(0);
  useEffect(() => {
    photoBase.set(-slide * screenW);
  }, [slide, id, screenW, photoBase]);
  const photoStrip = useAnimatedStyle(() => ({ transform: [{ translateX: photoBase.get() + photoDrag.get() }] }));
  // Right after a photo lands, the photo beyond comes a moment later (nothing built while it lands).
  const photoAt = `${id}:${slide}`;
  const [photoSettled, setPhotoSettled] = useState(photoAt);
  useEffect(() => {
    const timer = setTimeout(() => setPhotoSettled(photoAt), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [photoAt]);
  const photoCalm = photoSettled === photoAt;

  // Right after a swipe lands, only the page you swiped from and the one you see are on screen;
  // the page beyond and this memory's controls and sound come a moment later, once the swipe
  // has settled, so nothing new is built while it lands.
  const [settled, setSettled] = useState(id);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(id), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [id]);
  const calm = settled === id;


  /** Up: the next memory in the list; down: the previous one. */
  function goToMemory(by: 1 | -1) {
    const next = by > 0 ? nextMemory : prevMemory;
    if (!next) return;
    // Every memory opens at its first photo, also one you were on before: that is what slides in.
    setSlidePick({ id: next.id, index: 0 });
    router.setParams({ id: next.id, from: id });
  }

  const glass = useGlass();
  // Glass: the photo flies here from its tile, and back when this closes.
  const arriving = useArriving(id);
  const shownUri = slideUris[slide];
  const shownKey = memory && slide === 0 ? firstPhotoKey(memory, shownUri) : undefined;
  useFlightBack(memory && shownUri ? { memory, list, photo: shownKey ? versionedSource(shownUri, shownKey) : { uri: shownUri } } : null);
  const pages = [prevMemory, memory, nextMemory];
  // Editing opens in a glass panel over this page. It is off until then, so swiping stays light.
  const covered = !useIsFocused();
  return (
    <GlassBackdrop name={PAGE_BACKDROPS['memory/[id]']!} active={glass !== null && covered} style={[styles.fill, { backgroundColor: '#000' }]}>
      <BehindGlass glass={glass} color="#000">
      {memory && (
        <Animated.View style={[StyleSheet.absoluteFill, dragStyle, arriving && { opacity: 0 }]}>
          {pages.map((m, i) =>
            m && (i === 1 || calm || m.id === from) ? (
              <View
                key={m.id}
                style={[StyleSheet.absoluteFill, { transform: [{ translateY: (place + i - 1) * screenH }] }]}
                pointerEvents={i === 1 ? 'auto' : 'none'}
              >
                {/* The memory's photos on a sideways strip: photo k sits at k widths and keeps its key,
                    so the one coming in becomes the current one (neighbour pages show their first photo,
                    under the same key as the current page's first photo). */}
                <Animated.View style={[StyleSheet.absoluteFill, i === 1 ? photoStrip : null]}>
                  {(i === 1 ? [slide - 1, slide, slide + 1] : [0]).map((k) => {
                    const uris = i === 1 ? slideUris : [firstPhoto(m)];
                    const centre = i !== 1 || k === slide;
                    if (k < 0 || k >= uris.length || (!centre && !photoCalm && k !== slidePick.from)) return null;
                    const live = i === 1 && centre;
                    // Only the one in view plays, once the swipe has settled.
                    const clip = live && calm && clips?.key === contentKey ? clips.uris[k] : undefined;
                    return (
                      <View key={`${m.id}-${k}`} style={[StyleSheet.absoluteFill, { transform: [{ translateX: k * screenW }] }]} pointerEvents={live ? 'auto' : 'none'}>
                        <ZoomableImage
                          uri={uris[k] ?? ''}
                          cacheKey={k === 0 ? firstPhotoKey(m, uris[k]) : undefined}
                          accessibilityLabel={live ? `${m.caption || 'Photo'}${slideCount > 1 ? `, photo ${slide + 1} of ${slideCount}` : ''}` : ''}
                          {...(live
                            ? {
                                dragY: m.opened ? undefined : drag,
                                baseY: base,
                                landed,
                                hasPrev: !!prevMemory,
                                hasNext: !!nextMemory,
                                dragX: photoDrag,
                                baseX: photoBase,
                                hasPrevPhoto: slide > 0,
                                hasNextPhoto: slide < slideCount - 1,
                                onTap: () => setChrome((v) => !v),
                                onSwipe: slideCount > 1 ? (d: 1 | -1) => goToSlide(slide + d) : undefined,
                                onSwipeVertical: m.opened ? undefined : goToMemory,
                              }
                            : {})}
                        >
                          {clip ? <ClipView key={clip} uri={clip} slide={k} with={sound} /> : null}
                        </ZoomableImage>
                      </View>
                    );
                  })}
                </Animated.View>
              </View>
            ) : null,
          )}
        </Animated.View>
      )}
      </BehindGlass>
      {calm && <Player key={id} id={id} glass={glass} chrome={chrome} setChrome={setChrome} slide={slide} slideUris={slideUris} panelFade={panelFade} landed={landed} onSound={setSound} />}
    </GlassBackdrop>
  );
}

/** The controls and sound for one memory, over the photos (made fresh for each memory). */
function Player({
  id,
  glass,
  chrome,
  setChrome,
  slide,
  slideUris,
  panelFade,
  landed,
  onSound,
}: {
  id: string;
  /** The photos' backdrop, in the Glass style. */
  glass: string | null;
  chrome: boolean;
  setChrome(v: boolean): void;
  slide: number;
  slideUris: string[];
  panelFade: ReturnType<typeof useAnimatedStyle>;
  landed: SharedValue<number>;
  onSound(player: MixPlayer | null): void;
}) {
  const hand = useHand();
  // With “remove animations” on, a fade-in can stay at its start: the controls would never show.
  const still = useReducedMotion();
  // This memory's controls have arrived: show the panel again (hidden while a swipe lands).
  useEffect(() => {
    landed.set(1);
  }, [landed]);
  const library = useLibrary();
  const memory = memoryIn(library, id);
  const favorite = library?.favorites.includes(id) ?? false;
  const insets = useSafeAreaInsets();
  // Toasts sit above the controls while they show.
  const [panelHeight, setPanelHeight] = useState(0);
  useToastLift(chrome ? panelHeight : 0);
  // On tablets the controls stay a readable width, centred over the photo.
  const side = centredInset(useWindowDimensions().width);
  // The glass panel floats a little above the bottom edge.
  const floatGap = Math.max(insets.bottom, space.sm);
  const [sources, setSources] = useState<{
    memoryId: string;
    /** The version (contentKey) these copies belong to. */
    key: string;
    uris: Record<string, string>;
  } | null>(null);
  const [audioError, setAudioError] = useState(false);
  // The Glass style's ⋯ menu, while it's open.
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const actions = useRef<HostInstance>(null);
  const shareButton = useRef<HostInstance>(null);
  const [moving, setMoving] = useState(false);
  const [locking, setLocking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reopening, setReopening] = useState(false);
  // Risky actions on a locked memory (share, delete, take it out of its lock) ask for the
  // PIN, pattern or password again, even while it's open.
  const [guard, setGuard] = useState<{ lockId: string; title: string; run(): Promise<void> | void } | null>(null);
  // Asking for a lock's secret before removing it, or before moving into a locked collection.
  const [confirming, setConfirming] = useState<{ lockId: string; then: 'remove' } | { lockId: string; then: 'move'; folder: string } | null>(null);
  const memoryId = memory?.id;
  const contentKey = memory ? contentKeyOf(memory) : '';

  // Copy each track out of the photo into the cache, then hand them to the mix player.
  useEffect(() => {
    const m = memoryId ? findMemory(memoryId) : undefined;
    if (!m) return;
    let cancelled = false;
    Promise.all(m.manifest.tracks.map(async (t) => [t.id, await extractTrack(m, t.id)] as const)).then(
      (pairs) => !cancelled && setSources({ memoryId: m.id, key: contentKey, uris: Object.fromEntries(pairs) }),
      (e) => {
        console.warn(e);
        if (!cancelled) setAudioError(true);
      },
    );
    return () => {
      cancelled = true;
    };
    // contentKey changes when the file was edited, so the audio is copied out again.
  }, [memoryId, contentKey]);

  const tracks = useMemo<MixTrack[] | null>(() => {
    // Only the copies of this version: after an edit the old ones are never played.
    if (!memory || !sources || sources.memoryId !== memory.id || sources.key !== contentKey) return null;
    return memory.manifest.tracks.map((t) => ({
      ...t,
      uri: sources.uris[t.id]!,
    }));
  }, [memory, sources, contentKey]);
  const mix = useMixPlayer(tracks, sources ? `${contentKey}|${Object.values(sources.uris).join('|')}` : '');
  // A sheet over the photo: the video stands still behind it (the sound goes on).
  const covered = menu !== null || moving || locking || guard !== null || confirming !== null;
  useEffect(() => {
    onSound(covered ? null : mix.player);
    return () => onSound(null);
  }, [covered, mix.player, onSound]);
  // Mute stays on from memory to memory until you turn it off (or the app restarts).
  const [muted, setMutedState] = useState(sessionMuted);
  const setMuted = (next: (m: boolean) => boolean) =>
    setMutedState((m) => {
      sessionMuted = next(m);
      return sessionMuted;
    });
  useEffect(() => {
    mix.player?.setMuted(muted);
  }, [mix.player, muted]);
  const playing = mix.state.playing;

  // Start playing as soon as the audio is ready: once per version of the memory, so it
  // plays again after coming back from editing it. Not while another screen covers it.
  const focused = useIsFocused();
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (focused && mix.state.ready && started.current !== contentKey) {
      started.current = contentKey;
      // A memory keeps playing: when its sound ends, it starts again.
      mix.player?.setLoop(true);
      mix.player?.play();
    }
  }, [focused, mix.state.ready, mix.player, contentKey]);

  // The sun turns like a record while playing.
  const turn = useSharedValue(0);
  useEffect(() => {
    if (playing) {
      turn.set(
        withRepeat(
          withTiming(turn.get() + 360, {
            duration: motion.recordTurnMs,
            easing: Easing.linear,
          }),
          -1,
        ),
      );
    } else {
      cancelAnimation(turn);
    }
  }, [playing, turn]);
  const turnStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.get()}deg` }],
  }));

  // Still locked (e.g. it relocked when you left the app): offer to unlock it here.
  const lockedEntry = !memory ? stillLocked(library).find((e) => e.memoryId === id) : undefined;
  if (!memory && lockedEntry) {
    return (
      <View style={[styles.fill, styles.missing, { backgroundColor: c.background }]}>
        <StatusBar style="light" />
        <Icon name="lock" size={48} color={c.primary} />
        <Text color={c.text} variant="title">
          This memory is locked
        </Text>
        <Text color={c.textMuted} style={{ textAlign: 'center' }}>
          Unlock it to see it. Memories lock again when you leave the app.
        </Text>
        <View style={{ alignSelf: 'stretch', paddingHorizontal: space.xl }}>
          <PrimaryButton label="Unlock" icon="unlock" onPress={() => setReopening(true)} />
        </View>
        <IconButton icon="back" label="Back" onPress={() => router.back()} color={c.text} />
        <UnlockSheet
          visible={reopening}
          lockId={lockedEntry.lockId}
          title="Locked memory"
          onClose={() => setReopening(false)}
          onUnlocked={async () => {
            setReopening(false);
            await refreshLibrary();
          }}
        />
      </View>
    );
  }

  if (!memory) {
    return (
      <View style={[styles.fill, styles.missing, { backgroundColor: c.background }]}>
        <Text color={c.text} variant="title">
          This memory isn’t here any more
        </Text>
        <Text color={c.textMuted} style={{ textAlign: 'center' }}>
          It may have been moved or deleted in your file manager.
        </Text>
        <IconButton icon="back" label="Back" onPress={() => router.back()} color={c.text} />
      </View>
    );
  }

  const durationMs = Math.max(1, mix.state.durationMs || memory.durationMs);
  const position = Math.min(mix.state.positionMs, durationMs);
  const atStart = !playing && position < 50;
  const music = memory.manifest.tracks.find((t) => t.role === 'music');
  const spoken = memory.manifest.tracks.find((t) => t.role === 'voice');
  const spokenLabel = spoken?.ofClip !== undefined ? 'video’s sound' : 'voice note';
  const trackLabel = music
    ? `${music.title ?? 'Song'}${spoken ? ` + ${spokenLabel}` : ''}`
    : spokenLabel[0]!.toUpperCase() + spokenLabel.slice(1);

  const slideCount = slideUris.length;

  const locked = memory.lock;

  async function saveOpened() {
    setSaving(true);
    try {
      await saveOpenedMemory(memory!);
      await refreshLibrary();
      forgetOpened(memory!.id);
      toastDone('Memory saved');
    } catch (e) {
      toastFailed('Couldn’t save the memory', e);
    } finally {
      setSaving(false);
    }
  }
  // A lock on just this memory can be removed here; a collection's lock is removed from the collection.
  const ownLock = locked && library?.locks.find((l) => l.lockId === locked.lockId)?.target.type === 'memory';

  function confirmRemoveLock() {
    showDialog('Remove the lock?', 'This memory goes back to your gallery and file manager, unencrypted.', [
      { text: 'Cancel', style: 'cancel' },
      // Always asks for the PIN, pattern or password first, even while unlocked.
      { text: 'Remove lock', onPress: () => setConfirming({ lockId: locked!.lockId, then: 'remove' }) },
    ]);
  }

  async function afterConfirm() {
    const c = confirming;
    setConfirming(null);
    if (!c) return;
    try {
      if (c.then === 'remove') {
        await removeLock(c.lockId);
      } else if (memory!.lock) {
        await moveLockedItem(memory!.lock.item, c.folder);
      } else {
        await lockMemory(memory!, c.lockId, c.folder);
      }
      await refreshLibrary();
      toastDone(c.then === 'remove' ? 'Lock removed' : `Moved to “${c.folder || 'Unsorted'}”`);
    } catch (e) {
      toastFailed(c.then === 'remove' ? 'Couldn’t remove the lock' : 'Couldn’t move the memory', e);
    }
  }

  function share() {
    const go = () => (shareButton.current ? anchorOf(shareButton.current, (at) => shareWithChoice(memory!, { at })) : shareWithChoice(memory!));
    if (locked) {
      showDialog(
        'Share a locked memory?',
        'The copy you share isn’t locked: anyone who gets it can see the photo and hear its sound.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Share', onPress: () => setGuard({ lockId: locked.lockId, title: 'Confirm to share', run: go }) },
        ],
      );
    } else {
      go();
    }
  }

  async function moveTo(folder: string) {
    setMoving(false);
    try {
      const target = lockForCollection(library?.locks ?? [], folder);
      if (target) {
        if (!isUnlocked(target.lockId)) {
          // Moving into a locked collection: unlock it right here, then move.
          setConfirming({ lockId: target.lockId, then: 'move', folder });
          return;
        }
        if (memory!.lock) await moveLockedItem(memory!.lock.item, folder);
        else await lockMemory(memory!, target.lockId, folder);
      } else if (memory!.lock) {
        const own = library?.locks.find((l) => l.lockId === memory!.lock!.lockId)?.target.type === 'memory';
        if (!own) {
          // Leaving a locked collection for a normal one takes the lock off.
          showDialog(`Move out of the locked collection?`, `It goes back to your gallery in “${folder || 'Unsorted'}”, without a lock.`, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Move',
              onPress: () =>
                setGuard({
                  lockId: memory!.lock!.lockId,
                  title: 'Confirm to remove its lock',
                  run: async () => {
                    try {
                      await moveLockedItem(memory!.lock!.item, folder);
                      await refreshLibrary();
                      toastDone(`Moved to “${folder || 'Unsorted'}”`, 'It isn’t locked any more.');
                    } catch (e) {
                      toastFailed('Couldn’t move the memory', e);
                    }
                  },
                }),
            },
          ]);
          return;
        }
        await moveLockedItem(memory!.lock.item, folder);
      } else {
        await moveMemory(memory!, folder);
      }
      await refreshLibrary();
      toastDone(`Moved to “${folder || 'Unsorted'}”`);
    } catch (e) {
      toastFailed('Couldn’t move the memory', e);
    }
  }

  function confirmDelete() {
    showDialog('Delete this memory?', 'The photo and its song are removed from Melo Moment. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const run = async () => {
            mix.player?.pause();
            try {
              if (locked) {
                deleteLockedItem(locked.item);
                noteDeleted(locked.item.memoryId);
              } else await deleteMemory(memory!);
              await refreshLibrary();
              noFlightBack();
              router.back();
              toastDone('Memory deleted');
            } catch (e) {
              toastFailed('Couldn’t delete the memory', e);
            }
          };
          if (locked) setGuard({ lockId: locked.lockId, title: 'Confirm to delete', run });
          else run();
        },
      },
    ]);
  }

  function edit() {
    mix.player?.pause();
    openScreen({ pathname: '/edit/[id]', params: { id: memory!.id } });
  }

  function lock() {
    mix.player?.pause();
    setLocking(true);
  }

  const more: MenuItem[] = [
    { icon: 'edit', label: 'Edit memory', onPress: edit },
    { icon: 'folder', label: 'Move to a collection', onPress: () => setMoving(true) },
    ...(!locked ? [{ icon: 'lock', label: 'Lock this memory', onPress: lock } as const] : []),
    ...(ownLock ? [{ icon: 'unlock', label: 'Remove lock', onPress: confirmRemoveLock } as const] : []),
    { icon: 'trash', label: 'Delete memory', onPress: confirmDelete, destructive: true },
  ];

  const disc = '#0006';
  // The glass player lets more of the photo through, so its quieter text is lighter.
  const soft = glass ? '#E4DEE8' : c.textMuted;
  const credit = music?.credit && (
    // Free music: the artist and licence, as the licence asks. Tap for the track's page.
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Music ${creditLine(music.artist, music.credit)}. Opens the song's page.`}
      disabled={!music.credit.sourceUrl}
      onPress={() => music.credit?.sourceUrl && void Linking.openURL(music.credit.sourceUrl)}
      hitSlop={8}
    >
      <Text variant="caption" color={soft} numberOfLines={1}>
        {`Music ${creditLine(music.artist, music.credit)}`}
      </Text>
    </Pressable>
  );

  const glassPlay = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Pause' : 'Play'}
      onPress={() => mix.player?.toggle()}
      disabled={!mix.state.ready}
      style={({ pressed }) => [styles.glassPlay, { backgroundColor: c.primary, opacity: !mix.state.ready ? 0.4 : pressed ? 0.85 : 1 }]}
    >
      <Icon name={playing ? 'pause' : 'play'} size={26} color={c.onPrimary} />
    </Pressable>
  );

  return (
    // Fades in as each memory's controls arrive; touches pass through to the photo.
    <Animated.View entering={still ? undefined : FadeIn.duration(140)} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <StatusBar style="light" hidden={!chrome} />
      {slideCount > 1 && chrome && (
        <View pointerEvents="none" style={[styles.dots, { top: insets.top + space.sm + 56 }]}>
          {slideUris.map((u, i) => (
            <View key={`${u}-${i}`} style={[styles.dot, { backgroundColor: i === slide ? '#fff' : '#ffffff59', width: i === slide ? 16 : 6 }]} />
          ))}
        </View>
      )}

      {chrome && (
        <View style={[styles.topBar, { paddingTop: insets.top + space.sm }]}>
          {glass ? (
            <GlassButton glass={glass} kind="media" icon="back" label="Back" onPress={() => router.back()} color="#fff" />
          ) : (
            <IconButton icon="back" label="Back" onPress={() => router.back()} color="#fff" background="#0006" />
          )}
          {/* Opened from another app: only Back until it's saved to the library. */}
          {!memory.opened && !glass && (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <IconButton
                icon={favorite ? 'heartFilled' : 'heart'}
                label={favorite ? 'Remove from favourites' : 'Add to favourites'}
                onPress={() => toggleFavorite(memory.id)}
                color={favorite ? c.primary : '#fff'}
                background={disc}
              />
              <IconButton icon="edit" label="Edit memory" onPress={edit} color="#fff" background={disc} />
              <IconButton icon="folder" label="Move to a collection" onPress={() => setMoving(true)} color="#fff" background={disc} />
              {!locked && <IconButton icon="lock" label="Lock this memory" onPress={lock} color="#fff" background={disc} />}
              {ownLock && <IconButton icon="unlock" label="Remove lock" onPress={confirmRemoveLock} color="#fff" background={disc} />}
              <IconButton icon="trash" label="Delete memory" onPress={confirmDelete} color="#fff" background={disc} />
            </View>
          )}
          {/* Glass: the three you use most, and the rest behind ⋯. */}
          {!memory.opened && glass && (
            <View ref={actions} collapsable={false}>
              <GlassGroup glass={glass} kind="media">
                <IconButton
                  icon={favorite ? 'heartFilled' : 'heart'}
                  label={favorite ? 'Remove from favourites' : 'Add to favourites'}
                  onPress={() => toggleFavorite(memory.id)}
                  color={favorite ? c.primary : '#fff'}
                />
                <View ref={shareButton} collapsable={false}>
                  <IconButton icon="share" label="Share or save to Drive" onPress={share} color="#fff" />
                </View>
                <IconButton icon="dots" label="More" onPress={() => anchorOf(actions.current, setMenu)} color="#fff" />
              </GlassGroup>
            </View>
          )}
        </View>
      )}

      {chrome && (
        <Animated.View
          onLayout={(e) => setPanelHeight(e.nativeEvent.layout.height + (glass ? floatGap : 0))}
          style={[
            panelFade,
            styles.panel,
            glass
              ? { left: side + space.md, right: side + space.md, bottom: floatGap, paddingBottom: space.md }
              : { left: side, right: side, backgroundColor: c.background + 'EE', paddingBottom: insets.bottom + space.lg },
          ]}
        >
          {glass && <Glass backdrop={glass} kind="player" corner={36} style={StyleSheet.absoluteFill} />}
          {memory.manifest.title ? (
            <Text variant="title" color={c.text} numberOfLines={2}>
              {memory.manifest.title}
            </Text>
          ) : null}
          {memory.caption ? (
            <Caption key={memory.id} text={memory.caption} color={c.text} linkColor={glass ? '#FFC2A8' : c.primary} small={!!memory.manifest.title} />
          ) : null}
          {memory.manifest.location ? (
            <View style={styles.place} accessibilityLabel={`Location: ${memory.manifest.location.name}`}>
              <Icon name="pin" size={14} color={soft} />
              <Text variant="caption" color={soft} numberOfLines={1} style={{ flexShrink: 1 }}>
                {memory.manifest.location.name}
              </Text>
            </View>
          ) : null}
          <Text variant="caption" color={soft}>
            {formatMemoryDate(memory)}
            {memory.folder ? ` · ${memory.folder}` : ''}
            {memory.opened ? ' · opened from another app' : ''}
          </Text>
          {memory.opened && (
            <PrimaryButton label="Save to my library" icon="check" onPress={saveOpened} busy={saving} />
          )}

          {glass ? (
            <>
              {credit}
              <View style={styles.seek}>
                <Text variant="caption" color={soft} style={styles.time}>
                  {formatDuration(position)}
                </Text>
                <View style={{ flex: 1 }}>
                  <Slider
                    pill
                    min={0}
                    max={durationMs}
                    step={100}
                    value={position}
                    onChange={(ms) => mix.player?.seek(ms)}
                    color="#fff"
                    railColor="#FFFFFF47"
                    label="Position"
                    format={formatDuration}
                  />
                </View>
                <Text variant="caption" color={soft} style={[styles.time, { textAlign: 'right' }]}>
                  {formatDuration(durationMs)}
                </Text>
              </View>
              {/* Play is on the left for both hands, like Classic, and under the thumb for one hand. */}
              <View style={[styles.keys, hand === 'left' && { flexDirection: 'row-reverse' }]}>
                {hand === 'both' && glassPlay}
                <View style={[styles.song, hand === 'both' && { marginLeft: space.sm }]}>
                  <Animated.View style={turnStyle}>
                    <SunMark size={24} tight />
                  </Animated.View>
                  <Text variant="label" color={c.text} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {trackLabel}
                  </Text>
                </View>
                {/* Not in the library yet, so there are no buttons at the top: it can still be shared. */}
                {memory.opened && (
                  <View ref={shareButton} collapsable={false}>
                    <IconButton icon="share" label="Share or save to Drive" size={44} color={c.text} onPress={share} />
                  </View>
                )}
                <IconButton icon={muted ? 'muted' : 'sound'} label={muted ? 'Unmute' : 'Mute'} size={44} color={c.text} onPress={() => setMuted((m) => !m)} />
                {/* Hides the controls; tap the photo to bring them back. */}
                <IconButton icon="expand" label="Full screen" size={44} color={c.text} onPress={() => setChrome(false)} />
                {hand !== 'both' && glassPlay}
              </View>
            </>
          ) : (
            <View style={[styles.row, hand === 'right' && { flexDirection: 'row-reverse' }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={playing ? 'Pause' : 'Play'}
                onPress={() => mix.player?.toggle()}
                disabled={!mix.state.ready}
                style={({ pressed }) => [styles.play, { opacity: !mix.state.ready ? 0.4 : pressed ? 0.85 : 1 }]}
              >
                <View style={[styles.playInner, { backgroundColor: c.primary }]}>
                  <Icon name={playing ? 'pause' : 'play'} size={28} color={c.onPrimary} />
                </View>
              </Pressable>

              <View style={{ flex: 1, gap: space.xs }}>
                <View style={styles.trackLine}>
                  <Animated.View style={turnStyle}>
                    <SunMark size={18} tight />
                  </Animated.View>
                  <Text variant="label" color={c.text} numberOfLines={1} style={{ flex: 1 }}>
                    {trackLabel}
                  </Text>
                  <IconButton
                    icon={muted ? 'muted' : 'sound'}
                    label={muted ? 'Unmute' : 'Mute'}
                    size={40}
                    color={c.text}
                    onPress={() => setMuted((m) => !m)}
                  />
                  <IconButton icon="share" label="Share or save to Drive" size={40} color={c.text} onPress={share} />
                  {/* Hides the controls; tap the photo to bring them back. */}
                  <IconButton
                    icon="expand"
                    label="Full screen"
                    size={40}
                    color={c.text}
                    onPress={() => setChrome(false)}
                  />
                </View>
                {credit}
                <Slider
                  min={0}
                  max={durationMs}
                  step={100}
                  value={position}
                  onChange={(ms) => mix.player?.seek(ms)}
                  color={c.primary}
                  railColor={c.border}
                  label="Position"
                  format={formatDuration}
                />
                <Text variant="caption" color={c.textMuted}>
                  {atStart ? formatDuration(durationMs) : `${formatDuration(position)} / ${formatDuration(durationMs)}`}
                </Text>
              </View>
            </View>
          )}
          {(audioError || mix.state.error) && (
            <Text variant="caption" color={c.alert}>
              The audio in this photo couldn’t be read.
            </Text>
          )}
        </Animated.View>
      )}
      {menu && <GlassMenu from={{ at: menu }} items={more} onClose={() => setMenu(null)} />}
      <CollectionPicker
        visible={moving}
        title="Move to"
        selected={memory.folder}
        onClose={() => setMoving(false)}
        onPick={moveTo}
      />
      <LockSetupSheet
        visible={locking}
        target={{ type: 'memory', id: memory.id }}
        title="Lock this memory"
        onClose={() => setLocking(false)}
        onLocked={async (lockId) => {
          mix.player?.pause();
          await lockMemory(memory, lockId);
          // The memory is locked now; it's no longer viewable without the secret.
          noFlightBack();
          router.back();
        }}
      />
      <UnlockSheet
        visible={guard !== null}
        lockId={guard?.lockId ?? null}
        title={guard?.title ?? ''}
        onClose={() => setGuard(null)}
        onUnlocked={() => {
          const g = guard;
          setGuard(null);
          void g?.run();
        }}
      />
      <UnlockSheet
        visible={confirming !== null}
        lockId={confirming?.lockId ?? null}
        title={confirming?.then === 'move' ? `Unlock “${confirming.folder}”` : 'Confirm to remove the lock'}
        onClose={() => setConfirming(null)}
        onUnlocked={afterConfirm}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { height: 6, borderRadius: 3 },
  fill: { flex: 1 },
  missing: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xxl,
  },
  topBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
  },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    gap: space.sm,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    marginTop: space.sm,
  },
  play: { width: 64, height: 64, borderRadius: 32, overflow: 'hidden' },
  playInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  seek: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  time: { minWidth: 34, fontVariant: ['tabular-nums'] },
  keys: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  song: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  glassPlay: { width: 56, height: 56, borderRadius: 28, marginHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  trackLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
