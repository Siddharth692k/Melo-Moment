// Saved voice notes (ARCHITECTURE.md §4: <app data>/recordings). They live in the
// private app area and can be attached to any number of memories; attaching copies the
// audio into the Melo photo, so deleting a recording never breaks a memory.

import * as Crypto from 'expo-crypto';
import { Directory, File } from 'expo-file-system';
import { privateDir } from './storage-paths';

export interface Recording {
  id: string;
  uri: string;
  title: string;
  durationMs: number;
  createdAt: string;
  mime: string;
}

interface IndexFile {
  version: 1;
  recordings: Omit<Recording, 'uri'>[];
}

function dir(): Directory {
  const d = new Directory(privateDir(), 'recordings');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

const indexFile = () => new File(dir(), 'recordings.json');
const audioFile = (id: string) => new File(dir(), `${id}.m4a`);

function load(): IndexFile {
  try {
    const f = indexFile();
    if (f.exists) {
      const data = JSON.parse(f.textSync()) as IndexFile;
      if (data?.version === 1 && Array.isArray(data.recordings)) return data;
    }
  } catch (e) {
    console.warn('recordings.json unreadable', e);
  }
  return { version: 1, recordings: [] };
}

function save(data: IndexFile) {
  const f = indexFile();
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(data, null, 2));
}

/** Newest first. Entries whose audio file is missing are left out. */
export function listRecordings(): Recording[] {
  return load()
    .recordings.map((r) => ({ ...r, uri: audioFile(r.id).uri }))
    .filter((r) => new File(r.uri).exists)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** "Voice note · 11 Dec, 18:04" */
function defaultTitle(d: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n: number) => String(n).padStart(2, '0');
  return `Voice note · ${d.getDate()} ${months[d.getMonth()]}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Keeps a finished recording (moves it out of the recorder's temporary file). */
export function addRecording(tempUri: string, durationMs: number): Recording {
  const id = Crypto.randomUUID();
  const target = audioFile(id);
  new File(tempUri).copySync(target);
  const now = new Date();
  const rec = { id, title: defaultTitle(now), durationMs, createdAt: now.toISOString(), mime: 'audio/mp4' };
  const data = load();
  data.recordings.push(rec);
  save(data);
  return { ...rec, uri: target.uri };
}

export function deleteRecording(id: string): void {
  const f = audioFile(id);
  if (f.exists) f.delete();
  const data = load();
  data.recordings = data.recordings.filter((r) => r.id !== id);
  save(data);
}
