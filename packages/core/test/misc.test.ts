import { describe, expect, it } from 'vitest';
import {
  buildExportPlan,
  duckFactorAt,
  fromBase64,
  gainAt,
  meloFileName,
  mixDurationMs,
  planVideoSlides,
  onThisDay,
  readDateTaken,
  withDateTaken,
  reconcile,
  sanitizeFolderName,
  searchMemories,
  sourcePositionMs,
  toBase64,
  uniqueFolderName,
  upcomingReminders,
  utf8Decode,
  utf8Encode,
  type TimelineTrack,
} from '../src';
import { fakeJpeg } from './fixtures';

describe('bytes', () => {
  it('utf8 and base64 round-trip', () => {
    const s = 'Amma’s birthday 🎂 — மகிழ்ச்சி';
    expect(utf8Decode(utf8Encode(s))).toBe(s);
    expect(utf8Encode(s)).toEqual(new Uint8Array(Buffer.from(s, 'utf8')));
    for (const n of [0, 1, 2, 3, 4, 31]) {
      const b = new Uint8Array(n).map((_, i) => (i * 37) & 0xff);
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(fromBase64(toBase64(b))).toEqual(b);
    }
  });
});

describe('exif', () => {
  it('reads date taken with offset', () => {
    expect(readDateTaken(fakeJpeg({ dateTaken: '2024:05:02 18:04:11', offset: '+05:30' }))).toBe('2024-05-02T18:04:11+05:30');
  });
  it('reads date taken without offset', () => {
    expect(readDateTaken(fakeJpeg({ dateTaken: '2019:12:31 23:59:59' }))).toBe('2019-12-31T23:59:59');
  });
  it('returns null without a date or for placeholder dates', () => {
    expect(readDateTaken(fakeJpeg())).toBeNull();
    expect(readDateTaken(fakeJpeg({ dateTaken: '0000:00:00 00:00:00' }))).toBeNull();
  });
});

describe('collections', () => {
  it('makes names safe for every platform', () => {
    expect(sanitizeFolderName('Goa: 2024 / Beach')).toBe('Goa 2024 Beach');
    expect(sanitizeFolderName('  trip...  ')).toBe('trip');
    expect(sanitizeFolderName('CON')).toBe('CON collection');
    expect(sanitizeFolderName('???')).toBe('Untitled');
    expect(sanitizeFolderName('.hidden')).toBe('hidden');
  });

  it('avoids clashes case-insensitively', () => {
    expect(uniqueFolderName('Goa 2024', ['goa 2024', 'Goa 2024 (2)'])).toBe('Goa 2024 (3)');
  });

  it('names files from the local time', () => {
    const d = new Date(2026, 11, 11, 10, 30, 0);
    expect(meloFileName(d)).toBe('MeloMoment_20261211_103000.jpg');
    expect(meloFileName(d, ['MeloMoment_20261211_103000.jpg'])).toBe('MeloMoment_20261211_103000_2.jpg');
  });

  it('reconciles changes made in the file manager', () => {
    const r = reconcile(
      [
        { id: 'a', relPath: 'Goa 2024/a.jpg' },
        { id: 'b', relPath: 'b.jpg' },
        { id: 'gone', relPath: 'x.jpg' },
      ],
      [
        { relPath: 'Goa 2024\\a.jpg', meloId: 'a' }, // unchanged (Windows separators)
        { relPath: 'Beach/b renamed.jpg', meloId: 'b' }, // moved + renamed
        { relPath: 'Beach/b copy.jpg', meloId: 'b' }, // copied
        { relPath: 'new.jpg', meloId: 'n' }, // copied in
        { relPath: 'Beach/plain.jpg', meloId: null },
      ],
    );
    expect(r.moved).toHaveLength(1);
    expect(r.moved[0]!.id).toBe('b');
    expect(r.duplicates).toHaveLength(1);
    expect(r.added).toEqual([{ id: 'n', relPath: 'new.jpg' }]);
    expect(r.plain).toEqual(['Beach/plain.jpg']);
    expect(r.missing).toEqual(['gone']);
    expect(r.folders).toEqual(['Beach', 'Goa 2024']);
  });
});

