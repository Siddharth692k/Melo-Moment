import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { holdFocus, releaseFocus } from '@/lib/audio-focus';
import { searchFreeMusic, type FreeTrack } from '@/lib/free-music';

/**
 * One preview at a time for the song picker. Stopping pauses before freeing (freeing alone
 * can leave it playing), and a preview that finishes loading after it was stopped never starts.
 */
export function usePreview() {
  const [previewing, setPreviewing] = useState<string | null>(null);
  const player = useRef<AudioPlayer | null>(null);
  /** How whatever takes the sound next stops this preview. */
  const held = useRef<(() => void) | null>(null);

  function release() {
    const p = player.current;
    player.current = null;
    const pause = held.current;
    held.current = null;
    if (pause) releaseFocus(pause);
    if (!p) return;
    try {
      p.pause();
    } catch {}
    try {
      p.remove();
    } catch {}
  }

  function stop() {
    release();
    setPreviewing(null);
  }

  /** Plays `uri`, or stops it if it's the one playing. Songs start a little in, where they get going. */
  function toggle(key: string, uri: string, durationMs: number, intoSong: boolean) {
    if (player.current && previewing === key) return stop();
    release();
    const p = createAudioPlayer(uri);
    player.current = p;
    setPreviewing(key);
    const sub = p.addListener('playbackStatusUpdate', (s) => {
      if (!s.isLoaded) return;
      sub.remove();
      if (player.current !== p) return;
      if (intoSong && durationMs > 60_000) p.seekTo(30);
      held.current = stop;
      holdFocus(stop);
      p.play();
    });
  }

  // Free it if the picker goes away for any reason.
  useEffect(() => release, []);

  return { previewing, toggle, stop };
}

/** The Free music tab's search. */
export type FreeSearch =
  | { kind: 'idle' }
  | { kind: 'searching'; query: string }
  | { kind: 'results'; query: string; items: FreeTrack[]; page: number; hasMore: boolean; more: boolean }
  | { kind: 'error'; query: string; message: string };

/**
 * Searches the free music libraries; a newer search cancels the one before it.
 * An empty query lists songs to start from. Asking again for what's already shown does nothing.
 */
export function useFreeSearch() {
  const [state, setState] = useState<FreeSearch>({ kind: 'idle' });
  const current = useRef<AbortController | null>(null);
  const shown = useRef<string | null>(null);

  function cancel() {
    current.current?.abort();
    current.current = null;
    shown.current = null;
  }

  function clear() {
    cancel();
    setState({ kind: 'idle' });
  }

  async function search(q: string, page = 1, again = false) {
    const text = q.trim();
    if (page === 1 && !again && shown.current === text) return;
    cancel();
    shown.current = text;
    const abort = new AbortController();
    current.current = abort;
    if (page === 1) setState({ kind: 'searching', query: text });
    else setState((f) => (f.kind === 'results' ? { ...f, more: true } : f));
    try {
      const res = await searchFreeMusic(text, page, abort.signal);
      if (abort.signal.aborted) return;
      setState((f) => {
        const before = page > 1 && f.kind === 'results' ? f.items : [];
        const known = new Set(before.map((t) => t.id));
        return { kind: 'results', query: text, items: [...before, ...res.items.filter((t) => !known.has(t.id))], page, hasMore: res.hasMore, more: false };
      });
    } catch (e) {
      if (abort.signal.aborted) return;
      if (page === 1) shown.current = null;
      const message = e instanceof Error ? e.message : String(e);
      setState((f) => (page > 1 && f.kind === 'results' ? { ...f, more: false, hasMore: false } : { kind: 'error', query: text, message }));
    }
  }

  useEffect(() => cancel, []);

  return { state, search, clear, cancel };
}
