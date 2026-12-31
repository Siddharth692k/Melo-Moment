import type { LockKind } from '@melo/core';
import { fonts, radius, space, type as typeScale } from '@melo/design';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkAppLock, setAppLock } from '@/lib/app-lock';
import { biometricsAvailable, biometricsOn, confirmWithBiometrics } from '@/lib/biometrics';
import { refreshLibrary } from '@/lib/library-store';
import {
  changeSecretFor,
  createLockFor,
  discardLock,
  finishSetup,
  lockKindOf,
  makeNewRecoveryCode,
  markRecoveryChecked,
  recoveryCheckDue,
  canUseBiometrics,
  unlockWithBiometrics,
  unlockWith,
  unlockWithCode,
  type LockTarget,
} from '@/lib/vault';
import { readable, useFullHeight } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { GlassWindow } from './Glass';
import { Icon } from './Icon';
import { Loading } from './Loading';
import { SecretEntry, type SecretValue } from './SecretEntry';
import { toastDone } from './Toast';
import { IconButton, PrimaryButton, Text } from './ui';
import { warning } from '@/lib/feedback';

const KINDS: { kind: LockKind; label: string; detail: string }[] = [
  { kind: 'pin', label: 'PIN', detail: '4 to 8 digits' },
  { kind: 'pattern', label: 'Pattern', detail: 'Join at least 4 dots' },
  { kind: 'password', label: 'Password', detail: 'At least 6 characters' },
];

function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose(): void; title: string; children: React.ReactNode }) {
  const { colors, scheme } = useTheme();
  const full = useFullHeight();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <GlassWindow>
      {/* The player behind it has a light status bar, unreadable here. */}
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/* Modals render outside the app's root view, so they need their own gesture root (pattern drawing). */}
      <GestureHandlerRootView style={[{ flex: 1 }, full]}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
            <IconButton bead icon="close" label="Close" onPress={onClose} />
            <Text variant="title">{title}</Text>
            <View style={{ width: 48 }} />
          </View>
          <ScrollView
            contentContainerStyle={[styles.body, readable, { flexGrow: 1, paddingBottom: insets.bottom + space.xxl }]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
      </GlassWindow>
    </Modal>
  );
}

// ---- Set up a lock ------------------------------------------------------------------

type SetupStep =
  | { step: 'kind' }
  | { step: 'enter'; kind: LockKind }
  | { step: 'confirm'; kind: LockKind; first: SecretValue }
  | { step: 'creating' }
  | { step: 'recovery'; lockId: string; code: string };

/**
 * Choose pattern / PIN / password, enter it twice, then see the recovery code once.
 * `onLocked(lockId)` runs after the user confirms they saved the code; it should move the
 * memories into the lock. Cancelling at the code step discards the unused lock.
 */
export function LockSetupSheet({
  visible,
  target,
  title,
  onClose,
  onLocked,
}: {
  visible: boolean;
  target: LockTarget;
  title: string;
  onClose(): void;
  onLocked(lockId: string): Promise<void>;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {visible && <SetupFlow target={target} onClose={onClose} onLocked={onLocked} />}
    </Sheet>
  );
}

const same = (a: SecretValue, b: SecretValue) => JSON.stringify(a) === JSON.stringify(b);

