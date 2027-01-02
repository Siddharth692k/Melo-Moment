import { fonts } from '@melo/design';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { useTheme } from '@/theme/theme';
import { tick } from '@/lib/feedback';

// The app's sliders: a thin line with small solid dots and a 48pt touch area.
//
// Dragging only moves the dot (and shows a small bubble with the value above it); the
// new value is applied once, on release. Applying on every finger movement re-rendered
// whole screens and restarted audio dozens of times a second, which felt laggy.
// A tap jumps straight to that point.
//
// Gestures activate on horizontal drags only (activeOffsetX / failOffsetY), so the screen
// still scrolls vertically over a slider. Gesture configs are written inline: the worklets
// Babel plugin doesn't accept spreads in them.

const DOT = 16;
/** The slider dot size: the track runs from half a dot in from each side. */
export const SLIDER_DOT = DOT;
const RAIL = 3;
/** The wide knob of the Glass style. */
const PILL = 28;
const TOUCH = 48;
const BUBBLE_W = 64;

interface Common {
  min: number;
  max: number;
  /** Values snap to this step. */
  step?: number;
  color: string;
  /** Screen-reader label, e.g. "Song volume". */
  label: string;
  /** How a value is shown and read out, e.g. ms → "1:20". */
  format(v: number): string;
  /** Overrides for screens with their own colours (the always-dark player). */
  railColor?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snap = (v: number, step: number, min: number) => min + Math.round((v - min) / step) * step;

/** Track geometry: x inside the track ↔ value. */
function useTrack(min: number, max: number, step: number, dot = DOT) {
  const [width, setWidth] = useState(0);
  const usable = Math.max(1, width - dot);
  const toValue = (x: number) => clamp(snap(min + ((x - dot / 2) / usable) * (max - min), step, min), min, max);
  const toX = (v: number) => (max > min ? ((v - min) / (max - min)) * usable : 0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  return { toValue, toX, onLayout, width };
}

const railStyle = { left: DOT / 2, right: DOT / 2 };

/** The value bubble shown above a dot while dragging. */
function Bubble({ x, width, text, dot = DOT }: { x: number; width: number; text: string; dot?: number }) {
  const { colors } = useTheme();
  const left = clamp(x + dot / 2 - BUBBLE_W / 2, 0, Math.max(0, width - BUBBLE_W));
  return (
    <View pointerEvents="none" style={[styles.bubble, { left, backgroundColor: colors.text }]}>
      <Text style={[styles.bubbleText, { color: colors.background }]}>{text}</Text>
    </View>
  );
}

/** One dot: volume, voice start time, seek bars. */
export function Slider({
  value,
  onChange,
  min,
  max,
  step = 1,
  color,
  label,
  format,
  railColor,
  onSliding,
  pill,
}: Common & { /** The Glass style's: a thicker line with a wide white knob. */ pill?: boolean; value: number; onChange(v: number): void; /** Every new value while dragging, for live previews. */ onSliding?(v: number): void }) {
  const { colors } = useTheme();
  const t = useTrack(min, max, step, pill ? PILL : DOT);
  // While dragging, the dot follows the finger instead of `value`.
  const [dragging, setDragging] = useState<number | null>(null);
  const last = useRef(0);

  const dragTo = (x: number) => {
    const v = t.toValue(x);
    if (v !== last.current) {
      tick();
      onSliding?.(v);
    }
    last.current = v;
    setDragging(last.current);
  };

  const pan = usePanGesture({
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    runOnJS: true,
    onActivate: (e) => dragTo(e.x),
    onUpdate: (e) => dragTo(e.x),
    onDeactivate: () => {
      onChange(last.current);
      setDragging(null);
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: (e) => onChange(t.toValue(e.x)) });
  const gesture = useCompetingGestures(pan, tap);

  const shown = dragging ?? value;
  const bigStep = (max - min) / 10;
  const onAction = (e: AccessibilityActionEvent) => {
    const d = e.nativeEvent.actionName === 'increment' ? bigStep : -bigStep;
    onChange(clamp(snap(value + d, step, min), min, max));
  };
  const x = t.toX(shown);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.track}
        onLayout={t.onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: format(shown) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAction}
      >
        {pill ? (
          <>
            <View style={[styles.pillRail, { right: 0, backgroundColor: railColor ?? colors.border }]} />
            <View style={[styles.pillRail, { width: x + PILL / 2, backgroundColor: color }]} />
            <View style={[styles.pill, { left: x, backgroundColor: color }, dragging !== null && styles.dotActive]} />
          </>
        ) : (
          <>
            <View style={[styles.rail, railStyle, { backgroundColor: railColor ?? colors.border }]} />
            <View style={[styles.rail, railStyle, { right: undefined, width: x, backgroundColor: color }]} />
            <View style={[styles.dot, { left: x, backgroundColor: color }, dragging !== null && styles.dotActive]} />
          </>
        )}
        {dragging !== null && <Bubble x={x} width={t.width} text={format(dragging)} dot={pill ? PILL : DOT} />}
      </View>
    </GestureDetector>
  );
}

/** Two dots: trim start and end. Keeps at least `minGap` between them. */
export function RangeSlider({
  start,
  end,
  onChange,
  min,
  max,
  step = 1,
  minGap = 1000,
  color,
  label,
  format,
  railColor,
  onSliding,
}: Common & { start: number; end: number; minGap?: number; onChange(start: number, end: number): void; /** The range while dragging, for live previews. */ onSliding?(start: number, end: number): void }) {
  const { colors } = useTheme();
  const t = useTrack(min, max, step);
  // Only read in gesture callbacks: which dot this drag moves, and where it is.
  const which = useRef<'start' | 'end'>('start');
  const last = useRef({ start, end });
  const [dragging, setDragging] = useState<{ start: number; end: number; which: 'start' | 'end' } | null>(null);

  const nearest = (x: number) => {
    const c = x - DOT / 2;
    which.current = Math.abs(c - t.toX(start)) <= Math.abs(c - t.toX(end)) ? 'start' : 'end';
    last.current = { start, end };
  };
  const place = (x: number) => {
    const v = t.toValue(x);
    const cur = last.current;
    last.current =
      which.current === 'start'
        ? { start: Math.min(v, cur.end - minGap), end: cur.end }
        : { start: cur.start, end: Math.max(v, cur.start + minGap) };
    if (last.current.start !== cur.start || last.current.end !== cur.end) tick();
  };
  const show = () => {
    setDragging({ ...last.current, which: which.current });
    onSliding?.(last.current.start, last.current.end);
  };

  const pan = usePanGesture({
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    runOnJS: true,
    // Grab whichever dot is closer to the finger.
    onBegin: (e) => nearest(e.x),
    onActivate: (e) => {
      place(e.x);
      show();
    },
    onUpdate: (e) => {
      place(e.x);
      show();
    },
    onDeactivate: () => {
      onChange(last.current.start, last.current.end);
      setDragging(null);
    },
  });
  // A tap moves the nearer dot straight to that point.
  const tap = useTapGesture({
    runOnJS: true,
    onActivate: (e) => {
      nearest(e.x);
      place(e.x);
      onChange(last.current.start, last.current.end);
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const s = dragging?.start ?? start;
  const en = dragging?.end ?? end;
  const xs = t.toX(s);
  const xe = t.toX(en);
  const bigStep = Math.max(step, (max - min) / 20);
  const handleProps = (h: 'start' | 'end') => ({
    accessible: true,
    accessibilityRole: 'adjustable' as const,
    accessibilityLabel: `${label}, ${h}`,
    accessibilityValue: { text: format(h === 'start' ? start : end) },
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
    onAccessibilityAction: (e: AccessibilityActionEvent) => {
      const d = e.nativeEvent.actionName === 'increment' ? bigStep : -bigStep;
      if (h === 'start') onChange(clamp(snap(start + d, step, min), min, end - minGap), end);
      else onChange(start, clamp(snap(end + d, step, min), start + minGap, max));
    },
  });
  const active = dragging?.which ?? null;

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.track} onLayout={t.onLayout}>
        <View style={[styles.rail, railStyle, { backgroundColor: railColor ?? colors.border }]} />
        <View style={[styles.rail, { left: xs + DOT / 2, width: Math.max(0, xe - xs), backgroundColor: color }]} />
        <View style={[styles.dot, { left: xs, backgroundColor: color }, active === 'start' && styles.dotActive]} {...handleProps('start')} />
        <View style={[styles.dot, { left: xe, backgroundColor: color }, active === 'end' && styles.dotActive]} {...handleProps('end')} />
        {dragging && <Bubble x={active === 'start' ? xs : xe} width={t.width} text={format(active === 'start' ? s : en)} />}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: { height: TOUCH, justifyContent: 'center' },
  rail: { position: 'absolute', height: RAIL, borderRadius: RAIL / 2 },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2, top: (TOUCH - DOT) / 2 },
  pillRail: { position: 'absolute', left: 0, height: 6, borderRadius: 3 },
  pill: { position: 'absolute', width: PILL, height: 19, borderRadius: 10, top: (TOUCH - 19) / 2 },
  // A little bigger under the finger, so you can see which dot you hold.
  dotActive: { transform: [{ scale: 1.35 }] },
  bubble: {
    position: 'absolute',
    top: -20,
    width: BUBBLE_W,
    paddingVertical: 3,
    borderRadius: 8,
    alignItems: 'center',
  },
  bubbleText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
});
