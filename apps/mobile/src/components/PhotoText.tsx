// The photo editor's Text tab: text and emoji you can move, pinch, turn and drop in the bin,
// the text composer (fonts, colours, background, alignment) and the emoji panel.
import { space } from '@melo/design';
import {
  AlphaType,
  Canvas,
  ColorMatrix,
  ColorType,
  Group,
  Image as SkiaImage,
  Picture,
  RadialGradient,
  Rect,
  Skia,
  createPicture,
  useImage,
  vec,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  usePinchGesture,
  useRotationGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Bead, DARK_BEAD } from './Glass';
import { Icon } from './Icon';
import { longPress, tick } from '@/lib/feedback';
import { Pressable } from './Pressable';
import { Text } from './ui';
import { EMOJI_GROUPS } from '@/lib/emoji-data';
import { lookMatrix, vignetteAlpha, type Look } from '@/lib/photo-filters';
import {
  COLOURS,
  FONTS,
  REF,
  drawLocal,
  halfSize,
  hitTest,
  layOut,
  type Background,
  type HitBox,
  type Laid,
  type Overlay,
} from '@/lib/photo-overlays';
import { useTheme } from '@/theme/theme';

/** Room kept around the photo inside the stage. */
const PAD = 24;
/** Where the bin sits, from the bottom of the stage. */
const BIN_FROM_BOTTOM = 56;
const BIN_REACH = 48;
/** How close (in points) to the middle before an item snaps to it. */
const SNAP = 8;
/** Emoji cell size in the panel. */
const CELL = 48;
/** Where the vignette starts darkening, and where it is darkest. */
export const VIGNETTE_STOPS = [0.45, 1];

type Live = { id: string; x: number; y: number; scale: number; rotation: number };
type Base = { uri: string; width: number; height: number };

/** What changes an overlay's layout (moving, resizing and turning it don't). */
function styleKey(o: Overlay) {
  return `${o.kind}|${o.text}|${o.font}|${o.color}|${o.background}|${o.bgColor}|${o.align}`;
}

/** Layouts by style, per font provider, so moving one item doesn't lay them all out again. */
const layouts = new WeakMap<object, Map<string, Laid>>();
const NO_FONTS = {};

function laidFor(o: Overlay, fonts: SkTypefaceFontProvider | null) {
  const owner = fonts ?? NO_FONTS;
  let cache = layouts.get(owner);
  if (!cache) {
    cache = new Map();
    layouts.set(owner, cache);
  }
  const key = styleKey(o);
  let laid = cache.get(key);
  if (!laid) {
    if (cache.size > 200) cache.clear();
    laid = layOut(o, fonts);
    cache.set(key, laid);
  }
  return laid;
}

/** Lays out every overlay, reusing layouts whose style hasn't changed. */
export function useLaidOut(items: Overlay[], fonts: SkTypefaceFontProvider | null) {
  return useMemo(() => new Map(items.map((o) => [o.id, laidFor(o, fonts)])), [items, fonts]);
}

/** The photo's size on screen: fitted into the stage with room around it. */
export function fitPhoto(base: { width: number; height: number }, stageW: number, stageH: number) {
  const k = Math.min((stageW - PAD * 2) / base.width, (stageH - PAD * 2) / base.height);
  return { w: Math.max(1, base.width * k), h: Math.max(1, base.height * k) };
}

