# Melo Moment — Architecture

> Save a photo together with a song, a voice note, or both. Everything stays on your device.

Status: **draft for review** · Platforms: Android, iOS (React Native + Expo), Windows (Tauri) · Date: 2026-12-11

---

## 1. What the app does

| # | Feature | Version |
|---|---|---|
| 1 | Pick an image from the device | v1 |
| 2 | Attach audio **from the device** (a downloaded MP3, M4A, WAV…) | v1 |
| 3 | Attach audio by **recording** in the app | v1 |
| 4 | Trim the audio (start and end) | v1 |
| 5 | **Mix**: a song plus a voice note on top, each with its own volume and start time | v1 |
| 6 | **Caption** | v1 |
| 7 | Save as a **Melo photo**: a normal JPEG with the audio hidden inside | v1 |
| 8 | Gallery: open a memory and its audio plays | v1 |
| 9 | Open Melo photos from the file manager or File Explorer ("Open with Melo Moment") | v1 |
| 10 | Export as **MP4** (for WhatsApp, Instagram) | v1 |
| 11 | **"On this day"** reminders | v1 |
| 12 | Reuse saved recordings across photos (a recordings library) | v1 |
| 13 | **Collections**: organise memories into named collections | v1 |
| 14 | Collections are **real folders** on the device, so the file manager shows the same organisation as the app | v1 |
| 15 | **Lock** a collection or a single memory with a **pattern, PIN or password** (optional fingerprint/face unlock on top) | v1 |
| 16 | In the default gallery app, a Melo photo behaves as a **normal photo** | v1 |
| 17 | **Dark mode**: follows the system setting, or set Light / Dark by hand (§11.1) | v1 |

**No server, no accounts, no cloud.** All data lives in the device's own storage.

---

## 2. High-level structure

One repository with a **shared TypeScript core** and two thin app shells.

```
melo-moment/
├─ packages/
│  ├─ core/            # Pure TypeScript, no platform APIs
│  │  ├─ format/       #   Melo JPEG reader/writer (the file format, §3)
│  │  ├─ manifest/     #   Manifest schema + validation (zod) + migrations
│  │  ├─ exif/         #   Read photo "date taken" (for On this day)
│  │  ├─ timeline/     #   Trim/mix math: track positions, durations, fades
│  │  ├─ memories/     #   On-this-day selection, sorting, search
│  │  ├─ collections/  #   Collection ↔ folder naming, reconcile after outside changes (§5)
│  │  └─ vault/        #   Lock format: key derivation, encrypt/decrypt via a crypto adapter (§6)
│  └─ design/          # Design tokens + brand assets (logo, icons, splash) — see packages/design/README.md
├─ apps/
│  ├─ mobile/          # Expo (React Native) — Android + iOS
│  │  ├─ app/          #   Screens (expo-router)
│  │  ├─ modules/melo-media/   # Native module: mix + MP4 export (§8)
│  │  └─ plugins/      #   Expo config plugins: file associations (§9)
│  └─ desktop/         # Tauri v2 — Windows .exe / .msi
│     ├─ src/          #   React UI (Vite)
│     └─ src-tauri/    #   Rust: file I/O, FFmpeg sidecar, file-open handling
└─ docs/
   └─ FORMAT.md        # Melo file format spec (§3, kept in sync with core)
```

**Tooling:** npm workspaces, TypeScript strict mode, Vitest for `core`.

**Rule:** anything that must behave the same on every platform (the file format, the manifest, the On this day logic) goes in `packages/core`. The app shells only handle platform-specific work: files, microphone, audio playback, notifications and encoding.

```
          ┌──────────────── packages/core (TS) ────────────────┐
          │ format · manifest · exif · timeline · memories     │
          └───────────────▲──────────────────────▲─────────────┘
                          │                      │
     ┌────────────────────┴───────┐   ┌──────────┴──────────────────┐
     │ apps/mobile (Expo RN)      │   │ apps/desktop (Tauri)        │
     │ expo-file-system  (files)  │   │ tauri-plugin-fs             │
     │ expo-audio  (record/play)  │   │ MediaRecorder + Web Audio   │
     │ expo-sqlite  (index)       │   │ tauri-plugin-sql (SQLite)   │
     │ expo-notifications         │   │ tauri-plugin-notification   │
     │ react-native-quick-crypto  │   │ WebCrypto + Rust argon2     │
     │ expo-secure-store / bio    │   │ Windows DPAPI / Hello       │
     │ melo-media native module   │   │ FFmpeg sidecar (Rust cmd)   │
     │  Android: Media3           │   │                             │
     │  iOS: AVFoundation         │   │                             │
     └────────────────────────────┘   └─────────────────────────────┘
```

