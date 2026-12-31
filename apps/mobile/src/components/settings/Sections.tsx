import { setHand, useHand } from '@/lib/hand';
import { radius, space } from '@melo/design';
import * as DocumentPicker from 'expo-document-picker';
import { onePicker } from '@/lib/one-picker';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { showDialog } from '@/components/Dialog';
import { toastDone, toastFailed } from '@/components/Toast';
import { Icon } from '@/components/Icon';
import { PrimaryButton, Text } from '@/components/ui';
import { backend } from '@/lib/backend';
import { backupSummary, exportBackup, hasLockedMemories, type BackupSummary } from '@/lib/backup';
import { backUpNow, forgetDriveIndex, restoreFromDrive, useDriveStatus } from '@/lib/drive-backup';
import { connectGoogle, disconnectGoogle, googleEmail, isGoogleConnected } from '@/lib/google';
import { clearCache, storageUse, type StorageUse } from '@/lib/cache';
import { IS_SUPPORTED, needsMarkChange } from '@/lib/library';
import { markedText, markOlder, useMarkProgress } from '@/lib/mark-older';
import { restoreWithDialogs } from '@/lib/restore-dialogs';
import { formatBytes } from '@/lib/format';
import { refreshLibrary, relockAll, useLibrary } from '@/lib/library-store';
import { AUTO_LOCK_CHOICES, FEEDBACK_LEVELS, loadSettings, saveSettings, type Appearance, type AutoLockMinutes, type FeedbackLevel, type Rotation, type Hand, type Look } from '@/lib/settings';
import { prepare, sample, setFeedbackLevels } from '@/lib/feedback';
import { AppLockConfirmSheet, AppLockSetupSheet } from '@/components/LockSheets';
import { appLockStatus, removeAppLock, setAppLockEnabled, type AppLockStatus } from '@/lib/app-lock';
import { biometricsAvailable, confirmWithBiometrics, forgetAllLockKeys } from '@/lib/biometrics';
import { applyRotation } from '@/lib/rotation';
import { askPhotoAccess } from '@/lib/recover';
import { GLASS_BENDS } from '@/components/Glass';
import { setLook, useLook } from '@/lib/look';
import { useTheme } from '@/theme/theme';

const OPTIONS: { value: Appearance; label: string; detail: string }[] = [
  { value: 'system', label: 'Match system', detail: 'Light or dark, the same as your phone' },
  { value: 'light', label: 'Light', detail: 'Always light' },
  { value: 'dark', label: 'Dark', detail: 'Always dark' },
];

