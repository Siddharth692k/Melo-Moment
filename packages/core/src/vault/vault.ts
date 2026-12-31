// Locks for collections and single memories. See ARCHITECTURE.md §6.
//
//   pattern / PIN / password ─KDF─▶ secret key ─┐
//                                               ├─ opens ─▶ lock key ─ opens ─▶ file key ─▶ memory
//   device hardware key (optional) ─────────────┘
//   recovery code ───────────KDF─▶ recovery key ─ opens ─▶ lock key   (not device-bound, for backups)

import { z } from 'zod';
import {
  asciiBytes,
  bytesEqual,
  concatBytes,
  fromBase64,
  readU16LE,
  readU32LE,
  toBase64,
  utf8Decode,
  utf8Encode,
  writeU16LE,
  writeU32LE,
} from '../bytes';
import { IV_LENGTH, KEY_LENGTH, SALT_LENGTH, type CryptoAdapter, type KdfParams } from './crypto';

// ---- Secrets ---------------------------------------------------------------

export type LockKind = 'pattern' | 'pin' | 'password';

export class SecretRuleError extends Error {
  override name = 'SecretRuleError';
}

export const PATTERN_MIN_DOTS = 4;
export const PIN_MIN = 4;
export const PIN_MAX = 8;
export const PASSWORD_MIN = 6;

/**
 * Checks a pattern, PIN or password against the rules and returns the string that is
 * fed to the KDF. The kind is part of the string, so PIN "1234" ≠ pattern 1-2-3-4.
 */
export function normalizeSecret(kind: 'pattern', value: readonly number[]): string;
export function normalizeSecret(kind: 'pin' | 'password', value: string): string;
export function normalizeSecret(kind: LockKind, value: string | readonly number[]): string;
export function normalizeSecret(kind: LockKind, value: string | readonly number[]): string {
  if (kind === 'pattern') {
    if (!Array.isArray(value)) throw new SecretRuleError('A pattern is a list of dots.');
    const dots = value as readonly number[];
    if (dots.length < PATTERN_MIN_DOTS) throw new SecretRuleError(`Connect at least ${PATTERN_MIN_DOTS} dots.`);
    if (dots.some((d) => !Number.isInteger(d) || d < 0 || d > 8)) throw new SecretRuleError('A pattern uses dots 0 to 8.');
    if (new Set(dots).size !== dots.length) throw new SecretRuleError('Each dot can be used once.');
    return `pattern:${dots.join('-')}`;
  }
  if (typeof value !== 'string') throw new SecretRuleError('Enter text, not a pattern.');
  if (kind === 'pin') {
    if (!/^\d+$/.test(value)) throw new SecretRuleError('A PIN uses digits only.');
    if (value.length < PIN_MIN || value.length > PIN_MAX) {
      throw new SecretRuleError(`A PIN has ${PIN_MIN} to ${PIN_MAX} digits.`);
    }
    return `pin:${value}`;
  }
  const pw = value.normalize('NFC');
  if ([...pw].length < PASSWORD_MIN) throw new SecretRuleError(`Use at least ${PASSWORD_MIN} characters.`);
  return `password:${pw}`;
}

