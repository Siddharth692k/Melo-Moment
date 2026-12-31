// Locked memories (ARCHITECTURE.md §6). Locking moves a memory out of the public library
// into the encrypted vault in the private app area, so the gallery and file managers can't
// see it any more. A lock covers one memory or a whole collection.
//
//   <private>/vault/<lockId>/lock.json         lock type, salts, protected lock key
//   <private>/vault/<lockId>/<memoryId>.mvlt   encrypted Melo photo (header: folder, file name)
//   <private>/vault/<lockId>/attempts.json     wrong-attempt count, for wait times
//
// Unlocked lock keys live only in memory and are dropped when the app goes to the
// background. An open locked memory is decrypted into the private cache (other apps can't
// read it) and deleted when it locks again.

import {
  bytesEqual,
  createLock,
  decryptItemParts,
  encryptItemParts,
  normalizeRecoveryCode,
  normalizeSecret,
  parseLockFile,
  readItemHeader,
  readU32LE,
  unlock as unlockLockFile,
  unlockWaitMs,
  unlockWithRecoveryCode,
  changeSecret,
  newRecoveryCode,
  VaultError,
  WrongSecretError,
  type LockFile,
  type LockKind,
  type PartSource,
} from '@melo/core';
import * as Crypto from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { backend, type StoredFile } from './backend';
import { phoneCrypto } from './crypto-adapter';
import { clearPlaybackCache, readMemory, storeFor, type Memory } from './library';
import { noteActivity } from './activity';
import { forgetLockKey, lockKeyWithBiometrics, rememberLockKey } from './biometrics';
import { playbackCacheDir, privateDir } from './storage-paths';

export type LockTarget = LockFile['target'];
export type SecretInput = string | number[];

export interface LockedItem {
  lockId: string;
  memoryId: string;
  /** Collection it came from ("" = Unsorted); where it goes back to when the lock is removed. */
  folder: string;
  fileName: string;
  /** file:// of the .mvlt */
  uri: string;
}

export interface LockSummary {
  lockId: string;
  kind: LockKind;
  target: LockTarget;
  items: LockedItem[];
}

// ---- Files -----------------------------------------------------------------

function vaultDir(): Directory {
  const d = new Directory(privateDir(), 'vault');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}
/** A lock's folder, created if needed (writing lock.json into a missing folder fails). */
function lockDir(lockId: string): Directory {
  const d = new Directory(vaultDir(), lockId);
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}
const lockFile = (lockId: string) => new File(lockDir(lockId), 'lock.json');
const attemptsFile = (lockId: string) => new File(lockDir(lockId), 'attempts.json');
const itemFile = (lockId: string, memoryId: string) => new File(lockDir(lockId), `${memoryId}.mvlt`);

function unlockedDir(): Directory {
  const d = new Directory(Paths.cache, 'unlocked');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

function writeJson(f: File, value: unknown) {
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(value, null, 2));
}

/** Reads only the header of a .mvlt (memory id, folder, file name), not the encrypted data. */
function readHeader(f: File) {
  const h = f.open();
  try {
    const fixed = h.readBytesSync(16);
    const len = readU32LE(fixed, 12);
    h.offset = 0;
    return readItemHeader(h.readBytesSync(16 + len)).header;
  } finally {
    h.close();
  }
}

/** Every lock and the memories in it (no decryption). */
export function listVault(): LockSummary[] {
  const out: LockSummary[] = [];
  for (const entry of vaultDir().list()) {
    if (!(entry instanceof Directory)) continue;
    const lf = new File(entry, 'lock.json');
    if (!lf.exists) continue;
    try {
      const lock = parseLockFile(JSON.parse(lf.textSync()));
      const items: LockedItem[] = [];
      for (const f of entry.list()) {
        if (!(f instanceof File) || !f.name.endsWith('.mvlt')) continue;
        const header = readHeader(f) as ReturnType<typeof readHeader> & { folder?: string; fileName?: string };
        items.push({
          lockId: lock.lockId,
          memoryId: header.memoryId,
          folder: header.folder ?? '',
          fileName: header.fileName ?? `MeloMoment_${header.memoryId}.jpg`,
          uri: f.uri,
        });
      }
      out.push({ lockId: lock.lockId, kind: lock.kind, target: lock.target, items });
    } catch (e) {
      console.warn(`Skipping damaged lock ${entry.name}`, e);
    }
  }
  return out;
}

export function lockForCollection(locks: LockSummary[], folder: string): LockSummary | undefined {
  return locks.find((l) => l.target.type === 'collection' && l.target.id === folder);
}

