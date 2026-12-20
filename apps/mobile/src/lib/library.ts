// The memory library on this device: Melo photos (JPEG + hidden audio) in the
// "Melo Moment" folder, one sub-folder per collection. Every file carries its own
// manifest, so the folders are the source of truth and the list is rebuilt by scanning.

import {
  FOOTER_SIZE,
  crc32,
  isJpeg,
  meloFileName,
  parseManifest,
  readDateTaken,
  updateMelo,
  readFooter,
  readMelo,
  utf8Decode,
  uuidV4,
  writeMelo,
  type Manifest,
  type MemorySummary,
  type TrackCredit,
} from '@melo/core';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import Constants from 'expo-constants';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { audioExtension } from './audio';
import { backend, filesBackend, mediaStoreBackend, type Backend, type StoredFile } from './backend';
import { playbackCacheDir } from './storage-paths';

export const IS_SUPPORTED = Platform.OS !== 'web';
/** Recorded in each memory, from app.json. */
const APP_VERSION = Constants.expoConfig?.version ?? 'unknown';

export interface Memory extends MemorySummary {
  id: string;
  /** Where the Melo photo is stored. file:// or content://; any image component can show it. */
  file: StoredFile;
  uri: string;
  /** Collection folder ("" = Unsorted). */
  folder: string;
  caption: string;
  durationMs: number;
  manifest: Manifest;
  /** Byte position where the Melo trailer starts (track offsets are relative to it). */
  trailerStart: number;
  /** Opened from another app (Drive, Files…) and not in the library; its file is a copy in the cache. */
  opened?: boolean;
  /** Set for an unlocked memory from the vault (its file is a decrypted copy in the private cache). */
  lock?: { lockId: string; item: import('./vault').LockedItem };
}

const random = (n: number) => Crypto.getRandomBytes(n);

// ---- Reading ---------------------------------------------------------------

/**
 * Reads only the end of a file (footer + manifest), not the photo or the audio,
 * so listing a large library stays fast. Returns null for a plain JPEG.
 */
/**
 * The storage that can read this file: MediaStore for content:// (the Android library),
 * the file system for file:// (iOS library, and decrypted copies of locked memories).
 */
export function storeFor(file: StoredFile): Backend {
  return file.uri.startsWith('content://') ? mediaStoreBackend : filesBackend;
}

export async function readMemory(file: StoredFile): Promise<Memory | null> {
  const store = storeFor(file);
  try {
    const size = await store.size(file);
    if (size < FOOTER_SIZE + 4) return null;
    const footer = readFooter(await store.readRange(file, size - FOOTER_SIZE, FOOTER_SIZE));
    if (!footer) return null;
    const manifestBytes = await store.readRange(file, size - FOOTER_SIZE - footer.manifestLength, footer.manifestLength);
    if (crc32(manifestBytes) !== footer.crc32) return null;
    const manifest = parseManifest(JSON.parse(utf8Decode(manifestBytes)));
    return {
      id: manifest.id,
      file,
      uri: file.uri,
      folder: file.folder,
      caption: manifest.caption,
      takenAt: manifest.takenAt,
      createdAt: manifest.createdAt,
      durationMs: manifest.durationMs,
      manifest,
      trailerStart: size - footer.trailerLength,
    };
  } catch (e) {
    console.warn(`Skipping ${file.uri}:`, e);
    return null;
  }
}

/** All memories in the library, newest first (by the photo's own date). */
/** Copies a library photo into the cache so the editor can read it (content:// can't be read as a file). */
export async function copyToCache(f: StoredFile): Promise<string> {
  const store = storeFor(f);
  const bytes = await store.readRange(f, 0, await store.size(f));
  const out = new File(Paths.cache, `plain-${Date.now()}.jpg`);
  out.create();
  out.writeSync(bytes);
  return out.uri;
}

export async function listMemories(): Promise<Memory[]> {
  return (await listLibrary()).memories;
}

/**
 * Everything in the library folder: Melo memories, and plain photos (no sound). Plain
 * photos there are usually memories that lost their sound, e.g. edited in a gallery app,
 * which saves a new plain JPEG.
 */
