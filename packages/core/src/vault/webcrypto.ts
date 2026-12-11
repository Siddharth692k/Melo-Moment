import { utf8Encode } from '../bytes';
import { PBKDF2_DEFAULT, type CryptoAdapter, type KdfParams } from './crypto';

/**
 * CryptoAdapter on top of the standard WebCrypto API (Node 20+, browsers, WebView2).
 * Supports PBKDF2 only; platforms that have Argon2id should pass their own deriveKey.
 */
export function createWebCryptoAdapter(overrides: Partial<CryptoAdapter> = {}): CryptoAdapter {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto is not available on this platform.');

  const importAes = (key: Uint8Array) =>
    subtle.importKey('raw', key as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

  const base: CryptoAdapter = {
    randomBytes(length) {
      const out = new Uint8Array(length);
      globalThis.crypto.getRandomValues(out);
      return out;
    },
    async aesGcmEncrypt(key, iv, plaintext, aad) {
      const k = await importAes(key);
      const params: AesGcmParams = { name: 'AES-GCM', iv: iv as BufferSource };
      if (aad) params.additionalData = aad as BufferSource;
      return new Uint8Array(await subtle.encrypt(params, k, plaintext as BufferSource));
    },
    async aesGcmDecrypt(key, iv, ciphertext, aad) {
      const k = await importAes(key);
      const params: AesGcmParams = { name: 'AES-GCM', iv: iv as BufferSource };
      if (aad) params.additionalData = aad as BufferSource;
      return new Uint8Array(await subtle.decrypt(params, k, ciphertext as BufferSource));
    },
    async deriveKey(secret: string, salt: Uint8Array, params: KdfParams) {
      if (params.algorithm !== 'pbkdf2-sha256') {
        throw new Error(`${params.algorithm} is not available here; use a platform adapter.`);
      }
      const base = await subtle.importKey('raw', utf8Encode(secret) as BufferSource, 'PBKDF2', false, ['deriveBits']);
      const bits = await subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: params.iterations },
        base,
        256,
      );
      return new Uint8Array(bits);
    },
    defaultKdf: () => PBKDF2_DEFAULT,
  };
  return { ...base, ...overrides };
}
