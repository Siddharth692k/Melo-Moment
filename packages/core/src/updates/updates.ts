// In-app updates: the small website file (version.json) that says which version is the newest.

import { z } from 'zod';

/** An APK to download. */
export interface AppDownload {
  /** e.g. "0.8.0" */
  version: string;
  versionCode: number;
  /** The APK on the project's GitHub releases. */
  url: string;
  /** Bytes. */
  size: number;
  /** Lowercase hex. */
  sha256: string;
}

export interface AppRelease extends AppDownload {
  /** What's new, one short line each. */
  notes: string[];
  /** "2026-12-22" */
  date?: string;
  /** The versions before it, for showing what someone missed. */
  earlier: EarlierRelease[];
  /**
   * The release before this one, for going back. The same app with a higher versionCode, because
   * Android won't install a lower one over a newer app.
   */
  previous?: PreviousRelease;
}

export interface PreviousRelease extends AppDownload {
  /** The processor types it runs on. */
  abis: string[];
}

export interface EarlierRelease {
  version: string;
  versionCode: number;
  notes: string[];
  date?: string;
}

// Only the project's own releases: a wrong or changed file can't send the app anywhere else.
const APK_URL = /^https:\/\/github\.com\/Siddharth692k\/Melo-Moment\/releases\/download\/v\d[\d.]*\/\w[\w.-]*\.apk$/;

const about = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  versionCode: z.number().int().positive(),
  notes: z.array(z.string().trim().min(1).max(160)).max(6).default([]),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

const download = z.object({
  url: z.string().regex(APK_URL),
  size: z.number().int().positive().max(300 * 1024 * 1024),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .transform((s) => s.toLowerCase()),
});

const schema = about.extend({
  ...download.shape,
  // Only for show: a mistake here mustn't stop the update.
  earlier: z.array(about).catch([]),
  // The same: without it there is only no way back.
  previous: about
    .pick({ version: true, versionCode: true })
    .extend({ ...download.shape, abis: z.array(z.string()).min(1) })
    .optional()
    .catch(undefined),
});

/** The release described by version.json, or null when it isn't valid. */
export function parseRelease(raw: unknown): AppRelease | null {
  const r = schema.safeParse(raw);
  if (!r.success) return null;
  const { previous, ...release } = r.data;
  return previous && previous.versionCode > release.versionCode && compareVersions(previous.version, release.version) < 0 ? { ...release, previous } : release;
}

/** Below 0 when `a` is the older version. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
}

/** The way back for a phone that has `current` (its versionCode), or null when there is none. */
export function wayBack(newest: AppRelease, current: number, abis: readonly string[]): PreviousRelease | null {
  const p = newest.previous;
  return p && newest.versionCode === current && p.abis.some((a) => abis.includes(a)) ? p : null;
}

/**
 * Every version newer than the one on the phone, newest first. Its length is how far behind it is.
 * Compared by name: a phone that went back has a high versionCode.
 */
export function missedReleases(newest: AppRelease, current: string): EarlierRelease[] {
  const seen = new Set<number>();
  return [newest, ...newest.earlier]
    .filter((r) => compareVersions(r.version, current) > 0 && r.versionCode <= newest.versionCode && !seen.has(r.versionCode) && seen.add(r.versionCode))
    .sort((a, b) => b.versionCode - a.versionCode);
}
