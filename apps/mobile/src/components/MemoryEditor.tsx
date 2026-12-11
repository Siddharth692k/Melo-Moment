import { fonts, radius, space, type as typeScale } from '@melo/design';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useNavigation, usePreventRemove } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from './Dialog';
import { CollectionPicker } from './CollectionPicker';
import { Icon } from './Icon';
import { PhotoViewer } from './PhotoViewer';
import { Recorder } from './Recorder';
import { RangeSlider, Slider } from './Slider';
import { ChoiceRow, IconButton, PrimaryButton, Text, card } from './ui';
import { audioMime, probeDurationMs, titleFromFileName } from '@/lib/audio';
import { formatDuration } from '@/lib/format';
import type { NewTrack } from '@/lib/library';
import { refreshLibrary } from '@/lib/library-store';
import { useMixPlayer, type MixTrack } from '@/lib/mix-player';
import { listRecordings, type Recording } from '@/lib/recordings';
import { useTheme } from '@/theme/theme';

export interface PickedPhoto {
  uri: string;
  mimeType?: string | null;
  width: number;
  height: number;
  name: string;
}

export interface SongChoice {
  uri: string;
  title: string;
  mime: string;
  durationMs: number;
  trimStartMs: number;
  trimEndMs: number;
  /** 0..1 */
  gain: number;
}

export interface VoiceChoice {
  recording: Recording;
  trimStartMs: number;
  trimEndMs: number;
  /** When the voice starts, measured from the start of the song's part. */
  startAtMs: number;
}

const STEP_MS = 100;
const DEFAULT_VOICE_DELAY_MS = 2000;