function SetupFlow({ target, onClose, onLocked }: { target: LockTarget; onClose(): void; onLocked(lockId: string): Promise<void> }) {
  const { colors } = useTheme();
  const [s, setS] = useState<SetupStep>({ step: 'kind' });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // Set when the user taps Lock; read only in the cleanup below.
  const committed = useRef(false);

  // Leaving at the recovery step without confirming throws the unused lock away.
  useEffect(() => {
    if (s.step !== 'recovery') return;
    const lockId = s.lockId;
    return () => {
      if (!committed.current) discardLock(lockId);
    };
  }, [s]);

  if (s.step === 'kind') {
    return (
      <View style={{ gap: space.md }}>
        <Text muted>
          Locked memories leave your gallery and file manager and are encrypted on this phone. Choose how to unlock them:
        </Text>
        {KINDS.map((k) => (
          <Pressable
            key={k.kind}
            accessibilityRole="button"
            onPress={() => setS({ step: 'enter', kind: k.kind })}
            style={({ pressed }) => [styles.choice, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text variant="label">{k.label}</Text>
              <Text variant="caption" muted>
                {k.detail}
              </Text>
            </View>
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        ))}
      </View>
    );
  }

  if (s.step === 'enter' || s.step === 'confirm') {
    const k = KINDS.find((x) => x.kind === s.kind)!;
    const kindLabel = k.kind === 'pin' ? 'PIN' : k.label.toLowerCase();
    return (
      <View style={styles.centered}>
        <LockBadge />
        <View style={styles.heading}>
          <Text variant="heading" style={styles.centerText}>
            {s.step === 'enter' ? `Choose a ${kindLabel}` : `Enter your ${kindLabel} again`}
          </Text>
          <Text muted style={styles.centerText}>
            {s.step === 'enter' ? k.detail : 'To make sure it’s right'}
          </Text>
        </View>
        <SecretEntry
          key={s.step}
          kind={s.kind}
          error={!!error}
          submitLabel={s.step === 'enter' ? 'Next' : 'Confirm'}
          onSubmit={async (v) => {
            setError(null);
            if (s.step === 'enter') {
              // Check the rules now (length, dots) rather than after confirming.
              const rule = ruleProblem(s.kind, v);
              if (rule) return setError(rule);
              return setS({ step: 'confirm', kind: s.kind, first: v });
            }
            if (!same(v, s.first)) {
              setError('That doesn’t match. Start again.');
              return setS({ step: 'enter', kind: s.kind });
            }
            setS({ step: 'creating' });
            try {
              const { lockId, recoveryCode } = await createLockFor(target, s.kind, v);
              setS({ step: 'recovery', lockId, code: recoveryCode });
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setS({ step: 'enter', kind: s.kind });
            }
          }}
        />
        <Message text={error} />
      </View>
    );
  }

  if (s.step === 'creating') {
    return (
      <View style={[styles.centered, { gap: space.md }]}>
        <Loading kind="lock" text="Setting up the lock…" />
      </View>
    );
  }

  return (
    <View style={{ gap: space.lg }}>
      <Text variant="title">Your recovery code</Text>
      <Text muted>
        If you forget your PIN, pattern or password, this code is the only way to open these memories.
        Nobody else can reset it, not even us. Write it down and keep it somewhere safe.
      </Text>
      <RecoveryCodeCard code={s.code} saved={saved} onToggle={() => setSaved((v) => !v)} />
      {error && <Text color={colors.alert}>{error}</Text>}
      <PrimaryButton
        label="Lock"
        icon="lock"
        loader="lock"
        busy={busy}
        disabled={!saved}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            await onLocked(s.lockId);
            // Done: the lock closes now, so opening it asks for the secret.
            committed.current = true;
            finishSetup(s.lockId);
            onClose();
            await refreshLibrary();
            toastDone(target.type === 'collection' ? 'Collection locked' : 'Memory locked');
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      />
    </View>
  );
}

/** The recovery code in large type, and "I've written it down". */
function RecoveryCodeCard({ code, saved, onToggle }: { code: string; saved: boolean; onToggle(): void }) {
  const { colors } = useTheme();
  return (
    <>
      <View style={[styles.code, { backgroundColor: colors.surface, borderColor: colors.border }]} accessible accessibilityLabel={`Recovery code: ${code.split('').join(' ')}`}>
        <Text style={{ fontFamily: fonts.semiBold, fontSize: 22, lineHeight: 32, letterSpacing: 1.5, textAlign: 'center' }} selectable>
          {code}
        </Text>
      </View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: saved }} onPress={onToggle} style={styles.check}>
        <View style={[styles.box, { borderColor: colors.accentText, backgroundColor: saved ? colors.primary : 'transparent' }]}>
          {saved && <Icon name="check" size={16} color={colors.onPrimary} />}
        </View>
        <Text style={{ flex: 1 }}>I’ve written down my recovery code</Text>
      </Pressable>
    </>
  );
}

