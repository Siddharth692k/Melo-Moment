import { radius, space } from '@melo/design';
import {
  RecordingPresets,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, Linking, Modal, Platform, StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { holdFocus, releaseFocus } from '@/lib/audio-focus';
import { formatDuration } from '@/lib/format';
import { addRecording, type Recording } from '@/lib/recordings';
import { useTheme } from '@/theme/theme';
import { showDialog } from './Dialog';
import { Bead, GlassWindow } from './Glass';
import { Icon } from './Icon';
import { IconButton, PrimaryButton, Text } from './ui';

const MAX_MS = 5 * 60_000;
const BARS = 28;
const QUIET = 0.04;
const nothing = () => {};

/** The loudness of the whole recording in BARS slices, so listening back shows all of it. */
function overview(all: number[]): number[] {
  return Array.from({ length: BARS }, (_, i) => {
    const from = Math.floor((i / BARS) * all.length);
    const to = Math.max(from + 1, Math.floor(((i + 1) / BARS) * all.length));
    return Math.max(QUIET, ...all.slice(from, to));
  });
}

interface Props {
  visible: boolean;
  onClose(): void;
  onDone(recording: Recording): void;
}

/** Full-screen sheet: record a voice note, listen back, keep it or try again. */
export function Recorder(props: Props) {
  // The recorder decides what Back does: a recording is never thrown away without asking.
  const back = useRef<(() => void) | null>(null);
  return (
    <Modal visible={props.visible} animationType="slide" onRequestClose={() => (back.current ? back.current() : props.onClose())} presentationStyle="pageSheet">
      <GlassWindow>
      {props.visible && <RecorderBody {...props} back={back} />}
      </GlassWindow>
    </Modal>
  );
}

function RecorderBody({ onClose, onDone, back }: Props & { back: RefObject<(() => void) | null> }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 80);
  const [permission, setPermission] = useState<'asking' | 'granted' | 'denied'>('asking');
  const [take, setTake] = useState<{ uri: string; durationMs: number } | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  /** Every level of this recording; `levels` holds only the bars on screen. */
  const allLevels = useRef<number[]>([]);
  const preview = useAudioPlayer(take?.uri ?? null, { updateInterval: 80 });
  const previewStatus = useAudioPlayerStatus(preview);

  const pausePreview = useCallback(() => {
    try {
      preview.pause();
    } catch {
      // already freed
    }
  }, [preview]);
  useEffect(() => () => releaseFocus(pausePreview), [pausePreview]);

  // Ask for the microphone and switch the audio session to recording.
  useEffect(() => {
    let alive = true;
    (async () => {
      const p = await requestRecordingPermissionsAsync();
      if (!alive) return;
      if (!p.granted) {
        setPermission('denied');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      setPermission('granted');
    })();
    return () => {
      alive = false;
      releaseFocus(nothing);
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    };
  }, []);

  // Turned on in the phone's settings meanwhile: carry on without reopening this sheet.
  const denied = permission === 'denied';
  useEffect(() => {
    if (!denied) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      void getRecordingPermissionsAsync().then(async (p) => {
        if (!p.granted) return;
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        setPermission('granted');
      });
    });
    return () => sub.remove();
  }, [denied]);

  // Sample the loudness for the level bars while recording.
  const recording = state.isRecording;
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const m = recorder.getStatus().metering;
      if (m === undefined) return;
      // dB (about -60 quiet … 0 loud) → 0..1
      const level = Math.max(QUIET, Math.min(1, (m + 60) / 60));
      allLevels.current.push(level);
      setLevels((l) => [...l.slice(-(BARS - 1)), level]);
    }, 90);
    return () => clearInterval(id);
  }, [recording, recorder]);

  const elapsed = state.durationMillis;
  useEffect(() => {
    if (recording && elapsed >= MAX_MS) stop();
    // stop() only reads the recorder; safe to call from here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed, recording]);

  async function start() {
    if (take) preview.pause();
    setTake(null);
    setLevels([]);
    allLevels.current = [];
    // Pauses music from other apps too, so only your voice is recorded.
    holdFocus(nothing);
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      releaseFocus(nothing);
      showDialog('Couldn’t start recording', 'Another app may be using the microphone. Close it and try again.');
      console.warn('Could not start recording', e);
    }
  }

  /** Back or the cross: asks first when there is a recording to lose. */
  function close() {
    if (!recording && !take) return onClose();
    preview.pause();
    showDialog('Discard this recording?', recording ? 'It’s still recording. Closing now throws it away.' : 'It isn’t saved yet.', [
      { text: recording ? 'Keep recording' : 'Keep it', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  }
  useEffect(() => {
    back.current = close;
    return () => {
      back.current = null;
    };
  });

  async function stop() {
    const ms = state.durationMillis;
    await recorder.stop();
    setLevels(overview(allLevels.current));
    if (recorder.uri) setTake({ uri: recorder.uri, durationMs: Math.max(ms, 1) });
  }

  function keep() {
    if (!take) return;
    preview.pause();
    onDone(addRecording(take.uri, take.durationMs));
  }

  function togglePreview() {
    if (previewStatus.playing) {
      preview.pause();
      releaseFocus(pausePreview);
    }
    else {
      if (previewStatus.didJustFinish || previewStatus.currentTime >= previewStatus.duration - 0.1) preview.seekTo(0);
      holdFocus(pausePreview);
      preview.play();
    }
  }

  // Listening back fills the bars with colour up to where it's playing.
  const total = previewStatus.duration || (take ? take.durationMs / 1000 : 0);
  const heard = take && total > 0 ? (previewStatus.didJustFinish ? 1 : previewStatus.currentTime / total) : 0;

  return (
    <View style={[styles.fill, { backgroundColor: colors.background, paddingBottom: insets.bottom + space.xl }]}>
      <View style={[styles.header, { paddingTop: Platform.OS === 'android' ? insets.top + space.sm : space.sm }]}>
        <IconButton bead icon="close" label="Close without keeping" onPress={close} />
        <Text variant="title">Voice note</Text>
        <View style={{ width: 48 }} />
      </View>

      {permission === 'denied' ? (
        <View style={[styles.fill, styles.center, { gap: space.md, padding: space.xxl }]}>
          <Text variant="title" style={{ textAlign: 'center' }}>
            Microphone is off for Melo Moment
          </Text>
          <Text muted style={{ textAlign: 'center' }}>
            Turn on the microphone in your phone’s settings to record voice notes.
          </Text>
          <PrimaryButton label="Open settings" onPress={() => Linking.openSettings()} />
        </View>
      ) : (
        <View style={[styles.fill, styles.center, { gap: space.xl }]}>
          <Text variant="hero" accessibilityLiveRegion="polite">
            {formatDuration(take ? take.durationMs : elapsed)}
          </Text>

          <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {Array.from({ length: BARS }, (_, i) => {
              const l = levels[levels.length - BARS + i] ?? QUIET;
              const on = recording || (take !== null && heard > 0 && i / BARS < heard);
              return <View key={i} style={[styles.bar, { height: 8 + l * 64, backgroundColor: on ? colors.voice : colors.border }]} />;
            })}
          </View>

          {!take ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
                disabled={permission !== 'granted'}
                onPress={recording ? stop : start}
                style={({ pressed }) => [
                  styles.recordOuter,
                  { borderColor: colors.voice, opacity: permission !== 'granted' ? 0.4 : pressed ? 0.8 : 1 },
                ]}
              >
                <View
                  style={[
                    recording ? styles.recordStop : styles.recordDot,
                    { backgroundColor: colors.voice },
                  ]}
                />
              </Pressable>
              <Text muted>{recording ? 'Tap to stop' : 'Tap to record'}</Text>
            </>
          ) : (
            <View style={{ alignSelf: 'stretch', paddingHorizontal: space.xl, gap: space.md }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={previewStatus.playing ? 'Pause' : 'Listen back'}
                onPress={togglePreview}
                style={[styles.listen, { borderColor: colors.border, backgroundColor: colors.surface }]}
              >
                <Bead />
                <Icon name={previewStatus.playing ? 'pause' : 'play'} size={22} color={colors.voice} />
                <Text variant="label">{previewStatus.playing ? 'Pause' : 'Listen back'}</Text>
              </Pressable>
              <PrimaryButton label="Use this recording" icon="check" onPress={keep} />
              <Pressable accessibilityRole="button" onPress={start} style={styles.again}>
                <Text variant="label" color={colors.accentText}>
                  Record again
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: space.sm },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 80 },
  bar: { width: 5, borderRadius: 3 },
  recordOuter: { width: 88, height: 88, borderRadius: 44, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  recordDot: { width: 64, height: 64, borderRadius: 32 },
  recordStop: { width: 34, height: 34, borderRadius: 8 },
  listen: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    minHeight: 54,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  again: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
});
