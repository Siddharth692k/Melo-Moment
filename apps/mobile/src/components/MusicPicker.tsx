import { fonts, radius, space, type as typeScale } from '@melo/design';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { IconButton, PrimaryButton, Text } from './ui';
import { formatDuration } from '@/lib/format';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { MeloStore, type AudioCategory, type PhoneSong } from '../../modules/melo-store';

/** The tabs, in order. Songs come first; a tab shows only when it has something in it. */
const CATEGORIES: { key: AudioCategory; label: string; one: string; many: string }[] = [
  { key: 'music', label: 'Songs', one: 'song', many: 'songs' },
  { key: 'recording', label: 'Recordings', one: 'recording', many: 'recordings' },
  { key: 'whatsapp', label: 'WhatsApp', one: 'file', many: 'files' },
  { key: 'podcast', label: 'Podcasts', one: 'episode', many: 'episodes' },
  { key: 'alert', label: 'Ringtones and alerts', one: 'sound', many: 'sounds' },
  { key: 'other', label: 'Other', one: 'file', many: 'files' },
];

/** Songs by title; everything else newest first (recordings and voice notes are found by date). */
function sortFor(category: AudioCategory, list: PhoneSong[]): PhoneSong[] {
  return [...list].sort((a, b) =>
    category === 'music' ? cleanTitle(a.title).localeCompare(cleanTitle(b.title), undefined, { sensitivity: 'base' }) : b.addedMs - a.addedMs,
  );
}

/** "12 Dec 2026", for recordings, which are found by when they were made. */
/** File names used as titles ("_Raja_Kaiya_Vecha_Ringtone_") read better with spaces. */
function cleanTitle(title: string): string {
  return title.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title;
}

function shortDate(ms: number): string {
  return ms > 0 ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

/** Asks for permission to see the phone's music. */
async function askMusicAccess(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const api = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version);
  const permission = api >= 33 ? ('android.permission.READ_MEDIA_AUDIO' as never) : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}

type State = { kind: 'loading' } | { kind: 'denied' } | { kind: 'ready'; songs: PhoneSong[] } | { kind: 'error'; message: string };

/**
 * "Choose audio": everything on the phone, in tabs (songs, recordings, WhatsApp…), searchable,
 * with a preview button on each. Browse files is still there for anything not listed.
 */
