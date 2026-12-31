// The Melo photo format: a normal JPEG followed by a "Melo trailer".
// See docs/FORMAT.md for the full specification.
//
//   [ JPEG … FF D9 ][ audio tracks ][ photos ][ clips ][ manifest JSON ][ footer, 32 bytes ]
//                    └──────────────────────── Melo trailer ─────────────────────────────┘

import {
  asciiBytes,
  bytesEqual,
  concatBytes,
  crc32,
  readU16LE,
  readU32LE,
  readU64LE,
  utf8Decode,
  utf8Encode,
  writeU16LE,
  writeU32LE,
  writeU64LE,
} from '../bytes';
import { findJpegEnd, isJpeg } from './jpeg';
import {
  MANIFEST_VERSION,
  parseManifest,
  type Manifest,
  type ManifestDraft,
  type ClipInput,
  type ExtraPhoto,
  type SlideClip,
  type Track,
} from '../manifest/schema';
import { mixDurationMs } from '../timeline/timeline';

export const FOOTER_SIZE = 32;
export const FORMAT_VERSION = 1;
const MAGIC = asciiBytes('MELOMOMT');
const MAGIC_END = asciiBytes('MELO');

export class MeloFormatError extends Error {
  override name = 'MeloFormatError';
}

export interface MeloFooter {
  formatVersion: number;
  flags: number;
  manifestLength: number;
  trailerLength: number;
  crc32: number;
}

/**
 * Checks the last 32 bytes of a file. Lets the apps recognise a Melo photo by reading
 * only the end of the file. Returns null for a plain photo.
 */
export function readFooter(tail: Uint8Array): MeloFooter | null {
  if (tail.length < FOOTER_SIZE) return null;
  const f = tail.subarray(tail.length - FOOTER_SIZE);
  if (!bytesEqual(f.subarray(0, 8), MAGIC) || !bytesEqual(f.subarray(28, 32), MAGIC_END)) return null;
  return {
    formatVersion: readU16LE(f, 8),
    flags: readU16LE(f, 10),
    manifestLength: readU32LE(f, 12),
    trailerLength: readU64LE(f, 16),
    crc32: readU32LE(f, 24),
  };
}

export function isMeloPhoto(bytes: Uint8Array): boolean {
  return readFooter(bytes) !== null;
}

/** How much of each end of a clip its check covers. */
export const CLIP_CHECK_BYTES = 65536;

/** An MP4 starts with an "ftyp" box. */
function isMp4(head: Uint8Array): boolean {
  return head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70;
}

/**
 * Recognises a clip by its first and last 64 KB (a whole video would be slow to check on a
 * phone). `head` and `tail` are the same bytes for a clip shorter than that.
 */
export function clipCheck(head: Uint8Array, tail: Uint8Array): number {
  return crc32(concatBytes([head, tail]));
}

const clipCheckOf = (d: Uint8Array) => clipCheck(d.subarray(0, CLIP_CHECK_BYTES), d.subarray(Math.max(0, d.length - CLIP_CHECK_BYTES)));

/** True when these are the ends of the clip the manifest describes. */
export function isClip(clip: SlideClip, head: Uint8Array, tail: Uint8Array): boolean {
  return isMp4(head) && clipCheck(head, tail) === clip.check;
}

/** How many slides a memory shows. */
export function slideCountOf(m: Pick<Manifest, 'cover' | 'photos'>): number {
  return m.photos.length + (hasSeparateCover(m) ? 0 : 1);
}

/**
 * The clips that can be in the file: inside the part before the manifest, one per slide. It
 * reads no video bytes; isClip() says whether the bytes there are really the clip.
 */
export function possibleClips(m: Manifest, regionLength: number): SlideClip[] {
  const seen = new Set<number>();
  return (m.clips ?? []).filter((c) => {
    if (c.slide >= slideCountOf(m) || c.offset + c.length > regionLength || seen.has(c.slide)) return false;
    seen.add(c.slide);
    return true;
  });
}

