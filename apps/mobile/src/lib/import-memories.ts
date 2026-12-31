// Settings › Import memories: adds Melo photos picked from anywhere on the phone (WhatsApp
// documents, Downloads, Drive…), or found there by the app (phone-files.ts), to the library. The files are copied as they are, so the sound
// stays; memories that are already here, also locked ones, are skipped.

import { BACKUP_MAGIC, bytesEqual, isJpeg, meloFileName, readMelo } from '@melo/core';
import { File, FileMode } from 'expo-file-system';
import { backend } from './backend';
import { listMemories, readMemory } from './library';
import { findOrphans } from './recover';
import { listVault } from './vault';
import { readAll } from './big-files';

export interface ImportResult {
  added: number;
  /** Already in the app (or locked in it). */
  already: number;
  /** On this phone from before a reinstall: taken back with recoverOrphans. */
  hidden: number;
  /** Photos without a sound inside. */
  silent: number;
  /** Damaged memories, and files that aren't photos. */
  unreadable: number;
  failed: number;
  /** Backup files among the picked ones; these are restored, not imported. */
  backups: string[];
}

function isBackup(file: File): boolean {
  const h = file.open(FileMode.ReadOnly);
  try {
    const head = h.readBytesSync(BACKUP_MAGIC.length);
    return head.length === BACKUP_MAGIC.length && bytesEqual(head, BACKUP_MAGIC);
  } finally {
    h.close();
  }
}

/** Ids of every memory in Melo Moment, also locked ones. */
export async function memoryIdsHere(): Promise<Set<string>> {
  const ids = new Set((await listMemories()).map((m) => m.id));
  for (const l of listVault()) for (const i of l.items) ids.add(i.memoryId);
  return ids;
}

/**
 * Imports files. Picked ones are copies in the cache and removed when done (backup files are kept
 * for restoring). `originals`: the user's own files, which must never be deleted.
 */
export async function importMemories(uris: string[], onProgress?: (text: string) => void, { originals = false } = {}): Promise<ImportResult> {
  const r: ImportResult = { added: 0, already: 0, hidden: 0, silent: 0, unreadable: 0, failed: 0, backups: [] };
  if (uris.length === 0) return r;
  const have = await memoryIdsHere();
  const hidden = new Set<string>();
  for (const o of await findOrphans().catch(() => [])) {
    const m = await readMemory({ uri: o.uri, name: o.name, folder: '' }).catch(() => null);
    if (m) hidden.add(m.id);
  }

  let n = 0;
  for (const uri of uris) {
    n++;
    onProgress?.(uris.length > 1 ? `Importing ${n} of ${uris.length}…` : 'Importing…');
    const file = new File(uri);
    let keep = originals;
    try {
      if (isBackup(file)) {
        r.backups.push(uri);
        keep = true;
        continue;
      }
      const bytes = await readAll(file);
      if (!isJpeg(bytes)) {
        r.unreadable++;
        continue;
      }
      let melo: ReturnType<typeof readMelo>;
      try {
        melo = readMelo(bytes);
      } catch {
        r.unreadable++;
        continue;
      }
      if (!melo) {
        r.silent++;
        continue;
      }
      const { id, createdAt } = melo.manifest;
      if (have.has(id)) r.already++;
      else if (hidden.has(id)) r.hidden++;
      else {
        await backend.create('', meloFileName(new Date(createdAt)), bytes);
        have.add(id);
        r.added++;
      }
    } catch (e) {
      console.warn('Could not import a file', e);
      r.failed++;
    } finally {
      try {
        if (!keep && file.exists) file.delete();
      } catch {
        /* the cache is cleaned at the next start */
      }
    }
  }
  return r;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The outcome in words, one line per kind. */
export function importedText(r: ImportResult): { title: string; message: string } {
  const lines = [
    r.added ? `${count(r.added, 'memory', 'memories')} added to Unsorted.` : '',
    r.already ? `${count(r.already, 'memory is', 'memories are')} already in Melo Moment.` : '',
    r.hidden ? `${count(r.hidden, 'memory is', 'memories are')} on this phone from before Melo Moment was reinstalled. Import memories can bring ${r.hidden === 1 ? 'it' : 'them'} back: allow it to look, or tap “Bring back memories from before reinstalling”.` : '',
    r.silent ? `${count(r.silent, 'photo has', 'photos have')} no sound inside. A memory loses its sound when it’s sent as a normal photo; ask for it to be sent as a document.` : '',
    r.unreadable ? `${count(r.unreadable, 'file isn’t', 'files aren’t')} a memory this version of Melo Moment can open.` : '',
    r.failed ? `${count(r.failed, 'file', 'files')} couldn’t be imported. Check the free space on your phone and try again.` : '',
  ].filter(Boolean);
  return { title: r.added ? (r.added === 1 ? 'Memory imported' : 'Memories imported') : 'Nothing new was added', message: lines.join('\n\n') };
}