/** A titled group of rows (one card), with an optional short note under it. */
export function Group({ title, note, children }: { title?: string; note?: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      {title ? (
        <Text variant="label" muted style={{ paddingHorizontal: space.xs }}>
          {title}
        </Text>
      ) : null}
      <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>
      {note ? (
        <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

/** One choice in a radio group. */
function Choice({ label, detail, selected, first, onPress, feedback }: { label: string; detail?: string; selected: boolean; first?: boolean; onPress(): void; feedback?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      feedback={feedback}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.option, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={{ flex: 1 }}>
        <Text variant="label">{label}</Text>
        {detail ? (
          <Text variant="caption" muted>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected && <Icon name="check" size={22} color={colors.accentText} />}
    </Pressable>
  );
}

const LOOKS: { value: Look; label: string; detail: string }[] = [
  { value: 'classic', label: 'Classic', detail: 'Solid buttons' },
  { value: 'glass', label: 'Glass', detail: 'See-through buttons, like curved glass' },
];

/** Settings › Appearance › Style: how the floating buttons and controls look. */
function LookSection() {
  const look = useLook();
  return (
    <Group title="Style" note={GLASS_BENDS ? undefined : 'On this phone glass is simpler: bending what’s behind it needs Android 13.'}>
      {LOOKS.map((o, i) => (
        <Choice key={o.value} first={i === 0} label={o.label} detail={o.detail} selected={look === o.value} onPress={() => setLook(o.value)} />
      ))}
    </Group>
  );
}

/** Settings › Appearance: theme, style and screen rotation. */
export function AppearancePage() {
  const { appearance, setAppearance } = useTheme();
  return (
    <>
      <Group title="Theme">
        {OPTIONS.map((o, i) => (
          <Choice key={o.value} first={i === 0} label={o.label} detail={o.detail} selected={appearance === o.value} onPress={() => setAppearance(o.value)} />
        ))}
      </Group>
      <LookSection />
      <GalleryMarkSection />
      <RotationSection />
      <HandSection />
    </>
  );
}

const HANDS: { value: Hand; label: string; detail: string }[] = [
  { value: 'both', label: 'Both hands', detail: 'The + button on the right, play on the left' },
  { value: 'right', label: 'Right hand', detail: 'The + button and play on the right, easy to reach with your right thumb' },
  { value: 'left', label: 'Left hand', detail: 'The + button and play on the left, easy to reach with your left thumb' },
];

/** Settings › Appearance › In your gallery: the Melo mark, and one tap to bring older memories in line. */
function GalleryMarkSection() {
  const library = useLibrary();
  const progress = useMarkProgress();
  const [on, setOn] = useState(() => loadSettings().galleryMark);
  const older = library?.memories.filter((m) => needsMarkChange(m, on)).length ?? 0;
  if (!IS_SUPPORTED) return null;
  const count = `${older} ${older === 1 ? 'memory' : 'memories'}`;
  return (
    <View style={{ gap: space.sm }}>
      <Group title="In your gallery" note="So you don’t delete a memory thinking it’s a copy of your photo. Inside Melo Moment your photos stay clean.">
        <ToggleRow
          first
          label="Melo mark"
          detail="A small, faint sun on the photo, bottom right"
          value={on}
          disabled={progress !== null}
          onChange={(v) => {
            saveSettings({ ...loadSettings(), galleryMark: v });
            setOn(v);
          }}
        />
      </Group>
      {(older > 0 || progress) && (
        <PrimaryButton
          label={progress ? (progress.total ? `${progress.done} of ${progress.total}…` : 'Starting…') : on ? `Mark ${count} made earlier` : `Remove the mark from ${count}`}
          variant="secondary"
          disabled={progress !== null}
          onPress={async () => {
            const r = await markOlder(on);
            if (!r) return;
            const { title, message } = markedText(on, r);
            if (r.done > 0 && r.failed === 0) toastDone(title, message);
            else showDialog(title, message);
          }}
        />
      )}
    </View>
  );
}

/** Settings › Appearance › Buttons for: which side the main buttons sit on. */
function HandSection() {
  const hand = useHand();
  return (
    <Group title="Buttons for">
      {HANDS.map((o, i) => (
        <Choice key={o.value} first={i === 0} label={o.label} detail={o.detail} selected={hand === o.value} onPress={() => setHand(o.value)} />
      ))}
    </Group>
  );
}

const VIBRATION_LABELS: Record<FeedbackLevel, string> = { off: 'Off', low: 'Light', medium: 'Medium', high: 'Strong' };
const CLICK_LABELS: Record<FeedbackLevel, string> = { off: 'Off', low: 'Quiet', medium: 'Medium', high: 'Loud' };

/** Settings › Sound and vibration: how taps feel and sound. Choosing a level plays it once. */
export function SoundPage() {
  // Load the tap sound now, so the first level you pick can be heard straight away.
  useEffect(() => prepare(), []);
  const [levels, setLevels] = useState(() => {
    const s = loadSettings();
    return { vibration: s.vibration, click: s.clickSound };
  });
  function choose(kind: 'vibration' | 'click', level: FeedbackLevel) {
    const next = { ...levels, [kind]: level };
    setLevels(next);
    setFeedbackLevels(next.vibration, next.click);
    saveSettings({ ...loadSettings(), vibration: next.vibration, clickSound: next.click });
    sample(kind, level);
  }
  return (
    <>
      <Group title="Vibration" note="A small vibration when you tap, drag a slider or save.">
        {FEEDBACK_LEVELS.map((l, i) => (
          <Choice key={l} first={i === 0} label={VIBRATION_LABELS[l]} selected={levels.vibration === l} feedback={false} onPress={() => choose('vibration', l)} />
        ))}
      </Group>
      <Group title="Click sounds" note="A click when you tap. It follows your phone’s system volume and stays quiet on silent, and it never interrupts a memory’s song.">
        {FEEDBACK_LEVELS.map((l, i) => (
          <Choice key={l} first={i === 0} label={CLICK_LABELS[l]} selected={levels.click === l} feedback={false} onPress={() => choose('click', l)} />
        ))}
      </Group>
    </>
  );
}

/** Settings › Privacy and security: app lock, fingerprint, auto-lock. */
export function SecurityPage() {
  const [autoLock, setAutoLock] = useState<AutoLockMinutes>(() => loadSettings().autoLockMinutes);
  function chooseAutoLock(m: AutoLockMinutes) {
    setAutoLock(m);
    saveSettings({ ...loadSettings(), autoLockMinutes: m });
  }
  return (
    <>
      <SecuritySection />
      <Group title="Lock open memories again" note="Leaving the app always locks them.">
        {AUTO_LOCK_CHOICES.map((m, i) => (
          <Choice
            key={m}
            first={i === 0}
            label={m === 0 ? 'When I leave the app' : `After ${m} ${m === 1 ? 'minute' : 'minutes'} unused`}
            selected={autoLock === m}
            onPress={() => chooseAutoLock(m)}
          />
        ))}
      </Group>
    </>
  );
}

/** Settings › Storage: space used, clear cache. */
export function StoragePage() {
  const { colors } = useTheme();
  const library = useLibrary();
  const [use, setUse] = useState<(StorageUse & { memories: number }) | null>(null);
  const [busy, setBusy] = useState<'clear' | null>(null);
  const [version, setVersion] = useState(0);
  const memoriesKey = library?.memories.map((m) => m.file.uri).join('|') ?? '';

  // Sizes are read off the main path: they can take a moment with many memories.
  useEffect(() => {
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
      relockAll(); // open locked memories use cached copies
      await clearCache();
      await refreshLibrary();
      toastDone('Cache cleared');
    } catch (e) {
      toastFailed('Couldn’t clear the cache', e);
    } finally {
      setBusy(null);
      setVersion((v) => v + 1);
    }
  }

  const rows = [
    { label: 'Memories', size: use?.memories },
    { label: 'Locked memories', size: use?.locked },
    { label: 'Saved recordings', size: use?.recordings },
    { label: 'Cache', size: use?.cache },
  ];
  return (
    <>
      <Group title="Space used" note={`Memories are saved in ${backend.location}.`}>
        {rows.map((row, i) => (
          <View key={row.label} style={[styles.option, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
            <Text variant="label" style={{ flex: 1 }}>
              {row.label}
            </Text>
            <Text muted>{row.size === undefined ? '…' : formatBytes(row.size)}</Text>
          </View>
        ))}
      </Group>
      <View style={{ gap: space.sm }}>
        <PrimaryButton label="Clear cache" variant="secondary" busy={busy === 'clear'} onPress={onClearCache} />
        <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
          Never deletes your memories or recordings.
        </Text>
      </View>
    </>
  );
}

/** Settings › Backup: Google Drive and the backup file. */
export function BackupPage() {
  const library = useLibrary();
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [version, setVersion] = useState(0);
  const memoriesKey = library?.memories.map((m) => m.file.uri).join('|') ?? '';
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  useEffect(() => {
    let cancelled = false;
    backupSummary().then((s) => !cancelled && setSummary(s), () => {});
    return () => {
      cancelled = true;
    };
  }, [memoriesKey, version]);

  async function onBackup() {
    if (!(await confirmLockedBackup())) return;
    setBusy('backup');
    try {
      await exportBackup();
    } catch (e) {
      toastFailed('Couldn’t make the backup', e);
    } finally {
      setBusy(null);
    }
  }

  async function onRestore() {
    const picked = await onePicker(() => DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true }));
    if (!picked || picked.canceled || !picked.assets[0]) return;
    setBusy('restore');
    await restoreWithDialogs(picked.assets[0].uri);
    setBusy(null);
    setVersion((v) => v + 1);
  }

  return (
    <>
      <DriveSection />
      <View style={{ gap: space.sm }}>
        <Text variant="label" muted style={{ paddingHorizontal: space.xs }}>
          Backup file
        </Text>
        <Text muted style={{ paddingHorizontal: space.xs }}>
          Everything in one file. Keep it anywhere, and open it with Melo Moment to restore.
        </Text>
        <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
          {summary
            ? `${summary.memories} ${summary.memories === 1 ? 'memory' : 'memories'}, ${summary.locks} ${summary.locks === 1 ? 'lock' : 'locks'}, ${summary.recordings} ${summary.recordings === 1 ? 'recording' : 'recordings'}, about ${formatBytes(summary.bytes)}`
            : 'Counting…'}
        </Text>
        <PrimaryButton label="Back up" icon="share" busy={busy === 'backup'} onPress={onBackup} />
        <PrimaryButton label="Restore a backup" variant="secondary" busy={busy === 'restore'} onPress={onRestore} />
        <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
          Keep the file private. Locked memories need their recovery code on a new phone.
        </Text>
      </View>
    </>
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
        App lock and fingerprint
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
      <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
        The app lock asks when you open Melo Moment, and after 30 seconds away.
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
        toastDone('Google Drive connected', 'Your first backup has started.');
        backUpNow().then(
          () => toastDone('Backed up to Google Drive'),
          (err) => toastFailed('Couldn’t back up', err),
        );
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
            toastDone('Google Drive disconnected');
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
        Google Drive
      </Text>
      {!email ? (
        <>
          <Text muted style={{ paddingHorizontal: space.xs }}>A copy of every memory in your own Google Drive.</Text>
          <PrimaryButton label="Connect Google Drive" icon="share" busy={connecting} onPress={connect} />
          <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>Melo Moment sees only the files it adds.</Text>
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
              if (!(await confirmLockedBackup())) return;
              backUpNow().then(
                () => toastDone('Backed up to Google Drive'),
                (err) => toastFailed('Couldn’t back up', err),
              );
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
          <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>Saved in a Melo Moment folder in your Drive.</Text>
        </>
      )}
    </View>
  );
}

/** A setting that is on or off. */
export function ToggleRow({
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
