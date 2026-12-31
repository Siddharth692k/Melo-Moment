// One song for a whole collection, played over a slideshow of its memories ("Play
// collection"). The song is copied into the app's private storage, so it keeps working if
// the original moves; the list lives in collection-songs.json next to it.
import type { TrackCredit } from '@melo/core';
import * as DocumentPicker from 'expo-document-picker';
import { onePicker } from './one-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { inPieces, writeAll } from './big-files';
import { Platform } from 'react-native';
import { openAudio, titleFromFileName } from './audio';
import { downloadFreeTrack, type FreeTrack } from './free-music';
import { privateDir } from './storage-paths';
import { MeloStore, type PhoneSong } from '../../modules/melo-store';

export interface CollectionSong {
  uri: string;
  title: string;
  artist?: string;
  credit?: TrackCredit;
  mime: string;
  durationMs: number;
}

type Saved = Record<string, CollectionSong>;

const songsDir = () => {
  const d = new Directory(privateDir(), 'collection-songs');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
};
const indexFile = () => new File(privateDir(), 'collection-songs.json');

function load(): Saved {
  if (Platform.OS === 'web') return {};
  try {
    const f = indexFile();
    return f.exists ? (JSON.parse(f.textSync()) as Saved) : {};
  } catch {
    return {};
  }
}

function save(s: Saved) {
  if (Platform.OS !== 'web') indexFile().writeSync(JSON.stringify(s));
}

function removeFile(uri: string | undefined) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}

/**
 * Restoring a backup: its collection songs are added (this phone's own win). The saved paths
 * belong to the old phone, so each song is pointed at the same file name in this phone's
 * collection-songs folder, where the backup puts the songs.
 */
export function mergeCollectionSongsBackup(bytes: Uint8Array): void {
  let incoming: Saved;
  try {
    incoming = JSON.parse(new TextDecoder().decode(bytes)) as Saved;
  } catch {
    return;
  }
  const here = load();
  for (const [folder, song] of Object.entries(incoming)) {
    if (here[folder]) continue;
    const name = song.uri.split('/').pop();
    if (!name) continue;
    here[folder] = { ...song, uri: new File(songsDir(), name).uri };
  }
  save(here);
}

export function getCollectionSong(folder: string): CollectionSong | null {
  const song = load()[folder];
  return song && new File(song.uri).exists ? song : null;
}

export function removeCollectionSong(folder: string): void {
  const s = load();
  removeFile(s[folder]?.uri);
  delete s[folder];
  save(s);
}

/** Keeps the song with a renamed collection. */
export function renameCollectionSong(from: string, to: string): void {
  const s = load();
  if (!s[from]) return;
  s[to] = s[from];
  delete s[from];
  save(s);
}

/** Opens an audio file (raw AAC included), copies it in, and makes it the collection's song. */
async function keep(folder: string, uri: string, name: string, mime: string | null, title: string, extra: { artist?: string; credit?: TrackCredit } = {}) {
  const opened = await openAudio(uri, name, mime);
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(opened.uri)?.[1] ?? 'm4a').toLowerCase();
  const out = new File(songsDir(), `${Date.now()}.${ext}`);
  new File(opened.uri).copySync(out);
  const s = load();
  removeFile(s[folder]?.uri);
  s[folder] = { uri: out.uri, title, ...extra, mime: opened.mime, durationMs: opened.durationMs };
  save(s);
  return s[folder]!;
}

export async function songFromPhone(folder: string, p: PhoneSong): Promise<CollectionSong> {
  const bytes = await inPieces(p.size || (await MeloStore!.size(p.uri)), (at, n) => MeloStore!.readRange(p.uri, at, n));
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(p.name)?.[1] ?? 'mp3').toLowerCase();
  const tmp = new File(Paths.cache, `song-collection-${Date.now()}.${ext}`);
  writeAll(tmp, bytes);
  try {
    return await keep(folder, tmp.uri, p.name, p.mime, p.title, p.category === 'music' && p.artist ? { artist: p.artist } : {});
  } finally {
    removeFile(tmp.uri);
  }
}

export async function songFromFreeMusic(folder: string, t: FreeTrack): Promise<CollectionSong> {
  const file = await downloadFreeTrack(t);
  return keep(folder, file.uri, `${t.title}.${t.ext}`, t.mime, t.title, { ...(t.artist ? { artist: t.artist } : {}), credit: t.credit });
}

/** The system file picker; null when cancelled. */
export async function songFromFiles(folder: string): Promise<CollectionSong | null> {
  const result = await onePicker(() => DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true }));
  const a = !result || result.canceled ? undefined : result.assets[0];
  if (!a) return null;
  return keep(folder, a.uri, a.name, a.mimeType ?? null, titleFromFileName(a.name));
}
