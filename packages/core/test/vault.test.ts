import { describe, expect, it } from 'vitest';
import {
  WrongSecretError,
  bytesEqual,
  changeSecret,
  createLock,
  createWebCryptoAdapter,
  decryptItem,
  encryptItem,
  encryptItemParts,
  decryptItemParts,
  concatBytes,
  generateRecoveryCode,
  normalizeRecoveryCode,
  normalizeSecret,
  readItemHeader,
  unlock,
  unlockWaitMs,
  unlockWithRecoveryCode,
  newRecoveryCode,
  VaultError,
  encodeBackupHeader,
  decodeBackupHeader,
  backupHeaderLength,
  isSafeBackupPath,
  backupMemoryPath,
  BackupError,
  type CryptoAdapter,
} from '../src';

// Low iteration count keeps tests fast; real apps use Argon2id or 600k PBKDF2 rounds.
const fast = (extra: Partial<CryptoAdapter> = {}) =>
  createWebCryptoAdapter({ defaultKdf: () => ({ algorithm: 'pbkdf2-sha256', iterations: 1000 }), ...extra });

/** Stand-in for Keystore / Keychain / DPAPI: XOR with a per-"device" byte. */
const device = (id: number) => ({
  seal: async (d: Uint8Array) => d.map((b) => b ^ id),
  open: async (d: Uint8Array) => d.map((b) => b ^ id),
});

describe('secrets', () => {
  it('enforces the rules', () => {
    expect(normalizeSecret('pin', '1234')).toBe('pin:1234');
    expect(() => normalizeSecret('pin', '12')).toThrow(/4 to 8/);
    expect(() => normalizeSecret('pin', '12ab')).toThrow(/digits/);
    expect(normalizeSecret('pattern', [0, 4, 8, 5])).toBe('pattern:0-4-8-5');
    expect(() => normalizeSecret('pattern', [0, 1, 2])).toThrow(/at least 4/);
    expect(() => normalizeSecret('pattern', [0, 1, 1, 2])).toThrow(/once/);
    expect(() => normalizeSecret('password', 'abc')).toThrow(/6 characters/);
  });

  it('PIN 1234 and pattern 1-2-3-4 are different secrets', () => {
    expect(normalizeSecret('pin', '1234')).not.toBe(normalizeSecret('pattern', [1, 2, 3, 4]));
  });

  it('recovery codes are forgiving to type', () => {
    const code = generateRecoveryCode(fast());
    expect(code).toMatch(/^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/);
    expect(normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' '))).toBe(normalizeRecoveryCode(code));
    expect(() => normalizeRecoveryCode('short')).toThrow(/24/);
  });

  it('waits grow after 5 wrong tries', () => {
    expect(unlockWaitMs(4)).toBe(0);
    expect(unlockWaitMs(5)).toBe(30_000);
    expect(unlockWaitMs(6)).toBe(60_000);
    expect(unlockWaitMs(50)).toBe(3_600_000);
  });
});