export function MusicPicker({
  visible,
  onClose,
  onPick,
  onBrowse,
}: {
  visible: boolean;
  onClose(): void;
  onPick(song: PhoneSong): void;
  onBrowse(): void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [tab, setTab] = useState<AudioCategory | null>(null);
  const player = useRef<AudioPlayer | null>(null);

  /** Stops and frees the preview. Pausing first matters: freeing alone can leave it playing. */
  function release() {
    const p = player.current;
    player.current = null;
    if (!p) return;
    try {
      p.pause();
    } catch {}
    try {
      p.remove();
    } catch {}
  }

  function stopPreview() {
    release();
    setPreviewing(null);
  }

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      if (!MeloStore?.listAudio) return setState({ kind: 'error', message: 'Your audio can’t be listed on this device. Use Browse files.' });
      if (!(await askMusicAccess())) return !cancelled && setState({ kind: 'denied' });
      try {
        const songs = await MeloStore.listAudio();
        if (!cancelled) setState({ kind: 'ready', songs });
      } catch (e) {
        if (!cancelled) setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
      release();
    };
  }, [visible]);

  // Free the preview if the picker goes away for any reason (the editor closing, say).
  useEffect(() => release, []);

  /** The tabs that have something in them, each with its files sorted. */
  const groups = useMemo(() => {
    if (state.kind !== 'ready') return [];
    return CATEGORIES.map((c) => ({ ...c, items: sortFor(c.key, state.songs.filter((s) => s.category === c.key)) })).filter(
      (g) => g.items.length > 0,
    );
  }, [state]);
  const current = groups.find((g) => g.key === tab) ?? groups[0];

  const shown = useMemo(() => {
    const items = current?.items ?? [];
    const q = query.trim().toLowerCase();
    return q ? items.filter((s) => `${s.title} ${s.artist} ${s.name}`.toLowerCase().includes(q)) : items;
  }, [current, query]);

  function preview(song: PhoneSong) {
    if (previewing === song.uri) return stopPreview();
    release();
    const p = createAudioPlayer(song.uri);
    player.current = p;
    setPreviewing(song.uri);
    // Start a little into a song, where it usually gets going (recordings start at the beginning).
    const sub = p.addListener('playbackStatusUpdate', (s) => {
      if (!s.isLoaded) return;
      sub.remove();
      // The picker may have closed, or another preview started, while this one was loading.
      if (player.current !== p) return;
      if (song.category === 'music' && song.durationMs > 60_000) p.seekTo(30);
      p.play();
    });
  }

  function chooseTab(key: AudioCategory) {
    stopPreview();
    setQuery('');
    setTab(key);
  }

  function close() {
    stopPreview();
    setQuery('');
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={styles.header}>
          <IconButton icon="close" label="Close" onPress={close} />
          <Text variant="title">Choose audio</Text>
          <View style={{ width: 48 }} />
        </View>

        <View style={[readable, styles.fill]}>
          {state.kind === 'ready' && groups.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabs}>
              {groups.map((g) => {
                const on = g.key === current?.key;
                return (
                  <Pressable
                    key={g.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${g.label}, ${g.items.length}`}
                    onPress={() => chooseTab(g.key)}
                    style={[styles.tab, on ? { backgroundColor: colors.primary, borderColor: colors.primary } : { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Text variant="label" color={on ? colors.onPrimary : colors.text}>
                      {g.label}
                    </Text>
                    <Text variant="caption" color={on ? colors.onPrimary : colors.textMuted}>
                      {g.items.length}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {state.kind === 'ready' && (
            <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Icon name="music" size={18} color={colors.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={current ? `Search ${current.items.length} ${current.items.length === 1 ? current.one : current.many}` : 'Search'}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={`Search ${current?.label.toLowerCase() ?? 'audio'}`}
                style={[typeScale.body, { flex: 1, fontFamily: fonts.regular, color: colors.text, paddingVertical: space.sm }]}
                returnKeyType="search"
              />
            </View>
          )}

          {state.kind === 'loading' && (
            <View style={styles.center}>
              <ActivityIndicator color={colors.accentText} />
            </View>
          )}

          {(state.kind === 'denied' || state.kind === 'error') && (
            <View style={[styles.center, { gap: space.md, padding: space.xl }]}>
              <Text variant="title" style={styles.centerText}>
                {state.kind === 'denied' ? 'Allow access to your audio' : 'Couldn’t list your audio'}
              </Text>
              <Text muted style={styles.centerText}>
                {state.kind === 'denied'
                  ? 'Melo Moment lists your songs and recordings so you can pick one. Nothing leaves your phone. You can also pick a file instead.'
                  : state.message}
              </Text>
            </View>
          )}

          {state.kind === 'ready' && (
            <FlatList
              data={shown}
              keyExtractor={(s) => s.uri}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: space.lg }}
              ListEmptyComponent={
                <Text muted style={[styles.centerText, { padding: space.xl }]}>
                  {state.songs.length === 0 ? 'No audio on this phone yet. Download a song, or pick a file.' : 'Nothing matches your search.'}
                </Text>
              }
              renderItem={({ item }) => {
                const playing = previewing === item.uri;
                return (
                  <View style={[styles.row, { borderBottomColor: colors.border }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${playing ? 'Stop' : 'Preview'} ${item.title}`}
                      onPress={() => preview(item)}
                      style={[styles.previewBtn, { backgroundColor: playing ? colors.primary : colors.surface }]}
                    >
                      <Icon name={playing ? 'pause' : 'play'} size={18} color={playing ? colors.onPrimary : colors.text} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${item.title}${item.artist ? ` by ${item.artist}` : ''}`}
                      onPress={() => {
                        stopPreview();
                        setQuery('');
                        onPick({ ...item, title: cleanTitle(item.title) });
                      }}
                      style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.6 : 1 }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text variant="label" numberOfLines={1}>
                          {cleanTitle(item.title)}
                        </Text>
                        <Text variant="caption" muted numberOfLines={1}>
                          {[item.category === 'music' ? item.artist : shortDate(item.addedMs), formatDuration(item.durationMs)].filter(Boolean).join(', ')}
                        </Text>
                      </View>
                      <Text variant="label" color={colors.accentText}>
                        Use
                      </Text>
                    </Pressable>
                  </View>
                );
              }}
            />
          )}

          <View style={{ padding: space.lg, paddingBottom: insets.bottom + space.lg }}>
            <PrimaryButton
              label="Browse files instead"
              icon="folder"
              variant="secondary"
              onPress={() => {
                stopPreview();
                onBrowse();
              }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  // flexShrink: 0, or the row shrinks to make room for the list and the tabs get cut off.
  tabsScroll: { flexGrow: 0, flexShrink: 0, marginBottom: space.sm },
  tabs: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: 2, alignItems: 'center' },
  tab: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, minHeight: 40, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth },
  previewBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64 },
});
