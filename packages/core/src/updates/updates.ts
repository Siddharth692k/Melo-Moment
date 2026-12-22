// In-app updates: the small website file (version.json) that says which version is the newest.

import { z } from 'zod';

export interface AppRelease {
  /** e.g. "0.8.0" */
  version: string;
  versionCode: number;
  /** The APK on the project's GitHub releases. */
  url: string;
  /** Bytes. */
  size: number;
  /** Lowercase hex. */
  sha256: string;
  /** What's new, one short line each. */
  notes: string[];
  /** "2026-12-22" */
  date?: string;
  /** The versions before it, for showing what someone missed. */
  earlier: EarlierRelease[];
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

const schema = about.extend({
  url: z.string().regex(APK_URL),
  size: z.number().int().positive().max(300 * 1024 * 1024),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .transform((s) => s.toLowerCase()),
  // Only for show: a mistake here mustn't stop the update.
  earlier: z.array(about).catch([]),
});

/** The release described by version.json, or null when it isn't valid. */
export function parseRelease(raw: unknown): AppRelease | null {
  const r = schema.safeParse(raw);
  return r.success ? r.data : null;
}

/** Every version newer than the one on the phone, newest first. Its length is how far behind it is. */
export function missedReleases(newest: AppRelease, current: number): EarlierRelease[] {
  const seen = new Set<number>();
  return [newest, ...newest.earlier]
    .filter((r) => r.versionCode > current && r.versionCode <= newest.versionCode && !seen.has(r.versionCode) && seen.add(r.versionCode))
    .sort((a, b) => b.versionCode - a.versionCode);
}
