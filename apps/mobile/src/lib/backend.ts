// Where the public library's files physically live, behind one interface:
// - Android 10+: Pictures/Melo Moment/<collection>/ via MediaStore (the gallery shows it).
// - iOS (and older Android): Documents/Melo Moment/<collection>/ (the Files app shows it on iOS).
// A collection is a folder; "" means the top level (Unsorted).

import { LIBRARY_FOLDER, normalizeRelPath } from '@melo/core';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { inPieces, PIECE, readAll, readPart, writeAll } from './big-files';
import { Platform } from 'react-native';
import { MeloStore } from '../../modules/melo-store';

export interface StoredFile {
  /** file:// or content:// — any image component can show it. */
  uri: string;
  name: string;
  /** Collection folder, "" for Unsorted. */
  folder: string;
}

export interface Backend {
  kind: 'mediastore' | 'files';
  /** How to describe the location to the user. */
  location: string;
  list(): Promise<StoredFile[]>;
  size(f: StoredFile): Promise<number>;
  readRange(f: StoredFile, offset: number, length: number): Promise<Uint8Array>;
  create(folder: string, name: string, bytes: Uint8Array): Promise<StoredFile>;
  /** Like create, from a file:// (nothing is loaded into memory). */
  createFrom(folder: string, name: string, uri: string): Promise<StoredFile>;
  overwrite(f: StoredFile, bytes: Uint8Array): Promise<void>;
  /** Like overwrite, from a file://. */
  overwriteFrom(f: StoredFile, uri: string): Promise<void>;
  move(f: StoredFile, folder: string): Promise<StoredFile>;
  remove(f: StoredFile): Promise<void>;
  /** Folders that exist on disk, including empty ones where the platform keeps them. */
  folders(): Promise<string[]>;
  createFolder(folder: string): Promise<void>;
  renameFolder(from: string, to: string): Promise<void>;
  /** Removes an empty folder (files must have been moved or deleted first). */
  removeFolder(folder: string): Promise<void>;
}

const isJpegName = (n: string) => /\.jpe?g$/i.test(n);

/** "MeloMoment_x.jpg" → "MeloMoment_x_2.jpg" until it doesn't clash. */
export function uniqueFileName(name: string, taken: Iterable<string>): string {
  const set = new Set([...taken].map((t) => t.toLowerCase()));
  if (!set.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const candidate = `${stem}_${i}${ext}`;
    if (!set.has(candidate.toLowerCase())) return candidate;
  }
}

// ---- Files (iOS, older Android, and the pre-MediaStore location) -----------

