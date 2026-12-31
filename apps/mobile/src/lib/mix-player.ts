// Plays a memory's tracks together on one clock: each track starts at its offset,
// plays its trimmed part, and gets its volume from the shared timeline maths
// (fades, and the song lowered while a voice note plays). Same rules as the MP4 export.

import { holdFocus, releaseFocus } from './audio-focus';
import { noteActivity } from './activity';
import { gainAt, mixDurationMs, sourcePositionMs, trackEndMs, type TimelineTrack } from '@melo/core';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

export interface MixTrack extends TimelineTrack {
  uri: string;
  /** The sound of this slide's own video. */
  ofClip?: number;
}

export interface MixState {
  ready: boolean;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  error: string | null;
}

const TICK_MS = 100;
/**
 * Only the secondary track (the voice note) is ever re-aligned, and only when it is
 * clearly off and not more often than this. Seeking makes Android re-buffer, which is
 * heard as a pause; with Bluetooth (delayed, jumpy positions) frequent seeks were
 * constant stutter.
 */
const RESYNC_DRIFT_MS = 1000;
const RESYNC_EVERY_MS = 4000;

export class MixPlayer {
  private players = new Map<string, AudioPlayer>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Clock: position = now - startedAt while playing. */
  private startedAt = 0;
  private listeners = new Set<() => void>();
  private disposed = false;
  /** Tracks started in the current play-through: started once, never re-started while playing. */
  private started = new Set<string>();
  private lastResync = 0;
  /** Play again from the start when the end is reached (the memory player). */
  private loop = false;
  private muted = false;
  /** The master track's last position and when it last moved (see clock). */
  private lastMasterPos = -1;
  private lastMasterMove = 0;
  state: MixState;

  constructor(private tracks: MixTrack[]) {
    this.state = { ready: false, playing: false, positionMs: 0, durationMs: mixDurationMs(tracks), error: null };
  }

