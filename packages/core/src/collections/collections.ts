// Collections are real folders inside "Melo Moment/". This module names them safely
// and works out what changed when the user reorganised files outside the app.

/** Folder that holds the whole public library on every platform. */
export const LIBRARY_FOLDER = 'Melo Moment';

const INVALID_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export const MAX_FOLDER_NAME = 64;

/**
 * Turns a collection name into a folder name that is valid on Android, iOS and Windows.
 * "Goa: 2024 / Beach" → "Goa 2024 Beach"
 */
export function sanitizeFolderName(name: string): string {
  let n = name.replace(INVALID_CHARS, ' ').replace(/\s+/g, ' ').trim();
  n = n.replace(/[. ]+$/, ''); // Windows drops trailing dots and spaces
  n = n.replace(/^\.+/, ''); // leading dots make hidden folders
  if (n.length > MAX_FOLDER_NAME) n = n.slice(0, MAX_FOLDER_NAME).replace(/[. ]+$/, '');
  if (!n) n = 'Untitled';
  if (WINDOWS_RESERVED.test(n)) n = `${n} collection`;
  return n;
}

/** Adds " (2)", " (3)"… until the name doesn't clash (case-insensitive, like Windows and macOS). */
export function uniqueFolderName(desired: string, existing: readonly string[]): string {
  const base = sanitizeFolderName(desired);
  const taken = new Set(existing.map((e) => e.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`;
    const candidate = base.slice(0, MAX_FOLDER_NAME - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** File name for a new memory, from local time: MeloMoment_20261211_103000.jpg */
export function meloFileName(date: Date, existing: readonly string[] = []): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stem = `MeloMoment_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  const taken = new Set(existing.map((e) => e.toLowerCase()));
  let name = `${stem}.jpg`;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${stem}_${i}.jpg`;
  return name;
}

/** Path relative to the library folder, always with "/" separators. */
export type RelPath = string;

export function normalizeRelPath(p: string): RelPath {
  return p.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/** Folder of a file ("" for files at the top level = Unsorted). Only one level of folders is used. */
export function folderOf(relPath: RelPath): string {
  const p = normalizeRelPath(relPath);
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

export function fileNameOf(relPath: RelPath): string {
  const p = normalizeRelPath(relPath);
  return p.slice(p.lastIndexOf('/') + 1);
}

export function joinRelPath(folder: string, file: string): RelPath {
  return folder ? `${folder}/${file}` : file;
}

// ---- Reconcile -------------------------------------------------------------

/** What the app's index believes. Pass unlocked memories only: locked ones live in the vault, not the library. */
export interface KnownMemory {
  id: string;
  relPath: RelPath;
}

/** What a scan of the library folder found. meloId is null for plain JPEGs. */
export interface ScannedFile {
  relPath: RelPath;
  meloId: string | null;
}

export interface ReconcileResult {
  /** Known memory found at a different path (moved and/or renamed outside the app). */
  moved: Array<{ id: string; from: RelPath; to: RelPath }>;
  /** Melo photos the index didn't know (copied in, or index was rebuilt). */
  added: Array<{ id: string; relPath: RelPath }>;
  /** A second file carrying an id that is already used (the user copied a memory). */
  duplicates: Array<{ id: string; relPath: RelPath }>;
  /** Plain JPEGs inside the library: shown with an "Add audio" button. */
  plain: RelPath[];
  /** Known memories whose file is gone. */
  missing: string[];
  /** Every folder that contains at least one file; each becomes a collection. */
  folders: string[];
}

/**
 * Compares the index with a fresh scan. Files are matched by the id stored inside
 * each Melo photo, so renaming or moving a file in the file manager keeps the memory.
 */
export function reconcile(known: readonly KnownMemory[], scanned: readonly ScannedFile[]): ReconcileResult {
  const knownById = new Map(known.map((k) => [k.id, { ...k, relPath: normalizeRelPath(k.relPath) }]));
  const result: ReconcileResult = { moved: [], added: [], duplicates: [], plain: [], missing: [], folders: [] };
  const seen = new Set<string>();
  const folders = new Set<string>();

  // Prefer the file at the known path when an id appears twice.
  const files = scanned
    .map((s) => ({ ...s, relPath: normalizeRelPath(s.relPath) }))
    .sort((a, b) => {
      const aKnown = a.meloId !== null && knownById.get(a.meloId)?.relPath === a.relPath ? 0 : 1;
      const bKnown = b.meloId !== null && knownById.get(b.meloId)?.relPath === b.relPath ? 0 : 1;
      return aKnown - bKnown || a.relPath.localeCompare(b.relPath);
    });

  for (const f of files) {
    const folder = folderOf(f.relPath);
    if (folder) folders.add(folder);
    if (f.meloId === null) {
      result.plain.push(f.relPath);
      continue;
    }
    if (seen.has(f.meloId)) {
      result.duplicates.push({ id: f.meloId, relPath: f.relPath });
      continue;
    }
    seen.add(f.meloId);
    const k = knownById.get(f.meloId);
    if (!k) result.added.push({ id: f.meloId, relPath: f.relPath });
    else if (k.relPath !== f.relPath) result.moved.push({ id: f.meloId, from: k.relPath, to: f.relPath });
  }
  for (const k of knownById.values()) if (!seen.has(k.id)) result.missing.push(k.id);
  result.folders = [...folders].sort((a, b) => a.localeCompare(b));
  return result;
}