export async function listLibrary(): Promise<{ memories: Memory[]; plain: StoredFile[] }> {
  if (!IS_SUPPORTED) return { memories: [], plain: [] };
  const files = await backend.list();
  const read = await Promise.all(files.map(readMemory));
  const seen = new Set<string>();
  const out: Memory[] = [];
  const plain: StoredFile[] = [];
  read.forEach((m, i) => {
    if (!m) {
      if (/\.jpe?g$/i.test(files[i]!.name)) plain.push(files[i]!);
      return;
    }
    if (seen.has(m.id)) return; // a copied file keeps its id: show it once
    seen.add(m.id);
    out.push(m);
  });
  const when = (m: Memory) => m.takenAt?.slice(0, 19) ?? m.createdAt;
  return { memories: out.sort((a, b) => when(b).localeCompare(when(a))), plain };
}

// ---- Creating --------------------------------------------------------------

/** One track as the editor describes it: an audio file plus where and how it plays. */
export interface NewTrack {
  uri: string;
  mime: string;
  title?: string;
  artist?: string;
  /** Free music's licence and source, kept with the track so the artist is credited. */
  credit?: TrackCredit;
  role: 'music' | 'voice';
  source: 'file' | 'recording';
  sourceDurationMs: number;
  trimStartMs: number;
  trimEndMs: number;
  startAtMs: number;
  gain: number;
  fadeInMs: number;
  fadeOutMs: number;
}

export interface NewMemoryInput {
  /** takenAt: the original's date when the photo was edited (undefined = read it from the photo). */
  photo: { uri: string; mimeType?: string | null; takenAt?: string | null };
  /** A song, a voice note, or both. */
  tracks: NewTrack[];
  caption: string;
  /** Place name; empty or missing for none. Only the name is stored, never coordinates. */
  location?: string;
  /** The memory's name; empty or missing for none. */
  title?: string;
  /** Collection folder, "" for Unsorted. */
  folder: string;
  /** More photos after the first, shown as slides. */
  morePhotos?: { uri: string }[];
}

/** Most photos one memory can hold (the cover included). */
export const MAX_PHOTOS = 20;

/** Reads the extra photos as JPEGs and gives them the ids the file format uses (p2, p3…). */
async function readMorePhotos(input: { uri: string }[] = []) {
  if (input.length + 1 > MAX_PHOTOS) throw new Error(`A memory can hold up to ${MAX_PHOTOS} photos.`);
  const bytes: Record<string, Uint8Array> = {};
  const list = await Promise.all(
    input.map(async ({ uri }, i) => {
      const id = `p${i + 2}`;
      bytes[id] = await photoAsJpeg(uri);
      return { id, mime: 'image/jpeg' as const };
    }),
  );
  return { bytes, list };
}

/** Returns JPEG bytes for the picked photo. Other formats (PNG, HEIC, WebP) are converted. */
async function photoAsJpeg(uri: string): Promise<Uint8Array> {
  const original = await new File(uri).bytes();
  if (isJpeg(original)) return original;
  const rendered = await ImageManipulator.manipulate(uri).renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  return new File(saved.uri).bytes();
}

/** Builds a new Melo photo (JPEG + audio + manifest) without saving it anywhere. */
export async function buildNewMemory(input: NewMemoryInput): Promise<{ bytes: Uint8Array; id: string; fileName: string }> {
  if (!IS_SUPPORTED) throw new Error('Saving memories works in the Android and iOS apps.');
  if (input.tracks.length === 0) throw new Error('Add a song or a voice note first.');
  const image = await photoAsJpeg(input.photo.uri);
  const { audio, tracks } = await readTracks(input.tracks);
  const more = await readMorePhotos(input.morePhotos);
  const now = new Date();

  const id = uuidV4(random);
  const { bytes } = writeMelo({
    image,
    audio,
    photos: more.bytes,
    manifest: {
      id,
      createdAt: now.toISOString(),
      takenAt: input.photo.takenAt !== undefined ? input.photo.takenAt : readDateTaken(image),
      caption: input.caption.trim(),
      ...(input.location?.trim() ? { location: { name: input.location.trim() } } : {}),
      ...(input.title?.trim() ? { title: input.title.trim() } : {}),
      // The folder is the source of truth; this is a hint for rebuilding and for other apps.
      collection: input.folder ? { id: input.folder, name: input.folder } : null,
      app: { name: 'Melo Moment', version: APP_VERSION, platform: Platform.OS },
      tracks,
      photos: more.list,
    },
  });

  return { bytes, id, fileName: meloFileName(now) };
}

