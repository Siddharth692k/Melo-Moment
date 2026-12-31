---
name: android-apk-build
description: Build an installable Android APK of Melo Moment (sideload onto phones, share for testing). Use when asked for an APK, an Android build to install, or a release build for a phone.
---

# Android APK build

Produces `dist/MeloMoment_DDMMYYYY_vNN.apk` (build date, then that day's build number v01, v02…; other processor types add `_<abi>`), a release build with the JavaScript bundled in, so it runs without the development server.

By default the APK is for every **ARM phone** (64-bit and 32-bit), with R8 shrinking and compressed native libraries (`expo-build-properties` in `app.json`). Pick another target when needed:
- `npm run build:apk -- --abi arm64-v8a`: 64-bit phones only, quicker for a test (`_arm64.apk`)
- `npm run build:apk -- --universal`: every device, including x86 emulators (`-universal.apk`, about 3× larger)

Ask which one if the user mentions an emulator or a very old phone.

## Steps
1. **From the repo root**, run the build in a normal terminal, not a sandboxed shell: Gradle needs a local loopback connection, and a sandbox fails with "Unable to establish loopback connection". In the Claude desktop app, use the Terminal panel (`run_in_terminal`):
   ```powershell
   npm run build:apk
   ```
   Add `-- --clean` to regenerate `apps/mobile/android` from scratch first. Do that after changing `app.json` plugins or permissions, or when a native build fails strangely.
2. Wait for `✔ APK ready: dist/…apk`. The first release build takes 5–15 minutes; later ones take about 1–3.
3. Report the path, size, version and **which key signed it** (the script prints this).

## Installing it
- **Over USB:** `adb install -r "dist/MeloMoment_DDMMYYYY_vNN.apk"` (the newest file in `dist/`). With several devices, add `-s <serial>` from `adb devices`. Xiaomi phones need **Install via USB** turned on in Developer options and the on-phone prompt accepted; a closed prompt gives `INSTALL_FAILED_USER_RESTRICTED`.
- **Without a cable:** send the file to the phone and open it. Android asks to allow installing from that app once.
- Installing over a **development build** works (same package `com.melomoment.app`, same debug key). Installing over a build signed with a *different* key fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`: uninstall first, which **deletes the app's private data** (recordings, settings, the locked vault). Memories in `Pictures/Melo Moment` stay. Warn the user before uninstalling.

## Signing
- Without `apps/mobile/keystore.properties` the APK is signed with the **debug key**. Fine for personal phones and testers; never upload it to Google Play.
- With the upload key set up (see the `google-play-build` skill), the APK is signed with it too.

## What the command does
`scripts/build-android.mjs apk`: checks Node ≥ 22.13, JDK ≥ 17 and the Android SDK → `expo prebuild --platform android` (applies `app.json` and `plugins/with-release-signing.js`) → `gradlew assembleRelease -PreactNativeArchitectures=<abi>` → copies `android/app/build/outputs/apk/release/app-release.apk` to `dist/`.

## If it fails
See RUNNING.md › Troubleshooting. Common causes:
- `ANDROID_HOME` is not set.
- Java is older than 17.
- A stale `android/` folder: rerun with `-- --clean`.
