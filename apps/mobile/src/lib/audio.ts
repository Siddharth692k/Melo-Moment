import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { MeloStore } from '../../modules/melo-store';

const MIME_BY_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  webm: 'audio/webm',
  amr: 'audio/amr',
};

const EXT_BY_MIME: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/webm': 'webm',
  'audio/amr': 'amr',
};

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

/** Best guess of an audio file's MIME type from what the picker said and its name. */
export function audioMime(name: string, reported?: string | null): string {
  if (reported && reported.startsWith('audio/') && reported !== 'audio/*') return reported;
  return MIME_BY_EXT[extensionOf(name)] ?? 'audio/mpeg';
}

export function audioExtension(mime: string): string {
  return EXT_BY_MIME[mime] ?? 'bin';
}

/** "Song name.mp3" → "Song name" */
export function titleFromFileName(name: string): string {
  const i = name.lastIndexOf('.');
  return (i > 0 ? name.slice(0, i) : name).replace(/[_]+/g, ' ').trim() || 'Untitled';
}

/** Loads an audio file just long enough to read its duration. */
export function probeDurationMs(uri: string, timeoutMs = 10_000): Promise<number> {
  return new Promise((resolve, reject) => {
    const player = createAudioPlayer(uri);
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sub.remove();
      player.remove();
      fn();
    };
    const timer = setTimeout(
      () => done(() => reject(new Error(CANT_OPEN))),
      timeoutMs,
    );
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.isLoaded && s.duration > 0) done(() => resolve(Math.round(s.duration * 1000)));
    });
  });
}

const CANT_OPEN = "This audio file couldn't be opened. Try an MP3, M4A or WAV file.";

/**
 * Makes a picked audio file ready to trim and save: reads its length, and when it can't be
 * read (raw ".aac" files have no index, so players can't tell their length or seek in them),
 * copies the sound into an M4A first, without re-encoding.
 */
export async function openAudio(uri: string, name: string, mimeType: string | null): Promise<{ uri: string; mime: string; durationMs: number }> {
  const mime = audioMime(name, mimeType);
  const rawAac = mime === 'audio/aac' || mime === 'audio/aacp' || extensionOf(name) === 'aac';
  if (!rawAac) {
    try {
      return { uri, mime, durationMs: await probeDurationMs(uri, 8_000) };
    } catch (e) {
      if (!MeloStore?.remuxToM4a) throw e;
    }
  }
  if (!MeloStore?.remuxToM4a) throw new Error(CANT_OPEN);
  const out = new File(Paths.cache, `song-m4a-${Date.now()}.m4a`);
  let ok = false;
  try {
    ok = await MeloStore.remuxToM4a(uri, out.uri);
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(CANT_OPEN);
  return { uri: out.uri, mime: 'audio/mp4', durationMs: await probeDurationMs(out.uri) };
}