describe('locks and vault items', () => {
  const target = { type: 'collection' as const, id: 'c1' };

  it('locks, unlocks, and rejects the wrong PIN', async () => {
    const crypto = fast({ device: device(0x5a) });
    const { lock, lockKey } = await createLock(crypto, { lockId: 'L1', kind: 'pin', secret: normalizeSecret('pin', '2468'), target });
    expect(lock.deviceBound).toBe(true);
    expect(bytesEqual(await unlock(crypto, lock, 'pin:2468'), lockKey)).toBe(true);
    await expect(unlock(crypto, lock, 'pin:1111')).rejects.toBeInstanceOf(WrongSecretError);
  });

  it('a device-bound lock does not open on another device with the PIN, but does with the recovery code', async () => {
    const phone = fast({ device: device(0x5a) });
    const other = fast({ device: device(0x33) });
    const { lock, lockKey, recoveryCode } = await createLock(phone, { lockId: 'L1', kind: 'pin', secret: 'pin:2468', target });
    await expect(unlock(other, lock, 'pin:2468')).rejects.toBeInstanceOf(WrongSecretError);
    expect(bytesEqual(await unlockWithRecoveryCode(other, lock, recoveryCode), lockKey)).toBe(true);
  });

  it('changing the secret keeps the same lock key', async () => {
    const crypto = fast();
    const { lock, lockKey } = await createLock(crypto, { lockId: 'L1', kind: 'pin', secret: 'pin:2468', target });
    const changed = await changeSecret(crypto, lock, lockKey, 'pattern', normalizeSecret('pattern', [2, 4, 6, 8]));
    expect(changed.kind).toBe('pattern');
    expect(bytesEqual(await unlock(crypto, changed, 'pattern:2-4-6-8'), lockKey)).toBe(true);
    await expect(unlock(crypto, changed, 'pin:2468')).rejects.toBeInstanceOf(WrongSecretError);
  });

  it('encrypts and decrypts a memory; tampering is detected', async () => {
    const crypto = fast();
    const { lockKey } = await createLock(crypto, { lockId: 'L1', kind: 'pin', secret: 'pin:2468', target });
    const memory = new Uint8Array(10_000).map((_, i) => i & 0xff);
    const file = await encryptItem(
      crypto,
      lockKey,
      { lockId: 'L1', memoryId: 'm1', kind: 'memory', folder: 'Goa 2024', fileName: 'MeloMoment_1.jpg' },
      memory,
    );

    expect(readItemHeader(file).header).toMatchObject({
      lockId: 'L1',
      memoryId: 'm1',
      size: 10_000,
      folder: 'Goa 2024',
      fileName: 'MeloMoment_1.jpg',
    });
    const { plaintext } = await decryptItem(crypto, lockKey, file);
    expect(bytesEqual(plaintext, memory)).toBe(true);

    const tampered = file.slice();
    tampered[tampered.length - 20] = tampered[tampered.length - 20]! ^ 1;
    await expect(decryptItem(crypto, lockKey, tampered)).rejects.toThrow(/damaged or was changed/);

    const otherKey = crypto.randomBytes(32);
    await expect(decryptItem(crypto, otherKey, file)).rejects.toThrow(/different lock/);
  });

  describe('in parts', () => {
    const crypto = fast();
    const key = crypto.randomBytes(32);
    const PART = 1000;
    const from = (b: Uint8Array) => ({ size: b.length, read: async (at: number, n: number) => b.slice(at, at + n) });
    const lock = async (memory: Uint8Array) => {
      const out: Uint8Array[] = [];
      await encryptItemParts(crypto, key, { lockId: 'L1', memoryId: 'm1', kind: 'memory' }, from(memory), (p) => void out.push(p), PART);
      return concatBytes(out);
    };
    const open = async (file: Uint8Array, k = key) => {
      const out: Uint8Array[] = [];
      await decryptItemParts(crypto, k, from(file), (p) => void out.push(p));
      return concatBytes(out);
    };
    const bytes = (n: number) => new Uint8Array(n).map((_, i) => (i * 7) & 0xff);

    it.each([0, 1, 999, 1000, 1001, 3000, 3500])('gives back a memory of %i bytes', async (n) => {
      const file = await lock(bytes(n));
      expect(readItemHeader(file).header.size).toBe(n);
      expect(bytesEqual(await open(file), bytes(n))).toBe(true);
      expect(bytesEqual((await decryptItem(crypto, key, file)).plaintext, bytes(n))).toBe(true);
    });

    it('still opens memories locked in one piece', async () => {
      const file = await encryptItem(crypto, key, { lockId: 'L1', memoryId: 'm1', kind: 'memory' }, bytes(3500));
      expect(bytesEqual(await open(file), bytes(3500))).toBe(true);
    });

    it('notices changed, swapped and missing parts, and another key', async () => {
      const file = await lock(bytes(3500));
      const start = file.length - 3500 - 4 * 16;
      const part = (i: number) => file.slice(start + i * (PART + 16), Math.min(file.length, start + (i + 1) * (PART + 16)));
      const changed = file.slice();
      changed[start + 1500]! ^= 1;
      await expect(open(changed)).rejects.toThrow(/damaged or was changed/);
      const swapped = concatBytes([file.slice(0, start), part(1), part(0), part(2), part(3)]);
      await expect(open(swapped)).rejects.toThrow(/damaged or was changed/);
      await expect(open(file.slice(0, start + 3 * (PART + 16)))).rejects.toThrow(/damaged or was changed/);
      await expect(open(file, crypto.randomBytes(32))).rejects.toThrow(/different lock/);
    });
  });
});

