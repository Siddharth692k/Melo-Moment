import { z } from 'zod';

/** Manifest format version written by this build. */
export const MANIFEST_VERSION = 1;

export const trackRoleSchema = z.enum(['music', 'voice']);
export const trackSourceSchema = z.enum(['file', 'recording']);

const ms = z.number().int().nonnegative();

/**
 * One audio track inside a Melo photo. Unknown fields are kept (passthrough) so a
 * newer app's data survives being re-saved by an older app.
 */
const trackObject = z.object({
    id: z.string().min(1),
    role: trackRoleSchema,
    source: trackSourceSchema,
    mime: z.string().min(1),
    /** Byte offset of this track's audio, relative to the start of the Melo trailer. */
    offset: z.number().int().nonnegative(),
    /** Byte length of this track's audio. */
    length: z.number().int().nonnegative(),
    title: z.string().optional(),
    artist: z.string().optional(),
    /** For free music: the licence and where it came from, so the artist is always credited. */
    credit: z
      .object({
        /** e.g. "CC BY 4.0", "CC0", "Public domain" */
        license: z.string().min(1),
        licenseUrl: z.string().optional(),
        /** The track's own page, e.g. on Jamendo. */
        sourceUrl: z.string().optional(),
        /** e.g. "Jamendo", "Freesound", "Wikimedia Commons" */
        provider: z.string().optional(),
      })
      .passthrough()
      .optional(),
    sourceDurationMs: ms,
    trimStartMs: ms,
    trimEndMs: ms,
    /** Where this track begins in the final mix. */
    startAtMs: ms,
    /** 0..1 */
    gain: z.number().min(0).max(1),
    fadeInMs: ms,
    fadeOutMs: ms,
    /** The sound of a slide's own video (which slide, from 0): that video then keeps in step with this track. */
    ofClip: z.number().int().nonnegative().optional().catch(undefined),
  });

export const trackSchema = trackObject
  .passthrough()
  .refine((t) => t.trimEndMs > t.trimStartMs, {
    message: 'trimEndMs must be after trimStartMs',
    path: ['trimEndMs'],
  })
  .refine((t) => t.sourceDurationMs === 0 || t.trimEndMs <= t.sourceDurationMs, {
    message: 'trimEndMs is past the end of the audio',
    path: ['trimEndMs'],
  });

/**
 * An extra photo in a multi-photo memory (shown as slides). The first photo is always the
 * JPEG itself, so every other app still sees a normal photo; these follow it, in order.
 */
const photoObject = z.object({
  id: z.string().min(1),
  mime: z.literal('image/jpeg'),
  /** Byte offset of this photo, relative to the start of the Melo trailer. */
  offset: z.number().int().nonnegative(),
  length: z.number().int().positive(),
});
export const photoSchema = photoObject.passthrough();

/**
 * A short silent video that belongs to one slide: the slide is its first frame, so every other
 * app (and older versions of this one) still shows a normal photo. The video's own sound, when
 * it is used, is an ordinary track.
 */
const clipObject = z.object({
  /** Which slide it belongs to, from 0. */
  slide: z.number().int().nonnegative(),
  mime: z.literal('video/mp4'),
  /** Byte offset of the video, relative to the start of the Melo trailer. */
  offset: z.number().int().nonnegative(),
  length: z.number().int().positive(),
  durationMs: z.number().int().positive(),
  /**
   * clipCheck() of the video. Older versions keep this entry but not the video's bytes when they
   * re-save a memory, so the bytes found there must be checked before playing.
   */
  check: z.number().int().nonnegative(),
});
const clipSchema = clipObject.passthrough();

export const collectionRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

