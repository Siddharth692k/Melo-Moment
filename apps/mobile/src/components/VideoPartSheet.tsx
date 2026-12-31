import { space } from '@melo/design';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bead, GlassWindow } from './Glass';
import { Pressable } from './Pressable';
import { VideoPartPicker } from './ClipPicker';
import { IconButton, PrimaryButton, Text } from './ui';
import { holdFocus, releaseFocus } from '@/lib/audio-focus';
import { firstPart, removeCopies, SMALL_BUFFER, type VideoPart, type VideoSource } from '@/lib/clips';
import { MAX_VIDEO_MS } from '@/lib/library';
import { MeloStore } from '../../modules/melo-store';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

const FRAMES = 10;
const NUDGE_MS = 1000;

/** Choosing which part of a video goes into the memory: it plays over and over while you choose. */
export function VideoPartSheet({
  source,
  initial,
  onPick,
  onClose,
}: {
  source: VideoSource | null;
  /** The part chosen before, when changing it. */
  initial?: VideoPart;
  onPick(part: VideoPart): void;
  onClose(): void;
}) {
  return (
    <Modal visible={source !== null} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <GlassWindow>
      {/* Modals render outside the app's root view, so they need their own gesture root. */}
      <GestureHandlerRootView style={styles.fill}>
        {source && <Body key={source.uri} source={source} initial={initial} onPick={onPick} onClose={onClose} />}
      </GestureHandlerRootView>
      </GlassWindow>
    </Modal>
  );
}

function Body({ source, initial, onPick, onClose }: { source: VideoSource; initial?: VideoPart; onPick(part: VideoPart): void; onClose(): void }) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [part, setPart] = useState<VideoPart>(() => initial ?? firstPart(source.durationMs));
  const [frames, setFrames] = useState<string[]>([]);
  const player = useVideoPlayer(source.uri, (p) => {
    p.loop = true;
    p.bufferOptions = SMALL_BUFFER;
    p.timeUpdateEventInterval = 0.1;
    p.audioMixingMode = 'mixWithOthers';
  });

  useEffect(() => {
    let made: string[] = [];
    let live = true;
    MeloStore?.videoFrames?.(source.uri, FRAMES, 120).then(
      (f) => {
        made = f;
        if (live) setFrames(f);
        else removeCopies(f);
      },
      () => {
        // Without pictures the strip stays plain; choosing still works.
      },
    );
    return () => {
      live = false;
      removeCopies(made);
    };
  }, [source.uri]);

  // Its sound plays here, so other sound in the app stops.
  useEffect(() => {
    const pause = () => player.pause();
    holdFocus(pause);
    player.play();
    return () => releaseFocus(pause);
  }, [player]);

  // Only the chosen part plays, again and again.
  useEffect(() => {
    jump(player, part.startMs);
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      const ms = currentTime * 1000;
      if (ms >= part.endMs || ms < part.startMs - 500) jump(player, part.startMs);
    });
    return () => sub.remove();
  }, [player, part]);

  const change = (startMs: number, endMs: number) => setPart({ startMs, endMs });
  function nudge(by: number) {
    const length = part.endMs - part.startMs;
    const start = Math.max(0, Math.min(part.startMs + by, source.durationMs - length));
    change(start, start + length);
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.md }]}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View style={styles.header}>
        <IconButton bead icon="close" label="Close without choosing" onPress={onClose} />
        <Text variant="title" accessibilityRole="header">
          Choose the part
        </Text>
        <View style={{ width: 48 }} />
      </View>
      <VideoView player={player} style={styles.fill} contentFit="contain" nativeControls={false} surfaceType="textureView" />
      <View style={[styles.panel, readable]}>
        {/* Kept away from the screen's sides, where Android takes a drag as "back". */}
        <View style={styles.strip}>
          <VideoPartPicker
            uri={source.uri}
            frames={frames}
            durationMs={source.durationMs}
            startMs={part.startMs}
            endMs={part.endMs}
            maxMs={MAX_VIDEO_MS}
            color={colors.primary}
            onChange={change}
            onSettled={() => player.play()}
          />
        </View>
        <View style={styles.nudges}>
          <Nudge label="1 s earlier" disabled={part.startMs <= 0} onPress={() => nudge(-NUDGE_MS)} />
          <Nudge label="1 s later" disabled={part.endMs >= source.durationMs} onPress={() => nudge(NUDGE_MS)} />
        </View>
        <Text variant="caption" muted style={{ textAlign: 'center' }}>
          Up to {MAX_VIDEO_MS / 1000} seconds. The first picture becomes the photo.
        </Text>
        <PrimaryButton label="Use this part" icon="check" onPress={() => onPick(part)} />
      </View>
    </View>
  );
}

function jump(player: VideoPlayer, ms: number): void {
  player.currentTime = ms / 1000;
}

function Nudge({ label, disabled, onPress }: { label: string; disabled: boolean; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.nudge, { backgroundColor: colors.surface, borderColor: colors.border, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Bead />
      <Text variant="label">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  panel: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, width: '100%', alignSelf: 'center' },
  strip: { paddingHorizontal: space.xl },
  nudges: { flexDirection: 'row', gap: space.sm, justifyContent: 'center' },
  nudge: { minHeight: 48, paddingHorizontal: space.lg, justifyContent: 'center', borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
});
