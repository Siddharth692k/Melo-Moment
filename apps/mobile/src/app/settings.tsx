import { radius, space } from '@melo/design';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { showDialog } from '@/components/Dialog';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { IconButton, PrimaryButton, Text } from '@/components/ui';
import { backend } from '@/lib/backend';
import { backupSummary, exportBackup, restoreBackup } from '@/lib/backup';
import { clearCache, storageUse, type StorageUse } from '@/lib/cache';
import { formatBytes } from '@/lib/format';
import { IS_SUPPORTED } from '@/lib/library';
import { refreshLibrary, relockAll, useLibrary } from '@/lib/library-store';
import { AUTO_LOCK_CHOICES, loadSettings, saveSettings, type Appearance, type AutoLockMinutes } from '@/lib/settings';
import { useTheme } from '@/theme/theme';

const OPTIONS: { value: Appearance; label: string; detail: string }[] = [
  { value: 'system', label: 'Match system', detail: 'Light or dark, the same as your phone' },
  { value: 'light', label: 'Light', detail: 'Always light' },
  { value: 'dark', label: 'Dark', detail: 'Always dark' },
];

export default function Settings() {
  const { colors, appearance, setAppearance } = useTheme();
  const insets = useSafeAreaInsets();
  const library = useLibrary();
  const [use, setUse] = useState<(StorageUse & { memories: number }) | null>(null);
  const [busy, setBusy] = useState<'clear' | 'backup' | 'restore' | null>(null);
  const [version, setVersion] = useState(0);
  const memoriesKey = library?.memories.map((m) => m.file.uri).join('|') ?? '';

  // Sizes are read off the main path: they can take a moment with many memories.
  useEffect(() => {
    if (!IS_SUPPORTED) return;
    const list = library?.memories ?? [];
    let cancelled = false;
    (async () => {
      let memories = 0;
      for (const m of list) memories += await backend.size(m.file).catch(() => 0);
      if (!cancelled) setUse({ ...storageUse(), memories });
    })();
    return () => {
      cancelled = true;
    };
    // memoriesKey and version change when the library or the cache changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoriesKey, version]);

  async function onClearCache() {
    setBusy('clear');
    try {
      // Open locked memories use cached copies: lock them first.
      relockAll();
      await clearCache();
      await refreshLibrary();
    } finally {
      setBusy(null);
      setVersion((v) => v + 1);
    }
  }

  async function onBackup() {
    setBusy('backup');
    try {
      await exportBackup();
    } catch (e) {
      showDialog('Couldn’t make the backup', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function onRestore() {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets[0]) return;
    setBusy('restore');
    try {
      const r = restoreBackup(picked.assets[0].uri);
      await refreshLibrary();
      showDialog(
        'Backup restored',
        r.locks + r.recordings === 0
          ? 'Everything in this backup is already on this phone.'
          : `Added ${r.locks} ${r.locks === 1 ? 'lock' : 'locks'} and ${r.recordings} ${r.recordings === 1 ? 'recording' : 'recordings'}. ` +
              'Locked memories from another phone open with their recovery code; then you can set a new PIN.',
      );
    } catch (e) {
      showDialog('Couldn’t restore the backup', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setVersion((v) => v + 1);
    }
  }

  const [autoLock, setAutoLock] = useState<AutoLockMinutes>(() => loadSettings().autoLockMinutes);
  function chooseAutoLock(m: AutoLockMinutes) {
    setAutoLock(m);
    saveSettings({ ...loadSettings(), autoLockMinutes: m });
  }

  const summary = IS_SUPPORTED ? backupSummary() : { locks: 0, recordings: 0, bytes: 0 };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">Settings</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: insets.bottom + space.xxl }}>
        <View style={{ gap: space.sm }}>
          <Text variant="label" muted>
            Appearance
          </Text>
          <View
            accessibilityRole="radiogroup"
            style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            {OPTIONS.map((o, i) => {
              const selected = appearance === o.value;
              return (
                <Pressable
                  key={o.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${o.label}. ${o.detail}`}
                  onPress={() => setAppearance(o.value)}
                  style={({ pressed }) => [
                    styles.option,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    { opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="label">{o.label}</Text>
                    <Text variant="caption" muted>
                      {o.detail}
                    </Text>
                  </View>
                  {selected && <Icon name="check" size={22} color={colors.accentText} />}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: space.sm }}>
          <Text variant="label" muted>
            Help
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/guide')}
            style={({ pressed }) => [styles.group, styles.option, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text variant="label">How to use Melo Moment</Text>
              <Text variant="caption" muted>
                Step-by-step guide, and the welcome tour again
              </Text>
            </View>
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        {IS_SUPPORTED && (
          <View style={{ gap: space.sm }}>
            <Text variant="label" muted>
              Lock open memories again
            </Text>
            <View accessibilityRole="radiogroup" style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {AUTO_LOCK_CHOICES.map((m, i) => {
                const selected = autoLock === m;
                const label = m === 0 ? 'Only when I leave the app' : `After ${m} ${m === 1 ? 'minute' : 'minutes'} without use`;
                return (
                  <Pressable
                    key={m}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={label}
                    onPress={() => chooseAutoLock(m)}
                    style={({ pressed }) => [
                      styles.option,
                      i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                      { opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Text variant="label" style={{ flex: 1 }}>
                      {label}
                    </Text>
                    {selected && <Icon name="check" size={22} color={colors.accentText} />}
                  </Pressable>
                );
              })}
            </View>
            <Text variant="caption" muted>
              Leaving the app always locks them. Sharing, deleting or taking a memory out of its lock always asks for your PIN,
              pattern or password.
            </Text>
          </View>
        )}

        {IS_SUPPORTED && (
          <View style={{ gap: space.sm }}>
            <Text variant="label" muted>
              Storage
            </Text>
            <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {[
                { label: 'Memories', detail: 'In your gallery', size: use?.memories },
                { label: 'Locked memories', detail: 'Encrypted, inside the app', size: use?.locked },
                { label: 'Saved recordings', detail: 'Voice notes you can reuse', size: use?.recordings },
                { label: 'Cache', detail: 'Temporary copies; safe to clear', size: use?.cache },
              ].map((row, i) => (
                <View key={row.label} style={[styles.option, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text variant="label">{row.label}</Text>
                    <Text variant="caption" muted>
                      {row.detail}
                    </Text>
                  </View>
                  <Text muted>{row.size === undefined ? '…' : formatBytes(row.size)}</Text>
                </View>
              ))}
            </View>
            <PrimaryButton label="Clear cache" variant="secondary" busy={busy === 'clear'} onPress={onClearCache} />
            <Text variant="caption" muted>
              Clearing the cache never deletes memories, locked memories or recordings. Open locked memories lock again.
            </Text>
          </View>
        )}

        {IS_SUPPORTED && (
          <View style={{ gap: space.sm }}>
            <Text variant="label" muted>
              Backup
            </Text>
            <Text muted>
              Locked memories and saved recordings are kept inside the app, so uninstalling it deletes them. A backup file keeps a
              copy you can save to Drive, Files or a computer.
            </Text>
            <Text variant="caption" muted>
              Now: {summary.locks} {summary.locks === 1 ? 'lock' : 'locks'}, {summary.recordings}{' '}
              {summary.recordings === 1 ? 'recording' : 'recordings'} · {formatBytes(summary.bytes)}
            </Text>
            <PrimaryButton label="Back up" icon="share" busy={busy === 'backup'} onPress={onBackup} />
            <PrimaryButton label="Restore a backup" variant="secondary" busy={busy === 'restore'} onPress={onRestore} />
            <Text variant="caption" muted>
              Locked memories stay encrypted in the backup. On this phone they open as before; on another phone, with each lock’s
              recovery code. Recordings in the backup are not encrypted. Your normal memories are already in your gallery.
            </Text>
          </View>
        )}

        <View style={{ gap: space.sm }}>
          <Text variant="label" muted>
            Where your memories are kept
          </Text>
          <Text>{backend.location}</Text>
          <Text muted>
            Each memory is a normal photo with its song saved inside, and each collection is a folder. Your gallery shows
            them as ordinary photos; only Melo Moment plays the song.
          </Text>
          <Text variant="caption" muted>
            Nothing is uploaded. Melo Moment has no account and no cloud.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  group: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60 },
});