export function documentsLibraryDir(): Directory {
  const dir = new Directory(Paths.document, LIBRARY_FOLDER);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function folderDir(folder: string): Directory {
  const root = documentsLibraryDir();
  if (!folder) return root;
  const dir = new Directory(root, folder);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export const filesBackend: Backend = {
  kind: 'files',
  location: Platform.OS === 'ios' ? 'Files › On My iPhone › Melo Moment' : 'Melo Moment’s own storage',

  async list() {
    const out: StoredFile[] = [];
    const scan = (dir: Directory, folder: string) => {
      for (const e of dir.list()) {
        if (e instanceof Directory) {
          if (!folder && !e.name.startsWith('.')) scan(e, e.name);
        } else if (isJpegName(e.name)) {
          out.push({ uri: e.uri, name: e.name, folder });
        }
      }
    };
    scan(documentsLibraryDir(), '');
    return out;
  },

  async size(f) {
    return new File(f.uri).size;
  },

  async readRange(f, offset, length) {
    return readPart(new File(f.uri), offset, length);
  },

  async create(folder, name, bytes) {
    const dir = folderDir(folder);
    const finalName = uniqueFileName(name, dir.list().map((e) => e.name));
    const file = new File(dir, finalName);
    writeAll(file, bytes);
    return { uri: file.uri, name: finalName, folder };
  },

  async createFrom(folder, name, uri) {
    const dir = folderDir(folder);
    const finalName = uniqueFileName(name, dir.list().map((e) => e.name));
    const file = new File(dir, finalName);
    new File(uri).copySync(file);
    return { uri: file.uri, name: finalName, folder };
  },

  async overwrite(f, bytes) {
    writeAll(new File(f.uri), bytes);
  },

  async overwriteFrom(f, uri) {
    writeAll(new File(f.uri), await readAll(new File(uri)));
  },

  async move(f, folder) {
    const dir = folderDir(folder);
    const name = uniqueFileName(f.name, dir.list().map((e) => e.name));
    const target = new File(dir, name);
    new File(f.uri).moveSync(target);
    return { uri: target.uri, name, folder };
  },

  async remove(f) {
    const file = new File(f.uri);
    if (file.exists) file.delete();
  },

  async folders() {
    return documentsLibraryDir()
      .list()
      .filter((e): e is Directory => e instanceof Directory && !e.name.startsWith('.'))
      .map((d) => d.name);
  },

  async createFolder(folder) {
    folderDir(folder);
  },

  async renameFolder(from, to) {
    new Directory(documentsLibraryDir(), from).rename(to);
  },

  async removeFolder(folder) {
    const dir = new Directory(documentsLibraryDir(), folder);
    if (dir.exists && dir.list().length === 0) dir.delete();
  },
};

// ---- MediaStore (Android 10+) ----------------------------------------------

export const MEDIA_ROOT = `Pictures/${LIBRARY_FOLDER}/`;
const ROOT = MEDIA_ROOT;
const relativePathOf = (folder: string) => (folder ? `${ROOT}${folder}/` : ROOT);

/** "Pictures/Melo Moment/Goa 2024/" → "Goa 2024"; null if deeper than one level. */
export function folderFromRelativePath(rel: string): string | null {
  const p = normalizeRelPath(rel);
  const root = normalizeRelPath(ROOT);
  if (p.toLowerCase() === root.toLowerCase()) return '';
  if (!p.toLowerCase().startsWith(root.toLowerCase() + '/')) return null;
  const rest = p.slice(root.length + 1);
  return rest.includes('/') ? null : rest;
}

export function mediaStore() {
  if (!MeloStore) throw new Error('MediaStore is not available in this build.');
  return MeloStore;
}

/** Hands big data to Android as a private file, which it copies without loading it. */
async function viaFile<T>(bytes: Uint8Array, give: (uri: string) => Promise<T>): Promise<T> {
  const tmp = new File(Paths.cache, `big-${Crypto.randomUUID()}.tmp`);
  try {
    writeAll(tmp, bytes);
    return await give(tmp.uri);
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

export const mediaStoreBackend: Backend = {
  kind: 'mediastore',
  location: 'Pictures › Melo Moment (also in your gallery)',

  async list() {
    const entries = await mediaStore().list(ROOT);
    const out: StoredFile[] = [];
    for (const e of entries) {
      // Files from an earlier install can be listed (with photo permission) but not changed;
      // they're brought back by "Find memories from before reinstalling" (recover.ts).
      if (e.owned === false) continue;
      const folder = folderFromRelativePath(e.relativePath);
      if (folder !== null && isJpegName(e.name)) out.push({ uri: e.uri, name: e.name, folder });
    }
    return out;
  },

  size: (f) => mediaStore().size(f.uri),
  readRange: (f, offset, length) => inPieces(length, (at, n) => mediaStore().readRange(f.uri, offset + at, n)),

  async create(folder, name, bytes) {
    if (bytes.length > PIECE) return viaFile(bytes, (uri) => this.createFrom(folder, name, uri));
    const r = await mediaStore().create(relativePathOf(folder), name, bytes);
    return { uri: r.uri, name: r.name, folder };
  },

  async createFrom(folder, name, uri) {
    const r = await mediaStore().createFromFile(relativePathOf(folder), name, uri);
    return { uri: r.uri, name: r.name, folder };
  },

  overwrite: (f, bytes) =>
    bytes.length > PIECE
      ? viaFile(bytes, (uri) => mediaStore().overwriteFromFile(f.uri, uri))
      : mediaStore().overwrite(f.uri, bytes),
  overwriteFrom: (f, uri) => mediaStore().overwriteFromFile(f.uri, uri),

  async move(f, folder) {
    // Android can refuse the move when that folder has a file with the same name: rename first.
    const files = await this.list();
    const taken = files.filter((x) => x.uri !== f.uri && x.folder === folder).map((x) => x.name);
    let name = f.name;
    const store = mediaStore();
    if (store.rename && uniqueFileName(name, taken) !== name) {
      name = uniqueFileName(name, [...taken, ...files.filter((x) => x.folder === f.folder).map((x) => x.name)]);
      await store.rename(f.uri, name);
    }
    await store.move(f.uri, relativePathOf(folder));
    return { ...f, name, folder };
  },

  async remove(f) {
    // MediaStore reports "nothing deleted" instead of throwing; treat that as a failure,
    // otherwise a "locked" memory could stay visible in the gallery.
    if (!(await mediaStore().remove(f.uri))) throw new Error(`Android didn’t remove ${f.name} from the gallery.`);
  },

  // MediaStore has no empty folders: a folder exists while it holds a file.
  // Empty collections are remembered in collections.json instead.
  async folders() {
    const files = await this.list();
    return [...new Set(files.map((f) => f.folder).filter(Boolean))];
  },

  async createFolder() {},

  async renameFolder(from, to) {
    const files = (await this.list()).filter((f) => f.folder === from);
    for (const f of files) await mediaStore().move(f.uri, relativePathOf(to));
    await this.removeFolder(from);
  },

  // MediaStore leaves empty folders behind after a move; tidy up where Android allows it.
  async removeFolder(folder) {
    if (!folder) return;
    await mediaStore()
      .removeEmptyFolder(relativePathOf(folder))
      .catch(() => false);
  },
};

/** The backend for this device. */
export const backend: Backend =
  Platform.OS === 'android' && MeloStore?.isSupported ? mediaStoreBackend : filesBackend;
