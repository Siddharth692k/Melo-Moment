// The "how to use" steps, shared by the first-launch tour and Settings › How to use.
// Plain, short English: each step is one idea.

import type { IconName } from '@/components/Icon';

export interface GuideStep {
  /** null = the Melo Moment mark (first step). */
  icon: IconName | null;
  title: string;
  /** Short text for the tour. */
  summary: string;
  /** The steps in the full manual. */
  how: string[];
}

export const GUIDE: GuideStep[] = [
  {
    icon: null,
    title: 'Photos that play their song',
    summary: 'Keep a photo together with a song or your voice. Open it here and the moment plays again.',
    how: [
      'Each memory is a normal photo with its sound saved inside it.',
      'Your gallery shows it as an ordinary photo. Only Melo Moment plays the sound.',
      'Everything stays on your phone. There is no account and nothing is uploaded.',
    ],
  },
  {
    icon: 'plus',
    title: 'Make a memory',
    summary: 'Tap +, pick one or more photos, then add a song from your phone or record your voice.',
    how: [
      'Tap the + button on the home screen.',
      'Choose photos. Pick several to make a slideshow; reorder them or choose the cover.',
      'Add a song that is saved on your phone (MP3, M4A, WAV), and drag the handles to pick the part you want.',
      'Or add a voice note: record one now, or choose one you saved before. With a song, your voice plays on top.',
      'Add a title and a story if you like, choose a collection, and tap Save.',
    ],
  },
  {
    icon: 'play',
    title: 'Play it back',
    summary: 'Tap a memory to hear it. Swipe for more photos, pinch to zoom, tap to hide the controls.',
    how: [
      'Tap any memory to open it. The sound starts by itself.',
      'Swipe left or right to see the other photos. The sound keeps playing.',
      'Pinch or double-tap to zoom. Tap the photo to hide or show the controls.',
      'Drag or tap the bar under the song to jump to any point.',
      'Tap the heart to add it to Favourites, or the pencil to change it.',
    ],
  },
  {
    icon: 'folder',
    title: 'Collections',
    summary: 'Group memories into collections. Each one is a real folder on your phone.',
    how: [
      'Tap New collection on the home screen and give it a name.',
      'Open a memory and tap the folder button to move it into a collection.',
      'Collections are folders in Pictures › Melo Moment, so your file manager shows the same order.',
    ],
  },
  {
    icon: 'lock',
    title: 'Lock private memories',
    summary: 'Lock a memory or a whole collection with a PIN, pattern or password. Keep the recovery code safe.',
    how: [
      'Open a memory or a collection and tap the lock button.',
      'Choose a PIN, pattern or password, then write down the recovery code. It is the only way in if you forget.',
      'Locked memories disappear from your gallery and are encrypted on this phone.',
      'They lock again when you leave the app, or after a few idle minutes (change this in Settings).',
      'Sharing, deleting or removing a lock always asks for your PIN again.',
      'With fingerprint unlock on (Settings › Security), a memory you opened once with its PIN opens with your fingerprint.',
    ],
  },
  {
    icon: 'share',
    title: 'Share and keep the song',
    summary: 'Share to Drive, email or as a WhatsApp document to keep the song inside the photo.',
    how: [
      'Open a memory and tap the share button.',
      'Drive, email, Files, or WhatsApp as a Document keep the song inside the photo.',
      'Sending it as a normal photo (WhatsApp photo, Instagram) removes the song.',
      'Someone with Melo Moment can open the file and hear it: in Files or Drive, choose Open with › Melo Moment.',
    ],
  },
  {
    icon: 'settings',
    title: 'Settings and backup',
    summary: 'App lock, fingerprint, Google Drive backup, storage and screen rotation, and this guide any time.',
    how: [
      'Backup file: one file with everything (memories, locked memories, recordings, favourites, collections). Keep it anywhere; open it with Melo Moment to restore.',
      'Locked memories restored after reinstalling or on a new phone open with their recovery code, so keep those codes.',
      'Security: an app lock (PIN, pattern or password) to open Melo Moment, and fingerprint unlock.',
      'Google Drive backup: keep a copy of every memory in your own Drive, and restore it on a new phone.',
      'Storage: see how much space the app uses, and clear the cache.',
      'How to use: this guide, whenever you need it.',
    ],
  },
];