// ---- Session (unlocked keys, in memory only) ----------------------------------

const keys = new Map<string, Uint8Array>();

export const isUnlocked = (lockId: string) => keys.has(lockId);

/**
 * Locks being set up (created, recovery code on screen, Lock not tapped yet). Leaving the
 * app for a moment, e.g. a screenshot or a system pop-up, must not throw their key away,
 * or the final Lock step fails with "Unlock it first". Nothing is locked with them yet.
 */
const settingUp = new Set<string>();

/**
 * The lock set-up finished: the memories are inside. The lock is closed straight away
 * (key forgotten, decrypted copies removed), so opening it needs the secret.
 */
export function finishSetup(lockId: string): void {
  settingUp.delete(lockId);
  relock(lockId);
}

/** Closes one lock: forgets its key and removes its decrypted copies. */
export function relock(lockId: string): void {
  keys.delete(lockId);
  const summary = listVault().find((l) => l.lockId === lockId);
  const media = new Directory(unlockedDir(), 'media');
  for (const item of summary?.items ?? []) {
    const tmp = new File(unlockedDir(), `${item.memoryId}.jpg`);
    if (tmp.exists) tmp.delete();
    // Its audio and extra photos copied out for playing.
    if (media.exists) for (const f of media.list()) if (f instanceof File && f.name.startsWith(`${item.memoryId}-`)) f.delete();
  }
}

/** Forget every unlocked key and delete decrypted copies. Called when the app leaves the foreground. */
export function lockEverything(): void {
  for (const id of [...keys.keys()]) if (!settingUp.has(id)) keys.delete(id);
  const d = new Directory(Paths.cache, 'unlocked');
  if (d.exists) d.delete();
}

function keyFor(lockId: string): Uint8Array {
  const k = keys.get(lockId);
  if (!k) throw new Error('Unlock it first.');
  return k;
}

// ---- Creating a lock ---------------------------------------------------------

/**
 * Creates a lock and keeps it unlocked for this session. Returns the recovery code,
 * which must be shown to the user once and is never stored.
 */
export async function createLockFor(target: LockTarget, kind: LockKind, input: SecretInput): Promise<{ lockId: string; recoveryCode: string }> {
  const secret = normalizeSecret(kind, input as never);
  const lockId = Crypto.randomUUID();
  const { lock, lockKey, recoveryCode } = await createLock(phoneCrypto, { lockId, kind, secret, target });
  writeJson(lockFile(lockId), lock);
  keys.set(lockId, lockKey);
  settingUp.add(lockId);
  rememberLockKey(lockId, lockKey).catch(() => {});
  return { lockId, recoveryCode };
}

const fromBytes = (bytes: Uint8Array): PartSource => ({ size: bytes.length, read: async (at, n) => bytes.slice(at, at + n) });

/** Runs `run` with an open file that is read in pieces. */
async function reading<T>(f: File, run: (source: PartSource) => Promise<T>): Promise<T> {
  const h = f.open(FileMode.ReadOnly);
  try {
    return await run({
      size: f.size,
      read: async (at, n) => {
        h.offset = at;
        return h.readBytesSync(n);
      },
    });
  } finally {
    h.close();
  }
}

/** Writes a file in pieces under a temporary name; it gets its real name only when it is whole. */
async function writeWhole(out: File, fill: (write: (bytes: Uint8Array) => void) => Promise<unknown>, check?: (f: File) => Promise<void>) {
  const part = new File(out.parentDirectory, `${out.name}-${Crypto.randomUUID()}.part`);
  part.create();
  try {
    const h = part.open(FileMode.ReadWrite);
    try {
      await fill((bytes) => h.writeBytesSync(bytes));
    } finally {
      h.close();
    }
    await check?.(new File(part.uri));
    if (out.exists) out.delete();
    part.moveSync(out);
  } catch (e) {
    const left = new File(out.parentDirectory, part.name);
    if (left.exists) left.delete();
    throw e;
  }
}

/**
 * Encrypts a memory into the vault, in pieces (one with videos can be bigger than the memory
 * an app may use), and checks the result decrypts to the same bytes.
 */
