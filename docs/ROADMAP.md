# Melo Moment roadmap

> **Deferred by the owner (21 Dec 2026), do later:** W3 (LinkedIn post), P1 (QR sharing between nearby phones), P2 (sync across platforms), L1–L3 (shared collections and links).

Collected from user feedback, 17 December 2026. Latest release: **v0.4.0**. Nothing below is started yet.

Legend: **Free** = no running cost. **Paid** = needs a server, storage or accounts.

## Already supported

- Swipe left and right between a saved memory's photos (player).
- A memory can have a song, a voice note, or both, each with its own trim and volume.
- Choosing the part of a song exists, as a plain two-handle slider ("Part to play"). The Instagram-style picker is F7.

## Bugs: fix now, free

| # | Bug | Cause and fix |
|---|---|---|
| B1 | ✅ Fixed (20 Dec 2026). A memory shared through WhatsApp and similar apps arrives as a plain photo, losing the song, voice, caption and place | The app shares it as `image/jpeg`, so chat apps send it as a photo and recompress it, throwing away the data after the image. Fix: share it so chat apps send it as a file ("Document" in WhatsApp). Keep the `.jpg` name so galleries still show it; Melo Moment's existing "Open with" support then opens it with everything. Code: `apps/mobile/src/components/ShareMemory.tsx`. |
| B2 | ✅ Fixed (20 Dec 2026). No sound during a phone call (WhatsApp media still plays then) | Audio mode is set in `src/app/_layout.tsx` (`setAudioModeAsync`), and Android audio focus is denied during calls. Fix: an interruption mode that plays quietly over the call. Needs testing on a phone. |

## Features: build now, free

| # | Feature | Size |
|---|---|---|
| F1 | ✅ Done (20 Dec 2026). Auto-play the chosen part as soon as a song is placed in the editor | S |
| F2 | ✅ Done (20 Dec 2026). Swipe between photos while creating a memory (the editor now uses tap-on-thumbnail) | S |
| F3 | ✅ Done (20 Dec 2026). Mute / unmute button in the player | S |
| F4 | ✅ Done (20 Dec 2026). Longer captions: 280 → about 2,200 characters (`maxLength` in `MemoryEditor.tsx`), with "more" to expand in the player | S |
| F5 | ✅ Done (20 Dec 2026). Name / rename a memory: a title separate from the caption, saved in the manifest | S–M |
| F6 | ✅ Done (20 Dec 2026). Sorting (date taken, date added, recently edited, name, newest or oldest first) and manual drag-to-reorder per collection. Today the order is fixed in `lib/library.ts`: newest first by date taken | M |
| F7 | ✅ Done (20 Dec 2026). Instagram-style part picker: a scrolling waveform under a fixed window, 15s / 30s / full lengths, plays while dragging | M |
| F8 | ✅ Done (20 Dec 2026). Swipe up and down between memories, like Reels (collection, All, Favourites, On this day); left and right stays for photos | M |
| F9 | ✅ Done (21 Dec 2026; collection songs not yet in backups). One song for a whole collection, with a **Play collection** slideshow that mutes each memory's own sound. The song is kept with the collection's details on the phone and included in backups | M |
| F10 | ✅ Done (20 Dec 2026). Left-hand / right-hand / both-hands layout setting: moves the main buttons (+, play, editor actions) to the chosen side | M |
| F11 | Simpler, guided creation: photos full screen and swipeable → song picker opens → part picker → caption, place and collection on one short final screen. **Needs a design approved first** | L |
| F12 | A QR code to get the app (opens the website or the download) | S |

## Website and outreach: now, free

| # | Item |
|---|---|
| W1 | ✅ Done (17 Dec 2026, commit 9bf6117). SEO: meta description, Open Graph and Twitter cards (link previews), JSON-LD `SoftwareApplication`, `sitemap.xml`, `robots.txt`, canonical URLs. Google Search Console needs the owner's Google account (free). |
| W2 | Click sounds on the website (the app's synthesized clap, Web Audio), with an off switch. |
| W3 | A LinkedIn post about the app. Draft text and image prepared here; the owner posts it. |

## Possible, with conditions

| # | Item | Free path | Paid path |
|---|---|---|---|
| P1 | QR code / short code / PIN to share a memory | Two phones nearby: the receiving phone scans a QR code and the memory is sent directly over Wi-Fi (Nearby / Wi-Fi Direct). A lot of work. | A code that works from anywhere needs a server to hold the file. |
| P2 | Sync across platforms (iOS, Windows and Mac, when built) | Through each user's own Google Drive (backup already uses it). | Own cloud. |

A QR code can't hold the memory itself: a memory is several MB and a QR code holds about 3 KB. It can only point to one.

## Later: needs money (accounts, server, storage)

- L1 Shared collections where friends upload memories.
- L2 Who posted or edited each memory, and sorting by person.
- L3 Sharing by link, and memories stored online.

How to avoid becoming "another Instagram": keep sharing small, private and invite-only (no feed, followers, likes or strangers), keep each memory a file the user owns that plays offline, and keep sound at the centre. A free experiment for L1 later: a shared Google Drive folder. Drive's `drive.file` permission limits which shared folders the app can see, so this needs research first.

## Suggested order

1. B1, B2
2. F1, F2, F3, F4
3. W1, W3
4. F5, F6, F7
5. F8, F9, F10
6. F11, once a design is approved; W2 any time
