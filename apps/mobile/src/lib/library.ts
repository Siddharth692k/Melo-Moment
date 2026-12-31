// The memory library on this device: Melo photos (JPEG + hidden audio) in the
// "Melo Moment" folder, one sub-folder per collection. Every file carries its own
// manifest, so the folders are the source of truth and the list is rebuilt by scanning.

import {
  CLIP_CHECK_BYTES,
  FOOTER_SIZE,
  MARK_STYLE,
  coverChoiceOf,
  coverLayout,
  crc32,
  hasSeparateCover,
  isClip,
  isJpeg,
  meloFileName,
  parseManifest,
  possibleClips,
  readDateTaken,
  updateMelo,
  readFooter,
  readMelo,
  setCover,
  slidesOf,
  utf8Decode,
  uuidV4,
  writeMelo,
  type ClipInput,
  type CoverChoice,
  type Manifest,
  type MemorySummary,
  type TrackCredit,
  bytesEqual,
} from '@melo/core';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import Constants from 'expo-constants';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { audioExtension } from './audio';
import { noteDeleted } from './deleted';
import { PIECE, readAll, writeAll } from './big-files';
import { backend, filesBackend, mediaStoreBackend, type Backend, type StoredFile } from './backend';
import { markForGallery } from './gallery-mark';
import { overwriteSafely } from './safe-write';
import { loadSettings } from './settings';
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
  /** Other files in the library with the same memory (copied in a file manager). */
  copies?: StoredFile[];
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
    // Videos that can't be in the file any more (an older version re-saved it) aren't offered.
    manifest.clips = possibleClips(manifest, footer.trailerLength - footer.manifestLength - FOOTER_SIZE);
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
  writeAll(out, bytes);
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
  const seen = new Map<string, number>();
  const out: Memory[] = [];
  const plain: StoredFile[] = [];
  read.forEach((m, i) => {
    if (!m) {
      if (/\.jpe?g$/i.test(files[i]!.name)) plain.push(files[i]!);
      return;
    }
    const at = seen.get(m.id);
    if (at === undefined) {
      seen.set(m.id, out.length);
      out.push(m);
      return;
    }
    // A copied file keeps its id: show it once, the last edited one.
    const shown = out[at]!;
    const [keep, copy] = (m.manifest.updatedAt ?? '') > (shown.manifest.updatedAt ?? '') ? [m, shown] : [shown, m];
    out[at] = { ...keep, copies: [...(shown.copies ?? []), copy.file] };
  });
  const when = (m: Memory) => m.takenAt?.slice(0, 19) ?? m.createdAt;
  return { memories: out.sort((a, b) => when(b).localeCompare(when(a))), plain };
}

// ---- Creating --------------------------------------------------------------

/** A slide's short video, as a file. */
export interface VideoFile {
  uri: string;
  durationMs: number;
}

/** Most short videos one memory can hold, and the longest each can be. */
export const MAX_VIDEOS = 4;
export const MAX_VIDEO_MS = 15_000;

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
  /** The sound of a slide's video (which slide, from 0). */
  ofClip?: number;
}

export interface NewMemoryInput {
  /** takenAt: the original's date when the photo was edited (undefined = read it from the photo). */
  photo: { uri: string; mimeType?: string | null; takenAt?: string | null; video?: VideoFile };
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
  morePhotos?: { uri: string; video?: VideoFile }[];
  /** The cover; the first photo when missing. A picture of its own isn't one of the photos. */
  cover?: CoverInput;
}

export type CoverInput = { type: 'first' } | { type: 'photo'; index: number } | { type: 'picture'; uri: string };

/** Most photos one memory can hold (a separate cover picture isn't counted). */
export const MAX_PHOTOS = 20;

/** Reads the photos and the cover as JPEGs and lays them out the way the file stores them. */
async function readPhotos(input: NewMemoryInput, keptTakenAt?: string | null, markedCover?: string) {
  const all = [input.photo, ...(input.morePhotos ?? [])];
  if (all.length > MAX_PHOTOS) throw new Error(`A memory can hold up to ${MAX_PHOTOS} photos.`);
  if (all.filter((p) => p.video).length > MAX_VIDEOS) throw new Error(`A memory can hold up to ${MAX_VIDEOS} videos.`);
  const slides = await Promise.all(all.map((p) => photoAsJpeg(p.uri)));
  const clips: ClipInput[] = [];
  for (const [slide, { video }] of all.entries()) {
    if (video) clips.push({ slide, durationMs: video.durationMs, data: await readAll(new File(video.uri)) });
  }
  const takenAt =
    keptTakenAt !== undefined ? keptTakenAt : input.photo.takenAt !== undefined ? input.photo.takenAt : readDateTaken(slides[0]!);
  const choice = await readCover(input.cover);
  // A cover picture of its own that already carries the mark is used as it is.
  const marked =
    choice.type === 'picture' && input.cover?.type === 'picture' && input.cover.uri === markedCover
      ? choice.image
      : await markCover(slides, choice, takenAt);
  return { takenAt, clips, ...coverLayout(slides, choice, marked) };
}

