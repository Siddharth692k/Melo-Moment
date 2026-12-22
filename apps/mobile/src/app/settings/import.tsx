import { radius, space } from '@melo/design';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { memoryTitle } from '@/components/MemoryTile';
import { Pressable } from '@/components/Pressable';
import { NewTag, SCAN_WIDTH, ScanButton } from '@/components/ScanButton';
import { toastDone, toastFailed, useToastLift } from '@/components/Toast';
import { IconButton, PrimaryButton, Text } from '@/components/ui';
import { formatBytes, formatMemoryDate } from '@/lib/format';
import { useHand } from '@/lib/hand';
import { importedText, importMemories } from '@/lib/import-memories';
import { coverSource } from '@/lib/library';
import { refreshLibrary } from '@/lib/library-store';
import { onePicker } from '@/lib/one-picker';
import { CAN_SEARCH_PHONE, hasPhoneAccess, openPhoneAccess, searchPhone, type Found, type FoundBackup, type FoundMemory } from '@/lib/phone-files';
import { recoverOrphans, recoverWithDialogs } from '@/lib/recover';
import { askRestore, restoreWithDialogs } from '@/lib/restore-dialogs';
import { gridColumns, readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

const GAP = space.sm;
const SIDE = space.lg;
/** Older backups stay behind "Show all". */
const FEW_BACKUPS = 2;

const memoriesText = (n: number) => `${n} ${n === 1 ? 'memory' : 'memories'}`;

/** "2 new memories and 1 new backup found" */
function newText(memories: number, backups: number): string {
  const parts = [memories > 0 ? `${memories} new ${memories === 1 ? 'memory' : 'memories'}` : '', backups > 0 ? `${backups} new ${backups === 1 ? 'backup' : 'backups'}` : ''];
  return `${parts.filter(Boolean).join(' and ')} found`;
}

/** Settings › Import memories: the memories and backups found on this phone, ready to add. */
export default function Import() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [access, setAccess] = useState(hasPhoneAccess);
  const [found, setFound] = useState<Found | null>(null);
  /** Everything is ticked at first; these were taken off. */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  /** What it is doing now; null when idle. */
  const [busy, setBusy] = useState<string | null>(null);
  const [allBackups, setAllBackups] = useState(false);
  /** Found by a later scan than the first: shown at the top, marked New. */
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  /** A scan the user asked for is running. */
  const [scanning, setScanning] = useState(false);
  const searching = useRef<Promise<void> | null>(null);
  /** Everything the scans so far have shown (memory ids and backup files); null before the first. */
  const known = useRef<Set<string> | null>(null);
  const working = useRef(false);

  /** `tell`: say what's new; 'always' also says when there's nothing. */
  const search = useCallback((tell?: 'new' | 'always'): Promise<void> => {
    if (searching.current) return searching.current;
    const job = searchPhone()
      .then(
        (f) => {
          const before = known.current;
          const memories = before ? f.memories.filter((x) => !before.has(x.memory.id)) : [];
          const backups = before ? f.backups.filter((x) => !before.has(x.uri)) : [];
          known.current = new Set([...(before ?? []), ...f.memories.map((x) => x.memory.id), ...f.backups.map((x) => x.uri)]);
          if (memories.length > 0) setFresh((s) => new Set([...s, ...memories.map((x) => x.memory.id)]));
          setFound(f);
          if (tell && memories.length + backups.length > 0) toastDone(newText(memories.length, backups.length));
          else if (tell === 'always') toastDone('Nothing new found');
        },
        (e) => {
          setFound((f) => f ?? { memories: [], backups: [], already: 0 });
          toastFailed('Couldn’t search this phone', e);
        },
      )
      .finally(() => {
        searching.current = null;
      });
    searching.current = job;
    return job;
  }, []);

  // Search on opening, and again each time the user comes back to the app: from Android's
  // switch, or from another app where they may have just saved a memory.
  useEffect(() => {
    if (access) void search();
  }, [access, search]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      const allowed = hasPhoneAccess();
      setAccess(allowed);
      if (allowed && known.current && !working.current) void search('new');
    });
    return () => sub.remove();
  }, [search]);

  async function scan() {
    if (busy || scanning) return;
    setScanning(true);
    await searching.current; // one that began before the tap may have missed the newest file
    await search('always');
    setScanning(false);
  }

  const chosen = found?.memories.filter((f) => !off.has(f.memory.id)) ?? [];
  const barHeight = insets.bottom + space.md * 2 + 56;
  const showBar = access && !!found && found.memories.length > 0;
  useToastLift(showBar ? barHeight : 0);

  /** Runs one job at a time, then looks again so the list is right. */
  async function run(text: string, job: () => Promise<void>) {
    if (busy) return;
    working.current = true;
    setBusy(text);
    try {
      await job();
    } catch (e) {
      showDialog('Couldn’t import', e instanceof Error ? e.message : String(e));
    } finally {
      await refreshLibrary();
      await searching.current; // began before the job ended: out of date
      if (hasPhoneAccess()) await search();
      working.current = false;
      setBusy(null);
    }
  }

  const importChosen = () =>
    run('Importing…', async () => {
      const r = await importMemories(chosen.filter((f) => !f.hidden).map((f) => f.memory.uri), setBusy, { originals: true });
      const hidden = chosen.filter((f) => f.hidden).map((f) => f.memory.uri);
      let back = 0;
      let note = '';
      if (hidden.length > 0) {
        try {
          const b = await recoverOrphans(setBusy, new Set(hidden));
          back = b.recovered;
          if (b.declined) note = `${memoriesText(hidden.length)} from before Melo Moment was reinstalled ${hidden.length === 1 ? 'is' : 'are'} still in your gallery. Import again and tap Allow to bring ${hidden.length === 1 ? 'it' : 'them'} back.`;
        } catch (e) {
          note = e instanceof Error ? e.message : String(e);
        }
      }
      const added = r.added + back;
      if (!note && added === chosen.length) {
        toastDone(`${memoriesText(added)} imported`);
        return;
      }
      const files = r.added + r.already + r.hidden + r.silent + r.unreadable + r.failed > 0 ? importedText(r).message : '';
      showDialog(added ? `${memoriesText(added)} imported` : 'Nothing new was added', [files, note].filter(Boolean).join('\n\n'));
    });

  const restore = async (b: FoundBackup) => {
    if (busy || !(await askRestore())) return;
    await run('Restoring…', () => restoreWithDialogs(b.uri, setBusy));
  };

  const pickFiles = async () => {
    if (busy) return;
    const picked = await onePicker(() => DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true })).catch((e) => {
      toastFailed('Couldn’t open your files', e);
      return null;
    });
    if (!picked || picked.canceled || picked.assets.length === 0) return;
    await run('Importing…', async () => {
      const r = await importMemories(picked.assets.map((a) => a.uri), setBusy);
      const { title, message } = importedText(r);
      const [backup] = r.backups;
      if (!backup) {
        showDialog(title, message);
        return;
      }
      // A backup file goes to the usual restore, after saying what happened to the other files.
      const before = [
        picked.assets.length > r.backups.length ? message : '',
        r.backups.length > 1 ? 'You picked more than one backup file. This restores the first; import the others after it.' : '',
      ];
      if (await askRestore(before.filter(Boolean).join('\n\n'))) {
        setBusy('Restoring…');
        await restoreWithDialogs(backup, setBusy);
      }
    });
  };

  const toggle = (id: string) =>
    setOff((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const columns = gridColumns(width) + 1;
  const tile = Math.floor((width - SIDE * 2 - GAP * (columns - 1)) / columns);
  const backups = found?.backups ?? [];
  const isNew = (f: FoundMemory) => fresh.has(f.memory.id);
  const listed = found ? [...found.memories.filter(isNew), ...found.memories.filter((f) => !isNew(f))] : [];

  let body: React.ReactNode;
  if (!access) {
    body = (
      <View style={[readable, styles.message, { paddingBottom: insets.bottom + space.xl }]}>
        <Icon name="folderPlus" size={56} color={colors.textMuted} />
        <Text variant="title" style={styles.centred}>
          {CAN_SEARCH_PHONE ? 'Let Melo Moment find them for you' : 'Choose your files'}
        </Text>
        <Text muted style={styles.centred}>
          {CAN_SEARCH_PHONE
            ? 'It looks for memories and backups in Downloads, WhatsApp and your other folders, and shows them here. On the next screen, turn on “Allow access to manage all files”, then come back.'
            : 'Pick the memories or the backup file you want to add. You can pick several at once.'}
        </Text>
        {CAN_SEARCH_PHONE && (
          <Text variant="caption" muted style={styles.centred}>
            It only looks for Melo Moment files, never changes the ones it finds, and nothing leaves your phone.
          </Text>
        )}
        {CAN_SEARCH_PHONE ? (
          <PrimaryButton label="Find my memories" disabled={!!busy} onPress={() => void openPhoneAccess().catch((e) => toastFailed('Couldn’t open Android’s settings', e))} />
        ) : (
          <PrimaryButton label="Choose files" busy={!!busy} onPress={() => void pickFiles()} />
        )}
        {CAN_SEARCH_PHONE && <Link label="Choose files instead" disabled={!!busy} onPress={() => void pickFiles()} />}
        {process.env.EXPO_OS === 'android' && (
          <Link label="Bring back memories from before reinstalling" disabled={!!busy} onPress={() => void run('Looking…', () => recoverWithDialogs(showDialog, refreshLibrary))} />
        )}
        {busy && (
          <Text variant="caption" muted accessibilityLiveRegion="polite">
            {busy}
          </Text>
        )}
      </View>
    );
  } else if (!found) {
    body = (
      <View style={styles.message}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text muted accessibilityLiveRegion="polite">
          Looking for memories on this phone…
        </Text>
      </View>
    );
  } else {
    const nothing = found.memories.length === 0;
    body = (
      <FlatList
        data={listed}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void scan()} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
        key={columns}
        numColumns={columns}
        keyExtractor={(f) => f.memory.id}
        extraData={off}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
        contentContainerStyle={{ gap: space.lg, paddingTop: space.sm, paddingBottom: (showBar ? barHeight : insets.bottom) + space.xl }}
        ListHeaderComponent={
          <View style={{ gap: space.xl, paddingHorizontal: SIDE }}>
            {backups.length > 0 && (
              <View style={{ gap: space.sm }}>
                <Text variant="title">{backups.length === 1 ? 'Backup' : 'Backups'}</Text>
                <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  {(allBackups ? backups : backups.slice(0, FEW_BACKUPS)).map((b, i) => (
                    <BackupRow key={b.uri} backup={b} first={i === 0} disabled={!!busy} onRestore={() => void restore(b)} />
                  ))}
                </View>
                {!allBackups && backups.length > FEW_BACKUPS && <Link label={`Show all ${backups.length}`} disabled={!!busy} onPress={() => setAllBackups(true)} />}
              </View>
            )}
            {nothing ? (
              <View style={{ gap: space.xs }}>
                <Text variant="title">No new memories found</Text>
                <Text muted>
                  {found.already > 0
                    ? `The ${memoriesText(found.already)} on this phone ${found.already === 1 ? 'is' : 'are'} already in Melo Moment.`
                    : 'Save a memory someone sent you to this phone, then come back or tap Scan.'}
                </Text>
              </View>
            ) : (
              <View style={{ gap: 2 }}>
                <View style={styles.row}>
                  <Text variant="title" style={{ flex: 1 }}>
                    Memories
                  </Text>
                  <Link
                    label={chosen.length === found.memories.length ? 'Select none' : 'Select all'}
                    disabled={!!busy}
                    onPress={() => setOff(chosen.length === found.memories.length ? new Set(found.memories.map((f) => f.memory.id)) : new Set())}
                  />
                </View>
                <Text variant="caption" muted>
                  Tap one to leave it out.{found.already > 0 ? ` ${found.already} more already in Melo Moment.` : ''}
                </Text>
              </View>
            )}
          </View>
        }
        ListFooterComponent={
          <View style={{ paddingHorizontal: SIDE, gap: space.xs, alignItems: 'flex-start' }}>
            <Text variant="caption" muted>
              Not here? It may be in Google Drive or another app.
            </Text>
            <Link label="Choose files instead" disabled={!!busy} onPress={() => void pickFiles()} />
            {!showBar && busy && (
              <Text variant="caption" muted accessibilityLiveRegion="polite">
                {busy}
              </Text>
            )}
          </View>
        }
        renderItem={({ item }) => <FoundTile found={item} size={tile} on={!off.has(item.memory.id)} isNew={isNew(item)} disabled={!!busy} onPress={() => toggle(item.memory.id)} />}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <View style={{ width: SCAN_WIDTH }}>
          <IconButton icon="back" label="Back" onPress={() => router.back()} />
        </View>
        <Text variant="title">Import memories</Text>
        {access && found ? <ScanButton scanning={scanning} disabled={!!busy} label="Scan for new memories" onPress={() => void scan()} /> : <View style={{ width: SCAN_WIDTH }} />}
      </View>
      <View style={{ flex: 1 }}>{body}</View>
      {showBar && (
        <View style={[styles.bar, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: insets.bottom + space.md }]}>
          <View style={readable}>
            <PrimaryButton
              label={busy ?? (chosen.length ? `Import ${memoriesText(chosen.length)}` : 'Choose memories to import')}
              disabled={!!busy || chosen.length === 0}
              onPress={() => void importChosen()}
            />
          </View>
        </View>
      )}
    </View>
  );
}