/** The base photo with the look, plus the overlays, inside a Skia canvas. */
export function PhotoLayers({
  image,
  look,
  items,
  laid,
  live,
  binned = null,
  w,
  h,
}: {
  image: ReturnType<typeof useImage>;
  look: Look;
  items: Overlay[];
  laid: Map<string, Laid>;
  live: SharedValue<Live | null> | null;
  binned?: SharedValue<boolean> | null;
  w: number;
  h: number;
}) {
  const alpha = vignetteAlpha(look);
  return (
    <>
      {image && (
        <SkiaImage image={image} x={0} y={0} width={w} height={h} fit="fill">
          <ColorMatrix matrix={lookMatrix(look)} />
        </SkiaImage>
      )}
      {alpha > 0 && (
        <Rect x={0} y={0} width={w} height={h}>
          <RadialGradient c={vec(w / 2, h / 2)} r={Math.hypot(w, h) / 2} colors={['#00000000', `rgba(0,0,0,${alpha})`]} positions={VIGNETTE_STOPS} />
        </Rect>
      )}
      {items.map((o) => {
        const l = laid.get(o.id);
        return l ? <OverlayDrawing key={o.id} item={o} laid={l} live={live} binned={binned} w={w} h={h} /> : null;
      })}
    </>
  );
}

function OverlayDrawing({
  item,
  laid,
  live,
  binned,
  w,
  h,
}: {
  item: Overlay;
  laid: Laid;
  live: SharedValue<Live | null> | null;
  /** True while the held item is over the bin. */
  binned: SharedValue<boolean> | null;
  w: number;
  h: number;
}) {
  // Only the style changes the drawing; moving reuses the same picture.
  const { kind, background, bgColor } = item;
  const picture = useMemo(() => {
    const m = laid.width + laid.height + 400;
    return createPicture((canvas) => drawLocal(canvas, { kind, background, bgColor }, laid), Skia.XYWHRect(-m, -m, m * 2, m * 2));
  }, [kind, background, bgColor, laid]);
  const still = { id: item.id, x: item.x, y: item.y, scale: item.scale, rotation: item.rotation };
  const transform = useDerivedValue(() => {
    const l = live?.get();
    const held = l !== null && l !== undefined && l.id === still.id;
    const o = held ? l : still;
    // Over the bin, the held item shrinks like it's about to drop in.
    const shrink = held && binned?.get() ? 0.45 : 1;
    return [{ translateX: o.x * w }, { translateY: o.y * h }, { rotate: o.rotation }, { scale: (w / REF) * o.scale * shrink }];
  });
  const opacity = useDerivedValue(() => {
    const l = live?.get();
    return l && l.id === still.id && binned?.get() ? 0.6 : 1;
  });
  return (
    <Group transform={transform} opacity={opacity}>
      <Picture picture={picture} />
    </Group>
  );
}

/**
 * The interactive stage: drag an item to move it, pinch to resize, twist to turn,
 * drag it onto the bin to remove it, tap it to edit. With `picking`, a tap picks a colour.
 */
