import { describe, expect, it } from 'vitest';
import {
  CLIP_CHECK_BYTES,
  bytesEqual,
  concatBytes,
  coverLayout,
  isClip,
  readMelo,
  setCover,
  slidesOf,
  updateMelo,
  writeMelo,
  type ManifestDraft,
} from '../src';
import { fakeJpeg } from './fixtures';

const music = new Uint8Array(5000).map((_, i) => (i * 7) & 0xff);
const mp4 = (n: number, seed: number) => {
  const d = new Uint8Array(n).map((_, i) => (i * seed + (i >> 8)) & 0xff);
  d.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
  return d;
};
const clipA = mp4(200_000, 3);
const clipB = mp4(900, 11);
const slides = [fakeJpeg({ dateTaken: '2024:05:02 18:04:11' }), fakeJpeg(), fakeJpeg({ dateTaken: '2025:01:01 10:00:00' })];

function draft(): ManifestDraft {
  return {
    id: 'mem-1',
    createdAt: '2026-12-26T05:00:00.000Z',
    takenAt: null,
    caption: '',
    collection: null,
    app: { name: 'Melo Moment', version: '0.9.0', platform: 'test' },
    tracks: [
      {
        id: 't1', role: 'music', source: 'file', mime: 'audio/mpeg',
        sourceDurationMs: 30000, trimStartMs: 0, trimEndMs: 30000, startAtMs: 0, gain: 1, fadeInMs: 0, fadeOutMs: 0,
      },
    ],
  };
}

function memory() {
  const layout = coverLayout(slides, { type: 'first' });
  return writeMelo({
    image: layout.image,
    photos: layout.photos,
    audio: { t1: music },
    manifest: { ...draft(), ...layout.manifest },
    clips: [{ slide: 0, durationMs: 15000, data: clipA }, { slide: 2, durationMs: 3200.4, data: clipB }],
  }).bytes;
}

/** What versions up to 0.8.3 do on every edit: keep the unknown entry, drop the video's bytes. */
function resavedByOldVersion(bytes: Uint8Array, audio = music): Uint8Array {
  const m = readMelo(bytes)!;
  const written = writeMelo({
    image: m.image,
    photos: Object.fromEntries(m.manifest.photos.map((p) => [p.id, m.photoData(p.id)])),
    audio: { t1: audio },
    // Same number of characters, so it passes writeMelo and is swapped in below.
    manifest: { ...draft(), photos: m.manifest.photos.map(({ id, mime }) => ({ id, mime })), oldClips: m.manifest.clips } as ManifestDraft,
  }).bytes;
  return rename(written, '"oldClips"', '"clips"   ');
}

/** Changes text in the manifest and repairs its checksum. */
function rename(bytes: Uint8Array, from: string, to: string): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  const len = view.getUint32(out.length - 32 + 12, true);
  const start = out.length - 32 - len;
  const json = new TextDecoder().decode(out.subarray(start, start + len)).replace(from, to);
  const next = new TextEncoder().encode(json);
  if (next.length !== len) throw new Error('length changed');
  out.set(next, start);
  let c = 0xffffffff;
  for (const b of next) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  view.setUint32(out.length - 32 + 24, (c ^ 0xffffffff) >>> 0, true);
  return out;
}

const expectBoth = (bytes: Uint8Array) => {
  const m = readMelo(bytes)!;
  expect(m.clips.map((c) => [c.slide, c.durationMs])).toEqual([[0, 15000], [2, 3200]]);
  expect(bytesEqual(m.clips[0]!.data, clipA)).toBe(true);
  expect(bytesEqual(m.clips[1]!.data, clipB)).toBe(true);
  expect(slidesOf(m).map((s, i) => bytesEqual(s, slides[i]!))).toEqual([true, true, true]);
};

describe('short videos', () => {
  it('come back exactly as saved, with their slides', () => expectBoth(memory()));

  it('leave memories without videos as they were', () => {
    const { bytes, manifest } = writeMelo({ image: slides[0]!, audio: { t1: music }, manifest: draft() });
    expect('clips' in JSON.parse(JSON.stringify(manifest))).toBe(false);
    expect(readMelo(bytes)!.clips).toEqual([]);
  });

  it('stay when the title, the cover or the mark changes', () => {
    const named = updateMelo(memory(), (d) => ({ ...d, title: 'Goa' })).bytes;
    expectBoth(named);
    const covered = setCover(named, { type: 'photo', index: 2 }).bytes;
    expectBoth(covered);
    const marked = setCover(covered, { type: 'first' }, { marked: fakeJpeg() }).bytes;
    expectBoth(marked);
    expectBoth(setCover(marked, { type: 'first' }).bytes);
  });

  it('are ignored after an older version re-saved the memory', () => {
    const m = readMelo(resavedByOldVersion(memory()))!;
    expect(m.clips).toEqual([]);
    expect(m.manifest.clips).toBeUndefined();
    expect(slidesOf(m)).toHaveLength(3);
  });

  it('are ignored when other bytes are found in their place', () => {
    // A longer song now covers the place where the videos were.
    const m = readMelo(resavedByOldVersion(memory(), new Uint8Array(600_000).fill(9)))!;
    expect(m.clips).toEqual([]);
    expect(m.trackData('t1').length).toBe(600_000);
  });

  it('that are damaged leave the rest of the memory working', () => {
    const bytes = memory();
    const at = readMelo(bytes)!.manifest.clips![0]!;
    const start = readMelo(bytes)!.image.length + at.offset;
    bytes[start + at.length - 5]! ^= 0xff;
    expect(readMelo(bytes)!.clips.map((c) => c.slide)).toEqual([2]);
  });

  it('described wrongly leave the rest of the memory working', () => {
    const m = readMelo(rename(memory(), '"mime":"video/mp4"', '"mime":"video/xyz"'))!;
    expect(m.clips).toEqual([]);
    expect(m.manifest.tracks).toHaveLength(1);
  });

  it('can be recognised from their two ends only', () => {
    const c = readMelo(memory())!.manifest.clips![0]!;
    const tail = clipA.subarray(clipA.length - CLIP_CHECK_BYTES);
    expect(isClip(c, clipA.subarray(0, CLIP_CHECK_BYTES), tail)).toBe(true);
    expect(isClip(c, clipA.subarray(1, CLIP_CHECK_BYTES + 1), tail)).toBe(false);
  });

  it('must be MP4s of a slide that exists', () => {
    const base = { image: slides[0]!, audio: { t1: music }, manifest: draft() };
    expect(() => writeMelo({ ...base, clips: [{ slide: 0, durationMs: 1, data: concatBytes([music]) }] })).toThrow(/MP4/);
    expect(() => writeMelo({ ...base, clips: [{ slide: 1, durationMs: 1000, data: clipB }] })).toThrow(/doesn’t have/);
  });
});