describe('timeline', () => {
  const music: TimelineTrack = { id: 'm', role: 'music', trimStartMs: 72000, trimEndMs: 102000, startAtMs: 0, gain: 0.6, fadeInMs: 1000, fadeOutMs: 2000 };
  const voice: TimelineTrack = { id: 'v', role: 'voice', trimStartMs: 0, trimEndMs: 10000, startAtMs: 5000, gain: 1, fadeInMs: 0, fadeOutMs: 0 };
  const tracks = [music, voice];

  it('computes duration and source positions', () => {
    expect(mixDurationMs(tracks)).toBe(30000);
    expect(sourcePositionMs(music, 1000)).toBe(73000);
    expect(sourcePositionMs(voice, 4000)).toBeNull();
  });

  it('fades and ducks music under the voice', () => {
    expect(gainAt(tracks, music, 500)).toBeCloseTo(0.3); // half-way through fade-in
    expect(gainAt(tracks, music, 3000)).toBeCloseTo(0.6);
    expect(duckFactorAt(tracks, 8000)).toBeCloseTo(0.3);
    expect(gainAt(tracks, music, 8000)).toBeCloseTo(0.18);
    expect(duckFactorAt(tracks, 4875)).toBeCloseTo(0.65); // ramping down
    expect(gainAt(tracks, music, 29000)).toBeCloseTo(0.3); // half-way through fade-out
    expect(gainAt(tracks, voice, 8000)).toBe(1);
  });

  it('builds one export plan for every platform', () => {
    const plan = buildExportPlan({ tracks, caption: ' Goa ', image: { width: 4000, height: 3001 } }, { burnCaption: true });
    expect(plan.durationMs).toBe(30000);
    expect(plan.video).toEqual({ width: 1080, height: 810, fps: 1 });
    expect(plan.tracks.find((t) => t.id === 'm')!.duck).toEqual([{ fromMs: 5000, toMs: 15000 }]);
    expect(plan.caption).toBe('Goa');
  });
});

describe('on this day', () => {
  const mems = [
    { id: '1', takenAt: '2024-05-02T18:04:11+05:30', createdAt: '2026-01-01T00:00:00Z', caption: 'Goa sunset' },
    { id: '2', takenAt: '2021-05-02T09:00:00', createdAt: '2026-01-01T00:00:00Z', caption: 'Hidden', locked: true },
    { id: '3', takenAt: '2026-05-02T09:00:00', createdAt: '2026-05-02T00:00:00Z' }, // this year: not a memory yet
    { id: '4', takenAt: '2020-02-29T12:00:00', createdAt: '2026-01-01T00:00:00Z', caption: 'Leap day' },
  ];

  it('groups by year, most recent first', () => {
    const g = onThisDay(mems, new Date(2026, 4, 2));
    expect(g.map((x) => [x.year, x.yearsAgo])).toEqual([[2024, 2], [2021, 5]]);
  });

  it('shows Feb 29 memories on Feb 28 in other years', () => {
    expect(onThisDay(mems, new Date(2027, 1, 28))[0]!.memories[0]!.id).toBe('4');
    expect(onThisDay(mems, new Date(2028, 1, 28))).toEqual([]);
  });

  it('reminders never reveal locked captions', () => {
    const r = upcomingReminders([mems[1]!], new Date(2026, 4, 1), { days: 3 });
    expect(r).toHaveLength(1);
    expect(r[0]!.date).toBe('2026-05-02');
    expect(r[0]!.body).toBe('You have a locked memory from this day.');
    expect(r[0]!.body).not.toContain('Hidden');
    const r2 = upcomingReminders(mems, new Date(2026, 4, 2), { days: 1 });
    expect(r2[0]!.body).toContain('Goa sunset');
  });

  it('search skips locked memories', () => {
    expect(searchMemories(mems, 'hid')).toEqual([]);
    expect(searchMemories(mems, 'GOA').map((m) => m.id)).toEqual(['1']);
  });
});

