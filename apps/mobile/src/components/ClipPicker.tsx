import { radius, space } from '@melo/design';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Pressable } from './Pressable';
import { Text } from './ui';
import { formatDuration } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import { MeloStore } from '../../modules/melo-store';

/** Width and gap of one waveform bar, in points. */
const BAR = 3;
const GAP = 2;
const HEIGHT = 64;
/** Height of the voice note's waveform above its trim handles. */
const TRIM_HEIGHT = 44;
/** Share of the strip the chosen part takes up, so there's song to see on both sides. */
const WINDOW = 0.62;
const LENGTHS = [15_000, 30_000, 60_000];
/** Loudness slices read per song. */
const SLICES = 400;

const waveforms = new Map<string, number[]>();

/** The loudness of an audio file in slices (0..1), read on the phone once and kept; null while reading. */
export function useWaveform(uri: string): number[] | null {
  const [peaks, setPeaks] = useState<{ uri: string; p: number[] } | null>(() => (waveforms.has(uri) ? { uri, p: waveforms.get(uri)! } : null));
  useEffect(() => {
    if (waveforms.has(uri) || !MeloStore?.waveform) return;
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

/**
 * A recording's waveform across the full width, for trimming with start and end handles:
 * the kept part in `color`, the rest faint. `inset` lines it up with the slider's track.
 */
export function TrimWaveform({ uri, durationMs, startMs, endMs, color, inset }: { uri: string; durationMs: number; startMs: number; endMs: number; color: string; inset: number }) {
  const { colors } = useTheme();
  const peaks = useWaveform(uri);
  const [width, setWidth] = useState(0);
  const inner = Math.max(0, width - inset * 2);
  const paths = useMemo(() => {
    if (inner <= 0) return null;
    const count = Math.max(1, Math.floor(inner / (BAR + GAP)));
    const kept = Skia.PathBuilder.Make();
    const cut = Skia.PathBuilder.Make();
    for (let i = 0; i < count; i++) {
      const at = peaks && peaks.length ? peaks[Math.min(peaks.length - 1, Math.floor((i / count) * peaks.length))] : 0.35;
      const h = Math.max(3, at * (TRIM_HEIGHT - 6));
      const t = ((i + 0.5) / count) * durationMs;
      (t >= startMs && t <= endMs ? kept : cut).addRRect(Skia.RRectXY(Skia.XYWHRect(inset + i * (BAR + GAP), (TRIM_HEIGHT - h) / 2, BAR, h), 1.5, 1.5));
    }
    return { kept: kept.detach(), cut: cut.detach() };
  }, [inner, inset, peaks, durationMs, startMs, endMs]);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: TRIM_HEIGHT }} accessible={false} importantForAccessibility="no-hide-descendants">
      {paths && width > 0 && (
        <Canvas style={{ width, height: TRIM_HEIGHT }}>
          <Path path={paths.cut} color={colors.textMuted} opacity={0.35} />
          <Path path={paths.kept} color={color} />
        </Canvas>
      )}
    </View>
  );
}

/**
 * Choosing the part of a song, like on Instagram: pick a length, then slide the song's
 * waveform under the highlighted window. The chosen part plays when you let go.
 */
