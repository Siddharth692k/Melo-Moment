// Fingerprint (or face) unlock, using what the phone already has set up.
//
// For a lock: after you open it once with its PIN, pattern or password, its key is kept
// in the phone's secure storage (Android Keystore, "this device only"). Next time, the
// fingerprint check releases that key, so you don't type the PIN. The PIN and recovery
// code keep working. Turning the setting off deletes every kept key.

import { fromBase64, toBase64 } from '@melo/core';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { loadSettings } from './settings';

const STORE = 'melo.biometric.lock-keys.v1';
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** The phone has a fingerprint (or face) sensor and at least one enrolled. */
export async function biometricsAvailable(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export function biometricsOn(): boolean {
  return loadSettings().biometricUnlock;
}

/** Shows the system fingerprint prompt. True when it was the owner. */
export async function confirmWithBiometrics(reason: string): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Use PIN instead',
      // Only biometrics: the phone's own screen-lock PIN would let anyone who knows it in.
      disableDeviceFallback: true,
    });
    return r.success;
  } catch {
    return false;
  }
}

async function readKeys(): Promise<Record<string, string>> {
  try {
    const raw = await SecureStore.getItemAsync(STORE, opts);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function writeKeys(keys: Record<string, string>) {
  if (Object.keys(keys).length === 0) await SecureStore.deleteItemAsync(STORE, opts).catch(() => {});
  else await SecureStore.setItemAsync(STORE, JSON.stringify(keys), opts);
}

/** Keeps an opened lock's key for fingerprint unlock (only when the setting is on). */
export async function rememberLockKey(lockId: string, key: Uint8Array): Promise<void> {
  if (!biometricsOn()) return;
  const keys = await readKeys();
  if (keys[lockId] === toBase64(key)) return;
  await writeKeys({ ...keys, [lockId]: toBase64(key) });
}

export async function hasLockKey(lockId: string): Promise<boolean> {
  return biometricsOn() && (await readKeys())[lockId] !== undefined;
}

/** After a successful fingerprint check: the lock's key, or null. */
export async function lockKeyWithBiometrics(lockId: string): Promise<Uint8Array | null> {
  const b64 = (await readKeys())[lockId];
  if (!b64) return null;
  if (!(await confirmWithBiometrics('Unlock with your fingerprint'))) return null;
  return fromBase64(b64);
}

export async function forgetLockKey(lockId: string): Promise<void> {
  const keys = await readKeys();
  if (!(lockId in keys)) return;
  delete keys[lockId];
  await writeKeys(keys);
}

/** Setting turned off: no kept keys stay behind. */
export async function forgetAllLockKeys(): Promise<void> {
  await SecureStore.deleteItemAsync(STORE, opts).catch(() => {});
}