---

## 3. The Melo file format

### 3.1 Idea
A Melo photo is a **valid JPEG** with extra data appended after the JPEG's end-of-image marker (`FF D9`). Every photo viewer reads the image and ignores the rest. Melo Moment reads the rest. Google Motion Photos use the same technique.

```
┌──────────────────────┬────────────────────┬───────────────┬──────────────┐
│ JPEG image (as-is)   │ Audio track blobs  │ Manifest JSON │ Footer (32 B)│
│ …FF D9               │ track 1, track 2…  │ UTF-8         │ fixed size   │
└──────────────────────┴────────────────────┴───────────────┴──────────────┘
                       └─────────────── Melo trailer ───────────────────────┘
```

The footer sits at a **fixed position at the end** of the file, so the app can recognise a Melo photo by reading only the last 32 bytes, without scanning the whole image.

### 3.2 Footer (32 bytes, little-endian)

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 8 | magic | ASCII `MELOMOMT` |
| 8 | 2 | formatVersion | `1` |
| 10 | 2 | flags | reserved, `0` |
| 12 | 4 | manifestLength | bytes of manifest JSON |
| 16 | 8 | trailerLength | bytes from the first byte after `FF D9` up to and including the footer |
| 24 | 4 | crc32 | CRC-32 of the manifest bytes |
| 28 | 4 | magicEnd | ASCII `MELO` |

**Reading:** check the last 32 bytes for both magics → read the manifest just before the footer → verify the CRC → locate the audio tracks by the offsets in the manifest (relative to the trailer start).

**Writing:** take the original JPEG bytes up to `FF D9` (dropping any old Melo trailer) → append the tracks → manifest → footer. The image pixels are **never re-encoded**, so there's no quality loss.

### 3.3 Manifest (JSON)

```jsonc
{
  "format": "melo-moment",
  "version": 1,
  "id": "0b7c…uuid",
  "createdAt": "2026-12-11T10:30:00Z",
  "takenAt": "2024-05-02T18:04:11+05:30",   // from EXIF if present, else null
  "caption": "Goa, last sunset of the trip",
  "collection": { "id": "c-91f…", "name": "Goa 2024" },  // null = Unsorted
  "durationMs": 30000,                      // length of the final mix
  "tracks": [
    {
      "id": "t1",
      "role": "music",                     // "music" | "voice"
      "source": "file",                    // "file" | "recording"
      "mime": "audio/mpeg",
      "offset": 0, "length": 5242880,      // byte range inside trailer
      "title": "Song name", "artist": "Artist",
      "sourceDurationMs": 214000,
      "trimStartMs": 72000, "trimEndMs": 102000,
      "startAtMs": 0,                      // where it begins in the mix
      "gain": 0.6,                         // 0..1 (ducked under voice)
      "fadeInMs": 800, "fadeOutMs": 1500
    },
    {
      "id": "t2",
      "role": "voice", "source": "recording",
      "mime": "audio/mp4",
      "offset": 5242880, "length": 412000,
      "sourceDurationMs": 18000,
      "trimStartMs": 0, "trimEndMs": 18000,
      "startAtMs": 4000, "gain": 1.0,
      "fadeInMs": 0, "fadeOutMs": 0
    }
  ],
  "photos": [                               // extra photos after the cover (slides); [] or absent = one photo
    { "id": "p2", "mime": "image/jpeg", "offset": 5654880, "length": 2810000 }
  ],
  "app": { "name": "Melo Moment", "version": "1.0.0", "platform": "android" }
}
```

- **Several photos (slides).** The first photo is always the JPEG itself, so galleries show it (the *cover*). Up to 19 more JPEGs are stored after the audio, byte for byte, listed in `photos` in slide order. Older files without `photos` read as one-photo memories, and older app versions keep the field when re-saving (unknown fields are kept). In the player each photo gets an equal part of the music; swiping jumps the music to that photo's part.

- **Originals plus settings, not a pre-mixed file.** The track audio is stored as you gave it, with trim and mix as settings, so every memory **stays editable**. Mixing happens live during playback and is only "baked" when exporting to MP4.
- v1 stores the whole source file (plus trim settings). **Later:** cut MP3/AAC at frame boundaries to store only the trimmed part, which makes files smaller.
- Unknown manifest fields must be kept when re-saving, so newer app versions stay compatible with older files.

