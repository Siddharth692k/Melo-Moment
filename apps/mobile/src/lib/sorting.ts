// How memories are ordered: on the home screen (one choice for All memories) and per
// collection, where you can also arrange them by hand. Kept in sorting.json in the app's
// private storage.
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import type { Memory } from './library';
import { privateDir } from './storage-paths';

export type SortKey = 'taken-new' | 'taken-old' | 'added-new' | 'edited-new' | 'name' | 'custom';

export const SORTS: { key: SortKey; label: string; short: string }[] = [
  { key: 'taken-new', label: 'Newest first (date taken)', short: 'Newest first' },
  { key: 'taken-old', label: 'Oldest first (date taken)', short: 'Oldest first' },
  { key: 'added-new', label: 'Recently added', short: 'Recently added' },
  { key: 'edited-new', label: 'Recently edited', short: 'Recently edited' },
  { key: 'name', label: 'By title (A to Z)', short: 'By title' },
  { key: 'custom', label: 'Your order', short: 'Your order' },
];

interface Saved {
  home?: SortKey;
  collections?: Record<string, { sort?: SortKey; order?: string[] }>;
}

const file = () => new File(privateDir(), 'sorting.json');

// Read from storage once, then kept in memory (lists are sorted on many redraws).
let cached: Saved | null = null;

function load(): Saved {
  if (cached) return cached;
  if (Platform.OS === 'web') return (cached = {});
  try {
    const f = file();
    cached = f.exists ? (JSON.parse(f.textSync()) as Saved) : {};
  } catch {
    cached = {};
  }
  return cached;
}

function save(s: Saved) {
  cached = s;
  if (Platform.OS === 'web') return;
  file().writeSync(JSON.stringify(s));
}

const valid = (k: unknown): k is SortKey => SORTS.some((s) => s.key === k);

/** Restoring a backup: its choices are added; this phone's own choices win. */
export function mergeSortingBackup(bytes: Uint8Array): void {
  let incoming: Saved;
  try {
    incoming = JSON.parse(new TextDecoder().decode(bytes)) as Saved;
  } catch {
    return;
  }
  const here = load();
  save({ home: here.home ?? incoming.home, collections: { ...incoming.collections, ...here.collections } });
}

export function homeSort(): SortKey {
  const k = load().home;
  return valid(k) && k !== 'custom' ? k : 'taken-new';
}

export function setHomeSort(k: SortKey): void {
  save({ ...load(), home: k });
}

export function collectionSort(folder: string): { sort: SortKey; order: string[] } {
  const c = load().collections?.[folder];
  return { sort: valid(c?.sort) ? c!.sort! : 'taken-new', order: c?.order ?? [] };
}

export function setCollectionSort(folder: string, sort: SortKey, order?: string[]): void {
  const s = load();
  const before = s.collections?.[folder] ?? {};
  save({ ...s, collections: { ...s.collections, [folder]: { ...before, sort, ...(order ? { order } : {}) } } });
}

/** Keeps a collection's choices when it's renamed. */
export function renameCollectionSort(from: string, to: string): void {
  const s = load();
  const c = s.collections?.[from];
  if (!c) return;
  const { [from]: _old, ...rest } = s.collections!;
  save({ ...s, collections: { ...rest, [to]: c } });
}

/** Forgets a deleted collection's choices, so a new one with the same name starts fresh. */
export function removeCollectionSort(folder: string): void {
  const s = load();
  if (!s.collections?.[folder]) return;
  const { [folder]: _old, ...rest } = s.collections;
  save({ ...s, collections: rest });
}

/** What a memory is called: its title, else the first line of its story; "" when it has neither. */
export function memoryName(m: Memory): string {
  return m.manifest.title?.trim() || (m.caption.trim().split('\n')[0] ?? '').trim();
}

const taken = (m: Memory) => m.takenAt?.slice(0, 19) ?? m.createdAt;
const edited = (m: Memory) => m.manifest.updatedAt ?? m.createdAt;

/** A sorted copy. `order` (memory ids) is used for 'custom'; new memories not in it come first. */
export function sortMemories(list: Memory[], key: SortKey, order: string[] = []): Memory[] {
  const out = [...list];
  switch (key) {
    case 'taken-old':
      return out.sort((a, b) => taken(a).localeCompare(taken(b)));
    case 'added-new':
      return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'edited-new':
      return out.sort((a, b) => edited(b).localeCompare(edited(a)));
    case 'name':
      return out.sort((a, b) => {
        const x = memoryName(a);
        const y = memoryName(b);
        // Memories without a title or story go last, newest first.
        if (!x || !y) return x ? -1 : y ? 1 : taken(b).localeCompare(taken(a));
        return x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
      });
    case 'custom': {
      const at = new Map(order.map((id, i) => [id, i]));
      return out.sort((a, b) => {
        const i = at.get(a.id);
        const j = at.get(b.id);
        if (i === undefined || j === undefined) return i === undefined && j === undefined ? taken(b).localeCompare(taken(a)) : i === undefined ? -1 : 1;
        return i - j;
      });
    }
    default:
      return out.sort((a, b) => taken(b).localeCompare(taken(a)));
  }
}