const manifestObject = z.object({
    format: z.literal('melo-moment'),
    version: z.number().int().positive(),
    id: z.string().min(1),
    createdAt: z.string().min(1),
    /** When the memory was last edited (absent if never). */
    updatedAt: z.string().optional(),
    /** Wall-clock time the photo was taken (from EXIF), or null. */
    takenAt: z.string().nullable(),
    /** A short name for the memory, set by the person (absent when not named). */
    title: z.string().max(120).optional(),
    caption: z.string().default(''),
    /**
     * Where the moment happened, as the person named it ("Goa, India"). Only the name is
     * kept, never coordinates: memories are shared as files. Absent when not set.
     */
    location: z.object({ name: z.string().min(1) }).passthrough().optional(),
    collection: collectionRefSchema.nullable().default(null),
    durationMs: ms,
    tracks: z.array(trackSchema),
    /** Extra photos after the cover (empty for single-photo memories and older files). */
    photos: z.array(photoObject).default([]),
    /**
     * Set when the cover was chosen separately: the JPEG is then only the cover, and `photos`
     * holds every slide (at least one). `from` is the slide it was copied from; absent when it
     * is a picture of its own. `mark`: the JPEG carries the Melo mark (which look, see MARK_STYLE), so galleries tell it
     * apart from the original; the slides are clean. Without this field the JPEG is the cover and the first slide.
     */
    cover: z.object({ from: z.string().min(1).optional(), mark: z.union([z.boolean(), z.number()]).optional() }).passthrough().optional(),
    /** Short videos of slides. One that is missing or damaged is ignored: the slide stays a photo. */
    clips: z.array(clipObject).optional(),
    app: z
      .object({
        name: z.string(),
        version: z.string(),
        platform: z.string(),
      })
      .passthrough(),
  });

export const manifestSchema = manifestObject
  .extend({ tracks: z.array(trackSchema), photos: z.array(photoSchema).default([]), clips: z.array(clipSchema).optional().catch(undefined) })
  .passthrough();

export type TrackRole = z.infer<typeof trackRoleSchema>;
export type TrackSource = z.infer<typeof trackSourceSchema>;
// Types come from the plain objects: passthrough() would add an index signature that hides the field types.
// Unknown fields are still kept at runtime.
export type Track = z.infer<typeof trackObject>;
export type TrackCredit = NonNullable<Track['credit']>;
export type CollectionRef = z.infer<typeof collectionRefSchema>;
export type MemoryLocation = NonNullable<Manifest['location']>;
export type ExtraPhoto = z.infer<typeof photoObject>;
export type SlideClip = z.infer<typeof clipObject>;
export type Manifest = z.infer<typeof manifestObject>;

/** A track as the editor describes it, before byte positions are known. */
export type TrackDraft = Omit<Track, 'offset' | 'length'>;

/** A manifest as the editor describes it; the writer fills in byte positions and duration. */
export type ManifestDraft = Omit<Manifest, 'tracks' | 'photos' | 'clips' | 'durationMs' | 'format' | 'version'> & {
  tracks: TrackDraft[];
  /** Extra photos after the cover, in slide order. */
  photos?: { id: string; mime: 'image/jpeg' }[];
};

/** A slide's short video, before it is placed in the file. */
export interface ClipInput {
  slide: number;
  durationMs: number;
  data: Uint8Array;
}

export class ManifestError extends Error {
  override name = 'ManifestError';
}

export class UnsupportedVersionError extends ManifestError {
  override name = 'UnsupportedVersionError';
  constructor(public readonly version: number) {
    super(`This memory was saved by a newer version of Melo Moment (format ${version}). Update the app to open it.`);
  }
}

/** Validates manifest JSON (already parsed) and upgrades older versions. */
export function parseManifest(value: unknown): Manifest {
  if (typeof value !== 'object' || value === null) throw new ManifestError('Manifest is not an object');
  const version = (value as { version?: unknown }).version;
  if (typeof version === 'number' && version > MANIFEST_VERSION) throw new UnsupportedVersionError(version);
  const result = manifestSchema.safeParse(migrate(value as Record<string, unknown>));
  if (!result.success) {
    const first = result.error.issues[0];
    throw new ManifestError(`Invalid manifest: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim());
  }
  return result.data as Manifest;
}

/** Upgrades older manifest versions to the current shape. Version 1 is the first. */
function migrate(value: Record<string, unknown>): Record<string, unknown> {
  return value;
}

/** Generates an RFC 4122 v4 id from the given random bytes source. */
export function uuidV4(random: (n: number) => Uint8Array): string {
  const b = random(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
