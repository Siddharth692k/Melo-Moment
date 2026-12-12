// The Melo photo format: a normal JPEG followed by a "Melo trailer".
// See docs/FORMAT.md for the full specification.
//
//   [ JPEG … FF D9 ][ audio tracks ][ manifest JSON ][ footer, 32 bytes ]
//                    └──────────────── Melo trailer ───────────────────┘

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
  type ExtraPhoto,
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

export interface MeloPhoto {
  /** The JPEG image bytes only (up to and including FF D9). */
  image: Uint8Array;
  manifest: Manifest;
  /** Audio bytes of a track by id. */
  trackData(id: string): Uint8Array;
  /** JPEG bytes of an extra photo by id (slides after the cover). */
  photoData(id: string): Uint8Array;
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
  return {
    image,
    manifest,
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

  const manifest = parseManifest({
    ...input.manifest,
    format: 'melo-moment',
    version: MANIFEST_VERSION,
    durationMs: mixDurationMs(tracks),
    tracks,
    photos,
  });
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

/** Returns only the JPEG image, without any Melo trailer ("remove audio"). */
export function stripMelo(bytes: Uint8Array): Uint8Array {
  return bytes.subarray(0, findJpegEnd(bytes));
}

/**
 * Re-saves a Melo photo with a changed manifest (caption, trim, collection…) while
 * keeping the same audio. Tracks can be removed but not added here.
 */
export function updateMelo(bytes: Uint8Array, change: (m: ManifestDraft) => ManifestDraft): { bytes: Uint8Array; manifest: Manifest } {
  const photo = readMelo(bytes);
  if (!photo) throw new MeloFormatError('This photo has no audio yet.');
  const { format: _f, version: _v, durationMs: _d, tracks, photos, ...rest } = photo.manifest;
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
  return writeMelo({ image: photo.image, manifest: next, audio, photos: images });
}
