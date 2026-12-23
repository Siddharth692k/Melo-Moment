import { fonts, radius, space, type as typeScale } from '@melo/design';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useNavigation, usePreventRemove } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from './Dialog';
import { ClipPicker, VoiceClipPicker } from './ClipPicker';
import { CoverSheet, pickCoverPicture } from './CoverSheet';
import { CollectionPicker } from './CollectionPicker';
import { Icon } from './Icon';
import { Loader } from './Loader';
import { LocationSheet } from './LocationSheet';
import { MusicPicker } from './MusicPicker';
import { PhotoEditor } from './PhotoEditor';
import { PhotoStrip } from './PhotoStrip';
import { PhotoViewer } from './PhotoViewer';
import { Recorder } from './Recorder';
import { Slider } from './Slider';
import { ChoiceRow, IconButton, PrimaryButton, Text, card } from './ui';
import { openAudio, titleFromFileName } from '@/lib/audio';
import { formatDuration } from '@/lib/format';
import { MAX_PHOTOS, type CoverInput, type NewTrack } from '@/lib/library';
import { refreshLibrary } from '@/lib/library-store';
import { useMixPlayer, type MixTrack } from '@/lib/mix-player';
import { onePicker } from '@/lib/one-picker';
import { listRecordings, type Recording } from '@/lib/recordings';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { File, Paths } from 'expo-file-system';
import { MeloStore, type PhoneSong } from '../../modules/melo-store';
import type { TrackCredit } from '@melo/core';
import { downloadFreeTrack, type FreeTrack } from '@/lib/free-music';
import { toastDone } from './Toast';

/** The steps of making a new memory (editing a saved one stays on one screen). */
const STEPS = ['Photos', 'Sound', 'Details'] as const;

export interface PickedPhoto {
  uri: string;
  mimeType?: string | null;
  width: number;
  height: number;
  name: string;
  /** Set once the photo has been edited: the original's "date taken" (the edited copy has none). */
  takenAt?: string | null;
}