### 3.4 File name and extension
- **Short videos.** A slide can have a short silent video (MP4, up to 15 s) whose first frame is the slide's photo. The videos follow the photos and are listed in `clips` (`slide`, `mime`, `offset`, `length`, `durationMs`, `check`). `check` is the CRC-32 of the first and last 64 KB: older versions keep the entry but not the bytes when they re-save a memory, so readers must verify it (and the `ftyp` header) and otherwise show the photo. The video's own sound, when used, is a normal voice track with `ofClip` set to the slide.
- **Big files go in pieces.** Because of those videos, everything that reads or writes whole memories (saving, editing, locking, backup, restore, sharing) works in 4 MB pieces (`src/lib/big-files.ts`). Video players read at most 12 MB ahead (`SMALL_BUFFER` in `src/lib/clips.ts`), and only one plays at a time.
- **Saved as `.jpg`** (e.g. `MeloMoment_20261211_103000.jpg`). Melo photos show up in the gallery and in every image viewer, and Melo Moment appears in the system's "Open with" list for JPEGs.
- When Melo Moment opens any JPEG, it checks for the footer:
  - Melo photo → opens the player
  - Plain photo → offers **"Add audio to this photo"**
- **Later option:** a "Share as `.melo`" action (same bytes, different extension) that opens directly in Melo Moment on any device that has it installed.

### 3.5 In the default gallery app
A Melo photo **is** a JPEG, so the phone's gallery, Google Photos, Samsung Gallery, Apple Photos and Windows Photos simply show the picture: same thumbnail, zoom, date and location. The audio is invisible to them and nothing plays. The gallery doesn't ask anything; only Melo Moment knows the audio is there.

Things to keep in mind:
- The file size shown in the gallery includes the audio (a photo might show as 8 MB instead of 3 MB).
- If the user **edits** the photo in the gallery (crop, filter), the gallery writes a new JPEG and the audio is lost from that copy. The original stays in Melo Moment's folder unless the gallery overwrote it, in which case Melo Moment will show it as a plain photo with an "Add audio" button.
- Cloud backup set to "original quality" keeps the bytes; "storage saver" re-compresses and drops the audio.

### 3.6 What breaks the hidden audio
WhatsApp/Instagram/Facebook photo uploads and most "edit photo" tools re-save the JPEG, which throws away the trailer. Copying the file, USB, Drive, email, Telegram files and WhatsApp's "Document" option keep it intact. The app tells users this when they share, and offers **Export MP4** for social apps.

---

## 4. Storage on the device

Two areas:
- **Public library**: the Melo photos themselves, in normal folders the user can see in their file manager and gallery. **This is the source of truth** for unlocked memories.
- **Private app area**: things only the app should touch (index, thumbnails, recordings, the locked vault).

```
PUBLIC LIBRARY  (visible in file manager / gallery)
Melo Moment/
├─ MeloMoment_20261211_103000.jpg      # Unsorted memories sit at the top level
├─ Goa 2024/                           # A collection = a folder
│  ├─ MeloMoment_20240502_180411.jpg
│  └─ MeloMoment_20240503_071502.jpg
└─ Amma's Birthday/
   └─ MeloMoment_20250817_200015.jpg

PRIVATE APP AREA  (hidden from other apps)
<app data>/
├─ melo.db                  # SQLite index (cache, can be rebuilt)
├─ thumbs/<id>.webp         # Gallery thumbnails (cache)
├─ recordings/<id>.m4a      # Recordings library (reusable voice notes)
├─ vault/                   # Locked memories, encrypted (§6)
├─ exports/                 # Temporary MP4 renders
└─ settings.json
```

