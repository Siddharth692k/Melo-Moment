// "Share as video": a memory as an MP4 that plays anywhere (WhatsApp, Instagram, status…).
//
// The photos and short videos become slides for the length of the sound, and the sound is mixed exactly as
// the player plays it: each track trimmed and placed at its start, with fades, its own
// volume and the song dipping under a voice note (the same gainAt() the player uses).
// The encoding itself is native (Media3 Transformer, VideoExporter.kt).

import { gainAt, mixDurationMs, planVideoSlides, trackEndMs, type TimelineTrack } from '@melo/core';
import { Directory, File, Paths } from 'expo-file-system';
import { extractClip, extractPhoto, extractTrack, photoIds, type Memory, type VideoFile } from './library';
import { shareFileName } from './share';
import { MeloStore } from '../../modules/melo-store';

export const VIDEO_SUPPORTED = !!MeloStore?.exportVideo;

/** Volume points every 20 ms over the track's clip (ms from the clip's start, gain 0..1). */
function envelope(all: TimelineTrack[], t: TimelineTrack): [number, number][] {
  const STEP = 20;
  const points: [number, number][] = [];
  const end = trackEndMs(t);
  for (let at = t.startAtMs; at < end; at += STEP) points.push([at - t.startAtMs, round(gainAt(all, t, at))]);
  points.push([end - t.startAtMs, round(gainAt(all, t, end - 1))]);
  // Keep only where the line bends: the ends of each flat run.
  return points.filter((p, i) => i === 0 || i === points.length - 1 || p[1] !== points[i - 1]![1] || p[1] !== points[i + 1]![1]);
}

const round = (g: number) => Math.round(g * 1000) / 1000;

function videoDir(): Directory {
  const d = new Directory(Paths.cache, 'video');
  if (d.exists) d.delete(); // the last video isn't needed any more
  d.create({ intermediates: true, idempotent: true });
  return d;
}

/** Makes the MP4 and returns its file address. Rejects with "cancelled" if cancelVideo() stops it. */
export async function makeMemoryVideo(m: Memory, onProgress: (percent: number) => void): Promise<string> {
  if (!MeloStore?.exportVideo) throw new Error('Videos can’t be made on this device.');
  const tracks = m.manifest.tracks as TimelineTrack[];
  const durationMs = mixDurationMs(tracks);
  if (durationMs <= 0) throw new Error('This memory has no sound to put in a video.');

  const photos = await Promise.all(photoIds(m).map((id) => extractPhoto(m, id)));
  // One at a time: they are big. A slide whose video can't be read is its photo.
  const clips: (VideoFile | null)[] = [];
  for (let slide = 0; slide < photos.length; slide++) clips.push(await extractClip(m, slide));
  const pieces = planVideoSlides(
    durationMs,
    clips.map((c, slide) => ({ videoMs: c?.durationMs, sound: tracks[m.manifest.tracks.findIndex((t) => t.ofClip === slide)] })),
  ).map(({ slide, durationMs: ms, fromMs }) => ({
    uri: fromMs === undefined ? photos[slide]! : clips[slide]!.uri,
    durationMs: Math.round(ms),
    ...(fromMs === undefined ? {} : { fromMs: Math.round(fromMs) }),
  }));
  const audio = await Promise.all(
    m.manifest.tracks.map(async (t) => ({
      uri: await extractTrack(m, t.id),
      trimStartMs: t.trimStartMs,
      trimEndMs: t.trimEndMs,
      startAtMs: t.startAtMs,
      envelope: envelope(tracks, t),
    })),
  );
  const out = new File(videoDir(), shareFileName(m).replace(/\.jpg$/i, '.mp4'));
  const spec = { output: out.uri, maxEdge: 1280, fps: 10, durationMs, shape: photos[0], pieces, tracks: audio };

  const sub = MeloStore.addListener?.('onVideoProgress', (e) => onProgress(Math.max(0, Math.min(100, e.progress))));
  try {
    const path = await MeloStore.exportVideo(JSON.stringify(spec));
    return path.startsWith('file://') ? path : `file://${path}`;
  } finally {
    sub?.remove();
  }
}

export function cancelVideo(): void {
  try {
    MeloStore?.cancelVideo?.();
  } catch {}
}