export interface MeloPhoto {
  /** The JPEG image bytes only (up to and including FF D9). */
  image: Uint8Array;
  manifest: Manifest;
  /** Audio bytes of a track by id. */
  trackData(id: string): Uint8Array;
  /** JPEG bytes of an extra photo by id (slides after the cover). */
  photoData(id: string): Uint8Array;
  /** The short videos that are really in the file (manifest.clips lists the same ones). */
  clips: ClipInput[];
}

/** Reads a Melo photo. Returns null if the file is a plain JPEG without a Melo trailer. */
export function readMelo(bytes: Uint8Array): MeloPhoto | null {
  const footer = readFooter(bytes);
  if (!footer) return null;
  if (footer.formatVersion > FORMAT_VERSION) {
    throw new MeloFormatError(
      `This memory was saved by a newer version of Melo Moment (format ${footer.formatVersion}). Update the app to open it.`,
    );
  }
  const trailerStart = bytes.length - footer.trailerLength;
  const manifestStart = bytes.length - FOOTER_SIZE - footer.manifestLength;
  if (trailerStart < 4 || manifestStart < trailerStart) {
    throw new MeloFormatError('The audio part of this photo is damaged (bad lengths).');
  }
  if (bytes[trailerStart - 2] !== 0xff || bytes[trailerStart - 1] !== 0xd9) {
    throw new MeloFormatError('The audio part of this photo is damaged (image end not found).');
  }
  const manifestBytes = bytes.subarray(manifestStart, manifestStart + footer.manifestLength);
  if (crc32(manifestBytes) !== footer.crc32) {
    throw new MeloFormatError('The audio part of this photo is damaged (checksum mismatch).');
  }
  let json: unknown;
  try {
    json = JSON.parse(utf8Decode(manifestBytes));
  } catch {
    throw new MeloFormatError('The audio part of this photo is damaged (unreadable settings).');
  }
  const manifest = parseManifest(json);
  const audioRegionLength = manifestStart - trailerStart;
  for (const t of manifest.tracks) {
    if (t.offset + t.length > audioRegionLength) {
      throw new MeloFormatError(`The audio part of this photo is damaged (track ${t.id} is cut off).`);
    }
  }
  for (const p of manifest.photos) {
    if (p.offset + p.length > audioRegionLength) {
      throw new MeloFormatError(`The extra photos in this memory are damaged (photo ${p.id} is cut off).`);
    }
  }
  const image = bytes.subarray(0, trailerStart);
  const clipData = (c: SlideClip) => bytes.subarray(trailerStart + c.offset, trailerStart + c.offset + c.length);
  const kept = possibleClips(manifest, audioRegionLength).filter((c) => isMp4(clipData(c)) && clipCheckOf(clipData(c)) === c.check);
  if (kept.length) manifest.clips = kept;
  else delete manifest.clips;
  return {
    image,
    manifest,
    clips: kept.map((c) => ({ slide: c.slide, durationMs: c.durationMs, data: clipData(c) })),
    trackData(id: string) {
      const t = manifest.tracks.find((x) => x.id === id);
      if (!t) throw new MeloFormatError(`No track with id ${id}`);
      return bytes.subarray(trailerStart + t.offset, trailerStart + t.offset + t.length);
    },
    photoData(id: string) {
      const p = manifest.photos.find((x) => x.id === id);
      if (!p) throw new MeloFormatError(`No photo with id ${id}`);
      return bytes.subarray(trailerStart + p.offset, trailerStart + p.offset + p.length);
    },
  };
}

export interface WriteMeloInput {
  /** A JPEG. If it already carries a Melo trailer (or other appended data), that is dropped. */
  image: Uint8Array;
  manifest: ManifestDraft;
  /** Audio bytes for every track in manifest.tracks, keyed by track id. */
  audio: Readonly<Record<string, Uint8Array>>;
  /** JPEG bytes for every extra photo in manifest.photos, keyed by photo id. */
  photos?: Readonly<Record<string, Uint8Array>>;
  /** Short videos of slides (MP4). Without this the memory has none, whatever the manifest says. */
  clips?: readonly ClipInput[];
}

/**
 * Writes a Melo photo. The JPEG image bytes are copied unchanged (no re-encoding).
 * Returns the complete file and the final manifest (with byte positions and duration).
 */