| Platform | Public library | Private app area |
|---|---|---|
| Android | `Pictures/Melo Moment/` via **MediaStore** (`RELATIVE_PATH`), so the gallery shows each collection as an album | App internal storage (`filesDir`) |
| iOS | `Documents/Melo Moment/` → visible in the **Files** app under *On My iPhone › Melo Moment*. Optional mirror copy into a matching **Photos** album (see note) | `Library/Application Support/` (not visible in Files) |
| Windows | `Pictures\Melo Moment\` (normal folders in File Explorer) | `%APPDATA%\com.melomoment.app\` |

**The SQLite index** stores memories (`id, path, collectionId, takenAt, createdAt, caption, durationMs, trackSummary, thumbPath, locked, lockId`), collections (`id, name, folderPath, coverId, sortOrder, lockId`) and locks (§6). It only exists to make the app fast. If it's lost, the app rebuilds it by scanning the public library (reading each footer and manifest) and the vault.

**iOS note:** the iPhone Photos app has albums, not folders, and doesn't let apps place files into a folder tree. So on iPhone, the folder structure lives in the Files app. Mirroring into Photos albums is optional and makes a **copy**. Whether Photos keeps the hidden audio in that copy must be tested early (risk R1).

**Current state (v0.2):** Android 10+ keeps the library in `Pictures/Melo Moment/` through MediaStore, using a small local native module (`apps/mobile/modules/melo-store`). Memories saved by v0.1 in the app's own storage are moved there on first launch (each copy is checked before the original is removed). iOS and Android 9 or older use `Documents/Melo Moment/`. Both sit behind one interface, `apps/mobile/src/lib/backend.ts`.

**Android note:** from Android 10, the app can freely create, move and rename the files it created. After a reinstall, Android no longer counts those files as the app's own: the app asks for photo permission to read them again, and Android shows a one-time confirmation before the app moves or changes them (risk R7).

---

### Reinstalling (Android)
Without photo permission an app only sees the MediaStore files it created. Uninstalling erases that ownership (`owner_package_name` becomes empty), so a reinstalled Melo Moment can't see its earlier memories, although they're still in Pictures › Melo Moment. **Find memories from before reinstalling** (Home notice when collections look empty, and Settings › Storage) asks for photo permission, lists the unowned files, copies each one (same bytes, so ids, favourites and locks still match), removes the old copies after Android's own delete confirmation, and gives the copies their original names (`src/lib/recover.ts`; native `deleteWithConsent`, `rename`). If the user declines, the copies are removed and nothing changes. Google Drive restore skips memories still on the phone this way, so nothing is downloaded twice.

## 5. Collections

- A **collection** is a named group of memories. On disk it is **one folder** inside `Melo Moment/`. Memories not in any collection are "Unsorted" and sit at the top level.
- **A memory belongs to one collection at a time**, because it is one file in one folder. (Later option: "favourites" or tags as a light way to group across collections without moving files.)
- Every action in the app is mirrored on disk:

| In the app | On disk |
|---|---|
| Create collection "Goa 2024" | Create folder `Melo Moment/Goa 2024/` |
| Rename collection | Rename the folder (Android: update each file's `RELATIVE_PATH`) |
| Move memory to another collection | Move the file to that folder (the bytes don't change; the manifest's `collection` is only a hint written at creation) |
| Delete collection | Ask: "Delete the memories too" or "Move them to Unsorted". Deleted files go to the system trash or recycle bin where the platform has one |
| Set cover photo | Stored in `collections.json` (folders can't hold it) |
| Empty collection | Remembered in `collections.json` (MediaStore has no empty folders) |

- **Folder names** are cleaned by `core/collections`: characters Windows doesn't allow (`\ / : * ? " < > |`) are removed, length is limited, and duplicates get " (2)".
- **Changes made outside the app** (in the file manager or File Explorer) are picked up when the app opens or comes back to the foreground. Every Melo photo carries its own `id` in its manifest, so files are matched by id, not by name:
  - File moved to another folder → the app moves it to that collection
  - New folder containing Melo photos → becomes a new collection
  - File renamed → still recognised
  - File deleted → removed from the app
  - Plain JPEG dropped into a collection folder → shown with an "Add audio" button

---

## 6. Locking (pattern, PIN or password)

### 6.1 What the user can do
- Lock **a whole collection** or **a single memory**.
- Choose the lock type: **pattern** (3×3 grid, at least 4 dots), **PIN** (4–8 digits, 6 recommended) or **password**.
- Optionally allow **fingerprint / face unlock** as a shortcut (the pattern, PIN or password still works and is still required after a restart).
- Optional **app lock** that asks for unlock every time Melo Moment opens.

### 6.2 Locking means hiding from other apps too
A lock that only works inside Melo Moment is pointless if the same photo opens in the gallery. So **locking a memory moves it out of the public folder into the encrypted vault** in the private app area:

- It **disappears from the gallery and the file manager**
- Inside Melo Moment it shows as a locked tile 🔒 in its collection
- **Removing the lock** decrypts it and moves it back to its folder, where it's a normal photo again

The app clearly explains this when the user locks something for the first time.

### 6.3 How the encryption works
```
pattern / PIN / password ──Argon2id──▶ secret key ─┐
                                                   ├─ unwraps ─▶ lock key ─ unwraps ─▶ file key ─▶ decrypt memory
device hardware key (Keystore/Keychain/DPAPI) ─────┘
```
- Each locked memory is encrypted with its own random **file key** (AES-256-GCM). The photo, audio, caption and thumbnail are all encrypted.
  - The data is encrypted in **parts of 4 MB** (version 2 of the lock file), each with its own nonce and tag, and each tied to its place, so parts can't be swapped or left out. A memory with videos can be over 50 MB, more than Android lets an app hold in memory at once. Files locked by older versions (one piece) still open.
