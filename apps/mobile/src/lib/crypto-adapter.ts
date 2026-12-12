// The phone's implementation of the core vault's CryptoAdapter (ARCHITECTURE.md §6.3):
// - AES-256-GCM: expo-crypto's native AES (output = ciphertext + 16-byte tag, same as WebCrypto)
// - Key stretching: PBKDF2-SHA256 from @noble/hashes (expo-crypto has no PBKDF2)
// - Device binding: a random key in the phone's secure storage (Android Keystore / iOS Keychain),
//   "this device only", so a copied vault can't be brute-forced on a computer.

import type { CryptoAdapter, KdfParams } from '@melo/core';
import { fromBase64, toBase64 } from '@melo/core';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import * as Crypto from 'expo-crypto';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { MeloStore } from '../../modules/melo-store';

/**
 * PBKDF2 rounds for new locks. Lower than desktop guidance (600k) because it runs in
 * JavaScript on the phone; the device key above is what stops offline guessing. Stored
 * in each lock file, so it can be raised later without breaking existing locks.
 */
export const PHONE_PBKDF2: KdfParams = { algorithm: 'pbkdf2-sha256', iterations: 120_000 };

const DEVICE_KEY_ID = 'melo.vault.device-key.v1';
const IV = 12;
const TAG = 16;

const importKey = (key: Uint8Array) => AESEncryptionKey.import(key);

async function encrypt(key: Uint8Array, iv: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array) {
  const sealed = await aesEncryptAsync(plaintext, await importKey(key), {
    nonce: { bytes: iv },
    tagLength: TAG,
    ...(aad ? { additionalData: aad } : {}),
  });
  return sealed.ciphertext({ includeTag: true });
}

async function decrypt(key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array, aad?: Uint8Array) {
  const sealed = AESSealedData.fromParts(iv, ciphertext, TAG);
  return aesDecryptAsync(sealed, await importKey(key), { output: 'bytes', ...(aad ? { additionalData: aad } : {}) });
}

let nativeKdf: Promise<boolean> | null = null;

/**
 * Uses the native PBKDF2 only after checking, once per launch, that it gives exactly the
 * same result as the JavaScript one; otherwise existing locks could no longer be opened.
 */
function nativeKdfWorks(): Promise<boolean> {
  nativeKdf ??= (async () => {
    const native = MeloStore?.pbkdf2Sha256;
    if (!native) return false;
    try {
      const secret = new TextEncoder().encode('melo-check-ü');
      const salt = Uint8Array.from({ length: 16 }, (_, i) => i * 7);
      const [a, b] = await Promise.all([
        native(secret, salt, 1000, 32),
        pbkdf2Async(sha256, secret, salt, { c: 1000, dkLen: 32 }),
      ]);
      const same = a.length === b.length && a.every((x, i) => x === b[i]);
      if (!same) console.warn('Native PBKDF2 differs from JavaScript; using JavaScript');
      return same;
    } catch (e) {
      console.warn('Native PBKDF2 unavailable', e);
      return false;
    }
  })();
  return nativeKdf;
}

let deviceKey: Promise<Uint8Array> | null = null;

/** The phone's own vault key, created on first use and never leaving secure storage. */
function getDeviceKey(): Promise<Uint8Array> {
  deviceKey ??= (async () => {
    const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
    const existing = await SecureStore.getItemAsync(DEVICE_KEY_ID, opts);
    if (existing) return fromBase64(existing);
    const fresh = Crypto.getRandomBytes(32);
    await SecureStore.setItemAsync(DEVICE_KEY_ID, toBase64(fresh), opts);
    return fresh;
  })();
  return deviceKey;
}

export const phoneCrypto: CryptoAdapter = {
  randomBytes: (n) => Crypto.getRandomBytes(n),
  aesGcmEncrypt: encrypt,
  aesGcmDecrypt: decrypt,
  async deriveKey(secret, salt, params) {
    if (params.algorithm !== 'pbkdf2-sha256') {
      throw new Error('This lock was made by a newer version of Melo Moment. Update the app to open it.');
    }
    if (await nativeKdfWorks()) {
      // Strings become UTF-8 bytes, exactly as the JavaScript version does it.
      const bytes = typeof secret === 'string' ? new TextEncoder().encode(secret) : secret;
      return MeloStore!.pbkdf2Sha256!(bytes, salt, params.iterations, 32);
    }
    return pbkdf2Async(sha256, secret, salt, { c: params.iterations, dkLen: 32, asyncTick: 20 });
  },
  defaultKdf: () => PHONE_PBKDF2,
  device: {
    // iv (12) || ciphertext+tag
    async seal(data) {
      const iv = Crypto.getRandomBytes(IV);
      const out = await encrypt(await getDeviceKey(), iv, data);
      const joined = new Uint8Array(IV + out.length);
      joined.set(iv, 0);
      joined.set(out, IV);
      return joined;
    },
    async open(data) {
      return decrypt(await getDeviceKey(), data.subarray(0, IV), data.subarray(IV));
    },
  },
};
