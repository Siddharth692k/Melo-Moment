// App lock: a PIN, pattern or password (and optionally the fingerprint) to open Melo
// Moment at all. It guards the app's screens; locked memories keep their own encryption.
//
// Only a check value is stored (PBKDF2 of the secret with a random salt), in the phone's
// secure storage. It can be switched off (kept for later) or removed.

import { bytesEqual, fromBase64, normalizeSecret, toBase64, unlockWaitMs, type LockKind } from '@melo/core';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { phoneCrypto, PHONE_PBKDF2 } from './crypto-adapter';

const STORE = 'melo.app-lock.v1';
/** Wrong tries, kept so closing the app doesn't skip the wait. */
const TRIES = 'melo.app-lock-tries.v1';
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

interface Stored {
  kind: LockKind;
  salt: string;
  check: string;
  iterations: number;
  enabled: boolean;
}

export type AppLockStatus = { set: false } | { set: true; kind: LockKind; enabled: boolean };

let cache: Stored | null | undefined;
/** True while the app is locked (at start and after coming back to it). */
let locked = false;
let failed = 0;
let lastFailAt = 0;
let triesLoaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function load(): Promise<Stored | null> {
  if (cache !== undefined) return cache;
  try {
    const raw = await SecureStore.getItemAsync(STORE, opts);
    cache = raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    cache = null;
  }
  return cache;
}

async function save(s: Stored | null) {
  cache = s;
  if (s) await SecureStore.setItemAsync(STORE, JSON.stringify(s), opts);
  else await SecureStore.deleteItemAsync(STORE, opts).catch(() => {});
  emit();
}

async function loadTries(): Promise<void> {
  if (triesLoaded) return;
  try {
    const t = JSON.parse((await SecureStore.getItemAsync(TRIES, opts)) ?? '{}') as { failed?: number; lastFailAt?: number };
    failed = t.failed ?? 0;
    lastFailAt = t.lastFailAt ?? 0;
  } catch {
    // none known
  }
  triesLoaded = true;
}

async function saveTries(n: number): Promise<void> {
  failed = n;
  lastFailAt = n ? Date.now() : 0;
  triesLoaded = true;
  await (n ? SecureStore.setItemAsync(TRIES, JSON.stringify({ failed, lastFailAt }), opts) : SecureStore.deleteItemAsync(TRIES, opts)).catch((e) =>
    console.warn('Could not keep the number of tries', e),
  );
}

async function derive(secret: string, salt: Uint8Array, iterations: number) {
  return phoneCrypto.deriveKey(secret, salt, { algorithm: 'pbkdf2-sha256', iterations });
}

export async function appLockStatus(): Promise<AppLockStatus> {
  const s = await load();
  return s ? { set: true, kind: s.kind, enabled: s.enabled } : { set: false };
}

/** Sets (or replaces) the app lock and turns it on. */
export async function setAppLock(kind: LockKind, input: string | number[]): Promise<void> {
  const secret = normalizeSecret(kind, input as never);
  const salt = Crypto.getRandomBytes(16);
  const check = await derive(secret, salt, PHONE_PBKDF2.iterations);
  await save({ kind, salt: toBase64(salt), check: toBase64(check), iterations: PHONE_PBKDF2.iterations, enabled: true });
  await saveTries(0);
}

export type CheckResult = { ok: true } | { ok: false; message: string; waitMs: number };

/** Checks the secret, with the same wait times as locks after 5 wrong tries. */
export async function checkAppLock(input: string | number[]): Promise<CheckResult> {
  const s = await load();
  if (!s) return { ok: true };
  await loadTries();
  // Never longer than the wait itself, even if the phone's clock was changed.
  const wait = Math.min(unlockWaitMs(failed), lastFailAt + unlockWaitMs(failed) - Date.now());
  if (wait > 0) return { ok: false, message: 'Too many tries. Wait a moment.', waitMs: wait };
  let secret: string;
  try {
    secret = normalizeSecret(s.kind, input as never);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
  const check = await derive(secret, fromBase64(s.salt), s.iterations);
  if (!bytesEqual(check, fromBase64(s.check))) return fail('That’s not right. Try again.');
  if (failed) await saveTries(0);
  return { ok: true };
}

async function fail(message: string): Promise<CheckResult> {
  await saveTries(failed + 1);
  return { ok: false, message, waitMs: unlockWaitMs(failed) };
}

export async function setAppLockEnabled(enabled: boolean): Promise<void> {
  const s = await load();
  if (s) await save({ ...s, enabled });
}

export async function removeAppLock(): Promise<void> {
  await save(null);
  await saveTries(0);
  unlockApp();
}

/** Locks the app now if the app lock is on (start-up, and leaving the app). */
export async function lockAppIfOn(): Promise<void> {
  const s = await load();
  if (s?.enabled && !locked) {
    locked = true;
    emit();
  }
}

export function unlockApp(): void {
  if (!locked) return;
  locked = false;
  emit();
}

export function useAppLocked(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => locked,
  );
}
