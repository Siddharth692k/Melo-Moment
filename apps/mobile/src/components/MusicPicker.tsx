import { fonts, radius, space, type as typeScale } from '@melo/design';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, PermissionsAndroid, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { IconButton, PrimaryButton, Text } from './ui';
import { formatDuration } from '@/lib/format';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { MeloStore, type PhoneSong } from '../../modules/melo-store';

/** Asks for permission to see the phone's music. */
async function askMusicAccess(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const api = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version);
  const permission = api >= 33 ? ('android.permission.READ_MEDIA_AUDIO' as never) : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}

type State = { kind: 'loading' } | { kind: 'denied' } | { kind: 'ready'; songs: PhoneSong[] } | { kind: 'error'; message: string };

/**
 * "Choose a song": the music on the phone, searchable, with a preview button on each song.
 * Browse files is still there for songs outside the music library.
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
  const player = useRef<AudioPlayer | null>(null);

  function stopPreview() {
    player.current?.remove();
    player.current = null;
    setPreviewing(null);
  }

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      if (!MeloStore?.listMusic) return setState({ kind: 'error', message: 'Your music can’t be listed on this device. Use Browse files.' });
      if (!(await askMusicAccess())) return !cancelled && setState({ kind: 'denied' });
      try {
        const songs = await MeloStore.listMusic();
        if (!cancelled) setState({ kind: 'ready', songs });
      } catch (e) {
        if (!cancelled) setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
      player.current?.remove();
      player.current = null;
    };
  }, [visible]);

  const shown = useMemo(() => {
    if (state.kind !== 'ready') return [];
    const q = query.trim().toLowerCase();
    return q ? state.songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q)) : state.songs;
  }, [state, query]);

  function preview(song: PhoneSong) {
    if (previewing === song.uri) return stopPreview();
    player.current?.remove();
    const p = createAudioPlayer(song.uri);
    player.current = p;
    setPreviewing(song.uri);
    // Start a little into the song, where it usually gets going.
    const sub = p.addListener('playbackStatusUpdate', (s) => {
      if (s.isLoaded && sub) {
        sub.remove();
        if (song.durationMs > 60_000) p.seekTo(30);
        p.play();
      }
    });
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
          <Text variant="title">Choose a song</Text>
          <View style={{ width: 48 }} />
        </View>

        <View style={[readable, styles.fill]}>
          {state.kind === 'ready' && (
            <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Icon name="music" size={18} color={colors.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={`Search ${state.songs.length} ${state.songs.length === 1 ? 'song' : 'songs'}`}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Search your songs"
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
                {state.kind === 'denied' ? 'Allow access to your music' : 'Couldn’t list your music'}
              </Text>
              <Text muted style={styles.centerText}>
                {state.kind === 'denied'
                  ? 'Melo Moment lists your songs so you can pick one. Nothing leaves your phone. You can also pick a file instead.'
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
                  {state.songs.length === 0 ? 'No songs on this phone yet. Download one, or pick a file.' : 'No songs match your search.'}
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
                        onPick(item);
                      }}
                      style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.6 : 1 }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text variant="label" numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text variant="caption" muted numberOfLines={1}>
                          {[item.artist, formatDuration(item.durationMs)].filter(Boolean).join(', ')}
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
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth },
  previewBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64 },
});
