// Short videos: picking one from the gallery and making it ready for a memory. The phone cuts
// the chosen part, makes it smaller and gives back its first frame as the photo.

import { Directory, File, Paths } from 'expo-file-system';
import { MeloStore } from '../../modules/melo-store';
import { MAX_VIDEO_MS, type VideoFile } from './library';

/** A video as picked, kept while the editor is open so another part can be chosen. */
export interface VideoSource {
  uri: string;
  name: string;
  durationMs: number;
}

export interface VideoPart {
  startMs: number;
  endMs: number;
}

/** A slide's short video in the editor. */
export interface SlideVideo extends VideoFile {
  /** Its own sound, when it has any. */
  sound?: { uri: string; durationMs: number };
  /** Missing for a saved memory: only the part it kept is there. */
  source?: VideoSource & VideoPart;
}

export interface PreparedVideo {
  photo: { uri: string; width: number; height: number; takenAt: string | null };
  video: SlideVideo;
}

/**
 * How much of a video a player reads ahead. The files are on the phone, so a little is enough;
 * by default it is up to 130 MB each, and the app ran out of memory.
 */
export const SMALL_BUFFER = { preferredForwardBufferDuration: 4, minBufferForPlayback: 0.5, maxBufferBytes: 12 * 1024 * 1024 };

/** The part used when nobody chooses: the start, as long as a memory allows. */
export const firstPart = (durationMs: number): VideoPart => ({ startMs: 0, endMs: Math.min(durationMs, MAX_VIDEO_MS) });

export async function prepareVideo(source: VideoSource, part: VideoPart): Promise<PreparedVideo> {
  if (!MeloStore?.makeClip) throw new Error('Videos work in the Android app.');
  const made = await MeloStore.makeClip(source.uri, part.startMs, part.endMs);
  return {
    photo: { uri: made.photo, width: made.width, height: made.height, takenAt: filmedAt(made.date) },
    video: {
      uri: made.video,
      durationMs: made.durationMs,
      ...(made.sound ? { sound: { uri: made.sound, durationMs: made.soundMs } } : {}),
      source: { ...source, ...part },
    },
  };
}

/**
 * When a video was filmed, as photos give it: the phone's wall clock with its offset. Videos
 * store it in UTC, and cameras that don't know the date write 1904 or 1970.
 */
export function filmedAt(date: string | null): string | null {
  const m = date ? /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(date) : null;
  if (!m || Number(m[1]) < 1980) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  if (Number.isNaN(d.getTime())) return null;
  const two = (n: number) => String(Math.trunc(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const zone = `${off < 0 ? '-' : '+'}${two(Math.abs(off) / 60)}:${two(Math.abs(off) % 60)}`;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${zone}`;
}

/** Removes files made while choosing (videos are big). Only copies in the app's cache are ever passed here. */
export function removeCopies(uris: Iterable<string>): void {
  for (const uri of uris) {
    try {
      const f = new File(uri);
      if (uri.includes('/cache/') && f.exists) f.delete();
    } catch (e) {
      console.warn('Could not remove a video copy', e);
    }
  }
}

const OLD_MS = 12 * 60 * 60 * 1000;

/** Removes video copies left behind when the app was closed, or the gallery failed, while choosing. */
export function removeOldCopies(): void {
  for (const name of ['clips', 'ImagePicker']) {
    try {
      const dir = new Directory(Paths.cache, name);
      if (!dir.exists) continue;
      for (const f of dir.list()) {
        if (f instanceof File && (name === 'clips' || f.name.endsWith('.mp4')) && Date.now() - (f.modificationTime ?? 0) > OLD_MS) f.delete();
      }
    } catch (e) {
      console.warn('Could not tidy up video copies', e);
    }
  }
}
