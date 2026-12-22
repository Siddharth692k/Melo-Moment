---
name: google-play-build
description: Build the Google Play release of Melo Moment (signed Android App Bundle, .aab) and prepare it for upload. Use when asked for a Play Store build, an AAB, or a release for Google Play.
---

# Google Play build (AAB)

Produces `dist/MeloMoment-<version>-<versionCode>.aab`, signed with the **upload key**, ready for Play Console.

## Before every upload
1. **Bump `android.versionCode`** in `apps/mobile/app.json`. Play rejects a versionCode it has seen before. Bump `version` (shown to users, e.g. `0.2.0`) when the release has user-visible changes.
2. Make sure tests and checks pass: `npm test`, `npm run typecheck`, `npm run lint --workspace @melo/mobile`.

3. Take out what Google Play doesn't allow (kept for the APK from GitHub): `REQUEST_INSTALL_PACKAGES` with the in-app updates (`lib/updates.ts`, Settings › Updates; Play updates the app itself), and `MANAGE_EXTERNAL_STORAGE` with the import search (`lib/phone-files.ts`; the file picker stays). Update the privacy policy to match.

## Build
From the repo root, in a normal terminal (not a sandboxed shell, where Gradle fails with "Unable to establish loopback connection"):
```powershell
npm run build:play
```
Add `-- --clean` after changing `app.json` plugins or permissions. The script **refuses to build** without the upload key, because Play rejects debug-signed bundles.

## One-time: create the upload key
Only the user creates this. The passwords are theirs; never type, generate, store or repeat them yourself. Give them these commands to run in `apps/mobile`:
```powershell
mkdir keys
```
```powershell
keytool -genkeypair -v -storetype JKS -keystore keys\melo-upload.jks -alias melo-upload -keyalg RSA -keysize 2048 -validity 10000
```
`keytool` asks for a password and their name/organisation. Then they create `apps/mobile/keystore.properties`:
```
storeFile=keys/melo-upload.jks
keyAlias=melo-upload
storePassword=<their password>
keyPassword=<their password>
```
To keep passwords out of the file, they can leave those two lines out and set `MELO_UPLOAD_STORE_PASSWORD` and `MELO_UPLOAD_KEY_PASSWORD` environment variables instead.

Both files are **git-ignored**. Tell the user to back up `melo-upload.jks` and its password somewhere safe (a password manager). If they lose it, Play support has to reset the upload key. With **Play App Signing** (the default for new apps), Google holds the final app-signing key and this file is only the upload key.

## Upload
Play Console › the app › **Test and release** › choose a track (Internal testing first) › **Create new release** › upload the `.aab` › add release notes › review and roll out. Uploading and rolling out is the user's action in their own Play Console account.

First-time Play setup is also theirs: a developer account, the store listing, the content rating questionnaire, a privacy policy URL (Melo Moment stores everything on the device and has no server, which makes the data-safety form short), and target audience.

## What the command does
`scripts/build-android.mjs aab`: checks tools and that the upload key exists → `expo prebuild --platform android` (`plugins/with-release-signing.js` points release signing at `keystore.properties`) → `gradlew bundleRelease` → copies `android/app/build/outputs/bundle/release/app-release.aab` to `dist/`.

## Alternative: EAS
`npx eas-cli@latest build --platform android --profile production` builds in the cloud and can manage the key for you. It needs an Expo account and `eas.json` (`npx eas-cli@latest build:configure`).
