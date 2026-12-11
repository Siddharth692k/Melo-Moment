// Share a memory through the phone's share sheet (Drive, Gmail, WhatsApp as a document,
// Nearby Share…). The Melo photo is sent byte for byte, so its song stays inside.
//
// The file is first copied to a private cache folder with a friendly name, because the
// share sheet needs a file:// path (Android library files are content:// URIs) and the
// name is what the receiving app shows and saves.

import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { storeFor, type Memory } from './library';

function shareDir(): Directory {
  const d = new Directory(Paths.cache, 'share');
  if (d.exists) d.delete(); // old shared copies aren't needed any more
  d.create({ intermediates: true, idempotent: true });
  return d;
}

/** "Goa, last sunset of the trip!" → "Goa last sunset of the trip.jpg" */
export function shareFileName(m: Memory): string {
  const base = (m.caption || m.manifest.tracks.find((t) => t.title)?.title || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/[,.!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();
  return `${base || m.file.name.replace(/\.jpe?g$/i, '') || 'Melo Moment'}.jpg`;
}

export async function shareMemory(m: Memory): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
  const store = storeFor(m.file);
  const size = await store.size(m.file);
  const bytes = await store.readRange(m.file, 0, size);
  const out = new File(shareDir(), shareFileName(m));
  out.create();
  out.writeSync(bytes);
  await Sharing.shareAsync(out.uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Share memory' });
}