async function writeItem(lockId: string, meta: { memoryId: string; folder: string; fileName: string }, source: PartSource) {
  const key = keyFor(lockId);
  // Left behind if the app was closed while locking.
  for (const f of lockDir(lockId).list()) {
    if (f instanceof File && f.name.endsWith('.part') && Date.now() - (f.modificationTime ?? 0) > 3_600_000) f.delete();
  }
  await writeWhole(
    itemFile(lockId, meta.memoryId),
    (write) => encryptItemParts(phoneCrypto, key, { lockId, kind: 'memory', ...meta }, source, write),
    async (f) => {
      let at = 0;
      await reading(f, (locked) =>
        decryptItemParts(phoneCrypto, key, locked, async (bytes) => {
          if (!bytesEqual(bytes, await source.read(at, bytes.length))) throw new Error('The locked copy could not be verified.');
          at += bytes.length;
        }),
      );
      if (at !== source.size) throw new Error('The locked copy could not be verified.');
    },
  );
  // An open copy of the old version must not be shown again.
  const tmp = new File(unlockedDir(), `${meta.memoryId}.jpg`);
  if (tmp.exists) tmp.delete();
}

/** Saves an edited version of a locked memory (its lock must be open). Stays in the same lock. */
export async function replaceLockedItem(item: LockedItem, bytes: Uint8Array): Promise<void> {
  await writeItem(item.lockId, { memoryId: item.memoryId, folder: item.folder, fileName: item.fileName }, fromBytes(bytes));
}

/**
 * Moves a locked memory to another collection (its lock must be open).
 * - Into a locked collection: it joins that collection's lock (which must be open too).
 * - A memory locked on its own: keeps its own lock, filed under the new collection.
 * - Out of a locked collection into a normal one: its lock is removed and it goes back
 *   to the gallery. Returns 'unlocked' then, so the caller can say so.
 */
export async function moveLockedItem(item: LockedItem, folder: string): Promise<'locked' | 'unlocked'> {
  if (item.folder === folder) return 'locked';
  const locks = listVault();
  const own = locks.find((l) => l.lockId === item.lockId);
  const target = lockForCollection(locks, folder);
  const open = await decryptedFile(item);
  const meta = { memoryId: item.memoryId, folder, fileName: item.fileName };
  if (target && target.lockId !== item.lockId) {
    await reading(open, (source) => writeItem(target.lockId, meta, source));
    deleteLockedItem(item);
    return 'locked';
  }
  if (own?.target.type === 'memory') {
    await reading(open, (source) => writeItem(item.lockId, meta, source));
    return 'locked';
  }
  const stored = await backend.createFrom(folder, item.fileName, open.uri);
  if ((await storeFor(stored).size(stored)) !== open.size) throw new Error(`Couldn’t move ${item.fileName}.`);
  deleteLockedItem(item);
  return 'unlocked';
}

/**
 * Moves a memory from the public library into the vault, filed under `folder` (its own
 * collection unless moving into a locked one). The public file is removed only after a
 * verified locked copy exists.
 */
