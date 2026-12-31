<p align="center">
  <img src="packages/design/brand/app-icon-rounded.png" width="112" alt="Melo Moment app icon">
</p>

<h1 align="center">Melo Moment</h1>

<p align="center">
  <strong>Photos that play their song.</strong><br>
  Keep a photo together with the song you were listening to, or your own voice. Open it, and the moment plays again.
</p>

<p align="center">
  <a href="https://github.com/Siddharth692k/Melo-Moment/releases/latest"><strong>Download the latest APK</strong></a> ·
  <a href="https://melo-moment.pages.dev">Website</a> ·
  <a href="https://melo-moment.pages.dev/privacy">Privacy</a> ·
  <a href="https://github.com/Siddharth692k/Melo-Moment/issues">Report a bug</a>
</p>

---

## Why add sound to a photo?

You know how a memory instantly brings a specific song, or someone's voice, to mind? Melo Moment is built around that feeling.

Add the song that belongs to a moment, or record a voice, and every time you open the photo, the memory plays the way you remember it.

## It’s yours

- **Completely free.** No ads, no subscription, no paid features.
- **Completely private.** No account and no tracking. Your memories stay on your phone, or in your own Google Drive if you turn on backup. Free music search and place suggestions send only the words you type.
- **Open source.** Every line of code is here, under the MIT licence.
- **Found a bug?** Please [open an issue](https://github.com/Siddharth692k/Melo-Moment/issues). Ideas are welcome too.

## Features

- A photo (or several, as slides) with a song, trimmed to the part you love
- **Make a memory in three steps:** Photos, Sound, Details, with your photo shown whole at the top the whole time
- **Swipe through your memories:** up and down between memories, left and right through a memory's photos, smooth and following your finger
- **A song for a whole collection:** play every memory in a collection as a slideshow under one song, at the speed you choose
- Give your memories a title and a story, sort them (date taken, added, edited or title) and arrange collections by hand
- Choose the part of a song on its waveform (any length, or start from 15s, 30s, 60s or the full song), and trim a voice note the same way
- **Updates inside the app:** a pop-up when there's a new version, what each version added, and a way back to the version before
- A QR code in Settings so a friend can get the app
- **Short videos:** up to 15 seconds each, next to your photos, with their own sound or over your song
- **Edit your photos:** crop to any shape, rotate and flip; ten filters with brightness, contrast, warmth and more; text in six fonts with text and box colours, and emoji you can move, pinch and turn
- **Where it happened:** add a place by typing it, picking a suggestion, or using your location. Only the place name is saved, never your position
- Pick a song from your phone (MP3, M4A, AAC, WAV and more), with your audio in tabs: songs, recordings, WhatsApp, podcasts, ringtones and more, each with search and a preview
- **Free music:** search openly licensed songs and sounds from Jamendo, Freesound and Wikimedia Commons (through [Openverse](https://openverse.org)). The artist and licence are saved in the memory and shown on the player
- Your voice on top: record a voice note and the song gets quieter while you speak
- Memories play on repeat until you pause them
- Each memory is a normal JPEG with its sound inside, so your gallery still shows it as a photo
- Collections that are real folders in `Pictures/Melo Moment`
- Long-press a memory or a collection to share, move, rename or delete it
- Locks for memories or whole collections (PIN, pattern, password or fingerprint), and an app lock
- Share a memory as a video (MP4) that plays anywhere, or as one file that keeps its song
- Google Drive backup, and a single backup file you can keep anywhere
- Finds the memories and backups saved on your phone, ready to import
- Vibration and a tap sound on taps, each with its own level (or off)
- On this day, favourites, light and true black dark mode, an optional Glass style, phones and tablets

## Install

Melo Moment is for **Android 7 or newer**.

1. On your phone, download the `.apk` from the [latest release](https://github.com/Siddharth692k/Melo-Moment/releases/latest).
2. Open it. If Android asks, allow your browser or file manager to install unknown apps.
3. Tap **Install**.

New versions install over the old one and keep your memories.

**Coming soon:** versions for iPhone and iPad, Windows and Mac. Watch or star this repository to hear when they're released.

## How it works

A Melo Moment memory is an ordinary JPEG with extra data after the image: the audio tracks, extra photos and a small JSON manifest (trim, mix, caption). Image viewers stop reading at the end of the image, so they show a normal photo; Melo Moment reads the rest. Locked memories are encrypted with AES-256-GCM, with keys protected by your PIN and the phone's secure hardware. The details are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Build it yourself

The app is built with React Native (Expo), TypeScript and a small Kotlin module.

```powershell
npm install
npm test
npm run build:apk
```

Everything you need (prerequisites, running on a phone, building, signing, releasing) is in [RUNNING.md](RUNNING.md).

| Folder | What's in it |
|---|---|
| `apps/mobile` | The Android and iOS app (Expo, React Native) |
| `packages/core` | The Melo file format, timeline maths and vault encryption, with tests |
| `packages/design` | Colours, type, the logo and app icons |
| `website` | The website on Cloudflare Pages |
| `scripts` | Build scripts, and the generator for the app's tap sound |

## Contributing

Bug reports and pull requests are welcome. For anything bigger than a small fix, please open an issue first so we can talk about it.

## Licence

[MIT](LICENSE) © 2026 Siddharth. Made by [Siddharth692k](https://github.com/Siddharth692k).