export interface SongChoice {
  uri: string;
  title: string;
  artist?: string;
  /** Set for free music: its licence and where it came from. */
  credit?: TrackCredit;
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
      ...(song.artist ? { artist: song.artist } : {}),
      ...(song.credit ? { credit: song.credit } : {}),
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

/** A cover chosen separately: one of the photos (found by its address), or a picture of its own. */
export interface CoverState {
  uri: string;
  own: boolean;
}

/** What the editor starts with: empty for a new memory, filled in when editing. */
export interface EditorInitial {
  photo: PickedPhoto | null;
  /** More photos after the first (slides). */
  morePhotos?: PickedPhoto[];
  /** The cover when it isn't simply the first photo. */
  cover?: CoverState | null;
  song: SongChoice | null;
  voice: VoiceChoice | null;
  caption: string;
  /** Place name, "" when none. */
  location?: string;
  /** The memory's name, "" when none. */
  title?: string;
  folder: string;
}

export interface EditorResult {
  photo: PickedPhoto;
  /** False when the photo is still the one the editor started with. */
  photoChanged: boolean;
  /** More photos after the first, in slide order. */
  morePhotos: { uri: string }[];
  cover: CoverInput;
  tracks: NewTrack[];
  caption: string;
  /** Place name, "" when none. */
  location: string;
  /** The memory's name, "" when none. */
  title: string;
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
  return JSON.stringify([e.photo?.uri ?? null, (e.morePhotos ?? []).map((p) => p.uri), e.cover ?? null, e.song, e.voice && { ...e.voice, recording: e.voice.recording.id }, e.caption.trim(), (e.location ?? '').trim(), (e.title ?? '').trim(), e.folder]);
}

const openGallery = (room: number) =>
  ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: room,
    // iOS: ask for a JPEG-compatible version of HEIC photos.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });

/** The memory editor, used for new memories and for editing saved ones. */
export function MemoryEditor({ initial, editing = false, onSave }: EditorProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const navigation = useNavigation();
  const [folder, setFolder] = useState(initial.folder);
  // All photos in slide order. The cover (what other apps show) is the first, unless chosen separately.
  const [photos, setPhotos] = useState<PickedPhoto[]>(() => (initial.photo ? [initial.photo, ...(initial.morePhotos ?? [])] : []));
  const [cover, setCover] = useState<CoverState | null>(initial.cover ?? null);
  const [current, setCurrent] = useState(0);
  const photo = photos[0] ?? null;
  const shown = photos[Math.min(current, photos.length - 1)] ?? null;
  const [song, setSong] = useState<SongChoice | null>(initial.song);
  const [voice, setVoice] = useState<VoiceChoice | null>(initial.voice);
  const [caption, setCaption] = useState(initial.caption);
  const [location, setLocation] = useState(initial.location ?? '');
  const [title, setTitle] = useState(initial.title ?? '');
  const [initialSig] = useState(() => signature(initial));
  const [busy, setBusy] = useState<'audio' | 'save' | null>(null);
  /** The gallery is opening, or the chosen photos are being copied in. */
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  /** The photo open in the photo editor. */
  const [editingPhoto, setEditingPhoto] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'collection' | 'recorder' | 'recordings' | 'music' | 'location' | 'cover' | null>(null);
  // A new memory is made in steps: photos, then sound, then details. A photo opened from
  // another app is already chosen, so that starts at the sound.
  const guided = !editing;
  const [step, setStep] = useState(() => (guided && initial.photo ? 1 : 0));
  /** Steps already shown, so each picker opens by itself only the first time. */
  const visited = useRef(new Set<number>());

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const tracks = useMemo(() => buildTracks(song, voice), [song, voice]);
  const mix = useMixPlayer(tracks.length ? tracks : null, tracks.map((t) => t.uri).join('|'));
  // A song or voice note you just placed plays at once (the player is new, so wait until it's ready).
  const autoPlay = useRef(false);
  /** Counts placed sounds: choosing the same song again keeps the same player, and should play too. */
  const [placed, setPlaced] = useState(0);
  useEffect(() => {
    // The song picker plays previews of its own, and the microphone would pick the song up. So
    // the memory is silent while these are open, even if its song finishes loading meanwhile.
    if (sheet === 'music' || sheet === 'recordings' || sheet === 'recorder') {
      autoPlay.current = false;
      mix.player?.pause();
      return;
    }
    if (autoPlay.current && mix.state.ready && mix.player) {
      autoPlay.current = false;
      mix.player.play();
    }
  }, [mix.state.ready, mix.player, sheet, placed]);
  // Leaving with unsaved changes asks first (Back, the close button, the back gesture).
  // After "Discard": the leave action waits here until the guard is off, then runs.
  const [leaving, setLeaving] = useState<Parameters<typeof navigation.dispatch>[0] | null>(null);
  const dirty = !saved && !leaving && signature({ photo, morePhotos: photos.slice(1), cover, song, voice, caption, location, title, folder }) !== initialSig;
  useEffect(() => {
    if (leaving) navigation.dispatch(leaving);
  }, [leaving, navigation]);
  // In the steps, Back (button or gesture) goes to the previous step first.
  usePreventRemove(dirty || (guided && step > 0 && !saved && !leaving), ({ data }) => {
    if (guided && step > 0) {
      goTo(step - 1);
      return;
    }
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

  function goTo(n: number) {
    setError(null);
    setStep(n);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  // On arriving at a step for the first time: photos open the gallery, sound opens the song list.
  useEffect(() => {
    if (!guided || visited.current.has(step)) return;
    visited.current.add(step);
    if (step === 0 && photos.length === 0) void addPhotos();
    if (step === 1 && !song && !voice) chooseSong();
  });

  /** Picks photos from the gallery and adds them after the ones already chosen. */
  async function addPhotos() {
    setError(null);
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      showDialog('That’s the most photos', `A memory can hold up to ${MAX_PHOTOS} photos.`);
      return;
    }
    if (picking) return;
    setPicking(true);
    try {
      const result = await onePicker(() => openGallery(room));
      if (!result || result.canceled || result.assets.length === 0) return;
      const picked = result.assets
        .slice(0, room)
        .map((a) => ({ uri: a.uri, mimeType: a.mimeType, width: a.width, height: a.height, name: a.fileName ?? 'Photo' }));
      setCurrent(photos.length);
      setPhotos((list) => [...list, ...picked].slice(0, MAX_PHOTOS));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPicking(false);
    }
  }

  function removePhoto(i: number) {
    // Removing the photo used as the cover: back to the first photo.
    if (cover && !cover.own && cover.uri === photos[i]?.uri) setCover(null);
    setPhotos((list) => list.filter((_, k) => k !== i));
    setCurrent((c) => Math.max(0, c >= i ? c - 1 : c));
  }

  /** Moves a photo one place earlier (-1) or later (+1). */
  function movePhoto(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= photos.length) return;
    setPhotos((list) => {
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setCurrent(j);
  }

  /** Swaps in the edited copy of a photo. */
  function photoEdited(i: number, edited: PickedPhoto) {
    if (cover && !cover.own && cover.uri === photos[i]?.uri) setCover({ uri: edited.uri, own: false });
    setPhotos((list) => list.map((p, k) => (k === i ? edited : p)));
    setEditingPhoto(null);
  }

  /** A picture from the gallery used only as the cover, not added to the photos. */
  async function chooseCoverPicture() {
    setSheet(null);
    setError(null);
    try {
      const uri = await pickCoverPicture();
      if (uri) setCover({ uri, own: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Which photo is the cover; -1 for a picture of its own. */
  const coverAt = cover?.own ? -1 : Math.max(0, cover ? photos.findIndex((p) => p.uri === cover.uri) : 0);
  const coverUri = cover?.own ? cover.uri : photos[coverAt]?.uri;

  /** "Choose a song" opens the list of the phone's music. */
  function chooseSong() {
    setError(null);
    setSheet('music');
  }

  /** A song from the phone's music: copied into the cache so it can be trimmed and saved. */
  async function pickPhoneSong(s: PhoneSong) {
    setSheet(null);
    setBusy('audio');
    try {
      mix.player?.pause();
      const bytes = await MeloStore!.readRange(s.uri, 0, s.size || (await MeloStore!.size(s.uri)));
      const ext = (/\.([a-z0-9]{2,5})$/i.exec(s.name)?.[1] ?? 'mp3').toLowerCase();
      const out = new File(Paths.cache, `song-${s.uri.replace(/\D/g, "").slice(-12)}.${ext}`);
      if (out.exists) out.delete();
      out.create();
      out.writeSync(bytes);
      await applySongFile(out.uri, s.name, s.mime, s.title, s.category === 'music' && s.artist ? { artist: s.artist } : {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** A song from Free music: downloaded, then used like any other, with its credit kept. */
  async function pickFreeTrack(t: FreeTrack) {
    setSheet(null);
    setBusy('audio');
    try {
      mix.player?.pause();
      const file = await downloadFreeTrack(t);
      await applySongFile(file.uri, `${t.title}.${t.ext}`, t.mime, t.title, {
        ...(t.artist ? { artist: t.artist } : {}),
        credit: t.credit,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** "Browse files instead": the system file picker, for songs outside the music library. */
  async function browseSongFile() {
    setSheet(null);
    const result = await onePicker(() => DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true })).catch((e) => {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    });
    if (!result || result.canceled || !result.assets[0]) return;
    const a = result.assets[0];
    setBusy('audio');
    try {
      mix.player?.pause();
      await applySongFile(a.uri, a.name, a.mimeType ?? null, titleFromFileName(a.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function applySongFile(
    uri: string,
    name: string,
    mimeType: string | null,
    title: string,
    extra: { artist?: string; credit?: TrackCredit } = {},
  ) {
    {
      const opened = await openAudio(uri, name, mimeType);
      const durationMs = opened.durationMs;
      setSong({
        uri: opened.uri,
        title,
        ...extra,
        mime: opened.mime,
        durationMs,
        trimStartMs: 0,
        trimEndMs: durationMs,
        gain: 1,
      });
      setVoice((v) => (v ? { ...v, startAtMs: Math.min(v.startAtMs, Math.max(0, durationMs - 1000)) } : v));
      autoPlay.current = true;
      setPlaced((n) => n + 1);
    }
  }

  function pickRecording(r: Recording) {
    mix.player?.pause();
    setSheet(null);
    autoPlay.current = true;
    setPlaced((n) => n + 1);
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
        morePhotos: photos.slice(1).map((p) => ({ uri: p.uri })),
        cover: cover?.own ? { type: 'picture', uri: cover.uri } : coverAt > 0 ? { type: 'photo', index: coverAt } : { type: 'first' },
        tracks: tracks.map(({ id: _id, ...t }) => t),
        caption,
        location: location.trim(),
        title: title.trim(),
        folder,
      });
      setSaved(true);
      await refreshLibrary();
      next();
      toastDone(editing ? 'Changes saved' : 'Memory saved');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  const songClip = song ? song.trimEndMs - song.trimStartMs : 0;
  const missing = !photo && tracks.length === 0 ? 'a photo and a song or voice note' : !photo ? 'a photo' : tracks.length === 0 ? 'a song or a voice note' : null;

  const sheets = (
    <>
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
    <LocationSheet
      visible={sheet === 'location'}
      initial={location}
      onClose={() => setSheet(null)}
      onSave={(name) => {
        setLocation(name);
        setSheet(null);
      }}
    />
    <CoverSheet
      visible={sheet === 'cover'}
      photos={photos.map((p) => p.uri)}
      selected={coverAt}
      picture={cover?.own ? cover.uri : null}
      onClose={() => setSheet(null)}
      onPick={(pick) => {
        setCover(pick.type === 'photo' ? { uri: photos[pick.index]!.uri, own: false } : null);
        setSheet(null);
      }}
      onOther={chooseCoverPicture}
    />
    <Recorder visible={sheet === 'recorder'} onClose={() => setSheet(null)} onDone={pickRecording} />
    <SavedRecordings visible={sheet === 'recordings'} onClose={() => setSheet(null)} onPick={pickRecording} />
    <MusicPicker visible={sheet === 'music'} onClose={() => setSheet(null)} onPick={pickPhoneSong} onPickFree={pickFreeTrack} onBrowse={browseSongFile} />
    </>
  );

  const photoTools = shown ? (
    <>
      {/* All photos: tap to select; the selected one can be edited, moved or removed. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {photos.map((p, i) => (
          <Pressable
            key={`${p.uri}-${i}`}
            accessibilityRole="button"
            accessibilityLabel={`Photo ${i + 1}${i === coverAt ? ', cover' : ''}`}
            accessibilityState={{ selected: i === current }}
            onPress={() => setCurrent(i)}
            style={[styles.thumb, { borderColor: i === current ? colors.primary : 'transparent' }]}
          >
            <Image source={{ uri: p.uri }} style={styles.thumbImage} contentFit="cover" />
          </Pressable>
        ))}
        {photos.length < MAX_PHOTOS && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            accessibilityState={{ busy: picking }}
            onPress={addPhotos}
            style={[styles.thumb, styles.addThumb, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            {picking ? <Loader kind="photo" color={colors.accentText} /> : <Icon name="plus" size={22} color={colors.accentText} />}
          </Pressable>
        )}
      </ScrollView>
      <View style={styles.photoActions}>
        <PhotoAction label="Edit" icon="crop" onPress={() => setEditingPhoto(current)} />
        {photos.length > 1 && (
          <>
            <PhotoAction label="Earlier" icon="back" disabled={current === 0} onPress={() => movePhoto(current, -1)} />
            <PhotoAction label="Later" icon="chevron" disabled={current === photos.length - 1} onPress={() => movePhoto(current, 1)} />
            <PhotoAction label="Remove" icon="trash" onPress={() => removePhoto(current)} />
          </>
        )}
      </View>
      {photos.length === 1 && (
        <Text variant="caption" muted>
          Add more photos to make a slideshow; they change along with the music.
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Cover: ${coverAt < 0 ? 'its own picture' : coverAt === 0 ? 'first photo' : `photo ${coverAt + 1}`}. Change`}
        onPress={() => setSheet('cover')}
        style={({ pressed }) => [card(colors), styles.coverRow, { opacity: pressed ? 0.8 : 1 }]}
      >
        <Image source={{ uri: coverUri }} style={[styles.coverImage, { backgroundColor: colors.border }]} contentFit="cover" />
        <View style={{ flex: 1 }}>
          <Text variant="label">Cover</Text>
          <Text variant="caption" muted numberOfLines={1}>
            {coverAt < 0 ? 'A picture of its own, not in the photos' : coverAt === 0 ? 'First photo' : `Photo ${coverAt + 1}`}
          </Text>
        </View>
        <Text variant="label" color={colors.accentText}>
          Change
        </Text>
      </Pressable>
      <PhotoEditor
        photo={editingPhoto !== null ? (photos[editingPhoto] ?? null) : null}
        onDone={(edited) => editingPhoto !== null && photoEdited(editingPhoto, edited)}
        onClose={() => setEditingPhoto(null)}
      />
    </>
  ) : null;

  const soundSection = (
    <>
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
          <ClipPicker
            uri={song.uri}
            durationMs={song.durationMs}
            startMs={song.trimStartMs}
            endMs={song.trimEndMs}
            color={colors.music}
            onChange={(s, e) => setSong({ ...song, trimStartMs: s, trimEndMs: e })}
            onSettled={() => {
              // Hear the chosen part from its start.
              mix.player?.seek(0);
              mix.player?.play();
            }}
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
          {/* Like the song's part picker: the recording's waveform with a window over the part that plays. */}
          <VoiceClipPicker
            uri={voice.recording.uri}
            durationMs={voice.recording.durationMs}
            startMs={voice.trimStartMs}
            endMs={voice.trimEndMs}
            color={colors.voice}
            onChange={(s, e) => setVoice({ ...voice, trimStartMs: s, trimEndMs: e })}
            onSettled={() => {
              mix.player?.seek(0);
              mix.player?.play();
            }}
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
    </>
  );

  const detailsSection = (
    <>
    <ChoiceRow
      icon="folder"
      title={folder ? folder : 'Unsorted'}
      detail={folder ? 'Collection · tap to change' : 'Not in a collection. Tap to choose one'}
      accent={colors.textMuted}
      onPress={() => setSheet('collection')}
    />

    <ChoiceRow
      icon="pin"
      title={location || 'Add a location'}
      detail={location ? 'Location · tap to change' : 'Type a place, or use your location'}
      accent={colors.textMuted}
      onPress={() => setSheet('location')}
    >
      {location ? <IconButton icon="close" label="Remove location" size={40} onPress={() => setLocation('')} /> : null}
    </ChoiceRow>

    <View style={{ gap: space.sm }}>
      <FieldLabel name="Title" />
      <TextInput
        value={title}
        onChangeText={(t) => setTitle(t.replace(/\n/g, ' '))}
        placeholder="Goa sunset, Amma’s birthday…"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Title, optional"
        accessibilityHint="Shown under the photo on your home screen"
        maxLength={80}
        returnKeyType="done"
        style={[
          styles.input,
          styles.oneLine,
          typeScale.body,
          { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, fontFamily: fonts.regular },
        ]}
      />
      <Text variant="caption" muted>
        Shown under the photo on your home screen.
      </Text>
    </View>

    <View style={{ gap: space.sm }}>
      <FieldLabel name="Story" />
      <TextInput
        value={caption}
        onChangeText={setCaption}
        placeholder="Where was this? Who was there?"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Story, optional"
        accessibilityHint="Shown when you open the memory"
        // Bring the story box above the keyboard once it has opened.
        onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300)}
        multiline
        maxLength={2200}
        style={[
          styles.input,
          typeScale.body,
          { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, fontFamily: fonts.regular },
        ]}
      />
      <Text variant="caption" muted>
        Shown when you open the memory.
      </Text>
    </View>
    </>
  );

  const errorText = (
    <>
    {error && (
      <Text accessibilityLiveRegion="polite" color={colors.alert}>
        {error}
      </Text>
    )}
    </>
  );

  if (guided) {
    const stepName = STEPS[step];
    const next =
      step === 0
        ? { label: 'Next: add sound', icon: 'chevron' as const, disabled: !photo, hint: photo ? null : 'Choose at least one photo.', go: () => goTo(1) }
        : step === 1
          ? { label: 'Next: details', icon: 'chevron' as const, disabled: tracks.length === 0 || busy === 'audio', hint: tracks.length === 0 ? 'Choose a song or add your voice.' : null, go: () => goTo(2) }
          : { label: 'Save memory', icon: 'check' as const, disabled: missing !== null || busy === 'audio', hint: missing ? `Choose ${missing} to save.` : null, go: save };
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior="padding">
        <View style={[styles.header, { paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm }]}>
          <IconButton icon={step === 0 ? 'close' : 'back'} label={step === 0 ? 'Close' : 'Back'} onPress={() => (step === 0 ? router.back() : goTo(step - 1))} />
          <Text variant="title" accessibilityRole="header">
            {stepName}
          </Text>
          <Text variant="caption" muted style={styles.stepCount} accessibilityLabel={`Step ${step + 1} of ${STEPS.length}`}>
            {step + 1} of {STEPS.length}
          </Text>
        </View>
        <View style={[styles.progress, readable]} accessible={false} importantForAccessibility="no-hide-descendants">
          {STEPS.map((n, i) => (
            <View key={n} style={[styles.progressBar, { backgroundColor: i <= step ? colors.primary : colors.border }]} />
          ))}
        </View>

        {/* The photo stays here, whole and the same size, on every step; only the panel below changes. */}
        <View style={[styles.stage, readable, { height: screen.height * 0.4 }]}>
          {shown ? (
            <>
              <PhotoStrip uris={photos.map((p) => p.uri)} index={Math.min(current, photos.length - 1)} onIndex={setCurrent} onPress={() => setViewing(true)} radius={radius.photo} />
              {photos.length > 1 && (
                <View pointerEvents="none" style={[styles.counter, { backgroundColor: '#0008' }]}>
                  <Text variant="caption" style={{ color: '#fff' }}>
                    {current + 1} / {photos.length}
                  </Text>
                </View>
              )}
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose photos"
              onPress={addPhotos}
              style={[styles.stageInner, styles.stageEmpty, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <Icon name="photo" size={36} color={colors.accentText} />
              <Text variant="label">Choose photos</Text>
              <Text variant="caption" muted>
                From your gallery · one or more
              </Text>
            </Pressable>
          )}
        </View>
        {shown && <PhotoViewer uris={photos.map((p) => p.uri)} index={Math.min(current, photos.length - 1)} onIndex={setCurrent} visible={viewing} onClose={() => setViewing(false)} />}

        <ScrollView
          ref={scrollRef}
          style={styles.panel}
          contentContainerStyle={[styles.body, readable, { paddingTop: space.md, paddingBottom: space.lg }]}
          keyboardShouldPersistTaps="handled"
        >
          {step === 0 && photoTools && <View style={{ gap: space.sm }}>{photoTools}</View>}
          {step === 1 && soundSection}
          {step === 2 && detailsSection}
          {errorText}
        </ScrollView>

        <View style={[styles.footer, readable, { paddingBottom: insets.bottom + space.md }]}>
          {next.hint && (
            <Text variant="caption" muted style={{ textAlign: 'center' }}>
              {next.hint}
            </Text>
          )}
          <View style={styles.footerRow}>
            {step > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={() => goTo(step - 1)}
                style={({ pressed }) => [styles.backButton, { borderColor: colors.border, backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text variant="label">Back</Text>
              </Pressable>
            )}
            <View style={{ flex: 1 }}>
              <PrimaryButton label={next.label} icon={next.icon} onPress={next.go} busy={step === 2 && busy === 'save'} disabled={next.disabled} />
            </View>
          </View>
        </View>

        {sheets}
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior="padding">
      <View style={[styles.header, { paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm }]}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <Text variant="title">{editing ? 'Edit memory' : 'New memory'}</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.body, readable, { paddingBottom: insets.bottom + space.xxl }]}
        keyboardShouldPersistTaps="handled"
      >
        {shown ? (
          <View style={{ gap: space.sm }}>
            <View style={{ height: screen.height * 0.4 }}>
              <PhotoStrip uris={photos.map((p) => p.uri)} index={Math.min(current, photos.length - 1)} onIndex={setCurrent} onPress={() => setViewing(true)} radius={radius.photo} />
              {photos.length > 1 && (
                <View pointerEvents="none" style={[styles.counter, { backgroundColor: '#0008' }]}>
                  <Text variant="caption" style={{ color: '#fff' }}>
                    {current + 1} / {photos.length}
                  </Text>
                </View>
              )}
            </View>
            <PhotoViewer uris={photos.map((p) => p.uri)} index={Math.min(current, photos.length - 1)} onIndex={setCurrent} visible={viewing} onClose={() => setViewing(false)} />

            {photoTools}
          </View>
        ) : (
          <ChoiceRow icon="photo" title="Choose photos" detail="From your gallery · one or more" accent={colors.accentText} onPress={addPhotos} />
        )}

        {soundSection}

        {detailsSection}

        {errorText}

        <PrimaryButton label={editing ? 'Save changes' : 'Save memory'} icon="check" onPress={save} busy={busy === 'save'} disabled={missing !== null || busy === 'audio'} />
        {missing && (
          <Text variant="caption" muted style={{ textAlign: 'center' }}>
            Choose {missing} to save.
          </Text>
        )}
      </ScrollView>

      {sheets}
    </KeyboardAvoidingView>
  );
}

/** "Title (optional)" above a text box. */
function FieldLabel({ name }: { name: string }) {
  return (
    <Text variant="label">
      {name}{' '}
      <Text variant="caption" muted>
        (optional)
      </Text>
    </Text>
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

function PhotoAction({ label, icon, disabled, onPress }: { label: string; icon: 'back' | 'chevron' | 'trash' | 'crop'; disabled?: boolean; onPress(): void }) {
  const { colors } = useTheme();
  const tint = icon === 'trash' ? colors.alert : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.photoAction, { backgroundColor: colors.surface, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Icon name={icon} size={16} color={tint} />
      <Text variant="caption" style={{ color: tint }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stepCount: { width: 48, textAlign: 'center' },
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: space.lg, paddingBottom: space.md, width: '100%', alignSelf: 'center' },
  progressBar: { flex: 1, height: 4, borderRadius: 2 },
  // Shrinks only when the keyboard needs the room.
  stage: { flexShrink: 1, minHeight: 0, paddingHorizontal: space.lg, width: '100%', alignSelf: 'center' },
  stageInner: { flex: 1, width: '100%' },
  stageEmpty: { alignItems: 'center', justifyContent: 'center', gap: space.xs, borderRadius: radius.photo, borderWidth: StyleSheet.hairlineWidth, borderStyle: 'dashed' },
  panel: { flex: 1, minHeight: 160 },
  footer: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm, width: '100%', alignSelf: 'center' },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  backButton: { minHeight: 54, paddingHorizontal: space.xl, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  // In the middle: a square or upright photo is narrower than its frame, so a corner would miss it.
  counter: { position: 'absolute', alignSelf: 'center', bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: 999 },
  thumb: { width: 64, height: 64, borderRadius: 12, borderWidth: 2, overflow: 'hidden' },
  thumbImage: { width: '100%', height: '100%' },
  addThumb: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed' },
  photoActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  photoAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999 },
  coverRow: { padding: space.sm, paddingRight: space.lg },
  coverImage: { width: 52, height: 52, borderRadius: 10 },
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
  oneLine: { minHeight: 0, paddingVertical: space.md },
  input: { minHeight: 88, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, textAlignVertical: 'top' },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: space.xl, gap: space.md },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.xl },
});
