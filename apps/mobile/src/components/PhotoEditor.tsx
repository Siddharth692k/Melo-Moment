import { radius, space } from '@melo/design';
import { readDateTaken } from '@melo/core';
import { Image } from 'expo-image';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Modal, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from './Dialog';
import { Bead, DARK_BEAD, GlassWindow } from './Glass';
import { Icon, type IconName } from './Icon';
import { Loading } from './Loading';
import type { PickedPhoto } from './MemoryEditor';
import { Pressable } from './Pressable';
import { Text } from './ui';
import { useLook } from '@/lib/look';
import { useTheme } from '@/theme/theme';
import { Slider } from './Slider';
import { ADJUSTMENTS, FILTERS, PLAIN_LOOK, isPlain, lookMatrix, vignetteAlpha, type AdjustKey, type Look } from '@/lib/photo-filters';
import { drawOnPhoto, layOut, newEmoji, newText, type Overlay } from '@/lib/photo-overlays';
import { EmojiPanel, PhotoLayers, TextComposer, TextStage, VIGNETTE_STOPS, fitPhoto, useLaidOut } from './PhotoText';
import {
  Canvas,
  ColorMatrix,
  ImageFormat,
  Image as SkiaImage,
  Skia,
  TileMode,
  useFonts,
  useImage,
  vec,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia';

/** Longest side of a saved photo; bigger photos are scaled down when they are edited. */
const MAX_SIDE = 4096;
/** Longest side of the copy shown while editing. */
const PREVIEW_SIDE = 1600;
/** Smallest crop frame on screen, in points. */
const MIN_FRAME = 56;
/** Room around the photo so the corner handles can be reached. */
const STAGE_PAD = 24;
/** Touch area of a handle. */
const HANDLE = 44;
/** Filter thumbnail size. */
const THUMB = 60;

type Box = { x: number; y: number; w: number; h: number };
type HandleKind = 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r';

/** Crop shapes: width / height, 0 = free, -1 = the photo's own shape. */
const SHAPES: { key: string; label: string; ratio: number }[] = [
  { key: 'free', label: 'Free', ratio: 0 },
  { key: 'original', label: 'Original', ratio: -1 },
  { key: '1:1', label: 'Square', ratio: 1 },
  { key: '4:5', label: '4:5', ratio: 4 / 5 },
  { key: '3:4', label: '3:4', ratio: 3 / 4 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
  { key: '9:16', label: '9:16', ratio: 9 / 16 },
];

interface Loaded {
  /** The photo at the size it will be saved from. */
  full: ImageRef;
  /** A smaller copy for the screen, and its file. */
  small: ImageRef;
  preview: string;
  width: number;
  height: number;
  takenAt: string | null;
}

/**
 * Full-screen photo editor: crop (free or a fixed shape), rotate and flip; filters and adjustments;
 * text and emoji.
 * Done saves a new JPEG and hands it back; the original file is left as it was.
 */
export function PhotoEditor({ photo, onDone, onClose }: { photo: PickedPhoto | null; onDone(edited: PickedPhoto): void; onClose(): void }) {
  // The editor decides what Back does (close the composer, ask before discarding...).
  const back = useRef<(() => void) | null>(null);
  return (
    <Modal
      visible={photo !== null}
      animationType="slide"
      onRequestClose={() => (back.current ? back.current() : onClose())}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <GlassWindow>
      {/* Modals render outside the app's root view, so they need their own gesture root. */}
      <GestureHandlerRootView style={styles.fill}>
        <StatusBar style="light" />
        {photo && <EditorBody key={photo.uri} photo={photo} onDone={onDone} onClose={onClose} back={back} />}
      </GestureHandlerRootView>
      </GlassWindow>
    </Modal>
  );
}

type Tab = 'crop' | 'filters' | 'text';
const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: 'crop', label: 'Crop', icon: 'crop' },
  { key: 'filters', label: 'Filters', icon: 'filter' },
  { key: 'text', label: 'Text', icon: 'text' },
];

