# Melo Moment: project context

A summary of the project and the conversations that built it, written so a person or an AI assistant (Claude, ChatGPT…) can pick up the work. It is a summary, not a transcript. Last updated 17 December 2026, at v0.4.0. What's next is in [ROADMAP.md](ROADMAP.md).

## The idea

**Melo Moment keeps a photo together with a song or your voice. Open it, and the moment plays again.**

- A memory is a photo (or several, as slides) plus a song from the phone (trimmed to a part), a recorded voice note on top, or both.
- Each memory is **one normal JPEG file** with its sound and details stored inside it, after the image. Galleries show it as a photo; Melo Moment plays it.
- **Free, private and open source.** No account, server, ads or tracking. Memories stay on the phone, or in the user's own Google Drive if backup is on. MIT licence.
- Owner and developer: Siddharth (GitHub `Siddharth692k`). Repo: https://github.com/Siddharth692k/Melo-Moment, branch `develop`.
- Website: https://melo-moment.pages.dev (Cloudflare Pages), with What's new and Privacy pages.

## Platforms and distribution

- **Android first.** Windows, iOS and Mac are planned. `apps/desktop` (Tauri) exists for Windows.
- **Sideload only for now**: signed APKs on GitHub Releases and the website, no Play Store yet.
- Releases: v0.1.0 (15 Dec 2026), v0.2.0, v0.3.0, v0.4.0 (16 Dec 2026), v0.5.0 (21 Dec 2026), v0.6.0, v0.6.1 (21 Dec 2026), v0.6.2 (22 Dec 2026), v0.7.0, v0.8.0, v0.8.1, v0.8.2 (22 Dec 2026), v0.8.3 (23 Dec 2026), v0.9.0, v0.9.1, v0.10.0, v0.10.1 (31 Dec 2026), v0.11.0, v0.11.1 (2 Jan 2027, latest).

## Tech stack

- Monorepo:
  - `packages/core`: TypeScript file format, manifest schema (zod), EXIF date reader; tests with vitest.
  - `packages/design`: colours, fonts, spacing.
  - `apps/mobile`: the app.
  - `website/`: static HTML and CSS.
- Mobile: Expo SDK 58, React Native 0.88, expo-router, React Compiler, Reanimated 4, Gesture Handler 3 hooks, expo-audio, expo-image, expo-image-manipulator, @shopify/react-native-skia (photo editor), expo-location.
- Native module `apps/mobile/modules/melo-store` (Kotlin):
  - MediaStore library and audio listing by category;
  - tap sound (SoundPool);
  - AAC → M4A remux;
  - MP4 video export (Media3 Transformer);
  - PBKDF2;
  - place search (Android Geocoder).

## The file format (`packages/core`)

- JPEG bytes, then a trailer: audio tracks, extra photos, a JSON manifest, and a footer that is found by reading the last 32 bytes.
- Manifest fields:
  - `id`, `createdAt`, `updatedAt`, `takenAt` (from EXIF), `caption`;
  - `location {name}`: the name only, never coordinates;
  - `collection`, `photos[]`, `app` (name, version, platform);
  - `tracks[]`: role music or voice; trim; `startAt`; gain; fades; and an optional `credit` (licence) for free music.
- Unknown fields are kept (`passthrough`) for forward compatibility.

## Features as of v0.4.0

- **Memories:** several photos as slides, a song (from the phone, in tabs: Songs, Recordings, WhatsApp, Podcasts, Ringtones, Other) and/or a voice note. The song gets quieter under the voice. Memories play on repeat.
- **Free music:** Openverse (Jamendo, Freesound, Wikimedia Commons), only CC0, public domain, CC BY and CC BY-SA. Credits are saved and shown.
- **Collections** are real folders in `Pictures/Melo Moment`. There are favourites and On this day.
- **Locks:** a memory or collection can be locked with a PIN, pattern, password or fingerprint, and the whole app can be locked.
  - Encryption is AES-256-GCM, with keys protected by Android Keystore and a recovery code.
