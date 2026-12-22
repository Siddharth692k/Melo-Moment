import { describe, expect, it } from 'vitest';
import {
  FOOTER_SIZE,
  MARK_STYLE,
  bytesEqual,
  concatBytes,
  findJpegEnd,
  isMeloPhoto,
  readFooter,
  readMelo,
  stripMelo,
  updateMelo,
  writeMelo,
  coverChoiceOf,
  hasSeparateCover,
  slidesOf,
  setCover,
  type ManifestDraft,
} from '../src';
import { fakeJpeg } from './fixtures';

const music = new Uint8Array(5000).map((_, i) => (i * 7) & 0xff);
const voice = new Uint8Array(1200).map((_, i) => (i * 13 + 5) & 0xff);

function draft(): ManifestDraft {
  return {
    id: 'mem-1',
    createdAt: '2026-12-11T05:00:00.000Z',
    takenAt: '2024-05-02T18:04:11+05:30',
    caption: 'Goa, last sunset of the trip 🌅',
    collection: { id: 'c1', name: 'Goa 2024' },
    app: { name: 'Melo Moment', version: '0.1.0', platform: 'test' },
    tracks: [
      {
        id: 't1', role: 'music', source: 'file', mime: 'audio/mpeg', title: 'Song', artist: 'Artist',
        sourceDurationMs: 214000, trimStartMs: 72000, trimEndMs: 102000, startAtMs: 0,
        gain: 0.6, fadeInMs: 800, fadeOutMs: 1500,
      },
      {
        id: 't2', role: 'voice', source: 'recording', mime: 'audio/mp4',
        sourceDurationMs: 18000, trimStartMs: 0, trimEndMs: 18000, startAtMs: 4000,
        gain: 1, fadeInMs: 0, fadeOutMs: 0,
      },
    ],
  };
}