export function writeMelo(input: WriteMeloInput): { bytes: Uint8Array; manifest: Manifest } {
  const imageEnd = findJpegEnd(input.image);
  const image = input.image.subarray(0, imageEnd);

  const ids = new Set<string>();
  const tracks: Track[] = [];
  const blobs: Uint8Array[] = [];
  let offset = 0;
  for (const draft of input.manifest.tracks) {
    if (ids.has(draft.id)) throw new MeloFormatError(`Two tracks share the id ${draft.id}`);
    ids.add(draft.id);
    const data = input.audio[draft.id];
    if (!data) throw new MeloFormatError(`Missing audio for track ${draft.id}`);
    tracks.push({ ...draft, offset, length: data.length } as Track);
    blobs.push(data);
    offset += data.length;
  }

  // Extra photos follow the audio, each stored as-is (no re-encoding).
  const photos: ExtraPhoto[] = [];
  const photoIds = new Set<string>();
  for (const draft of input.manifest.photos ?? []) {
    if (photoIds.has(draft.id)) throw new MeloFormatError(`Two photos share the id ${draft.id}`);
    photoIds.add(draft.id);
    const given = input.photos?.[draft.id];
    if (!given) throw new MeloFormatError(`Missing image for photo ${draft.id}`);
    if (!isJpeg(given)) throw new MeloFormatError(`Photo ${draft.id} isn’t a JPEG.`);
    // A photo taken from another memory may carry its own trailer: keep only the image.
    const data = given.subarray(0, findJpegEnd(given));
    photos.push({ ...draft, offset, length: data.length });
    blobs.push(data);
    offset += data.length;
  }

  const clips: SlideClip[] = [];
  for (const { slide, durationMs, data } of input.clips ?? []) {
    if (!isMp4(data)) throw new MeloFormatError('This video isn’t an MP4.');
    clips.push({ slide, mime: 'video/mp4', offset, length: data.length, durationMs: Math.round(durationMs), check: clipCheckOf(data) });
    blobs.push(data);
    offset += data.length;
  }

  const manifest = parseManifest({
    ...input.manifest,
    format: 'melo-moment',
    version: MANIFEST_VERSION,
    durationMs: mixDurationMs(tracks),
    tracks,
    photos,
    clips: clips.length ? clips : undefined,
  });
  if (clips.length && possibleClips(manifest, offset).length !== clips.length) {
    throw new MeloFormatError('A video belongs to a photo this memory doesn’t have.');
  }
  const manifestBytes = utf8Encode(JSON.stringify(manifest));

  const trailerLength = offset + manifestBytes.length + FOOTER_SIZE;
  const footer = new Uint8Array(FOOTER_SIZE);
  footer.set(MAGIC, 0);
  writeU16LE(footer, 8, FORMAT_VERSION);
  writeU16LE(footer, 10, 0);
  writeU32LE(footer, 12, manifestBytes.length);
  writeU64LE(footer, 16, trailerLength);
  writeU32LE(footer, 24, crc32(manifestBytes));
  footer.set(MAGIC_END, 28);

  return { bytes: concatBytes([image, ...blobs, manifestBytes, footer]), manifest };
}

/** The look of the Melo mark drawn now, stored with the cover so earlier looks can be redrawn. */
export const MARK_STYLE = 3;

/** True when the JPEG is only the cover and every slide is in `photos` (see manifest.cover). */
export function hasSeparateCover(m: Pick<Manifest, 'cover' | 'photos'>): boolean {
  return !!m.cover && m.photos.length > 0;
}

/** Which cover to use: the first photo, a copy of one of the photos (by place, from 0), or a picture of its own. */
export type CoverChoice = { type: 'first' } | { type: 'photo'; index: number } | { type: 'picture'; image: Uint8Array };

/** The photos in slide order (exact bytes). */
export function slidesOf(melo: MeloPhoto): Uint8Array[] {
  const extra = melo.manifest.photos.map((p) => melo.photoData(p.id));
  return hasSeparateCover(melo.manifest) ? extra : [melo.image, ...extra];
}