type AfterStep =
  | { step: 'ask' }
  | { step: 'kind' }
  | { step: 'enter'; kind: LockKind }
  | { step: 'confirm'; kind: LockKind; first: SecretValue }
  | { step: 'code'; code: string }
  | { step: 'working' };

/**
 * After unlocking:
 * - with the recovery code: offer a new PIN, pattern or password (forgotten, or a lock
 *   restored from a backup made on another phone);
 * - every 90 days: check the recovery code is still at hand, or make a new one.
 */
function AfterUnlock({ lockId, reason, onDone }: { lockId: string; reason: 'code' | 'check'; onDone(): void }) {
  const { colors } = useTheme();
  const [s, setS] = useState<AfterStep>({ step: 'ask' });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function newCode() {
    setS({ step: 'working' });
    try {
      setS({ step: 'code', code: await makeNewRecoveryCode(lockId) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setS({ step: 'ask' });
    }
  }

  if (s.step === 'working') {
    return (
      <View style={[styles.centered, { gap: space.md }]}>
        <Loading kind="lock" text="Updating the lock…" />
      </View>
    );
  }

  if (s.step === 'code') {
    return (
      <View style={{ gap: space.lg }}>
        <Text variant="title">Your new recovery code</Text>
        <Text muted>The old code no longer works. Write this one down and keep it somewhere safe.</Text>
        <RecoveryCodeCard code={s.code} saved={saved} onToggle={() => setSaved((v) => !v)} />
        <PrimaryButton label="Done" icon="check" disabled={!saved} onPress={onDone} />
      </View>
    );
  }

  if (s.step === 'kind') {
    return (
      <View style={{ gap: space.md }}>
        <Text variant="title">New way to unlock</Text>
        {KINDS.map((k) => (
          <Pressable
            key={k.kind}
            accessibilityRole="button"
            onPress={() => setS({ step: 'enter', kind: k.kind })}
            style={({ pressed }) => [styles.choice, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text variant="label">{k.label}</Text>
              <Text variant="caption" muted>
                {k.detail}
              </Text>
            </View>
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        ))}
      </View>
    );
  }

  if (s.step === 'enter' || s.step === 'confirm') {
    const k = KINDS.find((x) => x.kind === s.kind)!;
    const kindLabel = k.kind === 'pin' ? 'PIN' : k.label.toLowerCase();
    return (
      <View style={styles.centered}>
        <LockBadge />
        <View style={styles.heading}>
          <Text variant="heading" style={styles.centerText}>
            {s.step === 'enter' ? `Choose a new ${kindLabel}` : `Enter your ${kindLabel} again`}
          </Text>
          <Text muted style={styles.centerText}>
            {s.step === 'enter' ? k.detail : 'To make sure it’s right'}
          </Text>
        </View>
        <SecretEntry
          key={s.step}
          kind={s.kind}
          error={!!error}
          submitLabel={s.step === 'enter' ? 'Next' : 'Confirm'}
          onSubmit={async (v) => {
            setError(null);
            if (s.step === 'enter') {
              const rule = ruleProblem(s.kind, v);
              if (rule) return setError(rule);
              return setS({ step: 'confirm', kind: s.kind, first: v });
            }
            if (!same(v, s.first)) {
              setError('That doesn’t match. Start again.');
              return setS({ step: 'enter', kind: s.kind });
            }
            setS({ step: 'working' });
            try {
              await changeSecretFor(lockId, s.kind, v);
              onDone();
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setS({ step: 'enter', kind: s.kind });
            }
          }}
        />
        <Message text={error} />
      </View>
    );
  }

  return (
    <View style={styles.centered}>
      <LockBadge />
      <View style={styles.heading}>
        <Text variant="heading" style={styles.centerText}>
          {reason === 'code' ? 'Set a new PIN, pattern or password?' : 'Do you still have your recovery code?'}
        </Text>
        <Text muted style={styles.centerText}>
          {reason === 'code'
            ? 'If you forgot it, or this lock came from a backup made on another phone, choose a new one now.'
            : 'It’s the only way in if you forget your PIN, pattern or password. If you’ve lost it, make a new one now.'}
        </Text>
      </View>
      <View style={{ alignSelf: 'stretch', gap: space.md }}>
        {reason === 'code' ? (
          <>
            <PrimaryButton label="Set a new one" icon="lock" onPress={() => setS({ step: 'kind' })} />
            <PrimaryButton label="Not now" variant="secondary" onPress={onDone} />
          </>
        ) : (
          <>
            <PrimaryButton
              label="Yes, I have it"
              icon="check"
              onPress={() => {
                markRecoveryChecked(lockId);
                onDone();
              }}
            />
            <PrimaryButton label="Make a new one" variant="secondary" onPress={newCode} />
          </>
        )}
      </View>
      <Message text={error} />
    </View>
  );
}

function ruleProblem(kind: LockKind, v: SecretValue): string | null {
  if (kind === 'pattern') return Array.isArray(v) && v.length >= 4 ? null : 'Join at least 4 dots.';
  if (kind === 'pin') return typeof v === 'string' && /^\d{4,8}$/.test(v) ? null : 'Use 4 to 8 digits.';
  return typeof v === 'string' && [...v].length >= 6 ? null : 'Use at least 6 characters.';
}

// ---- Unlock ---------------------------------------------------------------------------

export function UnlockSheet({
  visible,
  lockId,
  title,
  onClose,
  onUnlocked,
}: {
  visible: boolean;
  lockId: string | null;
  title: string;
  onClose(): void;
  onUnlocked(): void;
}) {
  return (
    <Sheet visible={visible && !!lockId} onClose={onClose} title={title}>
      {visible && lockId && <UnlockFlow lockId={lockId} onUnlocked={onUnlocked} />}
    </Sheet>
  );
}

function UnlockFlow({ lockId, onUnlocked }: { lockId: string; onUnlocked(): void }) {
  const { colors } = useTheme();
  const [kind] = useState(() => lockKindOf(lockId));
  const [mode, setMode] = useState<'secret' | 'code'>('secret');
  const [message, setMessage] = useState<string | null>(null);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [attempt, setAttempt] = useState(0);

  const waiting = waitUntil > now;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  // Opened with the recovery code, or time to check the code: one more step before opening.
  const [after, setAfter] = useState<'code' | 'check' | null>(null);

  // Fingerprint: offered (and asked for straight away) when this lock was opened with its
  // secret before and the setting is on.
  const [fingerprint, setFingerprint] = useState(false);
  async function tryFingerprint() {
    if (await unlockWithBiometrics(lockId)) onUnlocked();
  }
  useEffect(() => {
    let cancelled = false;
    canUseBiometrics(lockId).then((ok) => {
      if (cancelled || !ok) return;
      setFingerprint(true);
      void tryFingerprint();
    });
    return () => {
      cancelled = true;
    };
    // Once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockId]);

  async function run(p: Promise<Awaited<ReturnType<typeof unlockWith>>>) {
    setBusy(true);
    const r = await p.finally(() => setBusy(false));
    if (r.ok) {
      if (mode === 'code') return setAfter('code');
      if (recoveryCheckDue(lockId)) return setAfter('check');
      return onUnlocked();
    }
    warning();
    setMessage(r.message);
    setAttempt((a) => a + 1);
    if (r.waitMs > 0) {
      setNow(Date.now());
      setWaitUntil(Date.now() + r.waitMs);
    }
  }

  if (after) return <AfterUnlock lockId={lockId} reason={after} onDone={onUnlocked} />;

  const label = kind === 'pin' ? 'Enter your PIN' : kind === 'pattern' ? 'Draw your pattern' : 'Enter your password';
  const status = waiting ? `Too many tries. Try again in ${Math.ceil((waitUntil - now) / 1000)} s.` : message;
  return (
    <View style={styles.centered}>
      <LockBadge />
      <View style={styles.heading}>
        <Text variant="heading" style={styles.centerText}>
          {mode === 'secret' ? label : 'Enter your recovery code'}
        </Text>
        <Text muted style={styles.centerText}>
          {mode === 'secret' ? 'It opens until you leave the app.' : 'The 24-letter code you wrote down.'}
        </Text>
      </View>

      {mode === 'secret' ? (
        <SecretEntry key={attempt} kind={kind} error={!!message} disabled={busy || waiting} submitLabel="Unlock" onSubmit={(v) => run(unlockWith(lockId, v))} />
      ) : (
        <View style={{ alignSelf: 'stretch', gap: space.lg }}>
          <TextInput
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Recovery code"
            style={[
              styles.codeInput,
              typeScale.bodyLarge,
              { fontFamily: fonts.medium, color: colors.text, backgroundColor: colors.surface, borderColor: message ? colors.alert : colors.border },
            ]}
          />
          <PrimaryButton label="Unlock" onPress={() => run(unlockWithCode(lockId, code))} disabled={busy || waiting || !code.trim()} />
        </View>
      )}
      {busy ? <Loading row kind="lock" text={checking(kind)} style={{ minHeight: 22 }} /> : <Message text={status} />}

      {fingerprint && (
        <Pressable accessibilityRole="button" onPress={tryFingerprint} style={styles.fingerprint}>
          <Icon name="fingerprint" size={22} color={colors.accentText} />
          <Text variant="label" color={colors.accentText}>
            Use fingerprint
          </Text>
        </Pressable>
      )}

      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setMessage(null);
          setMode((m) => (m === 'secret' ? 'code' : 'secret'));
        }}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        <Text variant="label" color={colors.accentText}>
          {mode === 'secret' ? 'Forgot it? Use your recovery code' : 'Use my PIN, pattern or password'}
        </Text>
      </Pressable>
    </View>
  );
}

/** The round lock mark at the top of each lock screen. */
function LockBadge() {
  const { colors } = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: colors.surface }]}>
      <Icon name="lock" size={30} color={colors.accentText} />
    </View>
  );
}

