import { radius, space } from '@melo/design';
import { Image } from 'expo-image';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Bead } from './Glass';
import { Pressable } from './Pressable';
import { Text } from './ui';
import { tick } from '@/lib/feedback';
import { formatDuration } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import { MeloStore } from '../../modules/melo-store';

/** Width and gap of one waveform bar, in points. */
const BAR = 3;
const GAP = 2;
const HEIGHT = 64;
const LENGTHS = [15_000, 30_000, 60_000];
/** Loudness slices read per song. */
const SLICES = 400;

const waveforms = new Map<string, number[]>();

/** The loudness of an audio file in slices (0..1), read on the phone once and kept; null while reading. */
export function useWaveform(uri: string): number[] | null {
  const [peaks, setPeaks] = useState<{ uri: string; p: number[] } | null>(() => (waveforms.has(uri) ? { uri, p: waveforms.get(uri)! } : null));
  useEffect(() => {
    if (!uri || waveforms.has(uri) || !MeloStore?.waveform) return;
    let live = true;
    MeloStore.waveform(uri, SLICES)
      .then((p) => {
        waveforms.set(uri, p);
        if (live) setPeaks({ uri, p });
      })
      .catch(() => {
        // Without a waveform the bars stay even; the pickers still work.
      });
    return () => {
      live = false;
    };
  }, [uri]);
  return peaks?.uri === uri ? peaks.p : (waveforms.get(uri) ?? null);
}

/** Width of the grab bars on the window's edges, and how close counts as "on the edge". */
const EDGE = 14;
const EDGE_REACH = 28;

type PartProps = {
  uri: string;
  durationMs: number;
  startMs: number;
  endMs: number;
  color: string;
  onChange(startMs: number, endMs: number): void;
  /** After a change settles: play the new part. */
  onSettled(): void;
  /** The longest part allowed (any length without it). */
  maxMs?: number;
  /** Pictures along a video, shown instead of a waveform. */
  frames?: string[];
};

/**
 * The whole recording's waveform with a highlighted window over the part that plays.
 * Drag an edge to trim that end, or the middle to move the window; it plays when you let go.
 */