export function ClipPicker({
  uri,
  durationMs,
  startMs,
  endMs,
  color,
  onChange,
  onSettled,
}: {
  uri: string;
  durationMs: number;
  startMs: number;
  endMs: number;
  color: string;
  onChange(startMs: number, endMs: number): void;
  /** After a change settles: play the new part. */
  onSettled(): void;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const peaks = useWaveform(uri);
  const [liveStart, setLiveStart] = useState<number | null>(null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);

  const clip = Math.max(1000, Math.min(endMs - startMs, durationMs));
  const full = clip >= durationMs - 500;
  // Points per millisecond: the window shows the chosen length.
  const scale = width > 0 ? (full ? width / durationMs : (width * WINDOW) / clip) : 0;
  const windowW = clip * scale;
  const side = (width - windowW) / 2;
  const songW = durationMs * scale;

  const bars = useMemo(() => {
    if (songW <= 0) return null;
    const count = Math.max(1, Math.floor(songW / (BAR + GAP)));
    const path = Skia.PathBuilder.Make();
    for (let i = 0; i < count; i++) {
      const at = peaks && peaks.length ? peaks[Math.min(peaks.length - 1, Math.floor((i / count) * peaks.length))] : 0.35;
      const h = Math.max(4, at * (HEIGHT - 8));
      path.addRRect(Skia.RRectXY(Skia.XYWHRect(i * (BAR + GAP), (HEIGHT - h) / 2, BAR, h), 1.5, 1.5));
    }
    return path.detach();
  }, [songW, peaks]);

  // Keep the scroll position on the chosen start when the length or size changes.
  useEffect(() => {
    if (scale > 0) scroller.current?.scrollTo({ x: startMs * scale, animated: false });
  }, [scale, startMs]);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const startAt = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    Math.round(Math.min(Math.max(0, e.nativeEvent.contentOffset.x / scale), durationMs - clip) / 100) * 100;

  function settle(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (scale <= 0) return;
    const s = startAt(e);
    setLiveStart(null);
    if (Math.abs(s - startMs) >= 100) onChange(s, s + clip);
    onSettled();
  }

  function chooseLength(len: number) {
    const l = Math.min(len, durationMs);
    const s = Math.max(0, Math.min(startMs, durationMs - l));
    onChange(s, s + l);
    onSettled();
  }

  const shownStart = liveStart ?? startMs;
  const lengths = LENGTHS.filter((l) => l < durationMs - 500);

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.chips}>
        {lengths.map((l) => (
          <Chip key={l} label={`${l / 1000}s`} on={!full && Math.abs(clip - l) < 500} color={color} onPress={() => chooseLength(l)} />
        ))}
        <Chip label="Full song" on={full} color={color} onPress={() => chooseLength(durationMs)} />
      </View>

      <View onLayout={onLayout} style={styles.strip} accessible accessibilityLabel={`Part of the song: ${formatDuration(shownStart)} to ${formatDuration(shownStart + clip)}. Slide the waveform to choose`}>
        {width > 0 && bars && (
          <ScrollView
            ref={scroller}
            horizontal
            showsHorizontalScrollIndicator={false}
            scrollEnabled={!full}
            contentContainerStyle={{ paddingHorizontal: side }}
            onScroll={(e) => setLiveStart(startAt(e))}
            scrollEventThrottle={32}
            onScrollEndDrag={(e) => {
              if (!e.nativeEvent.velocity || Math.abs(e.nativeEvent.velocity.x) < 0.05) settle(e);
            }}
            onMomentumScrollEnd={settle}
          >
            <Canvas style={{ width: songW, height: HEIGHT }}>
              <Path path={bars} color={colors.textMuted} opacity={0.55} />
            </Canvas>
          </ScrollView>
        )}
        {width > 0 && (
          <View pointerEvents="none" style={[styles.window, { left: side, width: windowW, borderColor: color, backgroundColor: `${color}26` }]} />
        )}
      </View>

      <Text variant="caption" muted style={{ textAlign: 'center' }}>
        {formatDuration(shownStart)} – {formatDuration(shownStart + clip)}
        {full ? '' : ' · slide the song to choose the part'}
      </Text>
    </View>
  );
}

function Chip({ label, on, color, onPress }: { label: string; on: boolean; color: string; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: on ? color : colors.background, borderColor: on ? color : colors.border }]}
    >
      <Text variant="caption" color={on ? '#FFFFFF' : colors.text}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  strip: { height: HEIGHT, justifyContent: 'center', overflow: 'hidden' },
  window: { position: 'absolute', top: 0, bottom: 0, borderWidth: 2, borderRadius: radius.card / 2 },
});