function EditorBody({
  photo,
  onDone,
  onClose,
  back,
}: {
  photo: PickedPhoto;
  onDone(edited: PickedPhoto): void;
  onClose(): void;
  back: RefObject<(() => void) | null>;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const glass = useLook() === 'glass';
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('crop');
  /** Clockwise turn applied first, then a left-right mirror (as seen on screen). */
  const [rotation, setRotation] = useState(0);
  const [mirrored, setMirrored] = useState(false);
  const [shape, setShape] = useState('free');
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const frame = useSharedValue<Box>({ x: 0, y: 0, w: 0, h: 0 });
  const [look, setLook] = useState<Look>(PLAIN_LOOK);
  /** The cropped screen copy the Filters tab shows. */
  const [filterBase, setFilterBase] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  /** The text being typed or restyled (new or existing). */
  const [composing, setComposing] = useState<Overlay | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  /** Picking a colour from the photo for this text (its letters or its box). */
  const [picking, setPicking] = useState<{ item: Overlay; target: 'text' | 'box' } | null>(null);
  const fonts = useFonts({ Onest: [require('../../assets/fonts/Onest_700Bold.ttf')] });

  // Decode once at the saving size, plus a small copy for the screen.
  useEffect(() => {
    let live = true;
    let full: ImageRef | null = null;
    let small: ImageRef | null = null;
    (async () => {
      try {
        full = await ImageManipulator.manipulate(photo.uri, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
        const scale = Math.min(1, PREVIEW_SIDE / Math.max(full.width, full.height));
        small = await ImageManipulator.manipulate(full)
          .resize({ width: Math.round(full.width * scale), height: Math.round(full.height * scale) })
          .renderAsync();
        const preview = await small.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
        const takenAt = photo.takenAt !== undefined ? photo.takenAt : await readTakenAt(photo.uri);
        if (live) setLoaded({ full, small, preview: preview.uri, width: full.width, height: full.height, takenAt });
      } catch (e) {
        console.warn('Could not open the photo for editing', e);
        if (live) setFailed('This photo couldn’t be opened for editing.');
      }
    })();
    return () => {
      live = false;
      full?.release();
      small?.release();
    };
  }, [photo.uri, photo.takenAt]);

  const turned = rotation % 180 !== 0;
  const imgW = loaded ? (turned ? loaded.height : loaded.width) : 1;
  const imgH = loaded ? (turned ? loaded.width : loaded.height) : 1;
  // The photo, fitted into the stage, as it looks after turning.
  const fit = Math.min((stage.w - STAGE_PAD * 2) / imgW, (stage.h - STAGE_PAD * 2) / imgH);
  const boxW = loaded && stage.w > 0 ? Math.max(1, imgW * fit) : 0;
  const boxH = loaded && stage.h > 0 ? Math.max(1, imgH * fit) : 0;
  const chosen = SHAPES.find((s) => s.key === shape) ?? SHAPES[0];
  const ratio = chosen.ratio === -1 ? (boxH > 0 ? boxW / boxH : 0) : chosen.ratio;

  // A new shape or a turn starts the frame over; a new screen size only rescales it.
  const lastBox = useRef({ w: 0, shape: '', rotation: -1 });
  useEffect(() => {
    if (boxW <= 0 || boxH <= 0) return;
    const before = lastBox.current;
    if (before.w > 0 && before.shape === shape && before.rotation === rotation) {
      const k = boxW / before.w;
      const f = frame.get();
      frame.set({ x: f.x * k, y: f.y * k, w: f.w * k, h: f.h * k });
    } else {
      frame.set(startFrame(boxW, boxH, ratio));
    }
    lastBox.current = { w: boxW, shape, rotation };
  }, [boxW, boxH, shape, rotation, ratio, frame]);

  function rotateLeft() {
    // Turning left on screen; when mirrored, that is a right turn of the photo underneath.
    setRotation((r) => (mirrored ? (r + 90) % 360 : (r + 270) % 360));
  }

  function mirror() {
    const f = frame.get();
    frame.set({ ...f, x: boxW - f.x - f.w });
    setMirrored((m) => !m);
  }

  function reset() {
    if (tab === 'filters') return setLook(PLAIN_LOOK);
    setRotation(0);
    setMirrored(false);
    setShape('free');
    if (boxW > 0) frame.set(startFrame(boxW, boxH, 0));
  }

  /** The crop in pixels of a turned image of this size, or null when the whole photo is kept. */
  function cropPixels(width: number, height: number) {
    if (!loaded || boxW <= 0) return null;
    const f = frame.get();
    const whole = f.x < 1 && f.y < 1 && f.w > boxW - 1 && f.h > boxH - 1;
    if (whole) return null;
    const scale = width / boxW;
    const originX = Math.max(0, Math.round(f.x * scale));
    const originY = Math.max(0, Math.round(f.y * scale));
    return {
      originX,
      originY,
      width: Math.max(1, Math.min(width - originX, Math.round(f.w * scale))),
      height: Math.max(1, Math.min(height - originY, Math.round(f.h * scale))),
    };
  }

  /** Crops, turns and mirrors an image the way the Crop tab shows it. */
  async function cropped(source: ImageRef, compress: number) {
    const crop = cropPixels(turned ? source.height : source.width, turned ? source.width : source.height);
    let work = ImageManipulator.manipulate(source);
    if (rotation) work = work.rotate(rotation);
    if (mirrored) work = work.flip('horizontal');
    if (crop) work = work.crop(crop);
    const rendered = await work.renderAsync();
    try {
      return await rendered.saveAsync({ format: SaveFormat.JPEG, compress });
    } finally {
      rendered.release();
    }
  }

  const shapeChanged = () => rotation !== 0 || mirrored || (loaded !== null && cropPixels(imgW, imgH) !== null);
  const changed = () => shapeChanged() || !isPlain(look) || overlays.length > 0;

  async function showTab(next: Tab) {
    if (next === tab || !loaded) return;
    const fromCrop = tab === 'crop';
    setTab(next);
    // The Filters and Text tabs show the cropped photo: make it when leaving the Crop tab.
    if (next !== 'crop' && (fromCrop || !filterBase)) {
      setFilterBase(null);
      try {
        const base = await cropped(loaded.small, 0.9);
        setFilterBase({ uri: base.uri, width: base.width, height: base.height });
      } catch (e) {
        console.warn('Could not prepare the filter preview', e);
        setTab('crop');
      }
    }
  }

  function finishText(item: Overlay) {
    setComposing(null);
    const text = item.text.replace(/\s+$/, '');
    setOverlays((list) => {
      if (!text.trim()) return list.filter((o) => o.id !== item.id);
      const next = { ...item, text };
      return list.some((o) => o.id === item.id) ? list.map((o) => (o.id === item.id ? next : o)) : [...list, next];
    });
  }

  function pickColour(item: Overlay, target: 'text' | 'box') {
    setComposing(null);
    setPicking({ item, target });
  }

  function colourPicked(colour: string) {
    if (!picking) return;
    const { item, target } = picking;
    setPicking(null);
    setComposing(target === 'text' ? { ...item, color: colour } : { ...item, bgColor: colour });
  }

  function addEmoji(emoji: string) {
    setEmojiOpen(false);
    // A little off centre each time, so several emoji don't land on top of each other.
    const nudge = (overlays.length % 5) * 0.04;
    setOverlays((list) => [...list, { ...newEmoji(emoji), x: 0.5 + nudge, y: 0.5 + nudge }]);
  }

  // Back: leave the composer or a panel first, then ask before throwing edits away.
  useEffect(() => {
    back.current = () => {
      if (picking) {
        setComposing(picking.item);
        setPicking(null);
      } else if (composing) setComposing(null);
      else if (emojiOpen) setEmojiOpen(false);
      else cancel();
    };
  });

  function cancel() {
    if (!changed()) return onClose();
    showDialog('Discard your edits?', 'The photo stays as it was.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  }

  async function done() {
    if (!loaded || saving) return;
    if (!changed()) return onClose();
    setSaving(true);
    try {
      const plain = isPlain(look) && overlays.length === 0;
      // With drawing still to come, keep this step near lossless.
      let saved = await cropped(loaded.full, plain ? 0.92 : 1);
      if (!plain) saved = await drawFinal(saved.uri, saved.width, saved.height, look, overlays, fonts);
      onDone({
        uri: saved.uri,
        mimeType: 'image/jpeg',
        width: saved.width,
        height: saved.height,
        name: photo.name,
        takenAt: loaded.takenAt,
      });
    } catch (e) {
      console.warn('Could not save the edited photo', e);
      setSaving(false);
      showDialog('Couldn’t save the edit', 'Please try again.');
    }
  }

  const onStage = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStage({ w: width, h: height });
  };

  return (
    <View style={[styles.fill, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={[styles.header, composing && { opacity: 0 }]}>
        <BarButton label="Cancel" onPress={cancel} />
        <Text variant="title" style={styles.white}>
          Edit photo
        </Text>
        <BarButton label="Done" strong onPress={done} disabled={!loaded || saving} />
      </View>

      <View style={styles.stage} onLayout={onStage}>
        {loaded && boxW > 0 && tab === 'crop' && (
          <View style={{ width: boxW, height: boxH }}>
            <Image
              source={{ uri: loaded.preview }}
              accessibilityLabel="Photo being edited"
              contentFit="fill"
              style={{
                position: 'absolute',
                // The unturned photo, centred, then turned (and mirrored) into the box.
                width: turned ? boxH : boxW,
                height: turned ? boxW : boxH,
                left: (boxW - (turned ? boxH : boxW)) / 2,
                top: (boxH - (turned ? boxW : boxH)) / 2,
                transform: [{ scaleX: mirrored ? -1 : 1 }, { rotate: `${rotation}deg` }],
              }}
            />
            <CropFrame frame={frame} boxW={boxW} boxH={boxH} ratio={ratio} />
          </View>
        )}
        {tab === 'filters' && filterBase && stage.w > 0 && (
          <FilteredPreview base={filterBase} look={look} items={overlays} fonts={fonts} stageW={stage.w} stageH={stage.h} />
        )}
        {tab === 'text' && filterBase && stage.w > 0 && (
          <TextStage
            base={filterBase}
            look={look}
            items={overlays}
            fonts={fonts}
            stageW={stage.w}
            stageH={stage.h}
            picking={picking !== null}
            onMove={(id, place) =>
              // The item you just moved comes to the front, like Instagram.
              setOverlays((list) => {
                const moved = list.find((o) => o.id === id);
                return moved ? [...list.filter((o) => o.id !== id), { ...moved, ...place }] : list;
              })
            }
            onRemove={(id) => setOverlays((list) => list.filter((o) => o.id !== id))}
            onEdit={(id) => {
              const item = overlays.find((o) => o.id === id);
              if (item?.kind === 'text') setComposing(item);
            }}
            onPicked={colourPicked}
          />
        )}
        {(!loaded || saving || (tab !== 'crop' && !filterBase)) && !failed && (
          <Loading kind="photo" color="#fff" text={saving ? 'Saving your photo…' : loaded ? 'Getting it ready…' : 'Opening your photo…'} style={StyleSheet.absoluteFill} />
        )}
        {failed && <Text style={[styles.white, { textAlign: 'center', paddingHorizontal: space.xl }]}>{failed}</Text>}
      </View>

      {tab === 'crop' ? (
        <View style={styles.panel}>
          <View style={styles.tools}>
            <ToolButton icon="rotate" label="Rotate" onPress={rotateLeft} disabled={!loaded} />
            <ToolButton icon="flip" label="Flip" onPress={mirror} disabled={!loaded} />
            <ToolButton icon="reset" label="Reset" onPress={reset} disabled={!loaded} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rowScroll} contentContainerStyle={styles.row}>
            {SHAPES.map((s) => (
              <Chip key={s.key} label={s.label} a11y={`Crop shape ${s.label}`} on={s.key === shape} onPress={() => setShape(s.key)} />
            ))}
          </ScrollView>
        </View>
      ) : tab === 'filters' ? (
        <FiltersPanel base={filterBase} look={look} onLook={setLook} onReset={reset} />
      ) : (
        <View style={styles.panel}>
          <View style={styles.tools}>
            <ToolButton icon="text" label="Add text" onPress={() => setComposing(newText(''))} disabled={!filterBase} />
            <ToolButton icon="emoji" label="Emoji" onPress={() => setEmojiOpen(true)} disabled={!filterBase} />
          </View>
          <Text variant="caption" style={styles.hint}>
            {picking
              ? 'Tap the photo to pick a colour.'
              : overlays.length
                ? 'Drag to move, pinch to resize, twist to turn. Tap text to change it; drag onto the bin to remove.'
                : 'Add words or emoji, then place them on the photo.'}
          </Text>
        </View>
      )}

      <View style={[styles.tabs, glass && styles.glassTabs]}>
        <Bead color={DARK_BEAD} />
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            disabled={!loaded || saving}
            onPress={() => void showTab(t.key)}
            style={styles.tab}
          >
            <Icon name={t.icon} size={20} color={tab === t.key ? colors.primary : '#ffffffb3'} />
            <Text variant="caption" style={{ color: tab === t.key ? colors.primary : '#ffffffb3', fontWeight: tab === t.key ? '700' : '400' }}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {composing && <TextComposer key={composing.id} item={composing} onDone={finishText} onPickColour={pickColour} />}
      {emojiOpen && <EmojiPanel onPick={addEmoji} onClose={() => setEmojiOpen(false)} />}
    </View>
  );
}

/** The cropped photo with the look applied, live. Press and hold to see it without. */
function FilteredPreview({
  base,
  look,
  items,
  fonts,
  stageW,
  stageH,
}: {
  base: { uri: string; width: number; height: number };
  look: Look;
  items: Overlay[];
  fonts: SkTypefaceFontProvider | null;
  stageW: number;
  stageH: number;
}) {
  const image = useImage(base.uri);
  const laid = useLaidOut(items, fonts);
  const [comparing, setComparing] = useState(false);
  const { w, h } = fitPhoto(base, stageW, stageH);
  const shown = comparing ? PLAIN_LOOK : look;
  if (!image) return null;
  return (
    <Pressable
      feedback={false}
      accessibilityRole="image"
      accessibilityLabel="Photo with the filter. Press and hold to compare with the original"
      onPressIn={() => setComparing(true)}
      onPressOut={() => setComparing(false)}
    >
      <Canvas style={{ width: w, height: h }}>
        <PhotoLayers image={image} look={shown} items={comparing ? [] : items} laid={laid} live={null} w={w} h={h} />
      </Canvas>
    </Pressable>
  );
}

/** Filters (with strength) and fine adjustments. */
function FiltersPanel({ base, look, onLook, onReset }: { base: { uri: string } | null; look: Look; onLook(l: Look): void; onReset(): void }) {
  const { colors } = useTheme();
  const thumb = useImage(base?.uri ?? null);
  const [mode, setMode] = useState<'filters' | 'adjust'>('filters');
  const [adjusting, setAdjusting] = useState<AdjustKey>('brightness');
  const current = ADJUSTMENTS.find((a) => a.key === adjusting) ?? ADJUSTMENTS[0];
  const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

  return (
    <View style={styles.panel}>
      <View style={styles.modeRow}>
        <Chip label="Filters" on={mode === 'filters'} onPress={() => setMode('filters')} />
        <Chip label="Adjust" on={mode === 'adjust'} onPress={() => setMode('adjust')} />
        <Pressable accessibilityRole="button" accessibilityLabel="Reset filters and adjustments" onPress={onReset} hitSlop={8} style={styles.resetLink}>
          <Icon name="reset" size={18} color="#fff" />
        </Pressable>
      </View>

      {mode === 'filters' ? (
        <>
          <View style={[styles.sliderRow, look.filter === 'original' && { opacity: 0 }]} pointerEvents={look.filter === 'original' ? 'none' : 'auto'}>
            <Slider
              value={look.strength}
              min={0}
              max={100}
              color={colors.primary}
              railColor="#ffffff40"
              label="Filter strength"
              format={(v) => `${v}`}
              onSliding={(v) => onLook({ ...look, strength: v })}
              onChange={(v) => onLook({ ...look, strength: v })}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rowScroll} contentContainerStyle={styles.row}>
            {FILTERS.map((f) => {
              const on = f.key === look.filter;
              return (
                <Pressable
                  key={f.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter ${f.name}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => onLook({ ...look, filter: f.key, strength: 100 })}
                  style={styles.filter}
                >
                  <View style={[styles.thumb, { borderColor: on ? colors.primary : 'transparent' }]}>
                    {thumb && (
                      <Canvas style={styles.thumbCanvas}>
                        <SkiaImage image={thumb} x={0} y={0} width={THUMB} height={THUMB} fit="cover">
                          <ColorMatrix matrix={f.matrix} />
                        </SkiaImage>
                      </Canvas>
                    )}
                  </View>
                  <Text variant="caption" style={{ color: on ? colors.primary : '#fff' }}>
                    {f.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : (
        <>
          <View style={styles.sliderRow}>
            <Slider
              value={look.adjust[adjusting]}
              min={current.min}
              max={100}
              color={colors.primary}
              railColor="#ffffff40"
              label={current.name}
              format={signed}
              onSliding={(v) => onLook({ ...look, adjust: { ...look.adjust, [adjusting]: v } })}
              onChange={(v) => onLook({ ...look, adjust: { ...look.adjust, [adjusting]: v } })}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rowScroll} contentContainerStyle={styles.row}>
            {ADJUSTMENTS.map((a) => {
              const v = look.adjust[a.key];
              return (
                <Chip
                  key={a.key}
                  label={v ? `${a.name} ${signed(v)}` : a.name}
                  a11y={`${a.name}, ${signed(v)}`}
                  on={a.key === adjusting}
                  onPress={() => setAdjusting(a.key)}
                />
              );
            })}
          </ScrollView>
        </>
      )}
    </View>
  );
}

function Chip({ label, a11y, on, onPress }: { label: string; a11y?: string; on: boolean; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: on ? colors.primary : '#ffffff1f' }]}
    >
      <Bead color={on ? colors.primary : DARK_BEAD} />
      <Text variant="caption" style={{ color: on ? colors.onPrimary : '#fff' }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Draws the look, text and emoji onto the full-size photo and saves it as a new JPEG. */
async function drawFinal(uri: string, width: number, height: number, look: Look, overlays: Overlay[], fonts: SkTypefaceFontProvider | null) {
  const data = await Skia.Data.fromURI(uri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) throw new Error('Could not read the cropped photo');
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error('Could not make a drawing surface');
  const canvas = surface.getCanvas();
  const paint = Skia.Paint();
  if (!isPlain(look)) paint.setColorFilter(Skia.ColorFilter.MakeMatrix(lookMatrix(look)));
  canvas.drawImage(image, 0, 0, paint);
  const alpha = vignetteAlpha(look);
  if (alpha > 0) {
    const shade = Skia.Paint();
    shade.setShader(
      Skia.Shader.MakeRadialGradient(
        vec(width / 2, height / 2),
        Math.hypot(width, height) / 2,
        [Skia.Color('#00000000'), Skia.Color(`rgba(0,0,0,${alpha})`)],
        VIGNETTE_STOPS,
        TileMode.Clamp,
      ),
    );
    canvas.drawRect(Skia.XYWHRect(0, 0, width, height), shade);
  }
  for (const o of overlays) drawOnPhoto(canvas, o, layOut(o, fonts), width, height);
  surface.flush();
  // Skia's own JPEG files can't always be read back on Android, so it hands over a
  // lossless PNG and the image manipulator (which writes every other edit) makes the JPEG.
  const bytes = surface.makeImageSnapshot().encodeToBytes(ImageFormat.PNG, 100);
  if (!bytes || bytes.length === 0) throw new Error('The filtered photo came out empty');
  const folder = new Directory(Paths.cache, 'ImageManipulator');
  folder.create({ intermediates: true, idempotent: true });
  const png = new File(folder, `filtered-${Date.now()}.png`);
  png.create();
  png.writeSync(bytes);
  const rendered = await ImageManipulator.manipulate(png.uri).renderAsync();
  try {
    if (rendered.width !== width || rendered.height !== height) throw new Error('The filtered photo has the wrong size');
    return await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  } finally {
    rendered.release();
    for (const temp of [png.uri, uri]) {
      try {
        new File(temp).delete();
      } catch {
        // only cache files
      }
    }
  }
}

/** Reads the photo's "date taken" so an edited copy keeps it (the copy has no EXIF). */
async function readTakenAt(uri: string): Promise<string | null> {
  try {
    const handle = new File(uri).open(FileMode.ReadOnly);
    try {
      // The EXIF block sits at the start of a JPEG.
      return readDateTaken(await handle.readBytes(256 * 1024));
    } finally {
      handle.close();
    }
  } catch {
    try {
      return readDateTaken(await new File(uri).bytes());
    } catch {
      return null;
    }
  }
}

/** The largest frame of the given shape, centred (the whole photo when free). */
function startFrame(bw: number, bh: number, ratio: number): Box {
  if (!ratio) return { x: 0, y: 0, w: bw, h: bh };
  let w = bw;
  let h = w / ratio;
  if (h > bh) {
    h = bh;
    w = h * ratio;
  }
  return { x: (bw - w) / 2, y: (bh - h) / 2, w, h };
}

function clamp(v: number, lo: number, hi: number) {
  'worklet';
  return Math.min(hi, Math.max(lo, v));
}

/** The frame after dragging one of its handles by (dx, dy). */
function resized(kind: HandleKind, s: Box, dx: number, dy: number, ratio: number, bw: number, bh: number): Box {
  'worklet';
  const L = kind === 'l' || kind === 'tl' || kind === 'bl';
  const R = kind === 'r' || kind === 'tr' || kind === 'br';
  const T = kind === 't' || kind === 'tl' || kind === 'tr';
  const B = kind === 'b' || kind === 'bl' || kind === 'br';
  const right = s.x + s.w;
  const bottom = s.y + s.h;
  if (!ratio) {
    const left = L ? clamp(s.x + dx, 0, right - MIN_FRAME) : s.x;
    const top = T ? clamp(s.y + dy, 0, bottom - MIN_FRAME) : s.y;
    const r = R ? clamp(right + dx, left + MIN_FRAME, bw) : right;
    const b = B ? clamp(bottom + dy, top + MIN_FRAME, bh) : bottom;
    return { x: left, y: top, w: r - left, h: b - top };
  }
  // A fixed shape: the opposite corner stays put and the frame keeps its shape.
  const ax = L ? right : s.x;
  const ay = T ? bottom : s.y;
  const byX = s.w + (L ? -dx : dx);
  const byY = (s.h + (T ? -dy : dy)) * ratio;
  let w = Math.abs(dx) >= Math.abs(dy) * ratio ? byX : byY;
  const maxW = Math.min(L ? ax : bw - ax, (T ? ay : bh - ay) * ratio);
  const minW = Math.min(maxW, Math.max(MIN_FRAME, MIN_FRAME * ratio));
  w = clamp(w, minW, maxW);
  const h = w / ratio;
  return { x: L ? ax - w : ax, y: T ? ay - h : ay, w, h };
}

/** The crop frame: drag inside to move it, pinch to resize it, or drag a handle. */
function CropFrame({ frame, boxW, boxH, ratio }: { frame: SharedValue<Box>; boxW: number; boxH: number; ratio: number }) {
  const start = useSharedValue<Box>({ x: 0, y: 0, w: 0, h: 0 });

  const move = usePanGesture({
    onBegin: () => start.set(frame.get()),
    onUpdate: (e) => {
      const s = start.get();
      frame.set({ ...s, x: clamp(s.x + e.translationX, 0, boxW - s.w), y: clamp(s.y + e.translationY, 0, boxH - s.h) });
    },
  });

  const pinch = usePinchGesture({
    onBegin: () => start.set(frame.get()),
    onUpdate: (e) => {
      const s = start.get();
      const minK = Math.max(MIN_FRAME / s.w, MIN_FRAME / s.h);
      const k = clamp(e.scale, Math.min(1, minK), Math.min(boxW / s.w, boxH / s.h));
      const w = s.w * k;
      const h = s.h * k;
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      frame.set({ x: clamp(cx - w / 2, 0, boxW - w), y: clamp(cy - h / 2, 0, boxH - h), w, h });
    },
  });

  const gesture = useSimultaneousGestures(move, pinch);

  const frameStyle = useAnimatedStyle(() => {
    const f = frame.get();
    return { left: f.x, top: f.y, width: f.w, height: f.h };
  });
  const topShade = useAnimatedStyle(() => ({ left: 0, top: 0, width: boxW, height: frame.get().y }));
  const bottomShade = useAnimatedStyle(() => {
    const f = frame.get();
    return { left: 0, top: f.y + f.h, width: boxW, height: Math.max(0, boxH - f.y - f.h) };
  });
  const leftShade = useAnimatedStyle(() => {
    const f = frame.get();
    return { left: 0, top: f.y, width: f.x, height: f.h };
  });
  const rightShade = useAnimatedStyle(() => {
    const f = frame.get();
    return { left: f.x + f.w, top: f.y, width: Math.max(0, boxW - f.x - f.w), height: f.h };
  });

  const kinds: HandleKind[] = ratio ? ['tl', 'tr', 'bl', 'br'] : ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'];

  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.shade, topShade]} />
      <Animated.View pointerEvents="none" style={[styles.shade, bottomShade]} />
      <Animated.View pointerEvents="none" style={[styles.shade, leftShade]} />
      <Animated.View pointerEvents="none" style={[styles.shade, rightShade]} />
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.frame, frameStyle]} accessibilityLabel="Crop frame. Drag to move, pinch to resize">
          <View pointerEvents="none" style={[styles.gridLine, { left: '33.33%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
          <View pointerEvents="none" style={[styles.gridLine, { left: '66.66%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
          <View pointerEvents="none" style={[styles.gridLine, { top: '33.33%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
          <View pointerEvents="none" style={[styles.gridLine, { top: '66.66%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
        </Animated.View>
      </GestureDetector>
      {kinds.map((k) => (
        <Handle key={k} kind={k} frame={frame} boxW={boxW} boxH={boxH} ratio={ratio} />
      ))}
    </>
  );
}

const BAR = 3;
const ARM = 22;
const EDGE = 28;

function Handle({ kind, frame, boxW, boxH, ratio }: { kind: HandleKind; frame: SharedValue<Box>; boxW: number; boxH: number; ratio: number }) {
  const start = useSharedValue<Box>({ x: 0, y: 0, w: 0, h: 0 });
  const pan = usePanGesture({
    onBegin: () => start.set(frame.get()),
    onUpdate: (e) => frame.set(resized(kind, start.get(), e.translationX, e.translationY, ratio, boxW, boxH)),
  });

  const L = kind === 'l' || kind === 'tl' || kind === 'bl';
  const R = kind === 'r' || kind === 'tr' || kind === 'br';
  const T = kind === 't' || kind === 'tl' || kind === 'tr';
  const B = kind === 'b' || kind === 'bl' || kind === 'br';

  const place = useAnimatedStyle(() => {
    const f = frame.get();
    const cx = L ? f.x : R ? f.x + f.w : f.x + f.w / 2;
    const cy = T ? f.y : B ? f.y + f.h : f.y + f.h / 2;
    return { left: cx - HANDLE / 2, top: cy - HANDLE / 2 };
  });

  const c = HANDLE / 2;
  // Corners: an L that hugs the corner from inside. Sides: a short bar on the edge.
  const mark =
    kind.length === 2
      ? {
          left: L ? c - BAR / 2 : c + BAR / 2 - ARM,
          top: T ? c - BAR / 2 : c + BAR / 2 - ARM,
          width: ARM,
          height: ARM,
          borderLeftWidth: L ? BAR : 0,
          borderRightWidth: R ? BAR : 0,
          borderTopWidth: T ? BAR : 0,
          borderBottomWidth: B ? BAR : 0,
          borderColor: '#fff',
        }
      : T || B
        ? { left: c - EDGE / 2, top: c - BAR / 2, width: EDGE, height: BAR, backgroundColor: '#fff', borderRadius: BAR }
        : { left: c - BAR / 2, top: c - EDGE / 2, width: BAR, height: EDGE, backgroundColor: '#fff', borderRadius: BAR };

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.handle, place]}>
        <View pointerEvents="none" style={[styles.mark, mark]} />
      </Animated.View>
    </GestureDetector>
  );
}

function BarButton({ label, onPress, strong, disabled }: { label: string; onPress(): void; strong?: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.barButton,
        strong && { backgroundColor: colors.primary },
        { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}
    >
      <Bead color={strong ? colors.primary : DARK_BEAD} />
      <Text style={{ color: strong ? colors.onPrimary : '#fff', fontWeight: strong ? '700' : '400' }}>{label}</Text>
    </Pressable>
  );
}

function ToolButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.tool, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={24} color="#fff" />
      <Text variant="caption" style={styles.white}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  white: { color: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingVertical: space.sm },
  barButton: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999, minWidth: 72, alignItems: 'center' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  shade: { position: 'absolute', backgroundColor: '#000000a6' },
  frame: { position: 'absolute', borderWidth: 1, borderColor: '#ffffffd9' },
  gridLine: { position: 'absolute', backgroundColor: '#ffffff80' },
  handle: { position: 'absolute', width: HANDLE, height: HANDLE },
  mark: { position: 'absolute' },
  panel: { minHeight: 150, justifyContent: 'flex-end' },
  tools: { flexDirection: 'row', justifyContent: 'center', gap: space.xl, paddingTop: space.md },
  hint: { color: '#ffffffb3', textAlign: 'center', paddingHorizontal: space.xl, paddingVertical: space.md },
  tabs: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ffffff33' },
  glassTabs: { marginHorizontal: space.xl, marginBottom: space.sm, borderTopWidth: 0, borderRadius: 999 },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: space.sm },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm },
  resetLink: { marginLeft: 'auto', padding: space.xs },
  sliderRow: { paddingHorizontal: space.lg },
  filter: { alignItems: 'center', gap: 4 },
  thumb: { width: THUMB + 4, height: THUMB + 4, borderRadius: 10, borderWidth: 2, overflow: 'hidden', padding: 0 },
  thumbCanvas: { width: THUMB, height: THUMB },
  tool: { alignItems: 'center', gap: 4, minWidth: 64, paddingVertical: space.xs, borderRadius: radius.photo },
  rowScroll: { flexGrow: 0, flexShrink: 0 },
  row: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, alignItems: 'center' },
  chip: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999 },
});