// ---- Recovery code ---------------------------------------------------------

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 24 characters (120 random bits) shown as XXXX-XXXX-XXXX-XXXX-XXXX-XXXX. */
export function generateRecoveryCode(crypto: Pick<CryptoAdapter, 'randomBytes'>): string {
  const bytes = crypto.randomBytes(15);
  let bits = 0;
  let buf = 0;
  let out = '';
  for (const b of bytes) {
    buf = (buf << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD[(buf >> bits) & 31];
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Accepts lower case, spaces, missing dashes, and O/I/L typed instead of 0/1/1. */
export function normalizeRecoveryCode(input: string): string {
  const s = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (s.length !== 24 || [...s].some((c) => !CROCKFORD.includes(c))) {
    throw new SecretRuleError('A recovery code has 24 letters and numbers.');
  }
  return `recovery:${s}`;
}

// ---- Lock file (lock.json) -------------------------------------------------

const b64 = z.string();
const kdfSchema = z.union([
  z.object({
    algorithm: z.literal('argon2id'),
    memoryKiB: z.number().int().positive(),
    iterations: z.number().int().positive(),
    parallelism: z.number().int().positive(),
    salt: b64,
  }),
  z.object({ algorithm: z.literal('pbkdf2-sha256'), iterations: z.number().int().positive(), salt: b64 }),
]);
const wrapSchema = z.object({ iv: b64, data: b64 });

export const lockFileSchema = z
  .object({
    format: z.literal('melo-lock'),
    version: z.literal(1),
    lockId: z.string().min(1),
    kind: z.enum(['pattern', 'pin', 'password']),
    target: z.object({ type: z.enum(['collection', 'memory']), id: z.string().min(1) }),
    createdAt: z.string(),
    kdf: kdfSchema,
    /** Lock key encrypted with the secret key, then sealed by the device if deviceBound. */
    secretWrap: wrapSchema,
    deviceBound: z.boolean(),
    recoveryKdf: kdfSchema,
    recoveryWrap: wrapSchema,
  })
  .passthrough();

export type LockFile = z.infer<typeof lockFileSchema>;

export class WrongSecretError extends Error {
  override name = 'WrongSecretError';
  constructor() {
    super("That doesn't match. Try again.");
  }
}

export class VaultError extends Error {
  override name = 'VaultError';
}

interface CreateLockInput {
  lockId: string;
  kind: LockKind;
  /** Already normalised with normalizeSecret(). */
  secret: string;
  target: LockFile['target'];
  now?: Date;
}

export interface CreatedLock {
  lock: LockFile;
  lockKey: Uint8Array;
  /** Show once to the user; never stored. */
  recoveryCode: string;
}

export async function createLock(crypto: CryptoAdapter, input: CreateLockInput): Promise<CreatedLock> {
  const lockKey = crypto.randomBytes(KEY_LENGTH);
  const recoveryCode = generateRecoveryCode(crypto);
  const deviceBound = !!crypto.device;

  const secretWrap = await wrapWithSecret(crypto, lockKey, input.secret, crypto.defaultKdf(), deviceBound);
  const recovery = await wrapWithSecret(
    crypto,
    lockKey,
    normalizeRecoveryCode(recoveryCode),
    crypto.defaultKdf(),
    false,
  );

  const lock = lockFileSchema.parse({
    format: 'melo-lock',
    version: 1,
    lockId: input.lockId,
    kind: input.kind,
    target: input.target,
    createdAt: (input.now ?? new Date()).toISOString(),
    kdf: secretWrap.kdf,
    secretWrap: secretWrap.wrap,
    deviceBound,
    recoveryKdf: recovery.kdf,
    recoveryWrap: recovery.wrap,
  });
  return { lock, lockKey, recoveryCode };
}

/** Opens a lock with the pattern / PIN / password. Throws WrongSecretError. */
export async function unlock(crypto: CryptoAdapter, lock: LockFile, secret: string): Promise<Uint8Array> {
  return unwrapWithSecret(crypto, lock.kdf, lock.secretWrap, secret, lock.deviceBound);
}

/** Opens a lock with the recovery code (works on any device). Throws WrongSecretError. */
export async function unlockWithRecoveryCode(crypto: CryptoAdapter, lock: LockFile, code: string): Promise<Uint8Array> {
  return unwrapWithSecret(crypto, lock.recoveryKdf, lock.recoveryWrap, normalizeRecoveryCode(code), false);
}

/**
 * Changes the pattern / PIN / password (or its kind). Only the lock key is re-protected,
 * so this is instant however many memories the lock covers.
 */
export async function changeSecret(
  crypto: CryptoAdapter,
  lock: LockFile,
  lockKey: Uint8Array,
  kind: LockKind,
  newSecret: string,
): Promise<LockFile> {
  const deviceBound = !!crypto.device;
  const w = await wrapWithSecret(crypto, lockKey, newSecret, crypto.defaultKdf(), deviceBound);
  return { ...lock, kind, kdf: w.kdf, secretWrap: w.wrap, deviceBound };
}

/**
 * Makes a new recovery code for an open lock and returns the updated lock file; the old
 * code stops working. Show the new code once; it is never stored.
 */
export async function newRecoveryCode(
  crypto: CryptoAdapter,
  lock: LockFile,
  lockKey: Uint8Array,
): Promise<{ lock: LockFile; recoveryCode: string }> {
  const recoveryCode = generateRecoveryCode(crypto);
  const w = await wrapWithSecret(crypto, lockKey, normalizeRecoveryCode(recoveryCode), crypto.defaultKdf(), false);
  return { lock: { ...lock, recoveryKdf: w.kdf, recoveryWrap: w.wrap }, recoveryCode };
}

/** Re-binds a lock to this device after restoring a backup with the recovery code. */
export async function rebindLock(
  crypto: CryptoAdapter,
  lock: LockFile,
  lockKey: Uint8Array,
  kind: LockKind,
  secret: string,
): Promise<LockFile> {
  return changeSecret(crypto, lock, lockKey, kind, secret);
}

export function parseLockFile(json: unknown): LockFile {
  const r = lockFileSchema.safeParse(json);
  if (!r.success) throw new VaultError('This lock file is damaged.');
  return r.data;
}

async function wrapWithSecret(
  crypto: CryptoAdapter,
  lockKey: Uint8Array,
  secret: string,
  params: KdfParams,
  deviceBound: boolean,
) {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = await crypto.deriveKey(secret, salt, params);
  const iv = crypto.randomBytes(IV_LENGTH);
  let data = await crypto.aesGcmEncrypt(key, iv, lockKey);
  if (deviceBound) {
    if (!crypto.device) throw new VaultError('Device key is not available.');
    data = await crypto.device.seal(data);
  }
  return {
    kdf: { ...params, salt: toBase64(salt) } as LockFile['kdf'],
    wrap: { iv: toBase64(iv), data: toBase64(data) },
  };
}

async function unwrapWithSecret(
  crypto: CryptoAdapter,
  kdf: LockFile['kdf'],
  wrap: LockFile['secretWrap'],
  secret: string,
  deviceBound: boolean,
): Promise<Uint8Array> {
  const { salt, ...params } = kdf;
  const key = await crypto.deriveKey(secret, fromBase64(salt), params as KdfParams);
  let data = fromBase64(wrap.data);
  if (deviceBound) {
    if (!crypto.device) throw new VaultError('This lock belongs to another device. Use the recovery code.');
    try {
      data = await crypto.device.open(data);
    } catch {
      // The phone's own key can't open it: this lock was made on another phone (restored
      // from a backup) or the phone's secure storage was reset.
      throw new VaultError('This lock was made on another phone. Use your recovery code.');
    }
  }
  try {
    return await crypto.aesGcmDecrypt(key, fromBase64(wrap.iv), data);
  } catch {
    throw new WrongSecretError();
  }
}

// ---- Wrong attempts --------------------------------------------------------

export const FREE_ATTEMPTS = 5;
const FIRST_WAIT_MS = 30_000;
const MAX_WAIT_MS = 60 * 60_000;

/** How long to wait before the next try. 5 free tries, then 30 s, doubling, up to 1 hour. */
export function unlockWaitMs(failedAttempts: number): number {
  if (failedAttempts < FREE_ATTEMPTS) return 0;
  return Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (failedAttempts - FREE_ATTEMPTS));
}

// ---- Encrypted items (.mvlt) ----------------------------------------------
//
//   "MELOVLT1" (8) | version u16 | reserved u16 | headerLength u32 | header JSON | data
//
//   version 1: data = ciphertext+tag of the whole memory
//   version 2: data = one ciphertext+tag per part of `partSize` bytes, so a memory with
//              videos never has to be in memory as a whole
//
// The header is authenticated (used as AAD), so it can't be swapped between files. In
// version 2 every part also carries its number, and the header the size: parts can't be
// swapped, left out or cut off.

const VLT_MAGIC = asciiBytes('MELOVLT1');
const VLT_FIXED = 16;
const TAG_LENGTH = 16;
/** Bytes locked at a time. */
export const VLT_PART_SIZE = 4 * 1024 * 1024;

export const vaultHeaderSchema = z
  .object({
    lockId: z.string(),
    memoryId: z.string(),
    kind: z.enum(['memory', 'thumb']),
    fileKeyIv: b64,
    wrappedFileKey: b64,
    dataIv: b64,
    size: z.number().int().nonnegative(),
    /** Version 2 only. */
    partSize: z.number().int().positive().optional(),
  })
  .passthrough();
export type VaultHeader = z.infer<typeof vaultHeaderSchema>;

export async function encryptItem(
  crypto: CryptoAdapter,
  lockKey: Uint8Array,
  /** folder and fileName let "remove lock" put the memory back where it was. */
  item: { lockId: string; memoryId: string; kind: VaultHeader['kind']; folder?: string; fileName?: string },
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const fileKey = crypto.randomBytes(KEY_LENGTH);
  const fileKeyIv = crypto.randomBytes(IV_LENGTH);
  const dataIv = crypto.randomBytes(IV_LENGTH);
  const header: VaultHeader = {
    ...item,
    fileKeyIv: toBase64(fileKeyIv),
    wrappedFileKey: toBase64(await crypto.aesGcmEncrypt(lockKey, fileKeyIv, fileKey)),
    dataIv: toBase64(dataIv),
    size: plaintext.length,
  };
  const headerBytes = utf8Encode(JSON.stringify(header));
  const fixed = new Uint8Array(VLT_FIXED);
  fixed.set(VLT_MAGIC, 0);
  writeU16LE(fixed, 8, 1);
  writeU32LE(fixed, 12, headerBytes.length);
  const ciphertext = await crypto.aesGcmEncrypt(fileKey, dataIv, plaintext, headerBytes);
  return concatBytes([fixed, headerBytes, ciphertext]);
}

/** Reads the header of a .mvlt file without a key (to list a vault). */
export function readItemHeader(bytes: Uint8Array): { version: number; header: VaultHeader; headerBytes: Uint8Array; body: Uint8Array } {
  if (bytes.length < VLT_FIXED || !bytesEqual(bytes.subarray(0, 8), VLT_MAGIC)) {
    throw new VaultError('This is not a Melo Moment vault file.');
  }
  const version = readU16LE(bytes, 8);
  if (version !== 1 && version !== 2) throw new VaultError('This vault file needs a newer version of Melo Moment.');
  const len = readU32LE(bytes, 12);
  if (VLT_FIXED + len > bytes.length) throw new VaultError('This vault file is damaged.');
  const headerBytes = bytes.subarray(VLT_FIXED, VLT_FIXED + len);
  let header: VaultHeader;
  try {
    header = vaultHeaderSchema.parse(JSON.parse(utf8Decode(headerBytes)));
  } catch {
    throw new VaultError('This vault file is damaged.');
  }
  if (version === 2 && !header.partSize) throw new VaultError('This vault file is damaged.');
  return { version, header, headerBytes, body: bytes.subarray(VLT_FIXED + len) };
}

export async function decryptItem(
  crypto: CryptoAdapter,
  lockKey: Uint8Array,
  bytes: Uint8Array,
): Promise<{ header: VaultHeader; plaintext: Uint8Array }> {
  const { version, header, headerBytes, body } = readItemHeader(bytes);
  if (version === 2) {
    const parts: Uint8Array[] = [];
    await decryptItemParts(crypto, lockKey, { size: bytes.length, read: async (at, n) => bytes.slice(at, at + n) }, (p) => void parts.push(p));
    return { header, plaintext: concatBytes(parts) };
  }
  const fileKey = await openFileKey(crypto, lockKey, header);
  try {
    const plaintext = await crypto.aesGcmDecrypt(fileKey, fromBase64(header.dataIv), body, headerBytes);
    return { header, plaintext };
  } catch {
    throw new VaultError('This vault file is damaged or was changed.');
  }
}

async function openFileKey(crypto: CryptoAdapter, lockKey: Uint8Array, header: VaultHeader): Promise<Uint8Array> {
  try {
    return await crypto.aesGcmDecrypt(lockKey, fromBase64(header.fileKeyIv), fromBase64(header.wrappedFileKey));
  } catch {
    throw new VaultError('This vault file belongs to a different lock.');
  }
}

/** Something that can be read in pieces: a file, or bytes. */
export interface PartSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}
type PartSink = (bytes: Uint8Array) => void | Promise<void>;

/** Every part has its own nonce: the file's random start, then the part's number. */
function partIv(dataIv: Uint8Array, index: number): Uint8Array {
  const iv = dataIv.slice();
  writeU32LE(iv, IV_LENGTH - 4, index);
  return iv;
}
function partAad(headerBytes: Uint8Array, index: number): Uint8Array {
  const n = new Uint8Array(4);
  writeU32LE(n, 0, index);
  return concatBytes([headerBytes, n]);
}
const partCount = (size: number, partSize: number) => Math.max(1, Math.ceil(size / partSize));

/** Encrypts a memory part by part (version 2), handing the file's bytes to `write` in order. */
export async function encryptItemParts(
  crypto: CryptoAdapter,
  lockKey: Uint8Array,
  item: { lockId: string; memoryId: string; kind: VaultHeader['kind']; folder?: string; fileName?: string },
  source: PartSource,
  write: PartSink,
  partSize = VLT_PART_SIZE,
): Promise<void> {
  const fileKey = crypto.randomBytes(KEY_LENGTH);
  const fileKeyIv = crypto.randomBytes(IV_LENGTH);
  const dataIv = crypto.randomBytes(IV_LENGTH);
  const header: VaultHeader = {
    ...item,
    fileKeyIv: toBase64(fileKeyIv),
    wrappedFileKey: toBase64(await crypto.aesGcmEncrypt(lockKey, fileKeyIv, fileKey)),
    dataIv: toBase64(dataIv),
    size: source.size,
    partSize,
  };
  const headerBytes = utf8Encode(JSON.stringify(header));
  const fixed = new Uint8Array(VLT_FIXED);
  fixed.set(VLT_MAGIC, 0);
  writeU16LE(fixed, 8, 2);
  writeU32LE(fixed, 12, headerBytes.length);
  await write(concatBytes([fixed, headerBytes]));
  for (let i = 0; i < partCount(source.size, partSize); i++) {
    const at = i * partSize;
    const length = Math.min(partSize, source.size - at);
    const plain = await source.read(at, length);
    if (plain.length !== length) throw new VaultError('The memory could not be read completely.');
    await write(await crypto.aesGcmEncrypt(fileKey, partIv(dataIv, i), plain, partAad(headerBytes, i)));
  }
}

/** Decrypts a .mvlt of either version, handing the memory's bytes to `write` in order. */
export async function decryptItemParts(crypto: CryptoAdapter, lockKey: Uint8Array, source: PartSource, write: PartSink): Promise<VaultHeader> {
  const fixed = await source.read(0, Math.min(VLT_FIXED, source.size));
  if (fixed.length < VLT_FIXED || !bytesEqual(fixed.subarray(0, 8), VLT_MAGIC)) {
    throw new VaultError('This is not a Melo Moment vault file.');
  }
  const start = VLT_FIXED + readU32LE(fixed, 12);
  if (start > source.size) throw new VaultError('This vault file is damaged.');
  const { version, header, headerBytes } = readItemHeader(await source.read(0, start));
  if (version === 1) {
    const { plaintext } = await decryptItem(crypto, lockKey, await source.read(0, source.size));
    await write(plaintext);
    return header;
  }
  const partSize = header.partSize!;
  const count = partCount(header.size, partSize);
  if (source.size !== start + header.size + count * TAG_LENGTH) throw new VaultError('This vault file is damaged or was changed.');
  const fileKey = await openFileKey(crypto, lockKey, header);
  const dataIv = fromBase64(header.dataIv);
  for (let i = 0; i < count; i++) {
    const length = Math.min(partSize, header.size - i * partSize) + TAG_LENGTH;
    const sealed = await source.read(start + i * (partSize + TAG_LENGTH), length);
    let plain: Uint8Array;
    try {
      plain = await crypto.aesGcmDecrypt(fileKey, partIv(dataIv, i), sealed, partAad(headerBytes, i));
    } catch {
      throw new VaultError('This vault file is damaged or was changed.');
    }
    await write(plain);
  }
  return header;
}
