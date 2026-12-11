// Platform crypto is injected, so the vault format is identical everywhere:
//  - Windows (Tauri): WebCrypto in WebView2 + Argon2id from a Rust command
//  - Android / iOS:   react-native-quick-crypto + a native Argon2id binding
//  - Tests:           WebCrypto in Node (see webcrypto.ts)

export type KdfParams =
  | { algorithm: 'argon2id'; memoryKiB: number; iterations: number; parallelism: number }
  | { algorithm: 'pbkdf2-sha256'; iterations: number };

export interface CryptoAdapter {
  randomBytes(length: number): Uint8Array;
  /** AES-256-GCM. Returns ciphertext with the 16-byte tag appended. */
  aesGcmEncrypt(key: Uint8Array, iv: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Promise<Uint8Array>;
  /** Throws if the key is wrong or the data was changed. */
  aesGcmDecrypt(key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array, aad?: Uint8Array): Promise<Uint8Array>;
  /** Stretches a secret into a 32-byte key. */
  deriveKey(secret: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>;
  /** The strongest KDF settings this platform supports, for new locks. */
  defaultKdf(): KdfParams;
  /**
   * Optional hardware binding (Android Keystore, iOS Keychain / Secure Enclave, Windows DPAPI).
   * Data sealed here can only be opened on this device by this app.
   */
  device?: {
    seal(data: Uint8Array): Promise<Uint8Array>;
    open(data: Uint8Array): Promise<Uint8Array>;
  };
}

/** Recommended settings (OWASP 2024+). */
export const ARGON2ID_DEFAULT: KdfParams = { algorithm: 'argon2id', memoryKiB: 64 * 1024, iterations: 3, parallelism: 1 };
export const PBKDF2_DEFAULT: KdfParams = { algorithm: 'pbkdf2-sha256', iterations: 600_000 };

export const KEY_LENGTH = 32;
export const IV_LENGTH = 12;
export const SALT_LENGTH = 16;
