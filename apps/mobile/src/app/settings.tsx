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
import { backupSummary, exportBackup, FOUND_TITLE, foundMessage, hasLockedMemories, RestoreCancelled, restoredText, restoreEverything, type BackupSummary } from '@/lib/backup';
import { backUpNow, forgetDriveIndex, restoreFromDrive, useDriveStatus } from '@/lib/drive-backup';
import { connectGoogle, disconnectGoogle, googleEmail, isGoogleConnected } from '@/lib/google';
import { clearCache, storageUse, type StorageUse } from '@/lib/cache';
import { formatBytes } from '@/lib/format';
import { IS_SUPPORTED } from '@/lib/library';
import { refreshLibrary, relockAll, useLibrary } from '@/lib/library-store';
import { AUTO_LOCK_CHOICES, loadSettings, saveSettings, type Appearance, type AutoLockMinutes, type Rotation } from '@/lib/settings';
import { AppLockConfirmSheet, AppLockSetupSheet } from '@/components/LockSheets';
import { appLockStatus, removeAppLock, setAppLockEnabled, type AppLockStatus } from '@/lib/app-lock';
import { biometricsAvailable, confirmWithBiometrics, forgetAllLockKeys } from '@/lib/biometrics';
import { applyRotation } from '@/lib/rotation';
import { askPhotoAccess, recoverWithDialogs } from '@/lib/recover';
import { readable } from '@/theme/layout';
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
  const [busy, setBusy] = useState<'clear' | 'backup' | 'restore' | 'recover' | null>(null);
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
    if (!(await confirmLockedBackup())) return;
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
      const r = await restoreEverything(picked.assets[0].uri, undefined, (count) =>
        new Promise((resolve) =>
          showDialog(FOUND_TITLE, foundMessage(count), [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Continue', onPress: () => resolve(true) },
          ]),
        ),
      );
      await refreshLibrary();
      showDialog('Backup restored', restoredText(r));
    } catch (e) {
      if (!(e instanceof RestoreCancelled)) showDialog('Couldn’t restore the backup', e instanceof Error ? e.message : String(e));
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

  const [summary, setSummary] = useState<BackupSummary | null>(null);
  useEffect(() => {
    if (!IS_SUPPORTED) return;
    let cancelled = false;
    backupSummary().then((s) => !cancelled && setSummary(s), () => {});
    return () => {
      cancelled = true;
    };
  }, [memoriesKey, version]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">Settings</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={[readable, { padding: space.lg, gap: space.xl, paddingBottom: insets.bottom + space.xxl }]}>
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
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/privacy')}
            style={({ pressed }) => [styles.group, styles.option, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text variant="label">Privacy policy</Text>
              <Text variant="caption" muted>
                What the app keeps, and where (in short: on your phone)
              </Text>
            </View>
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        {IS_SUPPORTED && <SecuritySection />}

        <RotationSection />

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
            <PrimaryButton
              label="Find memories from before reinstalling"
              variant="secondary"
              busy={busy === 'recover'}
              onPress={async () => {
                setBusy('recover');
                await recoverWithDialogs(showDialog, refreshLibrary);
                setBusy(null);
                setVersion((v) => v + 1);
              }}
            />
            <Text variant="caption" muted>
              Clearing the cache never deletes memories, locked memories or recordings. Open locked memories lock again.
            </Text>
          </View>
        )}

        {IS_SUPPORTED && <DriveSection />}

        {IS_SUPPORTED && (
          <View style={{ gap: space.sm }}>
            <Text variant="label" muted>
              Backup file
            </Text>
            <Text muted>
              One file with everything: your memories, locked memories, recordings, favourites, collections and settings. Keep it
              anywhere (WhatsApp, Drive, a computer) and open it with Melo Moment to restore it, on this phone or a new one.
            </Text>
            <Text variant="caption" muted>
              {summary
                ? `Now: ${summary.memories} ${summary.memories === 1 ? 'memory' : 'memories'}, ${summary.locks} ${summary.locks === 1 ? 'lock' : 'locks'}, ${summary.recordings} ${summary.recordings === 1 ? 'recording' : 'recordings'} · about ${formatBytes(summary.bytes)}`
                : 'Counting…'}
            </Text>
            <PrimaryButton label="Back up" icon="share" busy={busy === 'backup'} onPress={onBackup} />
            <PrimaryButton label="Restore a backup" variant="secondary" busy={busy === 'restore'} onPress={onRestore} />
            <Text variant="caption" muted>
              Locked memories stay encrypted in the backup; after reinstalling or on a new phone they open with each lock’s recovery
              code. Memories and recordings in the backup are not encrypted, so keep the file somewhere private. The app lock and
              fingerprint unlock aren’t included; set them up again after restoring.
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

/**
 * Before a manual backup with locked memories: they stay locked in the backup, and after
 * reinstalling or on a new phone only their recovery codes open them. Resolves true to go on.
 */
function confirmLockedBackup(): Promise<boolean> {
  if (!hasLockedMemories()) return Promise.resolve(true);
  return new Promise((resolve) =>
    showDialog(
      'Before you back up',
      'Locked memories are saved in the backup still locked. After reinstalling Melo Moment, or on a new phone, each one opens only with its recovery code, not its PIN, pattern or password.\n\nIf you don’t have the recovery codes, remove the locks before you back up. Otherwise, you won’t be able to open those memories after restoring.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Back up anyway', onPress: () => resolve(true) },
      ],
    ),
  );
}

/** Settings › Security: app lock (set, on/off, change, remove) and fingerprint unlock. */
function SecuritySection() {
  const { colors } = useTheme();
  const [status, setStatus] = useState<AppLockStatus | null>(null);
  const [setting, setSetting] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; then(): Promise<void> | void } | null>(null);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bio, setBio] = useState(() => loadSettings().biometricUnlock);

  const reload = () => appLockStatus().then(setStatus);
  useEffect(() => {
    void reload();
    biometricsAvailable().then(setBioAvailable);
  }, []);

  async function toggleBio(on: boolean) {
    if (on && !(await confirmWithBiometrics('Turn on fingerprint unlock'))) return;
    saveSettings({ ...loadSettings(), biometricUnlock: on });
    setBio(on);
    if (!on) await forgetAllLockKeys();
  }

  const lock = status?.set ? status : null;
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label" muted>
        Security
      </Text>
      <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {lock ? (
          <ToggleRow
            first
            label="App lock"
            detail={`Ask for your ${lock.kind === 'pin' ? 'PIN' : lock.kind} to open Melo Moment`}
            value={lock.enabled}
            onChange={(v) =>
              v
                ? setAppLockEnabled(true).then(reload)
                : setConfirm({ title: 'Turn off app lock', then: () => setAppLockEnabled(false).then(reload) })
            }
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setSetting(true)}
            style={({ pressed }) => [styles.option, { opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text variant="label">Set app lock</Text>
              <Text variant="caption" muted>
                A PIN, pattern or password to open Melo Moment
              </Text>
            </View>
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        )}
        {bioAvailable && (
          <ToggleRow
            label="Unlock with fingerprint"
            detail="For the app lock and locked memories, on this phone"
            value={bio}
            onChange={toggleBio}
          />
        )}
      </View>
      {lock && (
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          <Text
            variant="label"
            color={colors.accentText}
            accessibilityRole="button"
            style={{ paddingVertical: space.sm }}
            onPress={() => setConfirm({ title: 'Change app lock', then: () => setSetting(true) })}
          >
            Change app lock
          </Text>
          <Text
            variant="label"
            color={colors.alert}
            accessibilityRole="button"
            style={{ paddingVertical: space.sm }}
            onPress={() => setConfirm({ title: 'Remove app lock', then: () => removeAppLock().then(reload) })}
          >
            Remove app lock
          </Text>
        </View>
      )}
      <Text variant="caption" muted>
        The app lock asks when you open Melo Moment and when you come back after more than 30 seconds. With fingerprint unlock,
        a locked memory opens with your fingerprint after you’ve opened it once with its PIN.
      </Text>
      <AppLockSetupSheet
        visible={setting}
        onClose={() => setSetting(false)}
        onDone={() => {
          setSetting(false);
          void reload();
        }}
      />
      <AppLockConfirmSheet
        visible={confirm !== null}
        kind={lock?.kind ?? null}
        title={confirm?.title ?? ''}
        onClose={() => setConfirm(null)}
        onPassed={() => {
          const c = confirm;
          setConfirm(null);
          void c?.then();
        }}
      />
    </View>
  );
}

const ROTATIONS: { value: Rotation; label: string; detail: string }[] = [
  { value: 'device', label: 'Automatic', detail: 'Phones stay upright; tablets turn' },
  { value: 'auto', label: 'Always turn', detail: 'Follows how you hold the device' },
  { value: 'portrait', label: 'Always upright', detail: 'Never turns sideways' },
];

/** Settings › Screen rotation. */
function RotationSection() {
  const { colors } = useTheme();
  const [rotation, setRotation] = useState<Rotation>(() => loadSettings().rotation);
  function choose(r: Rotation) {
    setRotation(r);
    saveSettings({ ...loadSettings(), rotation: r });
    applyRotation(r);
  }
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label" muted>
        Screen rotation
      </Text>
      <View accessibilityRole="radiogroup" style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {ROTATIONS.map((o, i) => {
          const selected = rotation === o.value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${o.label}. ${o.detail}`}
              onPress={() => choose(o.value)}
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
  );
}

/** Settings › Google Drive: connect, back up now, automatic daily backup, restore, disconnect. */
function DriveSection() {
  const { colors } = useTheme();
  const drive = useDriveStatus();
  const [email, setEmail] = useState<string | null>(() => (isGoogleConnected() ? googleEmail() : null));
  const [connecting, setConnecting] = useState(false);
  const [prefs, setPrefs] = useState(() => {
    const s = loadSettings();
    return { auto: s.driveAuto, wifi: s.driveWifiOnly };
  });

  function savePrefs(next: { auto: boolean; wifi: boolean }) {
    setPrefs(next);
    saveSettings({ ...loadSettings(), driveAuto: next.auto, driveWifiOnly: next.wifi });
  }

  async function connect() {
    setConnecting(true);
    try {
      const e = await connectGoogle();
      if (e) {
        setEmail(e);
        backUpNow().catch(() => {}); // the first backup starts straight away
      }
    } catch (e) {
      showDialog('Couldn’t connect Google Drive', e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  }

  function disconnect() {
    showDialog(
      'Disconnect Google Drive?',
      'Backups stop. What is already in your Drive stays there, in the Melo Moment folder.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await disconnectGoogle();
            forgetDriveIndex();
            setEmail(null);
          },
        },
      ],
    );
  }

  async function restore() {
    try {
      // With photo permission, memories still in the gallery from before a reinstall are
      // recognised, so they aren't downloaded twice.
      await askPhotoAccess().catch(() => false);
      const r = await restoreFromDrive();
      showDialog(
        'Restored from Google Drive',
        r.memories + r.locks + r.recordings === 0
          ? 'Everything in your Drive backup is already on this phone.'
          : `Added ${r.memories} ${r.memories === 1 ? 'memory' : 'memories'}, ${r.locks} ${r.locks === 1 ? 'lock' : 'locks'} and ` +
              `${r.recordings} ${r.recordings === 1 ? 'recording' : 'recordings'}. ` +
              'Locked memories from another phone open with their recovery code.',
      );
    } catch (e) {
      showDialog('Couldn’t restore', e instanceof Error ? e.message : String(e));
    }
  }

  const last = drive.lastBackupAt ? new Date(drive.lastBackupAt) : null;
  const lastText = last
    ? `Last backup: ${last.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${last.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    : 'Not backed up yet';

  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label" muted>
        Google Drive backup
      </Text>
      {!email ? (
        <>
          <Text muted>
            Keep a copy of every memory in your own Google Drive, so you don’t lose them if you lose or change your phone. Locked
            memories are uploaded still encrypted.
          </Text>
          <PrimaryButton label="Connect Google Drive" icon="share" busy={connecting} onPress={connect} />
          <Text variant="caption" muted>
            Melo Moment can only see the files it puts in your Drive. Nothing goes to any other server.
          </Text>
        </>
      ) : (
        <>
          <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.option}>
              <View style={{ flex: 1 }}>
                <Text variant="label">{email}</Text>
                <Text variant="caption" muted>
                  {drive.running ? (drive.progress ?? 'Working…') : lastText}
                </Text>
                {drive.error && !drive.running ? (
                  <Text variant="caption" color={colors.alert}>
                    {drive.error}
                  </Text>
                ) : null}
              </View>
            </View>
            <ToggleRow
              label="Back up automatically"
              detail="Once a day, when the app is open"
              value={prefs.auto}
              onChange={(v) => savePrefs({ ...prefs, auto: v })}
            />
            <ToggleRow
              label="Only on Wi-Fi"
              detail="Automatic backups wait for Wi-Fi"
              value={prefs.wifi}
              disabled={!prefs.auto}
              onChange={(v) => savePrefs({ ...prefs, wifi: v })}
            />
          </View>
          <PrimaryButton
            label="Back up now"
            icon="share"
            busy={drive.running === 'backup'}
            disabled={drive.running !== null}
            onPress={async () => {
              if (await confirmLockedBackup()) backUpNow().catch(() => {});
            }}
          />
          <PrimaryButton
            label="Restore from Google Drive"
            variant="secondary"
            busy={drive.running === 'restore'}
            disabled={drive.running !== null}
            onPress={restore}
          />
          <Text variant="label" color={colors.accentText} onPress={disconnect} accessibilityRole="button" style={{ paddingVertical: space.sm }}>
            Disconnect Google Drive
          </Text>
          <Text variant="caption" muted>
            In your Drive: a Melo Moment folder with your memories (collections as folders, songs inside), and a .backup folder
            with locked memories (encrypted), recordings and favourites. Memories you delete here go to Drive’s trash.
          </Text>
        </>
      )}
    </View>
  );
}

/** A setting that is on or off. */
function ToggleRow({
  label,
  detail,
  value,
  onChange,
  disabled,
  first,
}: {
  label: string;
  detail: string;
  value: boolean;
  onChange(v: boolean): void;
  disabled?: boolean;
  /** The first row of a group has no line above it. */
  first?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={`${label}. ${detail}`}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [
        styles.option,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text variant="label">{label}</Text>
        <Text variant="caption" muted>
          {detail}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: value ? colors.primary : colors.border }]}>
        <View style={[styles.knob, { alignSelf: value ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: 44, height: 26, borderRadius: 13, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  group: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60 },
});
