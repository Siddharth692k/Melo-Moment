import { radius, space } from '@melo/design';
import { readDateTaken } from '@melo/core';
import { Image } from 'expo-image';
import { File, FileMode } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from './Dialog';
import { Icon, type IconName } from './Icon';
import type { PickedPhoto } from './MemoryEditor';
import { Pressable } from './Pressable';
import { Text } from './ui';
import { useTheme } from '@/theme/theme';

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

type Rect = { x: number; y: number; w: number; h: number };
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
  /** A smaller copy for the screen. */
  preview: string;
  width: number;
  height: number;
  takenAt: string | null;
}

/**
 * Full-screen photo editor: crop (free or a fixed shape), rotate and flip.
 * Done saves a new JPEG and hands it back; the original file is left as it was.
 */
export function PhotoEditor({ photo, onDone, onClose }: { photo: PickedPhoto | null; onDone(edited: PickedPhoto): void; onClose(): void }) {
  return (
    <Modal visible={photo !== null} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* Modals render outside the app's root view, so they need their own gesture root. */}
      <GestureHandlerRootView style={styles.fill}>
        <StatusBar style="light" />
        {photo && <EditorBody key={photo.uri} photo={photo} onDone={onDone} onClose={onClose} />}
      </GestureHandlerRootView>
    </Modal>
  );
}

function EditorBody({ photo, onDone, onClose }: { photo: PickedPhoto; onDone(edited: PickedPhoto): void; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Clockwise turn applied first, then a left-right mirror (as seen on screen). */
  const [rotation, setRotation] = useState(0);
  const [mirrored, setMirrored] = useState(false);
  const [shape, setShape] = useState('free');
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const frame = useSharedValue<Rect>({ x: 0, y: 0, w: 0, h: 0 });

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
        if (live) setLoaded({ full, preview: preview.uri, width: full.width, height: full.height, takenAt });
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

  // A new shape, a turn, or a new screen size starts the frame over.
  useEffect(() => {
    if (boxW > 0 && boxH > 0) frame.set(startFrame(boxW, boxH, ratio));
  }, [boxW, boxH, ratio, frame]);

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
    setRotation(0);
    setMirrored(false);
    setShape('free');
    if (boxW > 0) frame.set(startFrame(boxW, boxH, 0));
  }

  /** The crop in the turned photo's pixels, or null when the whole photo is kept. */
  function cropPixels() {
    if (!loaded || boxW <= 0) return null;
    const f = frame.get();
    const whole = f.x < 1 && f.y < 1 && f.w > boxW - 1 && f.h > boxH - 1;
    if (whole) return null;
    const scale = imgW / boxW;
    const originX = Math.max(0, Math.round(f.x * scale));
    const originY = Math.max(0, Math.round(f.y * scale));
    return {
      originX,
      originY,
      width: Math.max(1, Math.min(imgW - originX, Math.round(f.w * scale))),
      height: Math.max(1, Math.min(imgH - originY, Math.round(f.h * scale))),
    };
  }

  const changed = () => rotation !== 0 || mirrored || cropPixels() !== null;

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
      const crop = cropPixels();
      let work = ImageManipulator.manipulate(loaded.full);
      if (rotation) work = work.rotate(rotation);
      if (mirrored) work = work.flip('horizontal');
      if (crop) work = work.crop(crop);
      const rendered = await work.renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
      rendered.release();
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
      <View style={styles.header}>
        <BarButton label="Cancel" onPress={cancel} />
        <Text variant="title" style={styles.white}>
          Edit photo
        </Text>
        <BarButton label="Done" strong onPress={done} disabled={!loaded || saving} />
      </View>

      <View style={styles.stage} onLayout={onStage}>
        {loaded && boxW > 0 && (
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
        {(!loaded || saving) && !failed && <ActivityIndicator color="#fff" size="large" style={StyleSheet.absoluteFill} />}
        {failed && (
          <Text style={[styles.white, { textAlign: 'center', paddingHorizontal: space.xl }]}>{failed}</Text>
        )}
      </View>

      <View style={styles.tools}>
        <ToolButton icon="rotate" label="Rotate" onPress={rotateLeft} disabled={!loaded} />
        <ToolButton icon="flip" label="Flip" onPress={mirror} disabled={!loaded} />
        <ToolButton icon="reset" label="Reset" onPress={reset} disabled={!loaded} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shapesScroll} contentContainerStyle={styles.shapes}>
        {SHAPES.map((s) => {
          const on = s.key === shape;
          return (
            <Pressable
              key={s.key}
              accessibilityRole="button"
              accessibilityLabel={`Crop shape ${s.label}`}
              accessibilityState={{ selected: on }}
              onPress={() => setShape(s.key)}
              style={[styles.chip, { backgroundColor: on ? colors.primary : '#ffffff1f' }]}
            >
              <Text variant="caption" style={{ color: on ? colors.onPrimary : '#fff' }}>
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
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
function startFrame(bw: number, bh: number, ratio: number): Rect {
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
function resized(kind: HandleKind, s: Rect, dx: number, dy: number, ratio: number, bw: number, bh: number): Rect {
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
function CropFrame({ frame, boxW, boxH, ratio }: { frame: SharedValue<Rect>; boxW: number; boxH: number; ratio: number }) {
  const start = useSharedValue<Rect>({ x: 0, y: 0, w: 0, h: 0 });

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

function Handle({ kind, frame, boxW, boxH, ratio }: { kind: HandleKind; frame: SharedValue<Rect>; boxW: number; boxH: number; ratio: number }) {
  const start = useSharedValue<Rect>({ x: 0, y: 0, w: 0, h: 0 });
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
  tools: { flexDirection: 'row', justifyContent: 'center', gap: space.xl, paddingTop: space.md },
  tool: { alignItems: 'center', gap: 4, minWidth: 64, paddingVertical: space.xs, borderRadius: radius.photo },
  shapesScroll: { flexGrow: 0, flexShrink: 0 },
  shapes: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  chip: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999 },
});