export function TextStage({
  base,
  look,
  items,
  fonts,
  stageW,
  stageH,
  picking,
  onMove,
  onRemove,
  onEdit,
  onPicked,
}: {
  base: Base;
  look: Look;
  items: Overlay[];
  fonts: SkTypefaceFontProvider | null;
  stageW: number;
  stageH: number;
  picking: boolean;
  onMove(id: string, place: Omit<Live, 'id'>): void;
  onRemove(id: string): void;
  onEdit(id: string): void;
  onPicked(colour: string): void;
}) {
  const image = useImage(base.uri);
  const laid = useLaidOut(items, fonts);
  const { w, h } = fitPhoto(base, stageW, stageH);
  const ox = (stageW - w) / 2;
  const oy = (stageH - h) / 2;
  const binX = stageW / 2;
  const binY = stageH - BIN_FROM_BOTTOM;

  const live = useSharedValue<Live | null>(null);
  const boxes = useSharedValue<HitBox[]>([]);
  const start = useSharedValue({ x: 0, y: 0, scale: 1, rotation: 0 });
  const dragging = useSharedValue(false);
  const overBin = useSharedValue(false);
  const guideX = useSharedValue(0);
  const guideY = useSharedValue(0);

  useEffect(() => {
    boxes.set(
      items.flatMap((o) => {
        const l = laid.get(o.id);
        if (!l) return [];
        const half = halfSize(l);
        return [{ id: o.id, x: o.x, y: o.y, scale: o.scale, rotation: o.rotation, hw: half.w, hh: half.h }];
      }),
    );
  }, [items, laid, boxes]);

  /** Picks the item under a finger (or keeps the one already held) and remembers where it was. */
  const grab = (px: number, py: number) => {
    'worklet';
    const held = live.get();
    if (held && dragging.get()) return held;
    const hit = hitTest(boxes.get(), px - ox, py - oy, w, h);
    if (!hit) {
      live.set(null);
      return null;
    }
    const now = { id: hit.id, x: hit.x, y: hit.y, scale: hit.scale, rotation: hit.rotation };
    live.set(now);
    return now;
  };

  const finish = () => {
    'worklet';
    const l = live.get();
    dragging.set(false);
    guideX.set(withTiming(0));
    guideY.set(withTiming(0));
    if (!l) return;
    if (overBin.get()) {
      overBin.set(false);
      live.set(null);
      scheduleOnRN(onRemove, l.id);
    } else {
      scheduleOnRN(onMove, l.id, { x: l.x, y: l.y, scale: l.scale, rotation: l.rotation });
    }
  };

  const pan = usePanGesture({
    minPointers: 1,
    maxPointers: 2,
    // Start moving almost at once (a tap still edits; it moves less than this).
    minDistance: 3,
    enabled: !picking,
    onBegin: (e) => {
      const l = grab(e.x, e.y);
      if (l) start.set({ x: l.x, y: l.y, scale: l.scale, rotation: l.rotation });
    },
    onActivate: () => {
      if (live.get()) dragging.set(true);
    },
    onUpdate: (e) => {
      const l = live.get();
      if (!l) return;
      const s = start.get();
      let x = s.x + e.translationX / w;
      let y = s.y + e.translationY / h;
      const snapX = Math.abs(x - 0.5) * w < SNAP;
      const snapY = Math.abs(y - 0.5) * h < SNAP;
      if (snapX) x = 0.5;
      if (snapY) y = 0.5;
      // A light tick when it lines up with the middle or reaches the bin.
      if ((snapX && guideX.get() < 1) || (snapY && guideY.get() < 1)) scheduleOnRN(tick);
      guideX.set(snapX ? 1 : 0);
      guideY.set(snapY ? 1 : 0);
      const inBin = Math.hypot(e.x - binX, e.y - binY) < BIN_REACH;
      if (inBin && !overBin.get()) scheduleOnRN(longPress);
      overBin.set(inBin);
      live.set({ ...l, x, y });
    },
    onDeactivate: () => finish(),
    onFinalize: () => {
      dragging.set(false);
      overBin.set(false);
    },
  });

  const pinch = usePinchGesture({
    enabled: !picking,
    onBegin: () => {
      // The first finger (the pan) already picked the item.
      const l = live.get();
      if (l) start.set({ ...start.get(), scale: l.scale });
    },
    onUpdate: (e) => {
      const l = live.get();
      if (l) live.set({ ...l, scale: Math.min(8, Math.max(0.2, start.get().scale * e.scale)) });
    },
    onDeactivate: () => {
      if (!dragging.get()) finish();
    },
  });

  const rotate = useRotationGesture({
    enabled: !picking,
    onBegin: () => {
      const l = live.get();
      if (l) start.set({ ...start.get(), rotation: l.rotation });
    },
    onUpdate: (e) => {
      const l = live.get();
      if (l) live.set({ ...l, rotation: start.get().rotation + e.rotation });
    },
    onDeactivate: () => {
      if (!dragging.get()) finish();
    },
  });

  const tap = useTapGesture({
    runOnJS: true,
    onActivate: (e) => {
      const px = e.x - ox;
      const py = e.y - oy;
      if (picking) {
        if (px >= 0 && py >= 0 && px <= w && py <= h) onPicked(colourAt(image, look, px / w, py / h));
        return;
      }
      const hit = hitTest(boxes.get(), px, py, w, h);
      if (hit) onEdit(hit.id);
    },
  });

  const gesture = useCompetingGestures(useSimultaneousGestures(pan, pinch, rotate), tap);

  const binStyle = useAnimatedStyle(() => ({
    opacity: withTiming(dragging.get() ? 1 : 0, { duration: 150 }),
    transform: [{ scale: withTiming(overBin.get() ? 1.25 : 1, { duration: 120 }) }],
    backgroundColor: overBin.get() ? '#E53935' : '#0009',
  }));
  const vGuide = useAnimatedStyle(() => ({ opacity: guideX.get() }));
  const hGuide = useAnimatedStyle(() => ({ opacity: guideY.get() }));

  return (
    <GestureDetector gesture={gesture}>
      <View style={StyleSheet.absoluteFill} accessibilityLabel="Photo with text and emoji. Drag to move, pinch to resize, tap text to edit">
        <Canvas style={{ position: 'absolute', left: ox, top: oy, width: w, height: h }}>
          <PhotoLayers image={image} look={look} items={items} laid={laid} live={live} binned={overBin} w={w} h={h} />
        </Canvas>
        <Animated.View pointerEvents="none" style={[styles.guide, { left: ox + w / 2, top: oy, height: h, width: 1 }, vGuide]} />
        <Animated.View pointerEvents="none" style={[styles.guide, { top: oy + h / 2, left: ox, width: w, height: 1 }, hGuide]} />
        <Animated.View pointerEvents="none" style={[styles.bin, { left: binX - 26, top: binY - 26 }, binStyle]}>
          <Icon name="trash" size={24} color="#fff" />
        </Animated.View>
        {picking && (
          <View pointerEvents="none" style={styles.pickHint}>
            <Text variant="caption" style={{ color: '#fff' }}>
              Tap the photo to pick a colour
            </Text>
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

/** The colour of the photo (with the look) at a point given as fractions of its size. */
function colourAt(image: ReturnType<typeof useImage>, look: Look, fx: number, fy: number): string {
  if (!image) return '#FFFFFF';
  const x = Math.min(image.width() - 1, Math.max(0, Math.floor(fx * image.width())));
  const y = Math.min(image.height() - 1, Math.max(0, Math.floor(fy * image.height())));
  const px = image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) return '#FFFFFF';
  const rgb = [px[0] / 255, px[1] / 255, px[2] / 255];
  const m = lookMatrix(look);
  const out = [0, 1, 2].map((r) => m[r * 5] * rgb[0] + m[r * 5 + 1] * rgb[1] + m[r * 5 + 2] * rgb[2] + m[r * 5 + 3] + m[r * 5 + 4]);
  return `#${out.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

const BACKGROUNDS: { key: Background; label: string }[] = [
  { key: 'none', label: 'No box' },
  { key: 'solid', label: 'Box' },
  { key: 'soft', label: 'See-through' },
];

/**
 * Typing and styling text, over a dimmed photo: font, text colour, background
 * colour and style, alignment. Done with empty text removes it.
 */
export function TextComposer({
  item,
  onDone,
  onPickColour,
}: {
  item: Overlay;
  onDone(item: Overlay): void;
  /** Hides the composer so a colour can be picked from the photo for the text or its box. */
  onPickColour(item: Overlay, target: 'text' | 'box'): void;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [draft, setDraft] = useState(item);
  const [target, setTarget] = useState<'text' | 'box'>('text');
  const font = FONTS.find((f) => f.key === draft.font) ?? FONTS[0];
  const boxed = draft.background !== 'none';
  const shownColour = target === 'text' ? draft.color : draft.bgColor;

  function setColour(c: string) {
    setDraft((d) => (target === 'text' ? { ...d, color: c } : { ...d, bgColor: c }));
  }

  function setBackground(b: Background) {
    setDraft((d) => {
      // A white box behind white text would hide it: switch the text to black.
      const clash = b !== 'none' && d.color.toUpperCase() === d.bgColor.toUpperCase();
      return { ...d, background: b, color: clash ? (d.bgColor.toUpperCase() === '#000000' ? '#FFFFFF' : '#000000') : d.color };
    });
    if (b !== 'none') setTarget('box');
    else setTarget('text');
  }

  const nextAlign = draft.align === 'center' ? 'left' : draft.align === 'left' ? 'right' : 'center';
  const boxColour = draft.background === 'soft' ? `${draft.bgColor}8C` : draft.bgColor;

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.composer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.composerTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Alignment: ${draft.align}. Tap to change`}
          onPress={() => setDraft((d) => ({ ...d, align: nextAlign }))}
          style={styles.roundButton}
        >
          <AlignGlyph align={draft.align} />
        </Pressable>
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          {BACKGROUNDS.map((b) => (
            <SmallChip key={b.key} label={b.label} on={draft.background === b.key} onPress={() => setBackground(b.key)} />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          onPress={() => onDone(draft)}
          hitSlop={8}
          style={[styles.doneButton, { backgroundColor: colors.primary }]}
        >
          <Bead color={colors.primary} />
          <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>Done</Text>
        </Pressable>
      </View>

      <View style={styles.composerMiddle}>
        <View style={[styles.inputBox, boxed && { backgroundColor: boxColour }, { alignSelf: draft.align === 'left' ? 'flex-start' : draft.align === 'right' ? 'flex-end' : 'center' }]}>
          <TextInput
            value={draft.text}
            onChangeText={(text) => setDraft((d) => ({ ...d, text }))}
            autoFocus
            multiline
            placeholder="Type something"
            placeholderTextColor="#ffffff80"
            selectionColor={colors.primary}
            accessibilityLabel="Text on the photo"
            style={[
              styles.input,
              {
                color: draft.color,
                fontFamily: font.rn,
                textAlign: draft.align,
                textShadowColor: font.glow ? draft.color : undefined,
                textShadowRadius: font.glow ? 12 : 0,
              },
            ]}
          />
        </View>
      </View>

      <View style={{ gap: space.sm, paddingBottom: space.sm }}>
        {boxed && (
          <View style={{ flexDirection: 'row', gap: space.xs, paddingHorizontal: space.lg }}>
            <SmallChip label="Text colour" on={target === 'text'} onPress={() => setTarget('text')} />
            <SmallChip label="Box colour" on={target === 'box'} onPress={() => setTarget('box')} />
          </View>
        )}
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatches}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pick a colour from the photo"
            onPress={() => onPickColour(draft, target)}
            style={[styles.swatch, styles.dropper]}
          >
            <Icon name="dropper" size={18} color="#fff" />
          </Pressable>
          {COLOURS.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="button"
              accessibilityLabel={`Colour ${c}`}
              accessibilityState={{ selected: shownColour.toUpperCase() === c }}
              onPress={() => setColour(c)}
              style={[styles.swatch, { backgroundColor: c, borderColor: shownColour.toUpperCase() === c ? colors.primary : '#fff' }]}
            />
          ))}
        </ScrollView>
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatches}>
          {FONTS.map((f) => (
            <Pressable
              key={f.key}
              accessibilityRole="button"
              accessibilityLabel={`Font ${f.name}`}
              accessibilityState={{ selected: f.key === draft.font }}
              onPress={() => setDraft((d) => ({ ...d, font: f.key }))}
              style={[styles.fontChip, { backgroundColor: f.key === draft.font ? '#fff' : '#ffffff26' }]}
            >
              <Bead color={f.key === draft.font ? '#FFFFFF' : DARK_BEAD} />
              <Text style={{ fontFamily: f.rn, color: f.key === draft.font ? '#000' : '#fff', fontSize: 15 }}>{f.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function AlignGlyph({ align }: { align: 'left' | 'center' | 'right' }) {
  const widths = [18, 12, 16];
  return (
    <View style={{ gap: 3, alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center', width: 18 }}>
      {widths.map((wd, i) => (
        <View key={i} style={{ width: wd, height: 2, borderRadius: 1, backgroundColor: '#fff' }} />
      ))}
    </View>
  );
}

function SmallChip({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.smallChip, { backgroundColor: on ? '#fff' : '#ffffff26' }]}
    >
      <Bead color={on ? '#FFFFFF' : DARK_BEAD} />
      <Text variant="caption" style={{ color: on ? '#000' : '#fff' }}>
        {label}
      </Text>
    </Pressable>
  );
}

interface EmojiItem {
  e: string;
  name: string;
}

let parsed: { label: string; items: EmojiItem[] }[] | null = null;
function emojiGroups() {
  parsed ??= EMOJI_GROUPS.map(([label, packed]) => ({
    label,
    items: packed.split('\u0002').map((pair) => {
      const [e, name] = pair.split('\u0001');
      return { e, name };
    }),
  }));
  return parsed;
}

/** Emoji by category, with search by name. */
export function EmojiPanel({ onPick, onClose }: { onPick(emoji: string): void; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const groups = emojiGroups();
  const [group, setGroup] = useState(0);
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    if (words.length === 0) return groups[group]?.items ?? [];
    return groups.flatMap((g) => g.items).filter((it) => words.every((w) => it.name.includes(w)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, query]);
  const columns = Math.max(6, Math.floor((screen.width - space.lg * 2) / CELL));

  return (
    <View style={[styles.emojiSheet, { height: screen.height * 0.6, paddingBottom: insets.bottom }]}>
      <View style={styles.emojiTop}>
        <View style={styles.search}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search emoji"
            placeholderTextColor="#ffffff80"
            style={styles.searchInput}
            accessibilityLabel="Search emoji"
          />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close emoji" onPress={onClose} hitSlop={8} style={styles.roundButton}>
          <Icon name="close" size={20} color="#fff" />
        </Pressable>
      </View>
      {words.length === 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={styles.swatches}>
          {groups.map((g, i) => (
            <SmallChip key={g.label} label={g.label} on={i === group} onPress={() => setGroup(i)} />
          ))}
        </ScrollView>
      )}
      <FlatList
        key={columns}
        data={shown}
        numColumns={columns}
        keyExtractor={(it) => it.e}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: space.lg }}
        initialNumToRender={columns * 6}
        maxToRenderPerBatch={columns * 4}
        windowSize={5}
        removeClippedSubviews
        getItemLayout={(_, index) => ({ length: CELL, offset: CELL * Math.floor(index / columns), index })}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={item.name} onPress={() => onPick(item.e)} style={styles.emojiCell}>
            <Text style={styles.emoji}>{item.e}</Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text variant="caption" style={{ color: '#ffffffb3', textAlign: 'center', marginTop: space.lg }}>
            No emoji match “{query.trim()}”.
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { position: 'absolute', backgroundColor: '#FFE14D' },
  bin: { position: 'absolute', width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  pickHint: { position: 'absolute', top: space.sm, alignSelf: 'center', backgroundColor: '#000a', paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: 999 },
  composer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#000000c0' },
  composerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingVertical: space.sm },
  composerMiddle: { flex: 1, justifyContent: 'center', paddingHorizontal: space.lg },
  inputBox: { borderRadius: 12, paddingHorizontal: space.md, paddingVertical: space.xs, maxWidth: '100%' },
  input: { fontSize: 30, minWidth: 40, padding: 0 },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff26' },
  doneButton: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999 },
  smallChip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: 999 },
  swatches: { gap: space.sm, paddingHorizontal: space.lg, alignItems: 'center' },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 2 },
  dropper: { alignItems: 'center', justifyContent: 'center', borderColor: '#fff', backgroundColor: '#ffffff26' },
  fontChip: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999 },
  emojiSheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#1b1b1f', borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: space.sm, paddingTop: space.md },
  emojiTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  search: { flex: 1, backgroundColor: '#ffffff1a', borderRadius: 999, paddingHorizontal: space.md },
  searchInput: { color: '#fff', paddingVertical: space.sm, fontSize: 16 },
  emojiCell: { width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 30, lineHeight: 38 },
});