/** The chosen cover with the Melo mark, or null when the mark is off (Settings › Appearance). */
async function markCover(slides: Uint8Array[], choice: CoverChoice, takenAt: string | null): Promise<Uint8Array | null> {
  if (!loadSettings().galleryMark) return null;
  const image = choice.type === 'picture' ? choice.image : slides[choice.type === 'photo' ? choice.index : 0];
  return image ? markForGallery(image, takenAt) : null;
}

async function readCover(cover: CoverInput | undefined): Promise<CoverChoice> {
  if (!cover) return { type: 'first' };
  return cover.type === 'picture' ? { type: 'picture', image: await photoAsJpeg(cover.uri) } : cover;
}

/** Returns JPEG bytes for the picked photo. Other formats (PNG, HEIC, WebP) are converted. */
async function photoAsJpeg(uri: string): Promise<Uint8Array> {
  const original = await readAll(new File(uri));
  if (isJpeg(original)) return original;
  const rendered = await ImageManipulator.manipulate(uri).renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  return readAll(new File(saved.uri));
}

/** Builds a new Melo photo (JPEG + audio + manifest) without saving it anywhere. */
export async function buildNewMemory(input: NewMemoryInput): Promise<{ bytes: Uint8Array; id: string; fileName: string }> {
  if (!IS_SUPPORTED) throw new Error('Saving memories works in the Android and iOS apps.');
  if (input.tracks.length === 0) throw new Error('Add a song or a voice note first.');
  const { audio, tracks } = await readTracks(input.tracks);
  const pics = await readPhotos(input);
  const now = new Date();

  const id = uuidV4(random);
  const { bytes } = writeMelo({
    image: pics.image,
    audio,
    photos: pics.photos,
    clips: pics.clips,
    manifest: {
      id,
      createdAt: now.toISOString(),
      takenAt: pics.takenAt,
      caption: input.caption.trim(),
      ...(input.location?.trim() ? { location: { name: input.location.trim() } } : {}),
      ...(input.title?.trim() ? { title: input.title.trim() } : {}),
      // The folder is the source of truth; this is a hint for rebuilding and for other apps.
      collection: input.folder ? { id: input.folder, name: input.folder } : null,
      app: { name: 'Melo Moment', version: APP_VERSION, platform: Platform.OS },
      tracks,
      ...pics.manifest,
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
      audio[id] = await readAll(new File(uri));
      return { id, ...t };
    }),
  );
  return { audio, tracks };
}

export interface EditMemoryInput extends NewMemoryInput {
  /** False while the first photo is the one the memory had: its date stays. */
  photoChanged: boolean;
}