/** The cover a memory has now. */
export function coverChoiceOf(melo: MeloPhoto): CoverChoice {
  if (!hasSeparateCover(melo.manifest)) return { type: 'first' };
  const index = melo.manifest.photos.findIndex((p) => p.id === melo.manifest.cover?.from);
  return index < 0 ? { type: 'picture', image: melo.image } : index === 0 ? { type: 'first' } : { type: 'photo', index };
}

/**
 * Changes only the cover. The photos, their order, the sound and the date stay as they are.
 * `marked` is a copy of the chosen cover with the Melo mark. Without `updatedAt` the memory
 * doesn't count as edited.
 */
export function setCover(bytes: Uint8Array, choice: CoverChoice, { updatedAt, marked }: { updatedAt?: string; marked?: Uint8Array | null } = {}): { bytes: Uint8Array; manifest: Manifest } {
  const melo = readMelo(bytes);
  if (!melo) throw new MeloFormatError('This photo has no audio yet.');
  const { format: _f, version: _v, durationMs: _d, tracks, photos: _p, cover: _c, clips: _cl, ...rest } = melo.manifest;
  const layout = coverLayout(slidesOf(melo), choice, marked);
  return writeMelo({
    image: layout.image,
    audio: Object.fromEntries(tracks.map((t) => [t.id, melo.trackData(t.id)])),
    photos: layout.photos,
    clips: melo.clips, // they belong to slides, which don't change
    manifest: { ...rest, ...layout.manifest, ...(updatedAt ? { updatedAt } : {}), tracks: tracks.map(({ offset: _o, length: _l, ...t }) => t) },
  });
}

/** Lays the slides and the chosen cover out the way the file stores them. */
export function coverLayout(
  slides: Uint8Array[],
  choice: CoverChoice,
  marked?: Uint8Array | null,
): { image: Uint8Array; photos: Record<string, Uint8Array>; manifest: Pick<ManifestDraft, 'cover' | 'photos'> } {
  const picked = choice.type === 'picture' ? choice.image : slides[choice.type === 'photo' ? choice.index : 0];
  if (!picked || slides.length === 0) throw new MeloFormatError('The memory has no such photo.');
  const index = choice.type === 'photo' ? choice.index : 0;
  // The first photo as an unmarked cover needs nothing extra: it is the JPEG, as in every older file.
  const own = !!marked || choice.type === 'picture' || index > 0;
  const stored = own ? slides : slides.slice(1);
  const id = (i: number) => `p${i + (own ? 1 : 2)}`;
  return {
    image: marked ?? picked,
    photos: Object.fromEntries(stored.map((b, i) => [id(i), b])),
    manifest: {
      photos: stored.map((_, i) => ({ id: id(i), mime: 'image/jpeg' as const })),
      cover: own ? { ...(choice.type === 'picture' ? {} : { from: id(index) }), ...(marked ? { mark: MARK_STYLE } : {}) } : undefined,
    },
  };
}

/** Returns only the JPEG image, without any Melo trailer ("remove audio"). */
export function stripMelo(bytes: Uint8Array): Uint8Array {
  return bytes.subarray(0, findJpegEnd(bytes));
}

/**
 * Re-saves a Melo photo with a changed manifest (caption, trim, collection…) while
 * keeping the same audio and videos. Tracks can be removed but not added here; photos stay as they are.
 */
export function updateMelo(bytes: Uint8Array, change: (m: ManifestDraft) => ManifestDraft): { bytes: Uint8Array; manifest: Manifest } {
  const photo = readMelo(bytes);
  if (!photo) throw new MeloFormatError('This photo has no audio yet.');
  const { format: _f, version: _v, durationMs: _d, tracks, photos, clips: _cl, ...rest } = photo.manifest;
  const draft: ManifestDraft = {
    ...rest,
    tracks: tracks.map(({ offset: _o, length: _l, ...t }) => t),
    photos: photos.map(({ id, mime }) => ({ id, mime })),
  };
  const next = change(draft);
  const audio: Record<string, Uint8Array> = {};
  for (const t of next.tracks) audio[t.id] = photo.trackData(t.id);
  const images: Record<string, Uint8Array> = {};
  for (const p of next.photos ?? []) images[p.id] = photo.photoData(p.id);
  return writeMelo({ image: photo.image, manifest: next, audio, photos: images, clips: photo.clips });
}