export async function saveMemory(input: NewMemoryInput): Promise<Memory> {
  const { bytes, fileName } = await buildNewMemory(input);
  const stored = await backend.create(input.folder, fileName, bytes);
  const saved = await readMemory(stored);
  if (!saved) throw new Error('The memory was saved but could not be read back.');
  return saved;
}

// ---- Editing ---------------------------------------------------------------

/** Reads each track's audio and gives it the id the file format uses (t1, t2…). */
async function readTracks(input: NewTrack[]) {
  const audio: Record<string, Uint8Array> = {};
  const tracks = await Promise.all(
    input.map(async ({ uri, ...t }, i) => {
      const id = `t${i + 1}`;
      audio[id] = await new File(uri).bytes();
      return { id, ...t };
    }),
  );
  return { audio, tracks };
}

export interface EditMemoryInput extends NewMemoryInput {
  /** False keeps the original photo bytes exactly as they are. */
  photoChanged: boolean;
}

/** Builds the edited file (same id and creation date) without saving it anywhere. */
export async function buildUpdatedMemory(memory: Memory, input: EditMemoryInput): Promise<Uint8Array> {
  if (input.tracks.length === 0) throw new Error('Add a song or a voice note first.');
  // Read everything before rewriting: the tracks may come from this memory's own cache.
  const image = input.photoChanged
    ? await photoAsJpeg(input.photo.uri)
    : await storeFor(memory.file).readRange(memory.file, 0, memory.trailerStart);
  const { audio, tracks } = await readTracks(input.tracks);
  const more = await readMorePhotos(input.morePhotos);
  const { format: _f, version: _v, durationMs: _d, tracks: _t, photos: _p, ...kept } = memory.manifest;

  const { bytes } = writeMelo({
    image,
    audio,
    photos: more.bytes,
    manifest: {
      ...kept,
      caption: input.caption.trim(),
      location: input.location?.trim() ? { name: input.location.trim() } : undefined,
      title: input.title?.trim() || undefined,
      updatedAt: new Date().toISOString(),
      takenAt: !input.photoChanged ? kept.takenAt : input.photo.takenAt !== undefined ? input.photo.takenAt : readDateTaken(image),
      collection: input.folder ? { id: input.folder, name: input.folder } : null,
      app: { name: 'Melo Moment', version: APP_VERSION, platform: Platform.OS },
      tracks,
      photos: more.list,
    },
  });

  return bytes;
}

/**
 * Saves changes to an existing memory in place: same file, same id, same creation date,
 * so favourites and "On this day" keep working. Unknown manifest fields are kept.
 */
export async function updateMemory(memory: Memory, input: EditMemoryInput): Promise<Memory> {
  const bytes = await buildUpdatedMemory(memory, input);
  clearPlaybackCache(memory);
  await backend.overwrite(memory.file, bytes);
  const file = input.folder !== memory.folder ? await backend.move(memory.file, input.folder) : memory.file;
  const saved = await readMemory(file);
  if (!saved) throw new Error('The changes were saved but could not be read back.');
  return saved;
}

/** Copies a memory opened from another app into the library (Unsorted). */
export async function saveOpenedMemory(m: Memory): Promise<void> {
  const bytes = await new File(m.uri).bytes();
  await backend.create('', meloFileName(new Date(m.createdAt)), bytes);
}

// ---- Organising ------------------------------------------------------------

/** Moves a memory to another collection ("" = Unsorted). The photo and audio don't change. */
/** Names (or with "", un-names) a memory in place, keeping everything else in the file. */
export async function renameMemory(memory: Memory, title: string): Promise<void> {
  const store = storeFor(memory.file);
  const bytes = await store.readRange(memory.file, 0, await store.size(memory.file));
  const next = title.trim();
  const { bytes: out } = updateMelo(bytes, (d) => ({ ...d, title: next || undefined, updatedAt: new Date().toISOString() }));
  clearPlaybackCache(memory);
  await backend.overwrite(memory.file, out);
}

export async function moveMemory(memory: Memory, folder: string): Promise<void> {
  if (memory.folder === folder) return;
  await backend.move(memory.file, folder);
}