  async load(): Promise<void> {
    // May run again after dispose() (React runs effects twice in development).
    this.disposed = false;
    for (const p of this.players.values()) p.remove();
    this.players.clear();
    try {
      await Promise.all(
        this.tracks.map(
          (t) =>
            new Promise<void>((resolve, reject) => {
              const p = createAudioPlayer(t.uri, { updateInterval: 200 });
              this.players.set(t.id, p);
              const timeout = setTimeout(() => reject(new Error('This audio could not be loaded.')), 10_000);
              const sub = p.addListener('playbackStatusUpdate', (s) => {
                if (s.isLoaded) {
                  clearTimeout(timeout);
                  sub.remove();
                  resolve();
                }
              });
            }),
        ),
      );
      if (!this.disposed) this.set({ ready: true });
    } catch (e) {
      if (!this.disposed) this.set({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  play(): void {
    if (!this.state.ready || this.state.playing) return;
    holdFocus(this.focusLost);
    const from = this.state.positionMs >= this.state.durationMs ? 0 : this.state.positionMs;
    this.startedAt = Date.now() - from;
    this.started.clear();
    this.lastMasterPos = -1;
    this.lastMasterMove = Date.now();
    for (const p of this.players.values()) p.pause();
    this.set({ playing: true, positionMs: from });
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  /** Silences the memory without pausing it (the player's mute button). */
  setMuted(on: boolean): void {
    this.muted = on;
    if (on) for (const p of this.players.values()) p.volume = 0;
    // Unmuting: the next tick sets each track's volume again.
  }

  /** Another app or a call took the sound. */
  private focusLost = () => this.pause();

  pause(): void {
    releaseFocus(this.focusLost);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.started.clear();
    for (const p of this.players.values()) p.pause();
    if (this.state.playing) this.set({ playing: false, positionMs: Date.now() - this.startedAt });
  }

  setLoop(on: boolean): void {
    this.loop = on;
  }

  toggle(): void {
    if (this.state.playing) this.pause();
    else this.play();
  }

  /**
   * Changes trim, offsets and volumes without reloading audio (same track ids and files).
   * Used while the user drags sliders.
   */
  update(tracks: MixTrack[]): void {
    const timing = (list: MixTrack[]) => JSON.stringify(list.map((t) => [t.id, t.trimStartMs, t.trimEndMs, t.startAtMs]));
    const moved = timing(tracks) !== timing(this.tracks);
    this.tracks = tracks;
    const durationMs = mixDurationMs(tracks);
    // Past the new end (the clip got shorter): continue from the start.
    const positionMs = this.state.positionMs >= durationMs ? 0 : this.state.positionMs;
    this.set({ durationMs, positionMs });
    if (moved && this.state.playing) {
      // The trim or start changed while playing: tracks are started once and then left
      // alone (no constant re-seeking, see tick), so place them again at the same point
      // of the mix, which now maps to the new part of the audio.
      this.startedAt = Date.now() - positionMs;
      this.started.clear();
      for (const p of this.players.values()) p.pause();
      this.tick();
    }
  }

  /** Jump to a position on the mix timeline. */
  seek(ms: number): void {
    const wasPlaying = this.state.playing;
    this.pause();
    this.set({ positionMs: Math.max(0, Math.min(ms, this.state.durationMs)) });
    if (wasPlaying) this.play();
  }

  dispose(): void {
    this.disposed = true;
    this.pause();
    for (const p of this.players.values()) p.remove();
    this.players.clear();
  }

  /** Arrow function so it can be passed around unbound (useSyncExternalStore). */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getState = (): MixState => this.state;

  /** The track that is the sound of a slide's video, if there is one. */
  trackOfClip(slide: number | undefined): MixTrack | undefined {
    return slide === undefined ? undefined : this.tracks.find((t) => t.ofClip === slide);
  }

  /** The track that drives the clock: the song if there is one, else the first track. */
  private master(): MixTrack | undefined {
    return this.tracks.find((t) => t.role === 'music') ?? this.tracks[0];
  }

  /**
   * Mix position. While the master track plays, it is read from the master's own audio
   * position, so the clock follows what is actually heard (Bluetooth delay and buffering
   * included) instead of fighting it. Otherwise a wall clock carries on from there.
   */
  private clock(): number {
    const m = this.master();
    const p = m && this.players.get(m.id);
    if (m && p && this.started.has(m.id) && p.playing) {
      const now = Date.now();
      const pos = p.currentTime;
      if (pos !== this.lastMasterPos) {
        this.lastMasterPos = pos;
        this.lastMasterMove = now;
      }
      // An audio file can end a little before its recorded length; its position then stops
      // moving short of the end. Follow it only while it moves.
      const stalled = now - this.lastMasterMove > 400;
      const t = m.startAtMs + (pos * 1000 - m.trimStartMs);
      if (!stalled && t >= m.startAtMs && t < trackEndMs(m)) {
        this.startedAt = now - t;
        return t;
      }
    }
    return Date.now() - this.startedAt;
  }

  private tick(): void {
    const t = this.clock();
    if (t >= this.state.durationMs) {
      if (this.loop) {
        // Start again from the beginning, like a song on repeat.
        this.startedAt = Date.now();
        this.started.clear();
        this.lastMasterPos = -1;
        this.lastMasterMove = Date.now();
        for (const p of this.players.values()) p.pause();
        this.set({ positionMs: 0 });
        return;
      }
      this.pause();
      this.set({ positionMs: 0 });
      return;
    }
    const master = this.master();
    const now = Date.now();
    for (const track of this.tracks) {
      const p = this.players.get(track.id);
      if (!p) continue;
      const src = sourcePositionMs(track, t);
      if (src === null) {
        if (this.started.has(track.id)) {
          p.pause();
          this.started.delete(track.id);
        }
        continue;
      }
      // Volume changes only when it needs to (fades, lowering under the voice).
      const vol = this.muted ? 0 : gainAt(this.tracks, track, t);
      if (Math.abs(p.volume - vol) > 0.02) p.volume = vol;
      if (!this.started.has(track.id)) {
        this.started.add(track.id);
        p.seekTo(src / 1000);
        p.play();
        continue;
      }
      // Gently re-align the voice note only, if it is clearly off.
      if (track.id !== master?.id && now - this.lastResync > RESYNC_EVERY_MS && Math.abs(p.currentTime * 1000 - src) > RESYNC_DRIFT_MS) {
        this.lastResync = now;
        p.seekTo(src / 1000);
      }
    }
    this.set({ positionMs: t });
    noteActivity(); // watching a memory play isn't being idle (auto-lock)
  }

  private set(patch: Partial<MixState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

const IDLE: MixState = { ready: false, playing: false, positionMs: 0, durationMs: 0, error: null };
const noSubscribe = () => () => {};
const idleState = () => IDLE;

/**
 * A MixPlayer for these tracks with its live state. It is recreated (audio reloaded)
 * only when `key` changes, so pass the track files as the key; timing changes apply in place.
 * Pass null while the tracks aren't ready.
 */
export function useMixPlayer(tracks: MixTrack[] | null, key: string): { player: MixPlayer | null; state: MixState } {
  // The constructor touches no native code; audio is loaded in the effect below.
  // Recreate only when the description of the mix (`key`) changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const player = useMemo(() => (tracks && tracks.length ? new MixPlayer(tracks) : null), [key]);

  useEffect(() => {
    if (!player) return;
    player.load();
    return () => player.dispose();
  }, [player]);

  // Timing and volume changes apply in place.
  useEffect(() => {
    if (player && tracks && tracks.length) player.update(tracks);
  }, [player, tracks]);

  const state = useSyncExternalStore(player?.subscribe ?? noSubscribe, player?.getState ?? idleState);
  return { player, state };
}