export async function lockMemory(memory: Memory, lockId: string, folder = memory.folder): Promise<void> {
  if (memory.lock) throw new Error('This memory is already locked.');
  const already = listVault().find((l) => l.items.some((i) => i.memoryId === memory.id));
  if (already) throw new Error('This memory is already locked.');
  const store = storeFor(memory.file);
  const size = await store.size(memory.file);
  const source = { size, read: (at: number, n: number) => store.readRange(memory.file, at, n) };
  await writeItem(lockId, { memoryId: memory.id, folder, fileName: memory.file.name }, source);
  try {
    await store.remove(memory.file);
  } catch (e) {
    // Never leave the same memory both locked and visible: undo the locked copy.
    const f = itemFile(lockId, memory.id);
    if (f.exists) f.delete();
    throw new Error(`Couldn’t lock this memory: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Its photos, sounds and videos copied out for playing before it was locked.
  clearPlaybackCache(memory);
}

/** Saves a brand-new memory straight into a lock (it never touches the public folder). */
export async function saveIntoLock(lockId: string, memory: { id: string; folder: string; fileName: string }, bytes: Uint8Array) {
  await writeItem(lockId, { memoryId: memory.id, folder: memory.folder, fileName: memory.fileName }, fromBytes(bytes));
}

// ---- Unlocking -------------------------------------------------------------------

interface Attempts {
  failed: number;
  lastAt: number;
}

function readAttempts(lockId: string): Attempts {
  try {
    const f = attemptsFile(lockId);
    if (f.exists) return JSON.parse(f.textSync()) as Attempts;
  } catch {
    /* treat as none */
  }
  return { failed: 0, lastAt: 0 };
}

/** Milliseconds to wait before the next try (5 free tries, then 30 s doubling, up to 1 h). */
export function waitRemainingMs(lockId: string): number {
  const a = readAttempts(lockId);
  return Math.max(0, a.lastAt + unlockWaitMs(a.failed) - Date.now());
}

export type UnlockResult = { ok: true } | { ok: false; reason: 'wrong' | 'rules'; message: string; waitMs: number };

function failed(lockId: string, message: string, reason: 'wrong' | 'rules'): UnlockResult {
  const a = readAttempts(lockId);
  const next = { failed: a.failed + 1, lastAt: Date.now() };
  writeJson(attemptsFile(lockId), next);
  return { ok: false, reason, message, waitMs: unlockWaitMs(next.failed) };
}

async function finishUnlock(lockId: string, attempt: () => Promise<Uint8Array>): Promise<UnlockResult> {
  const wait = waitRemainingMs(lockId);
  if (wait > 0) return { ok: false, reason: 'wrong', message: 'Too many tries. Wait a moment.', waitMs: wait };
  try {
    const key = await attempt();
    keys.set(lockId, key);
    noteActivity(); // the auto-lock timer starts from the unlock
    // Fingerprint unlock next time (only if that setting is on).
    rememberLockKey(lockId, key).catch((e) => console.warn('Couldn’t keep the key for fingerprint unlock', e));
    writeJson(attemptsFile(lockId), { failed: 0, lastAt: 0 });
    return { ok: true };
  } catch (e) {
    if (e instanceof WrongSecretError) return failed(lockId, e.message, 'wrong');
    // E.g. a lock restored from a backup made on another phone: not a wrong try.
    if (e instanceof VaultError) return { ok: false, reason: 'rules', message: e.message, waitMs: 0 };
    throw e;
  }
}

function readLock(lockId: string): LockFile {
  return parseLockFile(JSON.parse(lockFile(lockId).textSync()));
}

export async function unlockWith(lockId: string, input: SecretInput): Promise<UnlockResult> {
  const lock = readLock(lockId);
  let secret: string;
  try {
    secret = normalizeSecret(lock.kind, input as never);
  } catch (e) {
    // A pattern too short etc. can't be right; count it like a wrong one.
    return failed(lockId, e instanceof Error ? e.message : String(e), 'rules');
  }
  return finishUnlock(lockId, () => unlockLockFile(phoneCrypto, lock, secret));
}

/** Opens a lock with the fingerprint, if it was opened with its secret before. */
export async function unlockWithBiometrics(lockId: string): Promise<boolean> {
  const key = await lockKeyWithBiometrics(lockId);
  if (!key) return false;
  keys.set(lockId, key);
  noteActivity();
  writeJson(attemptsFile(lockId), { failed: 0, lastAt: 0 });
  return true;
}

export { hasLockKey as canUseBiometrics } from './biometrics';

export async function unlockWithCode(lockId: string, code: string): Promise<UnlockResult> {
  const lock = readLock(lockId);
  try {
    normalizeRecoveryCode(code);
  } catch (e) {
    return { ok: false, reason: 'rules', message: e instanceof Error ? e.message : String(e), waitMs: 0 };
  }
  return finishUnlock(lockId, () => unlockWithRecoveryCode(phoneCrypto, lock, code));
}

// ---- Recovery code and secret (lock must be open) ------------------------------------

/** How often to ask "do you still have your recovery code?". */
const RECOVERY_CHECK_MS = 90 * 24 * 60 * 60 * 1000;

/** True when it's time to check the recovery code is still at hand. */
export function recoveryCheckDue(lockId: string): boolean {
  const lock = readLock(lockId) as LockFile & { recoveryCheckedAt?: string };
  const since = Date.parse(lock.recoveryCheckedAt ?? lock.createdAt);
  return Number.isFinite(since) && Date.now() - since > RECOVERY_CHECK_MS;
}

export function markRecoveryChecked(lockId: string): void {
  writeJson(lockFile(lockId), { ...readLock(lockId), recoveryCheckedAt: new Date().toISOString() });
}

/** Replaces the recovery code; the old one stops working. Returns the new code (show it once). */
export async function makeNewRecoveryCode(lockId: string): Promise<string> {
  const { lock, recoveryCode } = await newRecoveryCode(phoneCrypto, readLock(lockId), keyFor(lockId));
  writeJson(lockFile(lockId), { ...lock, recoveryCheckedAt: new Date().toISOString() });
  return recoveryCode;
}

/** Sets a new PIN, pattern or password (e.g. after opening with the recovery code). Instant. */
export async function changeSecretFor(lockId: string, kind: LockKind, input: SecretInput): Promise<void> {
  const secret = normalizeSecret(kind, input as never);
  const next = await changeSecret(phoneCrypto, readLock(lockId), keyFor(lockId), kind, secret);
  writeJson(lockFile(lockId), next);
}

// ---- Using unlocked memories ---------------------------------------------------

const opening = new Map<string, Promise<File>>();

/** The decrypted copy of a locked memory in the private cache, made once per session. */
function decryptedFile(item: LockedItem): Promise<File> {
  const key = keyFor(item.lockId);
  const out = new File(unlockedDir(), `${item.memoryId}.jpg`);
  const busy = opening.get(out.uri);
  if (busy) return busy;
  if (out.exists) return Promise.resolve(out);
  const made = (async () => {
    await writeWhole(out, (write) => reading(new File(item.uri), (source) => decryptItemParts(phoneCrypto, key, source, write)));
    const file = new File(unlockedDir(), `${item.memoryId}.jpg`);
    // Locked again meanwhile: no open copy may stay behind.
    if (!keys.has(item.lockId)) {
      if (file.exists) file.delete();
      throw new Error('Unlock it first.');
    }
    return file;
  })().finally(() => opening.delete(out.uri));
  opening.set(out.uri, made);
  return made;
}

/** Decrypts an item into the private cache (once per session) and reads it as a memory. */
export async function openItem(item: LockedItem): Promise<Memory | null> {
  const out = await decryptedFile(item);
  const file: StoredFile = { uri: out.uri, name: item.fileName, folder: item.folder };
  const m = await readMemory(file);
  return m ? { ...m, locked: true, lock: { lockId: item.lockId, item } } : null;
}

/**
 * Deletes a locked memory. If the lock was for just this memory, the lock goes too,
 * so no empty "Locked memory" tile is left behind. A collection's lock stays (the
 * collection may be empty but still locked).
 */
export function deleteLockedItem(item: LockedItem): void {
  const f = new File(item.uri);
  if (f.exists) f.delete();
  const tmp = new File(unlockedDir(), `${item.memoryId}.jpg`);
  if (tmp.exists) tmp.delete();
  const lock = listVault().find((l) => l.lockId === item.lockId);
  if (lock && lock.target.type === 'memory' && lock.items.length === 0) {
    const d = lockDir(item.lockId);
    if (d.exists) d.delete();
    keys.delete(item.lockId);
    forgetLockKey(item.lockId).catch(() => {});
  }
}

/** Removes copies made for playing before a memory was locked (older versions left them behind). */
export function removeOldOpenCopies(): void {
  const locked = listVault().flatMap((l) => l.items.map((i) => `${i.memoryId}-`));
  if (locked.length === 0) return;
  for (const f of playbackCacheDir().list()) {
    if (f instanceof File && locked.some((start) => f.name.startsWith(start))) f.delete();
  }
}

/**
 * Removes single-memory locks that hold nothing (their memory was deleted, or left behind
 * by older versions or an interrupted lock). Locks still being set up are left alone.
 */
export function removeEmptyMemoryLocks(): number {
  let removed = 0;
  for (const l of listVault()) {
    if (l.target.type === 'memory' && l.items.length === 0 && !settingUp.has(l.lockId)) {
      const d = new Directory(vaultDir(), l.lockId);
      if (d.exists) d.delete();
      keys.delete(l.lockId);
      forgetLockKey(l.lockId).catch(() => {});
      removed++;
    }
  }
  return removed;
}

/**
 * Removes a lock: every memory goes back to its collection in the public library
 * (verified before its locked copy is deleted), then the lock itself is deleted.
 */
export async function removeLock(lockId: string): Promise<void> {
  keyFor(lockId);
  const summary = listVault().find((l) => l.lockId === lockId);
  for (const item of summary?.items ?? []) {
    const open = await decryptedFile(item);
    const stored = await backend.createFrom(item.folder, item.fileName, open.uri);
    if ((await storeFor(stored).size(stored)) !== open.size) throw new Error(`Couldn’t restore ${item.fileName}.`);
    deleteLockedItem(item);
  }
  const d = lockDir(lockId);
  if (d.exists) d.delete();
  keys.delete(lockId);
  forgetLockKey(lockId).catch(() => {});
}

/** Deletes a lock that was created but never used (set-up cancelled at the recovery code). */
export function discardLock(lockId: string): void {
  const d = lockDir(lockId);
  if (d.exists && d.list().every((e) => e instanceof File && !e.name.endsWith('.mvlt'))) d.delete();
  keys.delete(lockId);
  forgetLockKey(lockId).catch(() => {});
  settingUp.delete(lockId);
}

/** The kind of a lock (pattern, PIN or password), for the unlock screen. */
export function lockKindOf(lockId: string): LockKind {
  return readLock(lockId).kind;
}