describe('withDateTaken', () => {
  const bare = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  it('writes a date readDateTaken reads back', () => {
    for (const t of ['2024-05-02T18:04:11', '2024-05-02T18:04:11+05:30']) expect(readDateTaken(withDateTaken(bare, t))).toBe(t);
  });
  it('leaves a JPEG alone without a date, or when it already has one', () => {
    expect(withDateTaken(bare, null)).toBe(bare);
    const dated = withDateTaken(bare, '2024-05-02T18:04:11');
    expect(withDateTaken(dated, '2020-01-01T00:00:00')).toBe(dated);
  });
});

describe('slides of a shared video', () => {
  const total = (p: { durationMs: number }[]) => p.reduce((a, b) => a + b.durationMs, 0);
  const own = (startAtMs: number, trimStartMs: number, trimEndMs: number): TimelineTrack => ({
    id: 'v', role: 'voice', trimStartMs, trimEndMs, startAtMs, gain: 1, fadeInMs: 0, fadeOutMs: 0,
  });

  it('shares the time evenly between photos', () => {
    expect(planVideoSlides(30_000, [{}, {}, {}])).toEqual([0, 1, 2].map((slide) => ({ slide, durationMs: 10_000 })));
    expect(planVideoSlides(0, [{}])).toEqual([]);
    expect(planVideoSlides(1000, [])).toEqual([]);
  });

  it('plays a video through once and gives the photos the rest', () => {
    expect(planVideoSlides(30_000, [{}, { videoMs: 15_000 }, {}])).toEqual([
      { slide: 0, durationMs: 7500 },
      { slide: 1, durationMs: 15_000, fromMs: 0 },
      { slide: 2, durationMs: 7500 },
    ]);
  });

  it('keeps photos on screen when the sound is short', () => {
    const p = planVideoSlides(12_000, [{}, { videoMs: 15_000 }]);
    expect(p).toEqual([{ slide: 0, durationMs: 3000 }, { slide: 1, durationMs: 9000, fromMs: 0 }]);
  });

  it('repeats videos when there is nothing else to show', () => {
    const p = planVideoSlides(40_000, [{ videoMs: 15_000 }]);
    expect(p.map((x) => x.durationMs)).toEqual([15_000, 15_000, 10_000]);
    expect(p.every((x) => x.fromMs === 0)).toBe(true);
  });

  it('keeps a video in step with its own sound', () => {
    expect(planVideoSlides(10_000, [{ videoMs: 10_000, sound: own(0, 2000, 10_000) }])[0]).toEqual({ slide: 0, durationMs: 8000, fromMs: 2000 });
    // The sound started with the memory, 3 s before its slide comes up.
    expect(planVideoSlides(15_000, [{}, { videoMs: 15_000, sound: own(0, 0, 15_000) }])[1]).toEqual({ slide: 1, durationMs: 12_000, fromMs: 3000 });
    // It is over by then: the video starts from the beginning.
    expect(planVideoSlides(60_000, [{}, { videoMs: 10_000, sound: own(0, 0, 10_000) }])[1]).toEqual({ slide: 1, durationMs: 10_000, fromMs: 0 });
  });

  it('always fills the whole sound, whatever the lengths', () => {
    for (const d of [150, 900, 4321, 61_007, 200_050])
      for (const slides of [[{ videoMs: 50 }], [{ videoMs: 1033 }], [{}, { videoMs: 333 }, {}], [{ videoMs: 15_000, sound: own(100, 0, 15_000) }, { videoMs: 701 }, {}, {}]]) {
        const p = planVideoSlides(d, slides);
        expect(total(p)).toBeCloseTo(d, 3);
        expect(p.every((x) => x.durationMs > 0)).toBe(true);
      }
  });
});
