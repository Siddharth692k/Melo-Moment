import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { missedReleases, parseRelease } from '../src';

const good = {
  version: '0.8.0',
  versionCode: 10,
  url: 'https://github.com/Siddharth692k/Melo-Moment/releases/download/v0.8.0/MeloMoment_v0.8.0.apk',
  size: 27_000_000,
  sha256: 'AB'.repeat(32),
  notes: ['Update inside the app'],
};

describe('version.json', () => {
  it('reads a release, ignoring fields it does not know', () => {
    expect(parseRelease({ ...good, later: true })).toEqual({ ...good, sha256: 'ab'.repeat(32), earlier: [] });
    expect(parseRelease({ ...good, notes: undefined })?.notes).toEqual([]);
  });

  it('refuses anything but an APK from the project’s own releases', () => {
    for (const url of [
      'http://github.com/Siddharth692k/Melo-Moment/releases/download/v0.8.0/a.apk',
      'https://github.com/someone/Melo-Moment/releases/download/v0.8.0/a.apk',
      'https://github.com.example.com/Siddharth692k/Melo-Moment/releases/download/v0.8.0/a.apk',
      'https://github.com/Siddharth692k/Melo-Moment/releases/download/v0.8.0/../../../../x/a.apk',
      'https://github.com/Siddharth692k/Melo-Moment/releases/download/v0.8.0/a.apk?x=1',
      'https://github.com/Siddharth692k/Melo-Moment/releases/download/v0.8.0/a.zip',
    ])
      expect(parseRelease({ ...good, url }), url).toBeNull();
  });

  it('refuses broken files', () => {
    for (const bad of [null, '<!doctype html>', {}, { ...good, sha256: 'abc' }, { ...good, versionCode: '10' }, { ...good, size: 0 }, { ...good, version: 'new' }])
      expect(parseRelease(bad)).toBeNull();
  });

  it('counts the versions someone missed, newest first', () => {
    const earlier = [
      { version: '0.6.2', versionCode: 8, notes: ['b'] },
      { version: '0.7.0', versionCode: 9, notes: ['a'], date: '2026-12-22' },
      { version: '0.7.0', versionCode: 9, notes: ['twice'] },
    ];
    const r = parseRelease({ ...good, earlier })!;
    expect(missedReleases(r, 10)).toEqual([]);
    expect(missedReleases(r, 9).map((x) => x.version)).toEqual(['0.8.0']);
    expect(missedReleases(r, 1).map((x) => x.version)).toEqual(['0.8.0', '0.7.0', '0.6.2']);
  });

  it('still updates when the list of earlier versions is broken', () => {
    expect(parseRelease({ ...good, earlier: [{ version: 5 }] })?.earlier).toEqual([]);
  });

  it('the website’s own file is valid', () => {
    const file = readFileSync(new URL('../../../website/version.json', import.meta.url), 'utf8');
    const raw = JSON.parse(file) as { versionCode: number; earlier: unknown[] };
    const r = parseRelease(raw);
    expect(r).not.toBeNull();
    expect(r!.earlier).toHaveLength(raw.earlier.length);
    expect(missedReleases(r!, 0)).toHaveLength(raw.earlier.length + 1);
  });
});
