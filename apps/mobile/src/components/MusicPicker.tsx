import { fonts, radius, space, type as typeScale } from '@melo/design';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Modal, PermissionsAndroid, Platform, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bead, GlassWindow } from './Glass';
import { Icon } from './Icon';
import { Loading } from './Loading';
import { NewTag, SCAN_WIDTH, ScanButton } from './ScanButton';
import { IconButton, PrimaryButton, Text } from './ui';
import { formatDuration } from '@/lib/format';
import { SOURCES, SUGGESTIONS, creditLine, type FreeTrack } from '@/lib/free-music';
import { useFreeSearch, usePreview } from './picker-hooks';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { MeloStore, type AudioCategory, type PhoneSong } from '../../modules/melo-store';

type TabKey = AudioCategory | 'free';

/** The phone's tabs, in order. A tab shows only when it has something in it. */
const CATEGORIES: { key: AudioCategory; label: string; one: string; many: string }[] = [
  { key: 'music', label: 'Songs', one: 'song', many: 'songs' },
  { key: 'recording', label: 'Recordings', one: 'recording', many: 'recordings' },
  { key: 'whatsapp', label: 'WhatsApp', one: 'file', many: 'files' },
  { key: 'podcast', label: 'Podcasts', one: 'episode', many: 'episodes' },
  { key: 'alert', label: 'Ringtones and alerts', one: 'sound', many: 'sounds' },
  { key: 'other', label: 'Other', one: 'file', many: 'files' },
];

/** File names used as titles ("_Raja_Kaiya_Vecha_Ringtone_") read better with spaces. */
function cleanTitle(title: string): string {
  return title.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title;
}

/** Songs by title; everything else newest first (recordings and voice notes are found by date). */
function sortFor(category: AudioCategory, list: PhoneSong[]): PhoneSong[] {
  return [...list].sort((a, b) =>
    category === 'music' ? cleanTitle(a.title).localeCompare(cleanTitle(b.title), undefined, { sensitivity: 'base' }) : b.addedMs - a.addedMs,
  );
}