- Each lock (a collection or a single memory) has a random **lock key** that protects its file keys.
- The lock key is protected by **both** the user's secret (stretched with Argon2id, or PBKDF2-SHA256 with 600,000 rounds where Argon2 isn't available) **and** a key stored in the device's secure hardware (Android Keystore, iOS Keychain/Secure Enclave, Windows DPAPI).
  - This matters because a 4-digit PIN or a pattern only has a few thousand combinations. If someone copies the vault files to a PC, they can't try every PIN there, because the hardware key never leaves the phone.
- **Changing** the pattern, PIN or password only re-protects the lock key, so it's instant even for big collections.
- A pattern is stored as its sequence of dots (e.g. `0-4-8-5`) and treated like a PIN.
- **Wrong attempts:** after 5 wrong tries, wait 30 seconds, then the wait doubles. Nothing is ever wiped.
- While a locked item is open, the decrypted data stays **in memory only**, never written to disk. It locks again when the user leaves the app (or after a timeout the user chooses).
- Android blocks screenshots on locked screens (`FLAG_SECURE`); iOS and Windows blur the app preview in the app switcher.

### 6.4 Vault files
```
vault/
└─ <lockId>/
   ├─ lock.json             # lock type, Argon2 salt + settings, protected lock key,
   │                        # protected lock key for the recovery code
   ├─ <memoryId>.mvlt       # encrypted Melo photo   (magic "MELOVLT1" + nonce + data + tag)
   └─ <memoryId>.thumb.mvlt # encrypted thumbnail
```
The index only knows *that* a locked memory exists and which lock it belongs to. Captions, dates and thumbnails of locked memories are **not** stored in plain text anywhere.