/** A text button. */
function Link({ label, disabled, onPress }: { label: string; disabled: boolean; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Text
      variant="label"
      color={disabled ? colors.textMuted : colors.accentText}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={styles.link}
      onPress={disabled ? undefined : onPress}
    >
      {label}
    </Text>
  );
}

/** One memory found: its cover, title and date, and whether it will be imported. */
function FoundTile({ found, size, on, isNew, disabled, onPress }: { found: FoundMemory; size: number; on: boolean; isNew: boolean; disabled: boolean; onPress(): void }) {
  const { colors } = useTheme();
  const m = found.memory;
  const title = memoryTitle(m);
  const date = formatMemoryDate(m);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={`${isNew ? 'New. ' : ''}${title === date ? date : `${title}, ${date}`}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ width: size, gap: 2, opacity: pressed ? 0.8 : 1 })}
    >
      <View>
        <Image
          source={coverSource(m)}
          style={{ width: size, height: size, borderRadius: radius.photo, backgroundColor: colors.border, opacity: on ? 1 : 0.45 }}
          contentFit="cover"
          recyclingKey={m.id}
        />
        <View style={[styles.tick, on ? { backgroundColor: colors.primary, borderColor: colors.primary } : { backgroundColor: '#0006', borderColor: '#FFFFFF' }]}>
          {on && <Icon name="check" size={16} color={colors.onPrimary} />}
        </View>
        {isNew && (
          <View style={styles.isNew}>
            <NewTag />
          </View>
        )}
      </View>
      <Text variant="caption" numberOfLines={1}>
        {title}
      </Text>
      <Text variant="caption" muted numberOfLines={1}>
        {title === date ? ' ' : date}
      </Text>
    </Pressable>
  );
}

function BackupRow({ backup, first, disabled, onRestore }: { backup: FoundBackup; first: boolean; disabled: boolean; onRestore(): void }) {
  const { colors } = useTheme();
  const hand = useHand();
  const date = new Date(backup.modified).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <View
      style={[
        styles.backup,
        { flexDirection: hand === 'left' ? 'row-reverse' : 'row' },
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text variant="label">{date}</Text>
        <Text variant="caption" muted numberOfLines={1}>
          {formatBytes(backup.size)}, in {backup.place}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Restore the backup from ${date}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onRestore}
        style={({ pressed }) => [styles.restore, { borderColor: colors.border, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
      >
        <Text variant="label" color={colors.accentText}>
          Restore
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, paddingHorizontal: space.xl },
  centred: { textAlign: 'center' },
  link: { paddingVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  group: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  backup: { alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  restore: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1 },
  isNew: { position: 'absolute', top: space.xs, left: space.xs },
  tick: { position: 'absolute', top: space.xs, right: space.xs, width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.md, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth },
});
