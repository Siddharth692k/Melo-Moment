import type { TrackCredit } from '@melo/core';
import { File, Paths } from 'expo-file-system';

/**
 * Free music: openly licensed songs and sounds from online libraries.
 *
 * Each library is a MusicSource; search() asks every source and merges the results, so
 * another library (Jamendo directly, Internet Archive…) can be added later as one more source.
 *
 * Only licences that allow using, trimming and sharing the music, even commercially, are
 * asked for: CC0, public domain, CC BY and CC BY-SA. Every track carries its credit, which
 * is saved inside the memory and shown on the player.
 */

export interface FreeTrack {
  /** Unique across sources, e.g. "openverse:5db1…" */
  id: string;
  title: string;
  artist: string;
  /** 0 when the library doesn't say. */
  durationMs: number;
  /** The audio file itself. */
  audioUrl: string;
  /** File extension for the download, e.g. "mp3". */
  ext: string;
  mime: string;
  credit: TrackCredit;
}

export interface SearchPage {
  items: FreeTrack[];
  /** True if asking for the next page may return more. */
  hasMore: boolean;
}

export interface MusicSource {
  id: string;
  /** Shown in the picker's footer, e.g. "Openverse". */
  name: string;
  search(query: string, page: number, signal?: AbortSignal): Promise<SearchPage>;
}

export class FreeMusicError extends Error {
  override name = 'FreeMusicError';
}

/** Identifies the app to the libraries (no personal details). */
const USER_AGENT = 'MeloMoment/0.1 (+https://melo-moment.pages.dev)';
const PAGE_SIZE = 20;
/** Longer pieces (hour-long recordings) aren't what a memory needs, and are slow to download. */
const MAX_DURATION_MS = 20 * 60_000;

// ---- Openverse ----------------------------------------------------------------

const PROVIDERS: Record<string, string> = {
  jamendo: 'Jamendo',
  freesound: 'Freesound',
  wikimedia_audio: 'Wikimedia Commons',
  ccmixter: 'ccMixter',
};

function licenseName(license: string, version: string | null | undefined): string {
  if (license === 'cc0') return 'CC0';
  if (license === 'pdm') return 'Public domain';
  return `CC ${license.toUpperCase()}${version ? ` ${version}` : ''}`;
}

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
};

/** Jamendo says "mp32" (its 192 kbps MP3); everything else is a plain extension. */
function extensionOf(filetype: string | null | undefined, url: string): string {
  const t = (filetype ?? '').toLowerCase();
  if (t.startsWith('mp3')) return 'mp3';
  if (t && MIME[t]) return t;
  const fromUrl = /\.([a-z0-9]{2,5})(?:$|\?)/i.exec(url)?.[1]?.toLowerCase();
  return fromUrl && MIME[fromUrl] ? fromUrl : 'mp3';
}

interface OpenverseAudio {
  id: string;
  title: string | null;
  creator: string | null;
  url: string | null;
  foreign_landing_url: string | null;
  license: string;
  license_version: string | null;
  license_url: string | null;
  source: string;
  provider: string;
  filetype: string | null;
  duration: number | null;
  mature: boolean;
}

/**
 * Openverse (WordPress): one search over Jamendo songs, Freesound sounds and Wikimedia
 * Commons recordings. No key needed (1,000 searches a day per phone).
 */
export const openverse: MusicSource = {
  id: 'openverse',
  name: 'Openverse',
  async search(query, page, signal) {
    // No words: list songs (Jamendo music) to start from.
    const words = query.trim();
    const params = new URLSearchParams({
      ...(words ? { q: words } : { category: 'music' }),
      license: 'cc0,pdm,by,by-sa',
      page_size: String(PAGE_SIZE),
      page: String(page),
      mature: 'false',
    });
    let res: Response;
    try {
      res = await fetch(`https://api.openverse.org/v1/audio/?${params}`, { headers: { 'User-Agent': USER_AGENT }, signal });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new FreeMusicError('Can’t reach the free music library. Check your internet connection.');
    }
    if (res.status === 429) throw new FreeMusicError('Too many searches for now. Try again in a little while.');
    // Openverse answers past its last page with an error; that just means there's nothing more.
    if (res.status === 400 && page > 1) return { items: [], hasMore: false };
    if (!res.ok) throw new FreeMusicError(`The free music library didn’t answer (${res.status}). Try again later.`);
    const body = (await res.json()) as { page_count?: number; results?: OpenverseAudio[] };
    const items = (body.results ?? [])
      .filter((r) => r.url && !r.mature && (r.duration ?? 0) <= MAX_DURATION_MS)
      .map((r): FreeTrack => {
        const ext = extensionOf(r.filetype, r.url!);
        return {
          id: `openverse:${r.id}`,
          title: (r.title ?? '').trim() || 'Untitled',
          artist: (r.creator ?? '').trim(),
          durationMs: r.duration ?? 0,
          audioUrl: r.url!,
          ext,
          mime: MIME[ext] ?? 'audio/mpeg',
          credit: {
            license: licenseName(r.license, r.license_version),
            ...(r.license_url ? { licenseUrl: r.license_url } : {}),
            ...(r.foreign_landing_url ? { sourceUrl: r.foreign_landing_url } : {}),
            provider: PROVIDERS[r.source] ?? PROVIDERS[r.provider] ?? r.provider,
          },
        };
      });
    return { items, hasMore: page < (body.page_count ?? 0) };
  },
};

/** Every library the Free music tab searches. Add another source here. */
export const SOURCES: MusicSource[] = [openverse];

/** Searches every source and interleaves their results (one from each in turn). */
export async function searchFreeMusic(query: string, page: number, signal?: AbortSignal): Promise<SearchPage> {
  const settled = await Promise.allSettled(SOURCES.map((s) => s.search(query, page, signal)));
  const pages = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (pages.length === 0) {
    const first = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    throw first?.reason ?? new FreeMusicError('The free music library didn’t answer.');
  }
  const items: FreeTrack[] = [];
  const seen = new Set<string>();
  for (let i = 0; pages.some((p) => i < p.items.length); i++) {
    for (const p of pages) {
      const t = p.items[i];
      if (t && !seen.has(t.audioUrl)) {
        seen.add(t.audioUrl);
        items.push(t);
      }
    }
  }
  return { items, hasMore: pages.some((p) => p.hasMore) };
}

/** Downloads a track into the cache (cleared on start-up after an hour, like other song copies). */
export async function downloadFreeTrack(t: FreeTrack): Promise<File> {
  const to = new File(Paths.cache, `song-free-${t.id.replace(/[^a-z0-9]/gi, '').slice(-16)}.${t.ext}`);
  if (to.exists) to.delete();
  try {
    return await File.downloadFileAsync(t.audioUrl, to, { headers: { 'User-Agent': USER_AGENT }, idempotent: true });
  } catch {
    throw new FreeMusicError(`Couldn’t download “${t.title}”. Check your internet connection and try again.`);
  }
}

/** One line for the player and the picker: "by Sam Lee, CC BY 4.0, Jamendo". */
export function creditLine(artist: string | undefined, credit: TrackCredit): string {
  return [artist ? `by ${artist}` : null, credit.license, credit.provider].filter(Boolean).join(', ');
}

/** Moods to start from before typing anything. */
export const SUGGESTIONS = ['Happy', 'Calm', 'Love', 'Piano', 'Acoustic', 'Birthday', 'Travel', 'Rain', 'Ocean', 'Lo-fi'];
