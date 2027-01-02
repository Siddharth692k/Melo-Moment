import * as Sharing from 'expo-sharing';
import { useSyncExternalStore } from 'react';
import { showDialog } from './Dialog';
import type { MenuFrom } from './GlassMenu';
import { toastFailed } from './Toast';
import { ProgressWindow } from './ProgressWindow';
import { success } from '@/lib/feedback';
import type { Memory } from '@/lib/library';
import { loadSettings, saveSettings } from '@/lib/settings';
import { shareMemory } from '@/lib/share';
import { cancelVideo, makeMemoryVideo, VIDEO_SUPPORTED } from '@/lib/video';

// Sharing a memory: as a video (MP4, plays anywhere) or as the Melo photo (keeps the song
// inside, opens in Melo Moment). Making the video shows a progress window you can cancel.

let progress: number | null = null;
const listeners = new Set<() => void>();
const set = (p: number | null) => {
  progress = p;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => progress;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Asks how to share, then shares. Locked memories must be unlocked before this. `from` is the share button. */
export function shareWithChoice(m: Memory, from?: MenuFrom): void {
  if (!VIDEO_SUPPORTED) return sharePhoto(m);
  showDialog('Share as', 'A video plays right in the chat, status or Instagram. A Melo photo is the memory itself: song, voice, title, story and place included. It opens in Melo Moment.', [
    { text: 'Video (MP4)', icon: 'video', detail: 'Plays right in the chat, status or Instagram.', onPress: () => void shareVideo(m) },
    { text: 'Melo photo', icon: 'photo', detail: 'The memory itself, song and voice inside. Opens in Melo Moment.', onPress: () => sharePhoto(m) },
    { text: 'Cancel', style: 'cancel' },
  ], from);
}

function sharePhoto(m: Memory) {
  const go = () => shareMemory(m).catch((e) => toastFailed('Couldn’t share', e));
  if (loadSettings().shareTipSeen) return void go();
  showDialog(
    'Sharing a Melo photo',
    'It’s sent as a file (in WhatsApp, a Document), so everything stays inside: the photo, song, voice, title, story and place. The person you send it to opens it with Melo Moment. For something that plays right in the chat, choose Video.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Share',
        onPress: () => {
          saveSettings({ ...loadSettings(), shareTipSeen: true });
          void go();
        },
      },
    ],
  );
}

async function shareVideo(m: Memory) {
  if (progress !== null) return;
  set(0);
  let uri: string;
  try {
    uri = await makeMemoryVideo(m, (p) => set(p));
  } catch (e) {
    set(null);
    if (errorText(e).includes('cancelled')) return;
    return toastFailed('Couldn’t make the video', e);
  }
  set(null);
  success();
  try {
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
    await Sharing.shareAsync(uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: 'Share video' });
  } catch (e) {
    toastFailed('Couldn’t share', e);
  }
}

/** Render once, near the root of the app: the "Making the video" window. */
export function VideoProgressHost() {
  const p = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (p === null) return null;
  return <ProgressWindow title="Making the video" percent={p} waiting="Getting the photos and sound ready…" onCancel={cancelVideo} />;
}