/** Track timing as the mix player and the file writer expect it. */
function buildTracks(song: SongChoice | null, voice: VoiceChoice | null): (MixTrack & Omit<NewTrack, 'uri'>)[] {
  const out: (MixTrack & Omit<NewTrack, 'uri'>)[] = [];
  if (song) {
    out.push({
      id: 'music',
      uri: song.uri,
      mime: song.mime,
      title: song.title,
      role: 'music',
      source: 'file',
      sourceDurationMs: song.durationMs,
      trimStartMs: song.trimStartMs,
      trimEndMs: song.trimEndMs,
      startAtMs: 0,
      gain: song.gain,
      // Soften the cut when the song doesn't start or end at its own beginning or end.
      fadeInMs: song.trimStartMs > 0 ? 600 : 0,
      fadeOutMs: song.trimEndMs < song.durationMs ? 1500 : 0,
    });
  }
  if (voice) {
    out.push({
      id: 'voice',
      uri: voice.recording.uri,
      mime: voice.recording.mime,
      title: voice.recording.title,
      role: 'voice',
      source: 'recording',
      sourceDurationMs: voice.recording.durationMs,
      trimStartMs: voice.trimStartMs,
      trimEndMs: voice.trimEndMs,
      startAtMs: song ? voice.startAtMs : 0,
      gain: 1,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }
  return out;
}

/** What the editor starts with: empty for a new memory, filled in when editing. */
export interface EditorInitial {
  photo: PickedPhoto | null;
  song: SongChoice | null;
  voice: VoiceChoice | null;
  caption: string;
  folder: string;
}

export interface EditorResult {
  photo: PickedPhoto;
  /** False when the photo is still the one the editor started with. */
  photoChanged: boolean;
  tracks: NewTrack[];
  caption: string;
  folder: string;
}

interface EditorProps {
  initial: EditorInitial;
  /** True when editing a saved memory (changes wording only). */
  editing?: boolean;
  /** Saves, then returns where to go next. */
  onSave(result: EditorResult): Promise<() => void>;
}

/** A comparable snapshot of the editor's choices, to know whether anything changed. */
function signature(e: EditorInitial): string {
  return JSON.stringify([e.photo?.uri ?? null, e.song, e.voice && { ...e.voice, recording: e.voice.recording.id }, e.caption.trim(), e.folder]);
}

/** The memory editor, used for new memories and for editing saved ones. */
export function MemoryEditor({ initial, editing = false, onSave }: EditorProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [folder, setFolder] = useState(initial.folder);
  const [photo, setPhoto] = useState<PickedPhoto | null>(initial.photo);
  const [song, setSong] = useState<SongChoice | null>(initial.song);
  const [voice, setVoice] = useState<VoiceChoice | null>(initial.voice);
  const [caption, setCaption] = useState(initial.caption);
  const [aspect, setAspect] = useState(1);
  const [initialSig] = useState(() => signature(initial));
  const [busy, setBusy] = useState<'audio' | 'save' | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  const [sheet, setSheet] = useState<'collection' | 'recorder' | 'recordings' | null>(null);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const tracks = useMemo(() => buildTracks(song, voice), [song, voice]);
  const mix = useMixPlayer(tracks.length ? tracks : null, tracks.map((t) => t.uri).join('|'));

  // Leaving with unsaved changes asks first (Back, the close button, the back gesture).
  // After "Discard": the leave action waits here until the guard is off, then runs.
  const [leaving, setLeaving] = useState<Parameters<typeof navigation.dispatch>[0] | null>(null);
  const dirty = !saved && !leaving && signature({ photo, song, voice, caption, folder }) !== initialSig;
  useEffect(() => {
    if (leaving) navigation.dispatch(leaving);
  }, [leaving, navigation]);
  usePreventRemove(dirty, ({ data }) => {
    showDialog(
      editing ? 'Discard your changes?' : 'Discard this memory?',
      editing ? 'The memory stays as it was.' : 'The photo and sounds you chose won’t be saved.',
      [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          mix.player?.pause();
          // Turn the guard off first; the effect above then leaves.
          setLeaving(data.action);
        },
      },
      ],
    );
  });

  async function choosePhoto() {
    setError(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
      exif: false,
      // iOS: ask for a JPEG-compatible version of HEIC photos.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled || !result.assets[0]) return;
    const a = result.assets[0];
    setPhoto({ uri: a.uri, mimeType: a.mimeType, width: a.width, height: a.height, name: a.fileName ?? 'Photo' });
  }

  async function chooseSong() {
    setError(null);
    const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    if (result.canceled || !result.assets[0]) return;
    const a = result.assets[0];
    setBusy('audio');
    try {
      mix.player?.pause();
      const durationMs = await probeDurationMs(a.uri);
      setSong({
        uri: a.uri,
        title: titleFromFileName(a.name),
        mime: audioMime(a.name, a.mimeType),
        durationMs,
        trimStartMs: 0,
        trimEndMs: durationMs,
        gain: 1,
      });
      setVoice((v) => (v ? { ...v, startAtMs: Math.min(v.startAtMs, Math.max(0, durationMs - 1000)) } : v));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function pickRecording(r: Recording) {
    mix.player?.pause();
    setSheet(null);
    setVoice({
      recording: r,
      trimStartMs: 0,
      trimEndMs: r.durationMs,
      startAtMs: song ? Math.min(DEFAULT_VOICE_DELAY_MS, Math.max(0, song.trimEndMs - song.trimStartMs - 1000)) : 0,
    });
  }

  function chooseVoice() {
    setError(null);
    const saved = listRecordings();
    if (saved.length === 0) {
      setSheet('recorder');
      return;
    }
    showDialog('Add a voice note', undefined, [
      { text: 'Record now', onPress: () => setSheet('recorder') },
      { text: 'Choose a saved recording', onPress: () => setSheet('recordings') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function save() {
    if (!photo || tracks.length === 0) return;
    setError(null);
    setBusy('save');
    mix.player?.pause();
    try {
      const next = await onSave({
        photo,
        photoChanged: photo.uri !== initial.photo?.uri,
        tracks: tracks.map(({ id: _id, ...t }) => t),
        caption,
        folder,
      });
      setSaved(true);
      await refreshLibrary();
      next();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  const songClip = song ? song.trimEndMs - song.trimStartMs : 0;
  const missing = !photo && tracks.length === 0 ? 'a photo and a song or voice note' : !photo ? 'a photo' : tracks.length === 0 ? 'a song or a voice note' : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior="padding">
      <View style={[styles.header, { paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm }]}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <Text variant="title">{editing ? 'Edit memory' : 'New memory'}</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + space.xxl }]}
        keyboardShouldPersistTaps="handled"
      >
        {photo ? (
          <View style={{ gap: space.sm }}>
            <Pressable accessibilityRole="imagebutton" accessibilityLabel="Chosen photo. View full screen" onPress={() => setViewing(true)}>
              <Image
                source={{ uri: photo.uri }}
                style={{ width: '100%', aspectRatio: Math.min(Math.max(aspect, 0.66), 1.8), borderRadius: radius.photo }}
                contentFit="cover"
                // The real shape, also for photos that came from a saved memory.
                onLoad={(e) => e.source.width > 0 && setAspect(e.source.width / e.source.height)}
              />
            </Pressable>
            <PhotoViewer uri={photo.uri} visible={viewing} onClose={() => setViewing(false)} />
            <ChoiceRow icon="photo" title="Change photo" detail={photo.name} accent={colors.accentText} onPress={choosePhoto} />
          </View>
        ) : (
          <ChoiceRow icon="photo" title="Choose a photo" detail="From your gallery" accent={colors.accentText} onPress={choosePhoto} />
        )}

        {/* Song */}
        <View style={{ gap: space.sm }}>
          <ChoiceRow
            icon="music"
            title={song ? song.title : busy === 'audio' ? 'Opening song…' : 'Choose a song'}
            detail={song ? `${formatDuration(song.durationMs)} · tap to change` : 'An audio file on this device (MP3, M4A, WAV)'}
            accent={colors.music}
            onPress={chooseSong}
          >
            {song && <IconButton icon="close" label="Remove song" size={40} onPress={() => setSong(null)} />}
          </ChoiceRow>
          {song && (
            <View style={[card(colors), styles.editor]}>
              <EditorRow label="Part to play" value={`${formatDuration(song.trimStartMs)} – ${formatDuration(song.trimEndMs)} · ${formatDuration(songClip)}`} />
              <RangeSlider
                min={0}
                max={song.durationMs}
                step={STEP_MS}
                minGap={Math.min(3000, song.durationMs)}
                start={song.trimStartMs}
                end={song.trimEndMs}
                onChange={(s, e) => setSong({ ...song, trimStartMs: s, trimEndMs: e })}
                color={colors.music}
                label="Part of the song to play"
                format={formatDuration}
              />
              <EditorRow label="Song volume" value={`${Math.round(song.gain * 100)}%`} />
              <Slider
                min={0.1}
                max={1}
                step={0.05}
                value={song.gain}
                onChange={(g) => setSong({ ...song, gain: g })}
                color={colors.music}
                label="Song volume"
                format={(g) => `${Math.round(g * 100)} percent`}
              />
            </View>
          )}
        </View>

        {/* Voice note */}
        <View style={{ gap: space.sm }}>
          <ChoiceRow
            icon="mic"
            title={voice ? voice.recording.title : 'Add a voice note'}
            detail={voice ? `${formatDuration(voice.recording.durationMs)} · tap to change` : 'Record your voice, or use a saved recording'}
            accent={colors.voice}
            onPress={chooseVoice}
          >
            {voice && <IconButton icon="close" label="Remove voice note" size={40} onPress={() => setVoice(null)} />}
          </ChoiceRow>
          {voice && (
            <View style={[card(colors), styles.editor]}>
              <EditorRow
                label="Part to play"
                value={`${formatDuration(voice.trimStartMs)} – ${formatDuration(voice.trimEndMs)}`}
              />
              <RangeSlider
                min={0}
                max={voice.recording.durationMs}
                step={STEP_MS}
                minGap={Math.min(1000, voice.recording.durationMs)}
                start={voice.trimStartMs}
                end={voice.trimEndMs}
                onChange={(s, e) => setVoice({ ...voice, trimStartMs: s, trimEndMs: e })}
                color={colors.voice}
                label="Part of the voice note to play"
                format={formatDuration}
              />
              {song && songClip > 1000 && (
                <>
                  <EditorRow label="Voice starts at" value={`${formatDuration(voice.startAtMs)} into the song`} />
                  <Slider
                    min={0}
                    max={Math.max(0, songClip - 1000)}
                    step={STEP_MS}
                    value={Math.min(voice.startAtMs, Math.max(0, songClip - 1000))}
                    onChange={(ms) => setVoice({ ...voice, startAtMs: ms })}
                    color={colors.voice}
                    label="When the voice note starts"
                    format={formatDuration}
                  />
                  <Text variant="caption" muted>
                    The song gets quieter while you speak.
                  </Text>
                </>
              )}
            </View>
          )}
        </View>

        {tracks.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={mix.state.playing ? 'Pause preview' : tracks.length > 1 ? 'Play together' : 'Play preview'}
            disabled={!mix.state.ready}
            onPress={() => mix.player?.toggle()}
            style={({ pressed }) => [styles.preview, { borderColor: colors.border, backgroundColor: colors.surface, opacity: !mix.state.ready ? 0.5 : pressed ? 0.8 : 1 }]}
          >
            <Icon name={mix.state.playing ? 'pause' : 'play'} size={22} color={colors.accentText} />
            <Text variant="label">{mix.state.playing ? 'Pause' : tracks.length > 1 ? 'Play together' : 'Play preview'}</Text>
            <Text variant="caption" muted>
              {formatDuration(mix.state.positionMs)} / {formatDuration(mix.state.durationMs)}
            </Text>
          </Pressable>
        )}

        {tracks.length > 0 && mix.state.durationMs > 0 && (
          <Slider
            min={0}
            max={mix.state.durationMs}
            step={100}
            value={Math.min(mix.state.positionMs, mix.state.durationMs)}
            onChange={(ms) => mix.player?.seek(ms)}
            color={colors.accentText}
            label="Preview position"
            format={formatDuration}
          />
        )}

        <ChoiceRow
          icon="folder"
          title={folder ? folder : 'Unsorted'}
          detail={folder ? 'Collection · tap to change' : 'Not in a collection. Tap to choose one'}
          accent={colors.textMuted}
          onPress={() => setSheet('collection')}
        />

        <View style={{ gap: space.sm }}>
          <Text variant="label">Caption</Text>
          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Where was this? Who was there?"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Caption"
            // Bring the caption box above the keyboard once it has opened.
            onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300)}
            multiline
            maxLength={280}
            style={[
              styles.input,
              typeScale.body,
              { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, fontFamily: fonts.regular },
            ]}
          />
        </View>

        {error && (
          <Text accessibilityLiveRegion="polite" color={colors.alert}>
            {error}
          </Text>
        )}

        <PrimaryButton label={editing ? 'Save changes' : 'Save memory'} icon="check" onPress={save} busy={busy === 'save'} disabled={missing !== null || busy === 'audio'} />
        {missing && (
          <Text variant="caption" muted style={{ textAlign: 'center' }}>
            Choose {missing} to save.
          </Text>
        )}
      </ScrollView>

      <CollectionPicker
        visible={sheet === 'collection'}
        title="Save to"
        selected={folder}
        onClose={() => setSheet(null)}
        onPick={(f) => {
          setFolder(f);
          setSheet(null);
        }}
      />
      <Recorder visible={sheet === 'recorder'} onClose={() => setSheet(null)} onDone={pickRecording} />
      <SavedRecordings visible={sheet === 'recordings'} onClose={() => setSheet(null)} onPick={pickRecording} />
    </KeyboardAvoidingView>
  );
}

function EditorRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.editorRow}>
      <Text variant="label">{label}</Text>
      <Text variant="caption" muted>
        {value}
      </Text>
    </View>
  );
}

function SavedRecordings({ visible, onClose, onPick }: { visible: boolean; onClose(): void; onPick(r: Recording): void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const recordings = visible ? listRecordings() : [];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: '#0006' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
        <Text variant="title" style={{ paddingHorizontal: space.xl }}>
          Saved recordings
        </Text>
        <ScrollView style={{ maxHeight: 420 }}>
          {recordings.map((r) => (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityLabel={`${r.title}, ${formatDuration(r.durationMs)}`}
              onPress={() => onPick(r)}
              style={({ pressed }) => [styles.sheetRow, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Icon name="mic" size={22} color={colors.voice} />
              <View style={{ flex: 1 }}>
                <Text variant="label">{r.title}</Text>
                <Text variant="caption" muted>
                  {formatDuration(r.durationMs)}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  body: { paddingHorizontal: space.lg, gap: space.lg },
  editor: { flexDirection: 'column', alignItems: 'stretch', gap: space.xs },
  editorRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: space.xs },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    minHeight: 54,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: { minHeight: 88, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, textAlignVertical: 'top' },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: space.xl, gap: space.md },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.xl },
});
