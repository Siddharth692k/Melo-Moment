// Finds memories and backup files anywhere in the phone's shared storage (Downloads, WhatsApp
// documents…), for Settings › Import memories. Android hides other apps' files unless the user
// allows "All files access"; it is asked for only on that page. Files found are only ever read.

import { Platform } from 'react-native';
import { MeloStore } from '../../modules/melo-store';
import { folderFromRelativePath } from './backend';
import { memoryIdsHere } from './import-memories';
import { readMemory, type Memory } from './library';
import { findOrphans } from './recover';

/** Android 11 and newer; elsewhere files are picked by hand. */
export const CAN_SEARCH_PHONE = Platform.OS === 'android' && Number(Platform.Version) >= 30 && !!MeloStore?.findMeloFiles;

export function hasPhoneAccess(): boolean {
  return CAN_SEARCH_PHONE && !!MeloStore?.hasAllFilesAccess?.();
}

/** Opens Android's switch for this app; the answer is there when the app is in front again. */
export async function openPhoneAccess(): Promise<void> {
  await MeloStore?.openAllFilesSettings?.();
}

export interface FoundMemory {
  memory: Memory;
  /** In Pictures › Melo Moment from before a reinstall: taken back instead of copied. */
  hidden: boolean;
}

export interface FoundBackup {
  uri: string;
  name: string;
  size: number;
  /** ms since 1970 */
  modified: number;
  /** Where it is, in the user's words. */
  place: string;
}

export interface Found {
  memories: FoundMemory[];
  backups: FoundBackup[];
  /** Memories found that are already in Melo Moment. */
  already: number;
}

function placeOf(path: string): string {
  if (/whatsapp/i.test(path)) return 'WhatsApp';
  if (/telegram/i.test(path)) return 'Telegram';
  if (/\/Download(\/|$)/i.test(path)) return 'Downloads';
  return path.split('/').slice(-2, -1)[0] || 'Phone storage';
}

/** Everything that can be imported, newest first. Needs hasPhoneAccess(). */
export async function searchPhone(): Promise<Found> {
  const [files, orphans, have] = await Promise.all([MeloStore!.findMeloFiles!(), findOrphans(), memoryIdsHere()]);
  const memories: FoundMemory[] = [];
  const seen = new Set<string>();
  const already = new Set<string>();
  const add = (m: Memory | null, hidden: boolean) => {
    if (!m || seen.has(m.id)) return; // the same memory can be saved in several places
    if (have.has(m.id)) already.add(m.id);
    else {
      seen.add(m.id);
      memories.push({ memory: m, hidden });
    }
  };
  // Hidden ones first: taking those back is better than importing another copy.
  for (const o of orphans) add(await readMemory({ uri: o.uri, name: o.name, folder: folderFromRelativePath(o.relativePath) ?? '' }), true);
  for (const f of files) if (f.kind === 'memory') add(await readMemory({ uri: f.uri, name: f.name, folder: '' }), false);
  const when = (m: Memory) => m.takenAt?.slice(0, 19) ?? m.createdAt;
  return {
    memories: memories.sort((a, b) => when(b.memory).localeCompare(when(a.memory))),
    backups: files
      .filter((f) => f.kind === 'backup')
      .map((f) => ({ uri: f.uri, name: f.name, size: f.size, modified: f.modified, place: placeOf(f.path) }))
      .sort((a, b) => b.modified - a.modified),
    already: already.size,
  };
}
