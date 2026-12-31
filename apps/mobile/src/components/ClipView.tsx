import { sourcePositionMs } from '@melo/core';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet } from 'react-native';
import { SMALL_BUFFER } from '@/lib/clips';
import type { MixPlayer } from '@/lib/mix-player';

/** A video whose sound is playing is put right when it is this far off. */
const DRIFT_MS = 250;
/** Looked at soon after it starts or was put right, then now and then. */
const FIRST_CHECK_MS = 700;
const CHECK_EVERY_MS = 4000;

interface Props {
  uri: string;
  /** Which slide it is, to find its own sound among the memory's tracks. */
  slide?: number;
  /**
   * The memory's sound: the video moves while it plays and stops with it. "alone": it just plays
   * (while making a memory, and over a collection's song). null: it stands still (not ready yet, or
   * something is open over it).
   */
  with: MixPlayer | 'alone' | null;
}

/**
 * A slide's short video, over its photo (which is the video's first frame, so nothing jumps).
 * Always silent: its sound, when used, is one of the memory's tracks. Until it can show a
 * picture, and if it can't play at all, the photo underneath is what you see.
 */
export function ClipView({ uri, slide, with: mix }: Props) {
  const [shown, setShown] = useState(false);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.bufferOptions = SMALL_BUFFER;
    // The memory's own sound (or the user's music) goes on.
    p.audioMixingMode = 'mixWithOthers';
  });

  useEffect(() => {
    if (mix === null) {
      run(player, false);
      return;
    }
    const apply = mix === 'alone' ? () => run(player, true) : follow(player, mix, slide);
    apply();
    const stop = mix === 'alone' ? undefined : mix.subscribe(apply);
    // Android stops videos when the app goes to the background.
    const back = AppState.addEventListener('change', (s) => s === 'active' && apply());
    return () => {
      stop?.();
      back.remove();
    };
  }, [player, mix, slide]);

  return (
    <VideoView
      player={player}
      style={[StyleSheet.absoluteFill, { opacity: shown ? 1 : 0 }]}
      contentFit="contain"
      nativeControls={false}
      // A texture moves, zooms and fades with the photo; the default surface doesn't.
      surfaceType="textureView"
      useExoShutter={false}
      onFirstFrameRender={() => setShown(true)}
      pointerEvents="none"
      accessible={false}
    />
  );
}

function run(player: VideoPlayer, on: boolean): void {
  if (on !== player.playing) {
    if (on) player.play();
    else player.pause();
  }
}

/** Keeps the video going with the memory's sound; in step with it when that sound is the video's own. */
function follow(player: VideoPlayer, mix: MixPlayer, slide: number | undefined): () => void {
  let nextCheck = 0;
  let lastPosition = 0;
  let going = false;
  return () => {
    const { playing, positionMs, error } = mix.getState();
    // Sound that can't be read doesn't hold the video back.
    run(player, playing || error !== null);
    const own = mix.trackOfClip(slide);
    const now = Date.now();
    if (!going && playing) nextCheck = now + FIRST_CHECK_MS;
    going = playing;
    if (!own || !playing) return;
    const jumped = positionMs < lastPosition || positionMs - lastPosition > 1000;
    lastPosition = positionMs;
    // Asking the player for its position makes everything else wait, so only now and then.
    if (!jumped && now < nextCheck) return;
    const at = sourcePositionMs(own, positionMs);
    if (at === null) return;
    nextCheck = now + CHECK_EVERY_MS;
    if (Math.abs(player.currentTime * 1000 - at) > DRIFT_MS) {
      player.currentTime = at / 1000;
      nextCheck = now + FIRST_CHECK_MS;
    }
  };
}