function PartStrip({ uri, durationMs, startMs, endMs, color, onChange, onSettled, maxMs, frames, label }: PartProps & { label: string }) {
  const { colors } = useTheme();
  const peaks = useWaveform(frames ? '' : uri);
  const [width, setWidth] = useState(0);
  const [live, setLive] = useState<{ start: number; end: number } | null>(null);
  // Only read in gesture callbacks: what this drag moves, and where it began.
  const grab = useRef<{ mode: 'start' | 'end' | 'move'; x: number; start: number; end: number }>({ mode: 'move', x: 0, start: startMs, end: endMs });
  const lastSecond = useRef(-1);
  const liveRef = useRef<{ start: number; end: number } | null>(null);

  const total = Math.max(1, durationMs);
  const minGap = Math.min(1000, total);
  const maxGap = Math.max(minGap, maxMs ?? total);
  const inner = Math.max(0, width - EDGE * 2);
  const toX = (ms: number) => EDGE + (ms / total) * inner;
  const toMs = (dx: number) => (inner > 0 ? (dx / inner) * total : 0);
  const snap = (ms: number) => Math.round(ms / 100) * 100;

  const s = live?.start ?? startMs;
  const e = live?.end ?? endMs;

  const paths = useMemo(() => {
    if (inner <= 0) return null;
    const count = Math.max(1, Math.floor(inner / (BAR + GAP)));
    const kept = Skia.PathBuilder.Make();
    const cut = Skia.PathBuilder.Make();
    for (let i = 0; i < count; i++) {
      const at = peaks && peaks.length ? peaks[Math.min(peaks.length - 1, Math.floor((i / count) * peaks.length))] : 0.35;
      const h = Math.max(4, at * (HEIGHT - 12));
      const t = ((i + 0.5) / count) * total;
      (t >= s && t <= e ? kept : cut).addRRect(Skia.RRectXY(Skia.XYWHRect(EDGE + i * (BAR + GAP), (HEIGHT - h) / 2, BAR, h), 1.5, 1.5));
    }
    return { kept: kept.detach(), cut: cut.detach() };
  }, [inner, peaks, total, s, e]);

  function begin(x: number) {
    const xs = toX(startMs);
    const xe = toX(endMs);
    const nearStart = Math.abs(x - xs);
    const nearEnd = Math.abs(x - xe);
    let mode: 'start' | 'end' | 'move';
    // A narrow window: grabbing inside it moves it, the edges are reached just outside.
    if (x > xs + EDGE_REACH / 2 && x < xe - EDGE_REACH / 2) mode = 'move';
    else if (Math.min(nearStart, nearEnd) <= EDGE_REACH) mode = nearStart <= nearEnd ? 'start' : 'end';
    else if (x > xs && x < xe) mode = 'move';
    else mode = x < xs ? 'start' : 'end';
    grab.current = { mode, x, start: startMs, end: endMs };
    lastSecond.current = -1;
    liveRef.current = null;
  }

  function drag(x: number) {
    const g = grab.current;
    const d = toMs(x - g.x);
    let ns = g.start;
    let ne = g.end;
    if (g.mode === 'start') ns = Math.max(0, g.end - maxGap, Math.min(snap(g.start + d), g.end - minGap));
    else if (g.mode === 'end') ne = Math.min(total, g.start + maxGap, Math.max(snap(g.end + d), g.start + minGap));
    else {
      const len = g.end - g.start;
      ns = Math.max(0, Math.min(snap(g.start + d), total - len));
      ne = ns + len;
    }
    // A light tick each whole second the moving edge passes.
    const sec = Math.floor((g.mode === 'end' ? ne : ns) / 1000);
    if (sec !== lastSecond.current) {
      if (lastSecond.current >= 0) tick();
      lastSecond.current = sec;
    }
    liveRef.current = { start: ns, end: ne };
    setLive(liveRef.current);
  }

  function finish() {
    const cur = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (cur && (cur.start !== startMs || cur.end !== endMs)) onChange(cur.start, cur.end);
    onSettled();
  }

  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    runOnJS: true,
    onBegin: (ev) => begin(ev.x),
    onActivate: (ev) => drag(ev.x),
    onUpdate: (ev) => drag(ev.x),
    onDeactivate: () => finish(),
  });

  const xs = toX(s);
  const xe = toX(e);
  const bigStep = Math.max(100, snap(total / 20));
  const edgeA11y = (h: 'start' | 'end') => ({
    accessible: true,
    accessibilityRole: 'adjustable' as const,
    accessibilityLabel: `${label}, ${h}`,
    accessibilityValue: { text: formatDuration(h === 'start' ? startMs : endMs) },
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
    onAccessibilityAction: (ev: AccessibilityActionEvent) => {
      const d = ev.nativeEvent.actionName === 'increment' ? bigStep : -bigStep;
      if (h === 'start') onChange(Math.max(0, endMs - maxGap, Math.min(startMs + d, endMs - minGap)), endMs);
      else onChange(startMs, Math.min(total, startMs + maxGap, Math.max(endMs + d, startMs + minGap)));
    },
  });

  return (
    <View style={{ gap: space.sm }}>
      <GestureDetector gesture={pan}>
        <View onLayout={(ev) => setWidth(ev.nativeEvent.layout.width)} style={styles.strip}>
          {frames && (
            <View pointerEvents="none" style={[styles.frames, { backgroundColor: colors.border }]}>
              {frames.map((f) => (
                <Image key={f} source={{ uri: f }} style={styles.frame} contentFit="cover" />
              ))}
              {/* What stays out of the memory is dimmed. */}
              <View style={[styles.dim, { left: 0, width: Math.max(0, xs - EDGE) }]} />
              <View style={[styles.dim, { left: Math.max(0, xe - EDGE), right: 0 }]} />
            </View>
          )}
          {!frames && paths && width > 0 && (
            <Canvas style={{ width, height: HEIGHT }} pointerEvents="none">
              <Path path={paths.cut} color={colors.textMuted} opacity={0.35} />
              <Path path={paths.kept} color={color} />
            </Canvas>
          )}
          {width > 0 && (
            <>
              <View pointerEvents="none" style={[styles.window, { left: xs - EDGE, width: xe - xs + EDGE * 2, borderColor: color, backgroundColor: `${color}1F` }]} />
              <View style={[styles.edge, { left: xs - EDGE, backgroundColor: color }]} {...edgeA11y('start')}>
                <View style={styles.grip} />
              </View>
              <View style={[styles.edge, { left: xe, backgroundColor: color }]} {...edgeA11y('end')}>
                <View style={styles.grip} />
              </View>
            </>
          )}
        </View>
      </GestureDetector>
      <Text variant="caption" muted style={{ textAlign: 'center' }}>
        {formatDuration(s)} – {formatDuration(e)}
        {live ? ` · ${formatDuration(e - s)}` : ' · drag the edges or the middle'}
      </Text>
    </View>
  );
}