/** "12 Dec 2026", for recordings, which are found by when they were made. */
function shortDate(ms: number): string {
  return ms > 0 ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

const audioPermission = () =>
  Number(Platform.Version) >= 33 ? ('android.permission.READ_MEDIA_AUDIO' as never) : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;

/** Asks for permission to see the phone's audio. */
async function askAudioAccess(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  return (await PermissionsAndroid.request(audioPermission())) === PermissionsAndroid.RESULTS.GRANTED;
}

/** Whether it's allowed already, without asking. */
const hasAudioAccess = async () => Platform.OS === 'android' && (await PermissionsAndroid.check(audioPermission()));

/** "New: 2 in Songs, 1 in WhatsApp" */
function newText(added: PhoneSong[]): string {
  const parts = CATEGORIES.map((c) => ({ label: c.label, n: added.filter((s) => s.category === c.key).length })).filter((c) => c.n > 0);
  return `New: ${parts.map((c) => `${c.n} in ${c.label}`).join(', ')}`;
}

/** The phone's own audio. "denied" still lets Free music work. */
type Phone = { kind: 'loading' } | { kind: 'denied' } | { kind: 'ready'; songs: PhoneSong[] } | { kind: 'error'; message: string };

/**
 * "Choose audio": the phone's audio in tabs (songs, recordings, WhatsApp…), plus Free music
 * from online libraries, all searchable, with a preview button on each.
 * Browse files is still there for anything not listed.
 */
export function MusicPicker({
  visible,
  onClose,
  onPick,
  onPickFree,
  onBrowse,
}: {
  visible: boolean;
  onClose(): void;
  onPick(song: PhoneSong): void;
  onPickFree(track: FreeTrack): void;
  onBrowse(): void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [phone, setPhone] = useState<Phone>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [freeQuery, setFreeQuery] = useState('');
  const [tab, setTab] = useState<TabKey | null>(null);
  const { previewing, toggle: preview, stop: stopPreview } = usePreview();
  const { state: free, search, cancel: cancelFree } = useFreeSearch();

  /** Added to the phone since the picker opened: at the top of their tab, marked New. */
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  /** A scan the user asked for is running. */
  const [scanning, setScanning] = useState(false);
  /** What the last scan found; shown here because toasts sit under this sheet. */
  const [note, setNote] = useState<string | null>(null);
  /** Which opening of the picker this is; 0 while closed, so late answers are dropped. */
  const opening = useRef(0);
  const openings = useRef(0);
  /** The files listed so far; null before the first list. */
  const known = useRef<Set<string> | null>(null);

  /** Lists the phone's audio (again). `tell` also says when there's nothing new. */
  async function scan(tell = false) {
    const mine = opening.current;
    if (!mine || !MeloStore?.listAudio) return;
    if (tell) {
      setScanning(true);
      setNote(null);
    }
    try {
      const songs = await MeloStore.listAudio();
      if (opening.current !== mine) return;
      const before = known.current;
      const added = before ? songs.filter((s) => !before.has(s.uri)) : [];
      known.current = new Set([...(before ?? []), ...songs.map((s) => s.uri)]);
      setPhone({ kind: 'ready', songs });
      if (added.length > 0) {
        setFresh((s) => new Set([...s, ...added.map((a) => a.uri)]));
        setNote(newText(added));
      } else if (tell) setNote('Nothing new on this phone');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (opening.current !== mine) return;
      if (!known.current) setPhone({ kind: 'error', message });
      else if (tell) setNote(`Couldn’t scan. ${message}`);
    } finally {
      if (tell) setScanning(false);
    }
  }

  // Back from another app, where they may have just saved a song: list again.
  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void hasAudioAccess().then((ok) => (ok ? scan() : undefined));
    });
    return () => sub.remove();
  }, [visible]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  useEffect(() => {
    if (!visible) return;
    const mine = ++openings.current;
    opening.current = mine;
    known.current = null;
    (async () => {
      if (!MeloStore?.listAudio) return setPhone({ kind: 'error', message: 'Your audio can’t be listed on this device.' });
      const allowed = await askAudioAccess();
      if (opening.current !== mine) return;
      setFresh(new Set());
      setNote(null);
      if (!allowed) return setPhone({ kind: 'denied' });
      await scan();
    })();
    return () => {
      opening.current = 0;
      stopPreview();
      cancelFree();
    };
    // Only when the picker opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /** The phone's tabs that have something in them, each with its files sorted. */
  const groups = useMemo(() => {
    if (phone.kind !== 'ready') return [];
    return CATEGORIES.map((c) => {
      const items = sortFor(c.key, phone.songs.filter((s) => s.category === c.key));
      return { ...c, items: [...items.filter((s) => fresh.has(s.uri)), ...items.filter((s) => !fresh.has(s.uri))] };
    }).filter((g) => g.items.length > 0);
  }, [phone, fresh]);

  /** All tabs: the phone's songs first, then Free music, then the rest of the phone's audio. */
  const tabs = useMemo(() => {
    const list: { key: TabKey; label: string; count?: number }[] = groups.map((g) => ({ key: g.key, label: g.label, count: g.items.length }));
    const at = list[0]?.key === 'music' ? 1 : 0;
    list.splice(at, 0, { key: 'free', label: 'Free music' });
    return list;
  }, [groups]);

  // Without the phone's audio (not allowed, or nothing there), start on Free music.
  const activeKey: TabKey = tab && tabs.some((t) => t.key === tab) ? tab : phone.kind === 'loading' ? 'music' : (groups[0]?.key ?? 'free');
  const current = groups.find((g) => g.key === activeKey);

  const shown = useMemo(() => {
    const items = current?.items ?? [];
    const q = query.trim().toLowerCase();
    return q ? items.filter((s) => `${s.title} ${s.artist} ${s.name}`.toLowerCase().includes(q)) : items;
  }, [current, query]);

  function chooseTab(key: TabKey) {
    stopPreview();
    setQuery('');
    setTab(key);
  }

  function searchFree(q: string, page = 1, again = false) {
    if (page === 1) stopPreview();
    return search(q, page, again);
  }

  // Free music: songs show as soon as the tab opens, and typing searches once you pause
  // (450 ms), not on every letter. Clearing the box goes back to the songs.
  const onFree = visible && activeKey === 'free';
  useEffect(() => {
    if (!onFree) return;
    const words = freeQuery.trim();
    const timer = setTimeout(() => void searchFree(words), words ? 450 : 0);
    return () => clearTimeout(timer);
    // searchFree is a plain function; the search itself skips what's already shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onFree, freeQuery]);

  function pickFree(item: FreeTrack) {
    stopPreview();
    onPickFree(item);
  }

  /** Typing in Free music's search (the search runs once typing pauses). */
  function changeFreeQuery(t: string) {
    setFreeQuery(t);
  }

  function close() {
    stopPreview();
    setQuery('');
    onClose();
  }

  const chip = (on: boolean) =>
    on ? { backgroundColor: colors.primary, borderColor: colors.primary } : { backgroundColor: colors.surface, borderColor: colors.border };

  function retryAccess() {
    setPhone({ kind: 'loading' });
    void (async () => {
      if (!(await askAudioAccess())) return setPhone({ kind: 'denied' });
      await scan();
    })();
  }

  function renderFree() {
    return (
      <View style={styles.fill}>
        <SearchBox
          value={freeQuery}
          onChange={changeFreeQuery}
          placeholder="Search free songs and sounds"
          label="Search free music"
          onSubmit={() => void searchFree(freeQuery)}
        />

        {!freeQuery.trim() && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.tabsScroll} contentContainerStyle={styles.tabs}>
            {SUGGESTIONS.map((s) => (
              <Pressable
                key={s}
                accessibilityRole="button"
                accessibilityLabel={`Search ${s}`}
                onPress={() => setFreeQuery(s)}
                style={[styles.tab, chip(false)]}
              >
                <Text variant="label">{s}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {(free.kind === 'idle' || free.kind === 'searching') && (
          <View style={styles.center}>
            <Loading kind="record" text="Finding free music…" />
          </View>
        )}

        {free.kind === 'error' && <Message title="Couldn’t search" body={free.message} action={{ label: 'Try again', onPress: () => void searchFree(free.query, 1, true) }} />}

        {free.kind === 'results' && (
          <FlatList
            data={free.items}
            keyExtractor={(t) => t.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: space.lg }}
            onEndReachedThreshold={0.5}
            onEndReached={() => {
              if (free.hasMore && !free.more) void searchFree(free.query, free.page + 1);
            }}
            ListHeaderComponent={
              free.query ? undefined : (
                <Text variant="caption" muted style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
                  Songs and sounds you’re free to use, from Jamendo, Freesound and Wikimedia Commons. The artist is credited on the memory.
                </Text>
              )
            }
            ListEmptyComponent={
              <Text muted style={[styles.centerText, { padding: space.xl }]}>
                {free.query ? `Nothing found for “${free.query}”. Try another word.` : 'No songs to show right now. Try a search.'}
              </Text>
            }
            ListFooterComponent={
              free.more ? (
                <Loading row kind="record" text="Finding more…" style={{ padding: space.lg }} />
              ) : free.items.length > 0 ? (
                <Text variant="caption" muted style={[styles.centerText, { padding: space.lg }]}>
                  {`Found with ${SOURCES.map((s) => s.name).join(' and ')}. Free to use with credit to the artist.`}
                </Text>
              ) : undefined
            }
            renderItem={({ item }) => (
              <AudioRow
                title={item.title}
                detail={[formatDurationOrNull(item.durationMs), creditLine(item.artist, item.credit)].filter(Boolean).join(', ')}
                playing={previewing === item.id}
                onPreview={() => preview(item.id, item.audioUrl, item.durationMs, false)}
                onUse={() => pickFree(item)}
              />
            )}
          />
        )}
      </View>
    );
  }

  function renderPhone() {
    if (phone.kind === 'loading')
      return (
        <View style={styles.center}>
          <Loading kind="sound" text="Listing your audio…" />
        </View>
      );
    if (phone.kind === 'denied')
      return (
        <Message
          title="Allow access to your audio"
          body="Melo Moment lists your songs and recordings so you can pick one. Nothing leaves your phone."
          action={{ label: 'Allow access', onPress: retryAccess }}
        />
      );
    if (phone.kind === 'error') return <Message title="Couldn’t list your audio" body={`${phone.message} Use Free music or Browse files.`} />;
    if (!current) return <Message title="No audio on this phone yet" body="Save a song or recording to this phone, then come back or tap Scan. Or try Free music." />;
    return (
      <View style={styles.fill}>
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={`Search ${current.items.length} ${current.items.length === 1 ? current.one : current.many}`}
          label={`Search ${current.label.toLowerCase()}`}
        />
        <FlatList
          data={shown}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => void scan(true)} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
          keyExtractor={(s) => s.uri}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space.lg }}
          ListEmptyComponent={<Text muted style={[styles.centerText, { padding: space.xl }]}>Nothing matches your search.</Text>}
          renderItem={({ item }) => (
            <AudioRow
              title={cleanTitle(item.title)}
              detail={[item.category === 'music' ? item.artist : shortDate(item.addedMs), formatDuration(item.durationMs)].filter(Boolean).join(', ')}
              isNew={fresh.has(item.uri)}
              playing={previewing === item.uri}
              onPreview={() => preview(item.uri, item.uri, item.durationMs, item.category === 'music')}
              onUse={() => {
                stopPreview();
                setQuery('');
                onPick({ ...item, title: cleanTitle(item.title) });
              }}
            />
          )}
        />
      </View>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <GlassWindow>
      <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={styles.header}>
          <View style={{ width: SCAN_WIDTH }}>
            <IconButton bead icon="close" label="Close" onPress={close} />
          </View>
          <Text variant="title">Choose audio</Text>
          {phone.kind === 'ready' && activeKey !== 'free' ? (
            <ScanButton scanning={scanning} label="Scan for new audio" onPress={() => void scan(true)} />
          ) : (
            <View style={{ width: SCAN_WIDTH }} />
          )}
        </View>

        <View style={[readable, styles.fill]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabs}>
            {tabs.map((t) => {
              const on = t.key === activeKey;
              return (
                <Pressable
                  key={t.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={t.count === undefined ? t.label : `${t.label}, ${t.count}`}
                  onPress={() => chooseTab(t.key)}
                  style={[styles.tab, chip(on)]}
                >
                  <Bead chip color={on ? colors.primary : colors.surface} />
                  {t.key === 'free' && <Icon name="music" size={16} color={on ? colors.onPrimary : colors.accentText} />}
                  <Text variant="label" color={on ? colors.onPrimary : colors.text}>
                    {t.label}
                  </Text>
                  {t.count !== undefined && (
                    <Text variant="caption" color={on ? colors.onPrimary : colors.textMuted}>
                      {t.count}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>

          {note && (
            <Text variant="caption" muted accessibilityLiveRegion="polite" style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
              {note}
            </Text>
          )}

          {activeKey === 'free' ? renderFree() : renderPhone()}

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
      </GlassWindow>
    </Modal>
  );
}

function SearchBox({ value, onChange, placeholder, label, onSubmit }: { value: string; onChange(t: string): void; placeholder: string; label: string; onSubmit?(): void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Icon name="music" size={18} color={colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        onSubmitEditing={onSubmit}
        style={[typeScale.body, { flex: 1, fontFamily: fonts.regular, color: colors.text, paddingVertical: space.sm }]}
        returnKeyType="search"
      />
      {value.length > 0 && <IconButton icon="close" label="Clear" size={36} onPress={() => onChange('')} />}
    </View>
  );
}

function AudioRow({ title, detail, isNew, playing, onPreview, onUse }: { title: string; detail: string; isNew?: boolean; playing: boolean; onPreview(): void; onUse(): void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${playing ? 'Stop' : 'Preview'} ${title}`}
        onPress={onPreview}
        style={[styles.previewBtn, { backgroundColor: playing ? colors.primary : colors.surface }]}
      >
        <Bead color={playing ? colors.primary : colors.surface} />
        <Icon name={playing ? 'pause' : 'play'} size={18} color={playing ? colors.onPrimary : colors.text} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Use ${title}${isNew ? ', new' : ''}`}
        onPress={onUse}
        style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.6 : 1 }]}
      >
        <View style={{ flex: 1 }}>
          <Text variant="label" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="caption" muted numberOfLines={1}>
            {detail}
          </Text>
        </View>
        {isNew && <NewTag />}
        <Text variant="label" color={colors.accentText}>
          Use
        </Text>
      </Pressable>
    </View>
  );
}

function Message({ title, body, action }: { title: string; body: string; action?: { label: string; onPress(): void } }) {
  return (
    <View style={[styles.center, { gap: space.md, padding: space.xl }]}>
      <Text variant="title" style={styles.centerText}>
        {title}
      </Text>
      <Text muted style={styles.centerText}>
        {body}
      </Text>
      {action && <PrimaryButton label={action.label} variant="secondary" onPress={action.onPress} />}
    </View>
  );
}

function formatDurationOrNull(ms: number): string | null {
  return ms > 0 ? formatDuration(ms) : null;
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