// ---- Playing and deleting --------------------------------------------------

/**
 * Where a memory's audio and extra photos are copied for playing. Those of a locked memory
 * go with its other decrypted copies, which are deleted when it locks again.
 */
function mediaDirFor(memory: Memory): Directory {
  if (!memory.lock) return playbackCacheDir();
  const d = new Directory(Paths.cache, 'unlocked', 'media');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/**
 * A short tag for this version of the memory's file. Each edit gets new cache file names,
 * so a player never opens a path whose contents changed under it (Android's audio player
 * can keep the old file loaded for a path, which left the player silent after an edit).
 */
function versionTag(memory: Memory): string {
  const when = (memory.manifest.updatedAt ?? memory.manifest.createdAt).replace(/\D/g, '').slice(-14);
  return `${when}${memory.trailerStart.toString(36)}`;
}

const cacheFileFor = (memory: Memory, trackId: string, mime: string) =>
  new File(mediaDirFor(memory), `${memory.id}-${versionTag(memory)}-${trackId}.${audioExtension(mime)}`);

/**
 * Copies one track's audio out of the Melo photo into the cache so the audio player
 * can open it. Reads only that byte range.
 */
export async function extractTrack(memory: Memory, trackId: string): Promise<string> {
  const track = memory.manifest.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error('This memory has no such track.');
  const out = cacheFileFor(memory, track.id, track.mime);
  if (out.exists && out.size === track.length) return out.uri;
  const data = await storeFor(memory.file).readRange(memory.file, memory.trailerStart + track.offset, track.length);
  if (out.exists) out.delete();
  out.create();
  out.writeSync(data);
  return out.uri;
}

const photoCacheFor = (memory: Memory, photoId: string) =>
  new File(mediaDirFor(memory), `${memory.id}-${versionTag(memory)}-${photoId}.jpg`);

/** All photos of a memory in slide order: the cover first, then the extra photos. */
export function photoIds(memory: Memory): string[] {
  return ['cover', ...memory.manifest.photos.map((p) => p.id)];
}

/**
 * Returns a displayable address for one photo of a memory. The cover is the file itself;
 * an extra photo is copied out of the file into the cache (only that byte range is read).
 */
export async function extractPhoto(memory: Memory, photoId: string): Promise<string> {
  if (photoId === 'cover') return memory.uri;
  const p = memory.manifest.photos.find((x) => x.id === photoId);
  if (!p) throw new Error('This memory has no such photo.');
  const out = photoCacheFor(memory, p.id);
  if (out.exists && out.size === p.length) return out.uri;
  const data = await storeFor(memory.file).readRange(memory.file, memory.trailerStart + p.offset, p.length);
  if (out.exists) out.delete();
  out.create();
  out.writeSync(data);
  return out.uri;
}

/** Removes every copy made for playing this memory (all versions). */
export function clearPlaybackCache(memory: Memory): void {
  const dir = mediaDirFor(memory);
  for (const f of dir.list()) {
    if (f instanceof File && f.name.startsWith(`${memory.id}-`)) {
      try {
        f.delete();
      } catch (e) {
        console.warn(`Couldn’t remove ${f.name}`, e);
      }
    }
  }
}

export async function deleteMemory(memory: Memory): Promise<void> {
  await backend.remove(memory.file);
  clearPlaybackCache(memory);
}

// ---- One-time move to the public folder (Android) --------------------------

/**
 * Version 0.1 kept Android memories in the app's own storage. Move them into
 * Pictures/Melo Moment through MediaStore. Each file is checked after copying and
 * only then removed from the old place.
 */
export async function migrateToPublicLibrary(): Promise<number> {
  if (backend.kind !== 'mediastore') return 0;
  const old = await filesBackend.list();
  let moved = 0;
  for (const f of old) {
    const bytes = await new File(f.uri).bytes();
    if (!readMelo(bytes)) continue; // not a Melo photo: leave it alone
    const created = await backend.create(f.folder, f.name, bytes);
    if ((await backend.size(created)) !== bytes.length) throw new Error(`Copy of ${f.name} is incomplete.`);
    await filesBackend.remove(f);
    moved++;
  }
  for (const folder of await filesBackend.folders()) await filesBackend.removeFolder(folder);
  return moved;
}