describe('findJpegEnd', () => {
  it('skips FF D9 inside EXIF and handles multiple scans', () => {
    const jpeg = fakeJpeg();
    expect(findJpegEnd(jpeg)).toBe(jpeg.length);
  });

  it('ignores data appended after the image', () => {
    const jpeg = fakeJpeg();
    const withExtra = concatBytes([jpeg, Uint8Array.from([1, 2, 3, 0xff, 0xd9])]);
    expect(findJpegEnd(withExtra)).toBe(jpeg.length);
  });

  it('rejects non-JPEG data', () => {
    expect(() => findJpegEnd(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toThrow(/not a JPEG/);
  });
});

describe('Melo photo', () => {
  it('round-trips image, manifest and audio unchanged', () => {
    const jpeg = fakeJpeg();
    const { bytes, manifest } = writeMelo({ image: jpeg, manifest: draft(), audio: { t1: music, t2: voice } });

    expect(bytesEqual(bytes.subarray(0, jpeg.length), jpeg)).toBe(true); // image untouched
    expect(isMeloPhoto(bytes)).toBe(true);
    expect(manifest.durationMs).toBe(30000);

    const photo = readMelo(bytes)!;
    expect(photo).not.toBeNull();
    expect(bytesEqual(photo.image, jpeg)).toBe(true);
    expect(photo.manifest.caption).toBe('Goa, last sunset of the trip 🌅');
    expect(photo.manifest.collection).toEqual({ id: 'c1', name: 'Goa 2024' });
    expect(bytesEqual(photo.trackData('t1'), music)).toBe(true);
    expect(bytesEqual(photo.trackData('t2'), voice)).toBe(true);
  });

  it('keeps a free-music credit with its track', () => {
    const d = draft();
    const credit = {
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      sourceUrl: 'https://www.jamendo.com/track/1',
      provider: 'Jamendo',
    };
    d.tracks[0] = { ...d.tracks[0]!, credit };
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: d, audio: { t1: music, t2: voice } });
    const photo = readMelo(bytes)!;
    expect(photo.manifest.tracks[0]!.credit).toEqual(credit);
    expect(photo.manifest.tracks[1]!.credit).toBeUndefined();
  });

  it('keeps a name, and can change or remove it in place', () => {
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: { ...draft(), title: 'Goa sunset' }, audio: { t1: music, t2: voice } });
    expect(readMelo(bytes)!.manifest.title).toBe('Goa sunset');
    const renamed = updateMelo(bytes, (d) => ({ ...d, title: 'Last day' }));
    expect(readMelo(renamed.bytes)!.manifest.title).toBe('Last day');
    expect(bytesEqual(readMelo(renamed.bytes)!.trackData('t1'), music)).toBe(true);
    const cleared = updateMelo(bytes, (d) => ({ ...d, title: undefined }));
    expect(readMelo(cleared.bytes)!.manifest.title).toBeUndefined();
  });

  it('keeps a location name, and leaves it out when not set', () => {
    const d = { ...draft(), location: { name: 'Baga Beach, Goa' } };
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: d, audio: { t1: music, t2: voice } });
    expect(readMelo(bytes)!.manifest.location).toEqual({ name: 'Baga Beach, Goa' });
    const plain = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } });
    expect(readMelo(plain.bytes)!.manifest.location).toBeUndefined();
  });

  it('detects from the last 32 bytes only', () => {
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } });
    const footer = readFooter(bytes.subarray(bytes.length - FOOTER_SIZE));
    expect(footer?.formatVersion).toBe(1);
    expect(footer?.trailerLength).toBe(bytes.length - fakeJpeg().length);
  });

  it('returns null for a plain photo', () => {
    expect(readMelo(fakeJpeg())).toBeNull();
    expect(isMeloPhoto(fakeJpeg())).toBe(false);
  });

  it('replaces an existing trailer instead of stacking a second one', () => {
    const first = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } }).bytes;
    const d = draft();
    d.tracks = d.tracks.slice(1);
    const second = writeMelo({ image: first, manifest: d, audio: { t2: voice } }).bytes;
    expect(second.length).toBeLessThan(first.length);
    expect(readMelo(second)!.manifest.tracks.map((t) => t.id)).toEqual(['t2']);
  });

  it('stripMelo returns the original JPEG', () => {
    const jpeg = fakeJpeg();
    const { bytes } = writeMelo({ image: jpeg, manifest: draft(), audio: { t1: music, t2: voice } });
    expect(bytesEqual(stripMelo(bytes), jpeg)).toBe(true);
  });

  it('updateMelo changes settings and keeps the audio', () => {
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } });
    const updated = updateMelo(bytes, (m) => ({ ...m, caption: 'New caption', collection: null }));
    const photo = readMelo(updated.bytes)!;
    expect(photo.manifest.caption).toBe('New caption');
    expect(photo.manifest.collection).toBeNull();
    expect(bytesEqual(photo.trackData('t1'), music)).toBe(true);
  });

  it('keeps unknown manifest fields from newer apps', () => {
    const d = { ...draft(), futureField: { x: 1 } } as ManifestDraft;
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: d, audio: { t1: music, t2: voice } });
    const updated = updateMelo(bytes, (m) => ({ ...m, caption: 'x' }));
    expect((readMelo(updated.bytes)!.manifest as Record<string, unknown>).futureField).toEqual({ x: 1 });
  });

  it('detects damage with the checksum', () => {
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } });
    const broken = bytes.slice();
    broken[broken.length - FOOTER_SIZE - 10] = broken[broken.length - FOOTER_SIZE - 10]! ^ 0xff; // inside the manifest
    expect(() => readMelo(broken)).toThrow(/checksum/);
  });

  it('rejects files from a newer format version', () => {
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } });
    const newer = bytes.slice();
    newer[newer.length - FOOTER_SIZE + 8] = 9;
    expect(() => readMelo(newer)).toThrow(/newer version/);
  });

  it('requires audio for every track and valid trims', () => {
    expect(() => writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music } })).toThrow(/Missing audio/);
    const d = draft();
    d.tracks[0]!.trimEndMs = 1000; // before trimStart
    expect(() => writeMelo({ image: fakeJpeg(), manifest: d, audio: { t1: music, t2: voice } })).toThrow(/trimEndMs/);
  });

  it('stores extra photos (slides) after the cover and reads each back', () => {
    const jpeg = fakeJpeg();
    const second = fakeJpeg({ dateTaken: '2024:05:03 07:15:02' });
    const third = concatBytes([fakeJpeg(), Uint8Array.from([])]);
    const d = { ...draft(), photos: [{ id: 'p2', mime: 'image/jpeg' as const }, { id: 'p3', mime: 'image/jpeg' as const }] };
    const { bytes, manifest } = writeMelo({ image: jpeg, manifest: d, audio: { t1: music, t2: voice }, photos: { p2: second, p3: third } });

    expect(bytesEqual(bytes.subarray(0, jpeg.length), jpeg)).toBe(true); // the cover is still the JPEG
    expect(manifest.photos.map((p) => p.id)).toEqual(['p2', 'p3']);
    const photo = readMelo(bytes)!;
    expect(bytesEqual(photo.photoData('p2'), second)).toBe(true);
    expect(bytesEqual(photo.photoData('p3'), third)).toBe(true);
    expect(bytesEqual(photo.trackData('t1'), music)).toBe(true);

    // Editing keeps the photos.
    const updated = readMelo(updateMelo(bytes, (m) => ({ ...m, caption: 'x' })).bytes)!;
    expect(bytesEqual(updated.photoData('p3'), third)).toBe(true);
  });

  it('older files without photos read as single-photo memories', () => {
    const { bytes } = writeMelo({ image: fakeJpeg(), manifest: draft(), audio: { t1: music, t2: voice } });
    expect(readMelo(bytes)!.manifest.photos).toEqual([]);
  });

  it('changes only the cover: photos, their order, sound and date stay', () => {
    const [a, b, own] = ['2024:05:02 18:04:11', '2024:05:03 07:15:02', '2020:01:01 00:00:00'].map((dateTaken) => fakeJpeg({ dateTaken })) as [Uint8Array, Uint8Array, Uint8Array];
    const d = { ...draft(), photos: [{ id: 'p2', mime: 'image/jpeg' as const }] };
    const start = writeMelo({ image: a, manifest: d, audio: { t1: music, t2: voice }, photos: { p2: b } }).bytes;
    const check = (bytes: Uint8Array, cover: Uint8Array, slides: Uint8Array[], from?: string) => {
      const m = readMelo(bytes)!;
      expect(bytesEqual(m.image, cover)).toBe(true);
      const kept = m.manifest.photos.map((p) => m.photoData(p.id));
      const all = hasSeparateCover(m.manifest) ? kept : [m.image, ...kept];
      expect(all.length).toBe(slides.length);
      all.forEach((x, i) => expect(bytesEqual(x, slides[i]!)).toBe(true));
      expect(m.manifest.cover?.from).toBe(from);
      expect(m.manifest.takenAt).toBe(d.takenAt);
      expect(bytesEqual(m.trackData('t2'), voice)).toBe(true);
    };
    const own1 = setCover(start, { type: 'picture', image: own }, { updatedAt: 'now' }).bytes;
    check(own1, own, [a, b]);
    const second = setCover(own1, { type: 'photo', index: 1 }, { updatedAt: 'now' }).bytes;
    check(second, b, [a, b], 'p2');
    // Other changes keep the cover as it was.
    check(updateMelo(second, (m) => ({ ...m, title: 'x' })).bytes, b, [a, b], 'p2');
    const back = setCover(second, { type: 'first' }, { updatedAt: 'now' });
    check(back.bytes, a, [a, b]);
    expect(back.manifest.cover).toBeUndefined();
    expect(() => setCover(start, { type: 'photo', index: 5 }, { updatedAt: 'now' })).toThrow(/no such photo/);
  });

  it('a marked cover keeps every photo clean, and comes off without a trace', () => {
    const [a, b, marked] = ['2024:05:02 18:04:11', '2024:05:03 07:15:02', '2020:01:01 00:00:00'].map((dateTaken) => fakeJpeg({ dateTaken })) as [Uint8Array, Uint8Array, Uint8Array];
    const d = { ...draft(), photos: [{ id: 'p2', mime: 'image/jpeg' as const }] };
    const start = writeMelo({ image: a, manifest: d, audio: { t1: music, t2: voice }, photos: { p2: b } }).bytes;
    for (const choice of [{ type: 'first' }, { type: 'photo', index: 1 }] as const) {
      const m = readMelo(setCover(start, choice, { marked }).bytes)!;
      expect(bytesEqual(m.image, marked)).toBe(true);
      expect(m.manifest.cover?.mark).toBe(MARK_STYLE);
      expect(m.manifest.updatedAt).toBeUndefined();
      expect(coverChoiceOf(m)).toEqual(choice);
      expect(slidesOf(m).map((x, i) => bytesEqual(x, [a, b][i]!))).toEqual([true, true]);
    }
    const on = setCover(start, { type: 'first' }, { marked }).bytes;
    expect(bytesEqual(setCover(on, { type: 'first' }).bytes, start)).toBe(true);
  });

  it('a separate cover works for a memory with one photo', () => {
    const photo = fakeJpeg();
    const cover = fakeJpeg({ dateTaken: '2020:01:01 00:00:00' });
    const { bytes } = writeMelo({ image: photo, manifest: draft(), audio: { t1: music, t2: voice } });
    const m = readMelo(setCover(bytes, { type: 'picture', image: cover }, { updatedAt: 'now' }).bytes)!;
    expect(hasSeparateCover(m.manifest)).toBe(true);
    expect(bytesEqual(m.photoData('p1'), photo)).toBe(true);
  });

  it('rejects extra photos that are not JPEGs or are missing', () => {
    const d = { ...draft(), photos: [{ id: 'p2', mime: 'image/jpeg' as const }] };
    expect(() => writeMelo({ image: fakeJpeg(), manifest: d, audio: { t1: music, t2: voice } })).toThrow(/Missing image/);
    expect(() =>
      writeMelo({ image: fakeJpeg(), manifest: d, audio: { t1: music, t2: voice }, photos: { p2: Uint8Array.from([1, 2, 3]) } }),
    ).toThrow(/isn’t a JPEG/);
  });
});