/** Builds the edited file (same id and creation date) without saving it anywhere. */
export async function buildUpdatedMemory(memory: Memory, input: EditMemoryInput): Promise<Uint8Array> {
  if (input.tracks.length === 0) throw new Error('Add a song or a voice note first.');
  // Read everything before rewriting: the tracks may come from this memory's own cache.
  const pics = await readPhotos(
    input,
    input.photoChanged ? undefined : memory.manifest.takenAt,
    memory.manifest.cover?.mark ? photoCacheFor(memory, 'cover').uri : undefined,
  );
  const { audio, tracks } = await readTracks(input.tracks);
  const { format: _f, version: _v, durationMs: _d, tracks: _t, photos: _p, clips: _c, ...kept } = memory.manifest;

  const { bytes } = writeMelo({
    image: pics.image,
    audio,
    photos: pics.photos,
    clips: pics.clips,
    manifest: {
      ...kept,
      caption: input.caption.trim(),
      location: input.location?.trim() ? { name: input.location.trim() } : undefined,
      title: input.title?.trim() || undefined,
      updatedAt: new Date().toISOString(),
      takenAt: pics.takenAt,
      collection: input.folder ? { id: input.folder, name: input.folder } : null,
      app: { name: 'Melo Moment', version: APP_VERSION, platform: Platform.OS },
      tracks,
      ...pics.manifest,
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
  await overwriteSafely(memory.file, bytes);
  const file = input.folder !== memory.folder ? await backend.move(memory.file, input.folder) : memory.file;
  const saved = await readMemory(file);
  if (!saved) throw new Error('The changes were saved but could not be read back.');
  return saved;
}

/** Copies a memory opened from another app into the library (Unsorted). */
export async function saveOpenedMemory(m: Memory): Promise<void> {
  const bytes = await readAll(new File(m.uri));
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
  await overwriteSafely(memory.file, out);
}

/** Changes only the cover, in place: the photos, their order, the sound and the date stay. */
export async function changeCover(memory: Memory, cover: CoverInput): Promise<void> {
  const store = storeFor(memory.file);
  const bytes = await store.readRange(memory.file, 0, await store.size(memory.file));
  const melo = readMelo(bytes);
  if (!melo) throw new Error('This memory could not be read.');
  const choice = await readCover(cover);
  const marked = await markCover(slidesOf(melo), choice, melo.manifest.takenAt);
  const { bytes: out } = setCover(bytes, choice, { updatedAt: new Date().toISOString(), marked });
  clearPlaybackCache(memory);
  await overwriteSafely(memory.file, out);
}

/** True when a memory's gallery picture doesn't match the setting and can be changed to. */
export function needsMarkChange(m: Memory, on: boolean): boolean {
  if (m.lock || m.opened) return false;
  const { mark, from } = m.manifest.cover ?? {};
  if (!mark) return on;
  // A marked picture of its own has no clean copy, so its mark stays. An earlier look is redrawn.
  return !!from && (!on || mark !== MARK_STYLE);
}

/** Adds the Melo mark to a memory's gallery picture, or takes it off. It doesn't count as an edit. */
export async function setGalleryMark(memory: Memory, on: boolean): Promise<void> {
  const bytes = await backend.readRange(memory.file, 0, await backend.size(memory.file));
  const melo = readMelo(bytes);
  if (!melo) throw new Error('This memory could not be read.');
  const choice = coverChoiceOf(melo);
  const image = choice.type === 'picture' ? choice.image : slidesOf(melo)[choice.type === 'photo' ? choice.index : 0]!;
  const marked = on ? await markForGallery(image, melo.manifest.takenAt) : null;
  if (on && !marked) throw new Error('The mark could not be drawn.');
  await overwriteSafely(memory.file, setCover(bytes, choice, { marked }).bytes);
  clearPlaybackCache(memory);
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
  writeAll(out, data);
  return out.uri;
}

const photoCacheFor = (memory: Memory, photoId: string) =>
  new File(mediaDirFor(memory), `${memory.id}-${versionTag(memory)}-${photoId}.jpg`);

/**
 * A picture whose address stays the same when its contents change (a memory's file is edited in
 * place), so image caches could keep showing the old one. On Android the image component uses
 * cacheKey only for web addresses, so there the version goes into the address itself; reading
 * a file ignores it.
 */
export function versionedSource(uri: string, version: string): { uri: string; cacheKey: string } {
  return { uri: Platform.OS === 'android' ? `${uri}?v=${encodeURIComponent(version)}` : uri, cacheKey: version };
}

/**
 * Android loads a whole file to show its picture. Most memories are small enough for that; one
 * with videos isn't, so its cover is shown from a copy of just the photo.
 */
export const coverNeedsCopy = (m: Memory) => !!m.manifest.clips?.length;

/** Where the cover can be shown from right now; "" when its copy isn't made yet (extractCover). */
export function coverUri(m: Memory): string {
  if (!coverNeedsCopy(m)) return m.uri;
  const copy = photoCacheFor(m, 'cover');
  return copy.exists ? copy.uri : '';
}

/** The cover for showing in lists, always the current one. Null while its copy is being made. */
export function coverSource(m: Memory): { uri: string; cacheKey?: string } | null {
  if (!coverNeedsCopy(m)) return versionedSource(m.uri, versionOf(m));
  const uri = coverUri(m);
  return uri ? { uri } : null;
}

/** Changes whenever the memory's file does. */
export const versionOf = (m: Memory) => `${m.id}:${m.manifest.updatedAt ?? m.manifest.createdAt}:${m.trailerStart}`;

/** All photos of a memory in slide order. The cover is the first, unless it was chosen separately. */
export function photoIds(memory: Memory): string[] {
  const extra = memory.manifest.photos.map((p) => p.id);
  return hasSeparateCover(memory.manifest) ? extra : ['cover', ...extra];
}

/**
 * Returns a displayable address for one photo of a memory. The cover is the file itself;
 * an extra photo is copied out of the file into the cache (only that byte range is read).
 */
export async function extractPhoto(memory: Memory, photoId: string): Promise<string> {
  if (photoId === 'cover') return coverNeedsCopy(memory) ? extractCover(memory) : memory.uri;
  const p = memory.manifest.photos.find((x) => x.id === photoId);
  if (!p) throw new Error('This memory has no such photo.');
  const out = photoCacheFor(memory, p.id);
  if (out.exists && out.size === p.length) return out.uri;
  const data = await storeFor(memory.file).readRange(memory.file, memory.trailerStart + p.offset, p.length);
  if (out.exists) out.delete();
  writeAll(out, data);
  return out.uri;
}

/** Videos copied out for playing are big: only about this much of them is kept, newest first. */
const KEEP_VIDEOS = 80 * 1024 * 1024;

function dropOldVideoCopies(dir: Directory, room: number): void {
  let kept = room;
  const videos = dir.list().filter((f): f is File => f instanceof File && /\.(mp4|part)$/.test(f.name));
  for (const f of videos.sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0))) {
    kept += f.size;
    // Those of the memory on screen are always the newest.
    if (kept > KEEP_VIDEOS && Date.now() - (f.modificationTime ?? 0) > 60_000) f.delete();
  }
}

/**
 * Copies a slide's short video out of the file into the cache, in pieces. Null when the slide
 * has none, or when it is damaged or gone: the slide is then just its photo.
 */
export async function extractClip(memory: Memory, slide: number): Promise<VideoFile | null> {
  const clip = memory.manifest.clips?.find((c) => c.slide === slide);
  if (!clip) return null;
  const out = new File(mediaDirFor(memory), `${memory.id}-${versionTag(memory)}-v${slide}.mp4`);
  if (out.exists && out.size === clip.length) return { uri: out.uri, durationMs: clip.durationMs };
  try {
    const store = storeFor(memory.file);
    const at = memory.trailerStart + clip.offset;
    const end = Math.min(clip.length, CLIP_CHECK_BYTES);
    const head = await store.readRange(memory.file, at, end);
    const tail = await store.readRange(memory.file, at + clip.length - end, end);
    if (!isClip(clip, head, tail)) return null;
    dropOldVideoCopies(mediaDirFor(memory), clip.length);
    // Under another name until it is whole, so a half-copied video is never played.
    const part = new File(mediaDirFor(memory), `${memory.id}-${versionTag(memory)}-v${slide}-${Crypto.randomUUID()}.part`);
    part.create();
    const h = part.open();
    try {
      for (let done = 0; done < clip.length; done += PIECE) {
        h.writeBytesSync(await store.readRange(memory.file, at + done, Math.min(PIECE, clip.length - done)));
      }
    } finally {
      h.close();
    }
    if (out.exists) out.delete();
    part.moveSync(out);
    return { uri: out.uri, durationMs: clip.durationMs };
  } catch (e) {
    console.warn('Could not open a video', e);
    return null;
  }
}

/**
 * The cover on its own, copied out of the file (exact bytes, without the sound). A memory keeps
 * its address when it changes, so image caches could show an old picture for memory.uri; this
 * copy has a new name for each version.
 */
export async function extractCover(memory: Memory): Promise<string> {
  const out = photoCacheFor(memory, 'cover');
  if (out.exists && out.size === memory.trailerStart) return out.uri;
  const data = await storeFor(memory.file).readRange(memory.file, 0, memory.trailerStart);
  if (out.exists) out.delete();
  writeAll(out, data);
  return out.uri;
}

/** All photos in slide order, and the cover, as copies for the editor and the cover sheet. */
export async function extractForEditing(memory: Memory): Promise<{ photos: string[]; videos: (VideoFile | null)[]; cover: string; coverAt: number }> {
  const ids = photoIds(memory);
  const cover = await extractCover(memory);
  const photos = await Promise.all(ids.map((id) => (id === 'cover' ? cover : extractPhoto(memory, id))));
  const videos = await Promise.all(ids.map((_, i) => extractClip(memory, i)));
  // Which photo is the cover; -1 for a picture of its own.
  const coverAt = ids[0] === 'cover' ? 0 : ids.indexOf(memory.manifest.cover?.from ?? '');
  return { photos, videos, cover, coverAt };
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
  // A copy made in a file manager is the same memory: left behind, it would take this one's place.
  const same: StoredFile[] = [];
  for (const c of memory.copies ?? []) if (await sameFile(c, memory.file).catch(() => false)) same.push(c);
  await backend.remove(memory.file);
  noteDeleted(memory.id);
  for (const c of same) await backend.remove(c).catch((e) => console.warn('Could not remove a copy', e));
  clearPlaybackCache(memory);
}

async function sameFile(a: StoredFile, b: StoredFile): Promise<boolean> {
  const size = await backend.size(a);
  if (size !== (await backend.size(b))) return false;
  return bytesEqual(await backend.readRange(a, 0, size), await backend.readRange(b, 0, size));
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
    const bytes = await readAll(new File(f.uri));
    if (!readMelo(bytes)) continue; // not a Melo photo: leave it alone
    const created = await backend.create(f.folder, f.name, bytes);
    if ((await backend.size(created)) !== bytes.length) throw new Error(`Copy of ${f.name} is incomplete.`);
    await filesBackend.remove(f);
    moved++;
  }
  for (const folder of await filesBackend.folders()) await filesBackend.removeFolder(folder);
  return moved;
}
