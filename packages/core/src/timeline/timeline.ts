// Trim and mix math shared by live playback (all platforms) and MP4 export.
// All times are milliseconds on the mix timeline unless named otherwise.

export interface TimelineTrack {
  id: string;
  role: 'music' | 'voice';
  trimStartMs: number;
  trimEndMs: number;
  startAtMs: number;
  gain: number;
  fadeInMs: number;
  fadeOutMs: number;
}

export interface MixOptions {
  /** Music volume multiplier while a voice track is playing. Default 0.3. */
  duckLevel?: number;
  /** Length of the volume ramp into and out of ducking. Default 250 ms. */
  duckRampMs?: number;
}

export const DEFAULT_DUCK_LEVEL = 0.3;
export const DEFAULT_DUCK_RAMP_MS = 250;

export function clipLengthMs(t: Pick<TimelineTrack, 'trimStartMs' | 'trimEndMs'>): number {
  return Math.max(0, t.trimEndMs - t.trimStartMs);
}

export function trackEndMs(t: TimelineTrack): number {
  return t.startAtMs + clipLengthMs(t);
}

/** Length of the whole mix: until the last track finishes. */
export function mixDurationMs(tracks: readonly TimelineTrack[]): number {
  let end = 0;
  for (const t of tracks) end = Math.max(end, trackEndMs(t));
  return end;
}

/** Fade envelope of one track (0..1) at mix time t, without gain or ducking. */
export function envelopeAt(t: TimelineTrack, atMs: number): number {
  const start = t.startAtMs;
  const end = trackEndMs(t);
  if (atMs < start || atMs >= end) return 0;
  let v = 1;
  if (t.fadeInMs > 0) v = Math.min(v, (atMs - start) / t.fadeInMs);
  if (t.fadeOutMs > 0) v = Math.min(v, (end - atMs) / t.fadeOutMs);
  return clamp01(v);
}

/** Voice time ranges on the mix timeline, merged where they overlap. */
export function voiceWindows(tracks: readonly TimelineTrack[]): Array<{ fromMs: number; toMs: number }> {
  const ranges = tracks
    .filter((t) => t.role === 'voice' && clipLengthMs(t) > 0)
    .map((t) => ({ fromMs: t.startAtMs, toMs: trackEndMs(t) }))
    .sort((a, b) => a.fromMs - b.fromMs);
  const merged: Array<{ fromMs: number; toMs: number }> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.fromMs <= last.toMs) last.toMs = Math.max(last.toMs, r.toMs);
    else merged.push({ ...r });
  }
  return merged;
}

/** Ducking multiplier for music at mix time t (1 = no ducking). */
export function duckFactorAt(tracks: readonly TimelineTrack[], atMs: number, opts: MixOptions = {}): number {
  const level = opts.duckLevel ?? DEFAULT_DUCK_LEVEL;
  const ramp = opts.duckRampMs ?? DEFAULT_DUCK_RAMP_MS;
  let depth = 0; // 0 = not ducked, 1 = fully ducked
  for (const w of voiceWindows(tracks)) {
    let d: number;
    if (atMs >= w.fromMs && atMs < w.toMs) d = 1;
    else if (ramp > 0 && atMs >= w.fromMs - ramp && atMs < w.fromMs) d = (atMs - (w.fromMs - ramp)) / ramp;
    else if (ramp > 0 && atMs >= w.toMs && atMs < w.toMs + ramp) d = 1 - (atMs - w.toMs) / ramp;
    else d = 0;
    depth = Math.max(depth, d);
  }
  return 1 - depth * (1 - level);
}

/** Final volume (0..1) of a track at mix time t: envelope × gain × ducking. */
export function gainAt(
  tracks: readonly TimelineTrack[],
  track: TimelineTrack,
  atMs: number,
  opts: MixOptions = {},
): number {
  const env = envelopeAt(track, atMs);
  if (env === 0) return 0;
  const duck = track.role === 'music' ? duckFactorAt(tracks, atMs, opts) : 1;
  return clamp01(env * track.gain * duck);
}

/** Maps mix time to the position inside the track's own audio file, or null if silent. */
export function sourcePositionMs(t: TimelineTrack, atMs: number): number | null {
  if (atMs < t.startAtMs || atMs >= trackEndMs(t)) return null;
  return t.trimStartMs + (atMs - t.startAtMs);
}

// ---- Export plan ----------------------------------------------------------

export interface ExportPlanTrack extends TimelineTrack {
  /** Ranges where this music track is ducked under a voice (empty for voice tracks). */
  duck: Array<{ fromMs: number; toMs: number }>;
}

export interface ExportPlan {
  durationMs: number;
  duckLevel: number;
  duckRampMs: number;
  tracks: ExportPlanTrack[];
  video: { width: number; height: number; fps: number };
  caption: string | null;
}

export interface ExportOptions extends MixOptions {
  /** Longest edge of the output video. Default 1080. */
  maxEdge?: number;
  /** Draw the caption onto the video. */
  burnCaption?: boolean;
}

/**
 * The single description of an MP4 export that the Android (Media3), iOS (AVFoundation)
 * and Windows (FFmpeg) encoders all consume, so all three produce the same result.
 */
export function buildExportPlan(
  input: { tracks: readonly TimelineTrack[]; caption: string; image: { width: number; height: number } },
  opts: ExportOptions = {},
): ExportPlan {
  const maxEdge = opts.maxEdge ?? 1080;
  const scale = Math.min(1, maxEdge / Math.max(input.image.width, input.image.height));
  // H.264 needs even dimensions.
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  const voices = voiceWindows(input.tracks);
  return {
    durationMs: mixDurationMs(input.tracks),
    duckLevel: opts.duckLevel ?? DEFAULT_DUCK_LEVEL,
    duckRampMs: opts.duckRampMs ?? DEFAULT_DUCK_RAMP_MS,
    tracks: input.tracks
      .filter((t) => clipLengthMs(t) > 0)
      .map((t) => ({ ...t, duck: t.role === 'music' ? voices.map((v) => ({ ...v })) : [] })),
    video: { width: even(input.image.width), height: even(input.image.height), fps: 1 },
    caption: opts.burnCaption && input.caption.trim() ? input.caption.trim() : null,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