- **Sharing:** as an MP4 video (mixed exactly as the app plays it) or as the Melo photo file. Bug B1: chat apps currently strip the sound from the photo.
- **Backup:** to Google Drive (`drive.file` permission) or to a single backup file.
- **Photo editor:**
  - Crop (free or fixed shapes), rotate, flip.
  - 10 filters and adjustments (Skia colour matrices).
  - Instagram-style text and emoji: fonts, text and box colours, colour dropper, move, pinch, rotate, bin.
  - Everything is drawn at full size when saved. Only the edited photo is kept, with its original date taken.
- **Location:** type a place, pick a suggestion while typing (Android Geocoder plus Photon/OpenStreetMap, skipped if slow), or use the current location. Only the name is saved.
- **Feel:** vibration and an original tap sound, each with levels; screens slide like on iOS; light and dark mode; tablets.

## Decisions and rules the owner has set

- No gradients on buttons or controls. Gradients only in the logo, app icon and splash.
- Sideload only for now.
- **Never** handle the app's signing key or its password. The owner types the password into the build prompt. Never commit `keys/` or `keystore.properties`.
- Before uninstalling the app, confirm with the owner (uninstalling deletes locked memories and recordings). Never suggest "Clear data".
- No copyrighted music anywhere public, such as the website. The website's "Play a moment" plays an original retro-pop tune made live with Web Audio.
- No personal photos on the website. Screenshots use a demo sunset illustration.
- Website and privacy policy show no email. Bug reports go to GitHub Issues. The owner's Instagram and LinkedIn are shown under "The developer".
- The privacy policy exists in two copies (`apps/mobile/src/lib/privacy.ts` and `website/privacy.html`); change both together.
- Post-quantum: the vault uses AES-256 (fine). Only the APK signing key is RSA-2048; rotate it when Android supports post-quantum signatures. Stronger PIN hashing was offered and deferred by the owner.
- Budget: nothing that needs paid servers, storage or accounts for now (shared collections, cloud sync, online links come later).

## How to build and release (see `RUNNING.md`)

- Build: `npm run build:apk` from the repo root (expo prebuild + Gradle). It prompts for the signing key password, which the owner types. Output: `dist/MeloMoment_DDMMYYYY_vNN.apk`.
- Check: `apksigner verify --print-certs`. The signing certificate SHA-256 is `35dca4f49120051ba6d277fff15e2028b8861b313bda3e041a6071faa59d4320`.
- Install: `adb install -r`.
- Before calling work done:
  - in `apps/mobile`: `npx tsc --noEmit` and `npx expo lint`;
  - in `packages/core`: `npx vitest run`.
- Release steps:
  1. Bump `version` and `versionCode` in `apps/mobile/app.json` and the package.json files.
  2. Build and check the APK.
  3. Write notes in `dist/release/notes-X.md` (git-ignored).
  4. Publish with `gh release create`.
  5. Update the website download links, What's new (`website/updates.html`) and README, and run `scripts/make-version-json.mjs` (the file the app's update pop-up reads). Deploy the website after the GitHub release.
- Deploy the website: `npx wrangler@4 pages deploy website --project-name melo-moment --branch main`. Bump the `style.css?v=` value when the CSS changes.

## Lessons learned

- Skia's own JPEG output can't always be read back on Android. Encode PNG in Skia, then convert to JPEG with expo-image-manipulator.
- `ImageManipulator.manipulate(ref)` with no actions returns the same bitmap.
- An edited memory keeps its file name, so image caches need a `cacheKey`.
- The React Compiler lint rejects reading refs during render. Use hooks or shared values.
- Photon's public server is sometimes down, so the phone's Geocoder comes first. The Geocoder often returns an address instead of the place's name, so the typed name is kept.
- Predictive back on Android closed the app. It's turned off, and screens use `ios_from_right` animations instead.
