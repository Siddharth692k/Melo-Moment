# Melo Moment roadmap

> **Deferred by the owner (21 Dec 2026), do later:** W3 (LinkedIn post), P1 (QR sharing between nearby phones), P2 (sync across platforms), L1–L3 (shared collections and links).

Collected from user feedback, 17 December 2026. Latest release: **v0.8.3** (23 Dec 2026).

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
| F7 | ✅ Done (20 Dec 2026; voice notes got the same waveform picker, without set lengths, 21 Dec). Instagram-style part picker: a scrolling waveform under a fixed window, 15s / 30s / full lengths, plays while dragging | M |
| F8 | ✅ Done (20 Dec 2026). Swipe up and down between memories, like Reels (collection, All, Favourites, On this day); left and right stays for photos | M |
| F9 | ✅ Done (21 Dec 2026; collection songs in backups since v0.5.0). One song for a whole collection, with a **Play collection** slideshow that mutes each memory's own sound. The song is kept with the collection's details on the phone and included in backups | M |
| F10 | ✅ Done (20 Dec 2026). Left-hand / right-hand / both-hands layout setting: moves the main buttons (+, play, editor actions) to the chosen side | M |
| F11 | ✅ Done (21 Dec 2026). Guided creation in 3 steps (Photos → Sound → Details); the whole photo stays in view, same place and size, on every step. Editing a saved memory keeps one screen. Mock-up: `docs/mockups/guided-creation.html` | L |
| F12 | ✅ Done (21 Dec 2026). A QR code to get the app: on the website (wide screens) and in Settings | S |
| F13 | Videos in a memory, with a switch to mute the video's own sound. **Plan below, waiting for approval** | L |

## Proposed 22 Dec 2026, waiting for approval

| # | Feature | Notes |
|---|---|---|
| F14 | Update pop-up in the app | **Built 22 Dec 2026, confirmed on the phone:** `lib/updates.ts`, `components/UpdateHost.tsx`, Settings › Updates (how many versions behind, and what each added). Reads `website/version.json` every 6 hours at most (once a day before v0.8.2), offers a newer version on the home screen, downloads the release APK, checks its SHA-256, opens Android's installer. Uses `REQUEST_INSTALL_PACKAGES`; Google Play doesn't allow apps to update themselves, so remove the permission and the feature before a Play release. |
| F15 | Tell memories from originals in the gallery | **Mark built 22 Dec 2026:** automatic, one tap for older memories, one switch in Appearance. Still proposed: a private safety copy so a memory deleted in the gallery can be restored; an offer to remove the original after saving. |
| F16 | Short messages (toasts) at the bottom | **Built 22 Dec 2026, confirmed on the phone:** says when an action worked or failed; closes by itself, with the cross or with a swipe left, right or down. `components/Toast.tsx`. |
| F17 | Import list | **Built 22 Dec 2026, confirmed on the phone:** Settings › Import memories shows the memories and backups found on the phone (`lib/phone-files.ts`, `app/settings/import.tsx`). Uses `MANAGE_EXTERNAL_STORAGE`, asked for only there; Google Play allows it only for some kinds of apps, so remove it (the file picker stays) before a Play release. |
| F18 | Slideshow speed | **Built 22 Dec 2026, confirmed on the phone:** Settings › Slideshow, 2 to 15 seconds per photo when a collection plays with its song. |
| F19 | Scan again in lists | **Built 22 Dec 2026, confirmed on the phone:** Import memories and Choose audio list again when the user comes back to the app, with Scan, or by pulling down; new items come first, marked New. |
| F20 | Moving loading icons | **Built 22 Dec 2026, confirmed on the phone (in v0.8.1):** sound bars, record, photo, magnifier, pin, lock and arrow instead of spinning circles, still when animations are off. `components/Loader.tsx` (icon), `Loading.tsx` (icon and words). With it: Refresh in Settings › Updates, and click feedback on text links (`Text` in `ui.tsx`). |
| D1 | Android developer verification | Global rollout starts January 2027, spreading over several months. Unregistered apps need Android's advanced flow. Free limited account: up to 20 devices. The owner has to register. |

## Website and outreach: now, free

| # | Item |
|---|---|
| W1 | ✅ Done (17 Dec 2026, commit 9bf6117). SEO: meta description, Open Graph and Twitter cards (link previews), JSON-LD `SoftwareApplication`, `sitemap.xml`, `robots.txt`, canonical URLs. Google Search Console needs the owner's Google account (free). |
| W2 | ✅ Done (21 Dec 2026). Click sounds on the website (the app's synthesized clap, Web Audio), with an off switch. |
| W3 | A LinkedIn post about the app. Draft text and image prepared here; the owner posts it. |

## F13: videos in a memory (plan)

Store the video inside the same Melo file, after the cover JPEG (a frame from the video), as a manifest field older versions ignore, so they still show the cover with the song. Play it with expo-video from a cached copy, as audio is played today.

Edge cases to handle:

- **Size.** Memories are read, encrypted and backed up whole, in memory. A long 4K video would crash the app, so: limit the length (60 s suggested), shrink to 1080p on the phone before saving, and move reading, locking and backups to the native side in pieces.
- **Sound.** Video sound on or off per memory; when on, it mixes with the song and voice (the song gets quieter, as for voice). No mute switch for a video without sound. The collection song always mutes it.
- **Length.** Choose the part of the video (the same waveform-style picker). The song part loops or stops with the video: decide which.
- **Swiping.** Only the memory in view plays; neighbours show the cover frame, so swiping stays smooth.
- **Mixed slides.** A video among photos plays to its end before the next slide, in the player and the collection slideshow (not the 5 s photo timer).
- **Editing.** Crop, filters and text are for photos; for a video only trim, cover frame and the mute switch (crop and rotate later).
- **Phone videos:** portrait and landscape (rotation flag), HDR and 10-bit, 120/240 fps slow motion, HEVC on older phones, no sound track, videos still in Google Photos' cloud, Motion Photos, unreadable files: say what's wrong, never crash.
- **Sharing.** Video (MP4) export must combine the clip with the song and voice; Melo photo files get bigger (fine for WhatsApp Documents).
- **Other:** tile badge for videos, "Open with Melo Moment" for videos, storage full while saving, locked memories, backups and restore, FORMAT.md, the website.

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
6. F11 ✅, W2 ✅
7. F13 (videos), once its plan is approved