describe('recovery codes and backups', () => {
  const target = { type: 'memory' as const, id: 'm1' };

  it('a new recovery code opens the lock and the old one stops working', async () => {
    const crypto = fast();
    const { lock, lockKey, recoveryCode } = await createLock(crypto, { lockId: 'L1', kind: 'pin', secret: 'pin:2468', target });
    const next = await newRecoveryCode(crypto, lock, lockKey);
    expect(next.recoveryCode).not.toBe(recoveryCode);
    expect(bytesEqual(await unlockWithRecoveryCode(crypto, next.lock, next.recoveryCode), lockKey)).toBe(true);
    await expect(unlockWithRecoveryCode(crypto, next.lock, recoveryCode)).rejects.toBeInstanceOf(WrongSecretError);
    expect(bytesEqual(await unlock(crypto, next.lock, 'pin:2468'), lockKey)).toBe(true);
  });

  it('a lock from another phone says to use the recovery code', async () => {
    const phone = fast({ device: device(0x5a) });
    const other = fast({
      device: { seal: async (d: Uint8Array) => d, open: async () => Promise.reject(new Error('bad tag')) },
    });
    const { lock } = await createLock(phone, { lockId: 'L1', kind: 'pin', secret: 'pin:2468', target });
    await expect(unlock(other, lock, 'pin:2468')).rejects.toBeInstanceOf(VaultError);
  });

  it('backup headers round-trip and reject unsafe paths', () => {
    const entries = [
      { path: 'vault/abc-123/lock.json', length: 10 },
      { path: 'vault/abc-123/m1.mvlt', length: 2000 },
      { path: 'recordings/Voice 1.m4a', length: 5 },
    ];
    const header = encodeBackupHeader(entries, new Date('2026-12-13T00:00:00Z'));
    expect(backupHeaderLength(header.subarray(0, 12))).toBe(header.length);
    expect(decodeBackupHeader(header).entries).toEqual(entries);
    expect(isSafeBackupPath('vault/../../x')).toBe(false);
    expect(isSafeBackupPath('settings.json')).toBe(true);
    expect(isSafeBackupPath('sorting.json')).toBe(true);
    expect(isSafeBackupPath('collection-songs.json')).toBe(true);
    expect(isSafeBackupPath('collection-songs/1766312345678.m4a')).toBe(true);
    expect(isSafeBackupPath('collection-songs/../settings.json')).toBe(false);
    expect(isSafeBackupPath('collection-songs/a/b.m4a')).toBe(false);
    expect(isSafeBackupPath('other.json')).toBe(false);
    expect(isSafeBackupPath('favorites.json')).toBe(true);
    expect(backupMemoryPath('memories/Goa 2024/MeloMoment_20261211_141618.jpg')).toEqual({ folder: 'Goa 2024', name: 'MeloMoment_20261211_141618.jpg' });
    expect(backupMemoryPath('memories/MeloMoment_1.jpg')).toEqual({ folder: '', name: 'MeloMoment_1.jpg' });
    expect(backupMemoryPath('memories/../x.jpg')).toBeNull();
    expect(backupMemoryPath('memories/a/b/c.jpg')).toBeNull();
    expect(backupMemoryPath('memories/a:b/c.jpg')).toBeNull();
    expect(backupMemoryPath('memories/c.png')).toBeNull();
    expect(() => encodeBackupHeader([{ path: '../evil', length: 1 }])).toThrow(BackupError);
    expect(() => backupHeaderLength(new Uint8Array(12))).toThrow(BackupError);
  });
});