### 6.5 Forgetting the PIN, and uninstalling
There is no server, so **nobody can reset a forgotten lock**, not even us. To prevent losing memories:
- When creating a lock, the app shows a **recovery code** (24 characters) once and asks the user to write it down. It can unlock the vault if the PIN is forgotten.
- The vault lives in the private app area, so **uninstalling the app deletes locked memories**. The app warns about this and offers **"Export locked backup"**: a `.melovault` file protected by the password or recovery code, which can be restored on any device.
- The vault is excluded from automatic OS backups (the hardware key wouldn't move to a new phone anyway). The `.melovault` export is the way to move it.

### 6.6 What the phone app does today (v0.4)
- **Built:**
  - Lock a single memory (player › 🔒) or a whole collection (collection › 🔒) with a pattern, PIN or password.
  - The recovery code is shown once, and you confirm you've saved it. A new lock closes as soon as locking finishes.
  - Unlock with the secret or the recovery code, with wait times after 5 wrong tries.
  - After unlocking with the recovery code: set a new PIN, pattern or password (forgotten, or restored on another phone).
  - Every 90 days, after unlocking: "Do you still have your recovery code?", with **Make a new one** (the old code stops working).
  - Remove a lock: always asks for the secret; memories go back to their collection, each checked before its locked copy is deleted.
  - Locked memories show as lock tiles in All memories and in their collection; tapping one unlocks and opens it. A memory that relocked while open shows an Unlock screen.
  - Edit a locked memory (saved back into its lock) and move it: into a locked collection (joins that lock, asks to unlock it first), to another collection (keeps its own lock), or out of a locked collection (back to the gallery, after asking).
  - New memories saved into a locked collection go straight to the vault; if it's closed, the app asks to unlock it first.
  - Renaming or deleting a collection that holds locked memories is blocked until they're unlocked or moved.
  - **Backup file** (Settings › Backup file): one `.melobackup` file with everything: memories (`memories/<collection>/<file>.jpg`, same bytes), the vault (still encrypted), recordings, favourites, collections and settings (not the app lock or fingerprint, which stay with the phone's secure storage). Opening it with Melo Moment (or Settings › Restore) adds what's missing and never overwrites; memories already on the phone, including ones hidden by a reinstall, are skipped by id. Big files are copied in 4 MB pieces. Before a manual backup with locked memories, the app warns that they'll need their recovery codes after a reinstall or on a new phone. The Drive backup's private file is the same format without the memories (Drive keeps them as photos). Format in `packages/core/src/vault/backup.ts`.
  - Everything locks again when the app goes to the background, and after a few idle minutes (Settings: 1, 5 (default) or 15 minutes, or only when leaving the app). Touches and playing count as activity.
  - Unlock once to view and edit. Actions that weaken protection or can't be undone ask for the secret again even while open: remove lock, share, delete, and moving out of a locked collection.
- **Crypto on the phone** (`apps/mobile/src/lib/crypto-adapter.ts`):
  - AES-256-GCM from `expo-crypto` (native).
  - PBKDF2-SHA256 at 120,000 rounds, computed natively in Kotlin (`modules/melo-store`), checked against RFC 7914 vectors and, at each launch, against the JavaScript version (used instead on any mismatch, and on iOS).
  - A random device key in `expo-secure-store` (Android Keystore / iOS Keychain, "this device only"). A lock from another phone reports "use your recovery code" instead of counting a wrong try.
- **Playing an unlocked memory:** it's decrypted into the app's private cache (other apps can't read it) and deleted when the app locks again. This is so the image and audio players can open it as a file.
- **App lock** (Settings › Security): a PIN, pattern or password to open the app, asked at start and after more than 30 s away (shorter trips, like picking a photo, don't count). Only a PBKDF2 check value is stored, in secure storage. It can be turned off (kept), changed or removed; each asks for it first. It guards the screens; locked memories keep their own encryption.
- **Fingerprint unlock** (Settings › Security, off by default): once a lock has been opened with its secret, its key is kept in secure storage ("this device only") and released after a biometric check (`expo-local-authentication`, no device-PIN fallback). Also opens the app lock. Turning it off deletes every kept key; removing a lock deletes its key.
- **Not yet:**
  - renaming a locked collection

### 6.7 On this day and locked memories
Reminders never show a locked memory's photo or caption. They say "You have a locked memory from this day" and ask for unlock in the app.

---

## 7. Audio

| Task | Mobile (Expo) | Windows (Tauri) |
|---|---|---|
| Pick an audio file | `expo-document-picker` (`audio/*`) | `tauri-plugin-dialog` |
| Record | `expo-audio` recorder → AAC `.m4a`, 44.1 kHz mono, 96 kbps | WebView2 `MediaRecorder` → Opus/WebM → FFmpeg → `.m4a` |
| Live mix playback | 2 × `expo-audio` players, started in sync, with gain and fades driven by `core/timeline` | Web Audio API (`AudioBufferSourceNode` + `GainNode` per track) |
| Waveform for trim | Decode in native module → peaks array | Web Audio `decodeAudioData` → peaks |

**Microphone permission** is requested the first time the user records, with a clear explanation (Android `RECORD_AUDIO`; iOS `NSMicrophoneUsageDescription`; Windows microphone privacy setting).

**Ducking:** when a voice track plays, the music gain automatically drops (default to 30%), with short ramps. The user can change the levels.

---

## 8. MP4 export (and the native module)

Output: H.264 video of the photos as slides (1280 px on the long side, 10 fps), with short videos moving in it (4 Mbps; `planVideoSlides` decides what shows when), plus the mixed audio in AAC. The caption can optionally be drawn on the image.

| Platform | Engine |
|---|---|
| Android | `melo-media` Expo module (Kotlin) using **AndroidX Media3 Transformer** |
| iOS | `melo-media` Expo module (Swift) using **AVFoundation** (`AVMutableComposition` + `AVMutableAudioMix` + `AVAssetWriter`) |
| Windows | **FFmpeg** bundled as a Tauri sidecar, driven from a Rust command |

Every platform gets the same input, an **export plan** built by `core/timeline` (tracks, trim ranges, offsets, gains, fades, output duration), so all three produce the same result.

FFmpegKit (the old cross-platform mobile option) was discontinued in 2025, which is why mobile uses the built-in OS media frameworks instead.

---

## 9. "Open with Melo Moment" from file managers

| Platform | How | What the user sees |
|---|---|---|
| Android | Intent filters for `ACTION_VIEW` + `ACTION_SEND` with `image/jpeg` (added by an Expo config plugin) | Melo Moment appears in the "Open with" chooser for photos, and in the Share sheet |
| iOS | `CFBundleDocumentTypes` for `public.jpeg` (rank *Alternate*) + a **Share Extension** (later) | Files app → Share → Melo Moment. iOS opens JPEGs in Quick Look by default and doesn't let third-party apps take over that tap. |
| Windows | `bundle.fileAssociations` for `jpg`/`jpeg` in `tauri.conf.json` (installer registers a ProgID); `tauri-plugin-single-instance` passes the file path to an already-running window | Right-click → Open with → Melo Moment. Windows may show "How do you want to open this?" after install. |

**The app never makes itself the default photo viewer.** The user chooses that.

On open, the shell passes the file to `core/format.read()`: a Melo photo goes to the player screen; a plain JPEG goes to "Add audio to this photo".

---

## 10. "On this day"

- **Date of a memory** = EXIF `DateTimeOriginal` of the photo (read by `core/exif`), or the date it was saved if the photo has none.
- `core/memories.onThisDay(today)` returns memories with the same day and month from earlier years.
- **Mobile:** local notifications can't run code when they fire, so each time the app opens it **schedules the next 30 days** of reminders ahead of time (iOS allows 64 pending). Default 9:00 AM, can be turned off in Settings.
- **Windows:** an in-app "On this day" banner, plus a notification when the app is running. (Optional later: start at login in the system tray.)

---

## 11. Screens

1. **Home**: "On this day" strip, collections row (locked ones show 🔒), recent memories, and a + button
2. **Collection**: grid of its memories; rename, set cover, lock/unlock, delete
3. **Create**: pick photo → add audio (File / Record / From recordings) → trim → mix → caption → choose collection → Save
4. **Recorder**: big record button, live level meter, play back, keep or redo
5. **Trim and mix**: waveform per track, drag handles, volume, voice start time
6. **Player**: full-screen photo, audio plays automatically, caption, Edit / Move to collection / Lock / Share / Export MP4
7. **Unlock**: pattern grid, PIN pad or password field, plus fingerprint/face button
8. **Set up a lock**: choose pattern / PIN / password, confirm it, show the recovery code once
9. **Recordings**: library of saved voice notes
10. **Settings**: appearance (System / Light / Dark), reminders, app lock, auto-lock timeout, default volume levels, storage used, export/import locked backup

The brand (logo, colours, type, icons, splash) is described in `packages/design/README.md`; tokens live in `packages/design/src/tokens.ts`.

### 11.1 Dark mode
- **Appearance setting:** *System* (default, follows the phone or Windows setting and switches live when it changes), *Light* or *Dark*. Stored in `settings.json`.
- **Every colour comes from the tokens** (`colors.light` / `colors.dark` in `packages/design`). Screens never hard-code a colour, so both modes stay complete. A `useTheme()` hook (mobile) and CSS variables on `<html data-theme>` (desktop) supply the active set.
- **Contrast is checked automatically:** `npm run contrast -w @melo/design` fails if any text, icon or waveform colour drops below WCAG AA (4.5:1 for text, 3:1 for icons and graphics) in either mode.
- **The player is always dark**, in both modes, so the photo stands out (like the phone's own gallery).
- **Photos are never tinted or dimmed** in dark mode; only the app around them changes.
- **Buttons and controls are solid orange** (`#FF7A45`) in both modes, with dark ink labels, because white text isn't readable on orange. The Sunset gradient is used only in the logo, app icon and splash, never on controls.

| Asset | Light | Dark |
|---|---|---|
| App icon (iOS 18+ also has dark and tinted variants) | `app-icon.png` | `app-icon-dark.png`, `app-icon-tinted.png` |
| Native splash | `splash-icon.png` on `#FF7A45` | `splash-icon-dark.png` on `#000000` |
| Animated splash | Gradient background, white sun | Dark background, gradient sun |
| Android adaptive icon | Same in both modes (Android 13+ themed icons use `android-monochrome.png`) | |

**Windows:** Tauri reads the system theme; the title bar follows it (`theme` set to follow the system in `tauri.conf.json`).

---

## 12. Risks and things to test first

| # | Risk | Plan |
|---|---|---|
| R1 | iOS Photos might strip the trailer on import | Test on a real iPhone early; fall back to the Files app |
| R2 | Android MediaStore or gallery apps might re-save the JPEG | Write through MediaStore as raw bytes; check with Google Photos and Samsung Gallery that the audio survives |
| R3 | Large songs make big photos (5–10 MB extra) | v1 accepts this; later store only the trimmed part (§3.3) |
| R4 | Keeping two audio players in sync on mobile | If drift is noticeable, move playback into the `melo-media` native module |
| R5 | MP4 export is the biggest native effort | Build it last; everything else works without it |
| R6 | FFmpeg licensing on Windows | Use an LGPL build of FFmpeg as a separate program (not compiled in) |
| R7 | After an Android reinstall, the app no longer "owns" its files in `Pictures/Melo Moment/` | Ask for photo permission to read them; use Android's one-time write confirmation before moving or editing them |
| R8 | A forgotten PIN or an uninstall loses locked memories (no server) | Recovery code at lock setup, clear warnings, `.melovault` backup export |
| R9 | Strong encryption on a phone is slow for big songs | Encrypt in native code (quick-crypto / Rust), stream large files in chunks |
| R10 | User changes folders in the file manager while the app is open | Rescan on app resume; match files by manifest id |

---

## 13. Build order

1. `packages/core`: format reader/writer + manifest + collection naming + vault format + tests (the foundation; tested on a PC) ✅
2. `packages/design`: design tokens, logo, app icons, splash ✅
3. `apps/mobile`: pick photo + pick audio + save Melo photo into `Melo Moment/` + home + player ✅ (tested on the Android emulator)
4. Collections (folders on disk) + reconcile after outside changes ✅ (Android: tested on the emulator; iOS not yet run)
5. Recording, trim and mix ✅ (built; song + trim + preview tested on a phone, recording and two-track save not yet)
6. Caption ✅, edit memory ✅, favourites ✅, zoomable full-screen photo ✅, recordings library (picker ✅, manage screen ⬜), On this day (in-app ✅, notifications ⬜)
7. **Smaller APK**: ARM-only sideload build (64-bit and 32-bit), code shrinking (R8), compressed native libraries ✅ (104 MB → 19.8 MB, runs on a phone)
7d. **Welcome tour and manual**: a swipeable tour on first launch, and Settings › How to use (same steps, `src/lib/guide.ts`), with the tour again ✅
7b. **Cache clean-up**: session leftovers removed at start-up, playback copies capped at 100 MB, Settings › Storage with Clear cache ✅
7c. **Photos without sound**: plain JPEGs in the library folder (e.g. edited in a gallery app) are listed on Home with "add sound" ✅
7a. **Several photos per memory** (slides that change with the music; add, reorder, make cover, remove in the editor) ✅ (built; phone test pending)
8. **Share / Save to Drive**: system share sheet for a memory (the file is sent byte for byte, audio included) ✅ (built, installed; not yet tried on the phone)
9. Locking: pattern / PIN / password, vault, recovery code ✅ (built; phone test pending). Biometrics and backup export ⬜
10. **Google Drive backup** (opt-in, §14) ✅ Android (needs the one-time Google Cloud setup, RUNNING.md §6a)
11. File associations: Android ✅ ("Open with Melo Moment" for JPEGs: plays Melo photos, Save to my library; plain photos start a new memory). iOS and Windows ⬜
12. `apps/desktop`: the same features in Tauri
13. MP4 export (native module on mobile, FFmpeg on Windows)

---

## 14. Google Drive backup

- **Off by default.** Settings › Back up to Google Drive › Sign in with Google.
- **Scope `drive.file`:** the app sees only the files it created. A light Google review, no paid security assessment.
- **Layout in Drive:** a visible `Melo Moment/` folder mirroring the library (memories as the same JPEGs, collections as folders), plus `Melo Moment/.backup/` with favourites, collections, settings, saved recordings and the **still-encrypted** vault (`.mvlt` and `lock.json`).
- **Files go phone → user's Drive directly;** there is still no Melo Moment server.
- **Backup, not live sync:** a queue uploads changes (create, edit, move, delete) with retry and an optional Wi-Fi-only setting, plus "Back up now". Restore on a new phone rebuilds the library; for the same memory id, the newer `modified` wins.
- **Locked memories** restore only with the PIN, pattern or password, or the recovery code (the device key doesn't travel).
- **Owner set-up (one time):** a Google Cloud project with the Drive API, OAuth clients for Android (signing-key SHA-1) and iOS, a consent screen and a privacy policy URL.
- Built after locking, so the vault is encrypted from the first backup.

**Built (v0.5, Android):**
- Sign-in: `@react-native-google-signin/google-signin` (Google Play services), scope `drive.file` only (`src/lib/google.ts`). No client ID in the code: Google matches the package name and signing-key SHA-1 registered in Google Cloud (RUNNING.md §6a).
- Drive client over the REST API with resumable uploads streamed from disk (`src/lib/drive.ts`).
- Engine (`src/lib/drive-backup.ts`): mirrors memories into `Melo Moment/` and `Melo Moment/<collection>/` (same JPEGs, `appProperties.meloId`), uploads only what changed (a local `drive.json` index keyed by memory id: name, folder, size, `updatedAt`), trashes memories deleted or locked on the phone, and uploads the private backup file (vault still encrypted, recordings, favourites, collections) as `Melo Moment/.backup/private.melobackup`.
- Automatic: once a day when the app is open, optionally Wi-Fi only (Settings). "Back up now" any time.
- Restore: downloads memories missing on the phone into their collections, then restores the private file (never overwrites).
- Not yet: iOS (needs an iOS OAuth client and `iosUrlScheme`), background runs while the app is closed, per-file progress.