/** Choosing the part of a voice note or a video's sound: drag the edges freely, no set lengths. */
export function VoiceClipPicker({ label = 'Voice note part', ...props }: PartProps & { label?: string }) {
  return <PartStrip {...props} label={label} />;
}

/** Choosing the part of a video: its pictures along the strip, up to maxMs long. */
export function VideoPartPicker(props: PartProps & { frames: string[]; maxMs: number }) {
  return <PartStrip {...props} label="Video part" />;
}

/**
 * Choosing the part of a song: tap 15s, 30s, 60s or Full song for a quick length, or drag
 * the window's edges for any length and its middle to move it. It plays when you let go.
 */
export function ClipPicker(props: PartProps) {
  const { durationMs, startMs, endMs, color, onChange, onSettled } = props;
  const clip = endMs - startMs;
  const full = startMs <= 500 && endMs >= durationMs - 500;

  function chooseLength(len: number) {
    const l = Math.min(len, durationMs);
    const s = Math.max(0, Math.min(startMs, durationMs - l));
    onChange(s, s + l);
    onSettled();
  }

  const lengths = LENGTHS.filter((l) => l < durationMs - 500);

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.chips}>
        {lengths.map((l) => (
          <Chip key={l} label={`${l / 1000}s`} on={!full && Math.abs(clip - l) < 500} color={color} onPress={() => chooseLength(l)} />
        ))}
        <Chip label="Full song" on={full} color={color} onPress={() => {
            onChange(0, durationMs);
            onSettled();
          }} />
      </View>
      <PartStrip {...props} label="Song part" />
    </View>
  );
}

function Chip({ label, on, color, onPress }: { label: string; on: boolean; color: string; onPress(): void }) {
  const { colors, scheme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: on ? color : colors.background, borderColor: on ? color : colors.border }]}
    >
      <Bead color={on ? color : colors.background} />
      <Text variant="caption" color={on ? (scheme === 'dark' ? colors.background : '#FFFFFF') : colors.text}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  strip: { height: HEIGHT, justifyContent: 'center', overflow: 'hidden' },
  frames: { position: 'absolute', left: EDGE, right: EDGE, top: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden' },
  frame: { flex: 1 },
  dim: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#0009' },
  window: { position: 'absolute', top: 0, bottom: 0, borderWidth: 2, borderRadius: radius.card / 2 },
  edge: { position: 'absolute', top: 0, bottom: 0, width: EDGE, alignItems: 'center', justifyContent: 'center', borderRadius: radius.card / 2 },
  grip: { width: 2, height: 18, borderRadius: 1, backgroundColor: '#FFFFFFCC' },
});