/** A message line under the input with a fixed height, so the layout doesn't jump. */
const checking = (kind: LockKind | null | undefined) => (kind === 'pin' ? 'Checking your PIN…' : kind === 'pattern' ? 'Checking your pattern…' : kind === 'password' ? 'Checking your password…' : 'Checking…');

function Message({ text }: { text: string | null }) {
  const { colors } = useTheme();
  return (
    <Text color={colors.alert} accessibilityLiveRegion="polite" style={[styles.centerText, { minHeight: 22 }]}>
      {text ?? ''}
    </Text>
  );
}

const styles = StyleSheet.create({
  fingerprint: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl },
  heading: { alignItems: 'center', gap: space.xs },
  centerText: { textAlign: 'center' },
  badge: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  body: { padding: space.xl, gap: space.lg },
  choice: { flexDirection: 'row', alignItems: 'center', padding: space.lg, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
  code: { borderRadius: radius.card, borderWidth: 1, padding: space.xl },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  codeInput: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md, textAlign: 'center' },
});

// ---- App lock -------------------------------------------------------------------------

type NewSecretStep = { step: 'kind' } | { step: 'enter'; kind: LockKind } | { step: 'confirm'; kind: LockKind; first: SecretValue };

/** Choose pattern / PIN / password and enter it twice. Calls onChosen with the result. */
function NewSecretFlow({ intro, onChosen }: { intro: string; onChosen(kind: LockKind, value: SecretValue): Promise<void> }) {
  const { colors } = useTheme();
  const [s, setS] = useState<NewSecretStep>({ step: 'kind' });
  const [error, setError] = useState<string | null>(null);

  if (s.step === 'kind') {
    return (
      <View style={{ gap: space.md }}>
        <Text muted>{intro}</Text>
        {KINDS.map((k) => (
          <Pressable
            key={k.kind}
            accessibilityRole="button"
            onPress={() => setS({ step: 'enter', kind: k.kind })}
            style={({ pressed }) => [styles.choice, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text variant="label">{k.label}</Text>
              <Text variant="caption" muted>
                {k.detail}
              </Text>
            </View>
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        ))}
      </View>
    );
  }
  const k = KINDS.find((x) => x.kind === s.kind)!;
  const kindLabel = k.kind === 'pin' ? 'PIN' : k.label.toLowerCase();
  return (
    <View style={styles.centered}>
      <LockBadge />
      <View style={styles.heading}>
        <Text variant="heading" style={styles.centerText}>
          {s.step === 'enter' ? `Choose a ${kindLabel}` : `Enter your ${kindLabel} again`}
        </Text>
        <Text muted style={styles.centerText}>
          {s.step === 'enter' ? k.detail : 'To make sure it’s right'}
        </Text>
      </View>
      <SecretEntry
        key={s.step}
        kind={s.kind}
        error={!!error}
        submitLabel={s.step === 'enter' ? 'Next' : 'Confirm'}
        onSubmit={async (v) => {
          setError(null);
          if (s.step === 'enter') {
            const rule = ruleProblem(s.kind, v);
            if (rule) return setError(rule);
            return setS({ step: 'confirm', kind: s.kind, first: v });
          }
          if (!same(v, s.first)) {
            setError('That doesn’t match. Start again.');
            return setS({ step: 'enter', kind: s.kind });
          }
          try {
            await onChosen(s.kind, v);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setS({ step: 'enter', kind: s.kind });
          }
        }}
      />
      <Message text={error} />
    </View>
  );
}

/** Settings › App lock › Set: choose the app's PIN, pattern or password. */
export function AppLockSetupSheet({ visible, onClose, onDone }: { visible: boolean; onClose(): void; onDone(): void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="App lock">
      {visible && (
        <NewSecretFlow
          intro="Choose how to open Melo Moment. If you forget it and have no fingerprint set up, only clearing the app’s data resets it, which deletes locked memories and recordings, so pick something you’ll remember."
          onChosen={async (kind, value) => {
            await setAppLock(kind, value as never);
            onDone();
          }}
        />
      )}
    </Sheet>
  );
}

/**
 * Asks for the app lock (secret, or fingerprint when that's on). Used by the lock screen
 * and to confirm turning the app lock off, changing it or removing it.
 */
export function AppLockPrompt({ kind, onPassed, autoFingerprint = true }: { kind: LockKind; onPassed(): void; autoFingerprint?: boolean }) {
  const { colors } = useTheme();
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fingerprint, setFingerprint] = useState(false);

  async function tryFingerprint() {
    if (await confirmWithBiometrics('Open Melo Moment')) onPassed();
  }
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ok = biometricsOn() && (await biometricsAvailable());
      if (cancelled || !ok) return;
      setFingerprint(true);
      if (autoFingerprint) void tryFingerprint();
    })();
    return () => {
      cancelled = true;
    };
    // Once, when shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = kind === 'pin' ? 'Enter your PIN' : kind === 'pattern' ? 'Draw your pattern' : 'Enter your password';
  return (
    <View style={styles.centered}>
      <LockBadge />
      <View style={styles.heading}>
        <Text variant="heading" style={styles.centerText}>
          {label}
        </Text>
        <Text muted style={styles.centerText}>
          Melo Moment is locked.
        </Text>
      </View>
      <SecretEntry
        key={attempt}
        kind={kind}
        error={!!message}
        disabled={busy}
        submitLabel="Unlock"
        onSubmit={async (v) => {
          setBusy(true);
          const r = await checkAppLock(v as never).finally(() => setBusy(false));
          if (r.ok) return onPassed();
          warning();
          setMessage(r.message);
          setAttempt((a) => a + 1);
        }}
      />
      {busy ? <Loading row kind="lock" text={checking(kind)} style={{ minHeight: 22 }} /> : <Message text={message} />}
      {fingerprint && (
        <Pressable accessibilityRole="button" onPress={tryFingerprint} style={styles.fingerprint}>
          <Icon name="fingerprint" size={22} color={colors.accentText} />
          <Text variant="label" color={colors.accentText}>
            Use fingerprint
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** A sheet that asks for the app lock, then calls onPassed. */
export function AppLockConfirmSheet({ visible, kind, title, onClose, onPassed }: { visible: boolean; kind: LockKind | null; title: string; onClose(): void; onPassed(): void }) {
  return (
    <Sheet visible={visible && !!kind} onClose={onClose} title={title}>
      {visible && kind && <AppLockPrompt kind={kind} onPassed={onPassed} />}
    </Sheet>
  );
}
