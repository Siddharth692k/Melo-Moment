// The "how to use" steps, shared by the first-launch tour and Settings › How to use.
// Plain, short English: each step is one idea.

import type { IconName } from '@/components/Icon';
import type { Look } from './settings';

/** One line, or two when the button is somewhere else in the Glass style. */
type Line = string | { classic?: string; glass: string };

export interface GuideStep {
  /** null = the Melo Moment mark (first step). */
  icon: IconName | null;
  title: string;
  /** Short text for the tour. */
  summary: string;
  /** The steps in the full manual. */
  how: Line[];
}

/** The lines of a step for the style in use. */
export function linesFor(step: GuideStep, look: Look): string[] {
  return step.how.flatMap((l) => (typeof l === 'string' ? l : (l[look] ?? [])));
}

export const GUIDE: GuideStep[] = [
  {
    icon: null,
    title: 'Photos that play their song',
    summary: 'Keep a photo together with a song or your voice. Open it here and the moment plays again.',
    how: [
      'Each memory is a normal photo with its sound saved inside it.',
      'Open it in your gallery and you’ll see a small, faint sun at the bottom right, so you can tell it from your original photo. Only Melo Moment plays the sound.',
      'If you delete the photo with the sun in your gallery, the memory is deleted too.',
      'Everything stays on your phone. There is no account and nothing is uploaded.',
    ],
  },
  {
    icon: 'plus',
    title: 'Make a memory',
    summary: 'Tap +, choose Photos or Short video, then add a song from your phone or record your voice.',
    how: [
      { classic: 'Tap the + button on the home screen and choose Photos or Short video. You can also make a new collection or import memories there.', glass: 'Tap + beside the bar at the bottom and choose Photos or Short video. A panel slides up with three steps: photos, sound and details. You can also make a new collection or import memories there.' },
      'Choose photos. Pick several to make a slideshow, and move them earlier or later.',
      'Short videos work too, up to 15 seconds each and 4 in a memory. For a longer video, drag along the strip to choose the part you like, then tap Use this part.',
      'A video brings its own sound. When you add a song, that sound goes off; tap Add the video’s sound to hear both.',
      'Tap Cover to choose what your home screen and gallery show: any of the photos, or another picture that isn’t in the slideshow.',
      'Add a song that is saved on your phone (MP3, M4A, WAV), and drag the handles to pick the part you want.',
      'If you just saved a song or recording to your phone, it appears at the top of the list, marked New, when you come back. You can also tap Scan.',
      'Or add a voice note: record one now, or choose one you saved before. With a song, your voice plays on top.',
      'Add a title and a story if you like, choose a collection, and tap Save.',
      { glass: 'The arrow at the top goes back one step. To leave without saving, pull the panel down.' },
    ],
  },
  {
    icon: 'play',
    title: 'Play it back',
    summary: 'Tap a memory to hear it. Swipe for more photos, pinch to zoom, tap to hide the controls.',
    how: [
      'Tap any memory to open it. The sound starts by itself.',
      'Swipe left or right to see the other photos. The sound keeps playing.',
      'A short video moves while the sound plays, and starts again when it ends. A small camera on a memory’s picture shows it has a video.',
      'Pinch or double-tap to zoom. Tap the photo to hide or show the controls.',
      'Drag or tap the bar under the song to jump to any point.',
      {
        classic: 'Tap the heart to add it to Favourites, or the pencil to change it.',
        glass: 'Tap the heart to add it to Favourites. Tap the three dots to edit, move, lock or delete it.',
      },
      { glass: 'Use the bar at the bottom to go between Memories, Collections and Favourites: tap a page, or slide along the bar.' },
      'On the home screen, press and hold a memory for more: change its title or cover, share it or move it.',
    ],
  },
  {
    icon: 'folder',
    title: 'Collections',
    summary: 'Group memories into collections. Each one is a real folder on your phone.',
    how: [
      'Tap New collection on the home screen and give it a name.',
      {
        classic: 'Open a memory and tap the folder button to move it into a collection.',
        glass: 'Open a memory, tap the three dots, then Move to a collection.',
      },
      { glass: 'To rename, lock or delete a collection, open it and tap the three dots.' },
      'Collections are folders in Pictures › Melo Moment, so your file manager shows the same order.',
    ],
  },
  {
    icon: 'lock',
    title: 'Lock private memories',
    summary: 'Lock a memory or a whole collection with a PIN, pattern or password. Keep the recovery code safe.',
    how: [
      {
        classic: 'Open a memory or a collection and tap the lock button.',
        glass: 'Open a memory or a collection, tap the three dots, then choose to lock it.',
      },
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
      'Short videos stay inside the Melo photo too. Friends need the newest Melo Moment to see them move; in older versions and in your gallery, they are still photos.',
      'Share as a video: plays anywhere, with your short videos moving in it.',
      'Someone with Melo Moment can open the file and hear it: in Files or Drive, choose Open with › Melo Moment.',
      'To add memories you were sent, tap the file in your chat to open it, or go to Settings › Import memories: it finds the memories saved on this phone, and you choose which to add.',
    ],
  },
  {
    icon: 'settings',
    title: 'Settings and backup',
    summary: 'App lock, fingerprint, backup, importing memories, left or right hand buttons and screen rotation, and this guide any time.',
    how: [
      'Import memories: shows the memories and backups found on this phone, also from before reinstalling Melo Moment. Allow it once in Android’s settings, or choose files yourself. Saved another one meanwhile? The list updates when you come back, or tap Scan.',
      'Appearance: the theme, the style (Classic, or Glass with see-through buttons), the small, faint sun on your memories in the gallery, screen rotation, and whether the main buttons suit your left hand, right hand or both.',
      'Backup file: one file with everything (memories, locked memories, recordings, favourites, collections). Keep it anywhere; open it with Melo Moment to restore.',
      'Locked memories restored after reinstalling or on a new phone open with their recovery code, so keep those codes.',
      'Security: an app lock (PIN, pattern or password) to open Melo Moment, and fingerprint unlock.',
      'Google Drive backup: keep a copy of every memory in your own Drive, and restore it on a new phone.',
      'Google Photos’ “Storage saver” removes a memory’s sound. Use Google Drive backup or a backup file to keep it.',
      'Storage: see how much space the app uses, and clear the cache.',
      'A short message at the bottom says when something worked or didn’t. Tap its cross, or swipe it left, right or down, to close it sooner.',
      'Slideshow: how many seconds each photo shows when you play a collection with its own song. Short videos play to their end first.',
      'Updates: when there’s a new version, a pop-up on the home screen offers it. Tap Update, then Install. Your memories stay. Settings › Updates checks any time (tap Refresh or pull down), and shows how many versions behind you are and what each one added.',
      'Trouble with a new version? Settings › Updates › Go back returns to the version before it. Your memories stay, and the next version is offered when it’s out.',
      'How to use: this guide, whenever you need it.',
    ],
  },
];
