# Running and building Melo Moment

How to set up, run, test and build Melo Moment on **Android**, **iOS** and **Windows**.

| Platform | Status | Built with |
|---|---|---|
| Android | Works, tested on an emulator and a Xiaomi phone | Expo (React Native), `apps/mobile` |
| iOS | Same code as Android, **not run yet** | Expo (React Native), `apps/mobile` |
| Windows | **Not built yet** (planned, see [Windows](#windows)) | Tauri, `apps/desktop` |

All commands are for **PowerShell** on Windows unless a section says otherwise.

---

## 1. Prerequisites

### Everyone
| Tool | Version | Check | Get it |
|---|---|---|---|
| Node.js | **22.13 or newer** (22 LTS or 24) | `node -v` | https://nodejs.org |
| npm | 10 or newer (comes with Node) | `npm -v` | |
| Git | any recent | `git --version` | https://git-scm.com |

### Android
| Tool | Version | Notes |
|---|---|---|
| JDK | **17** | `java -version`. Android Studio's bundled JDK also works. |
| Android Studio | latest | Installs the Android SDK and emulator. |
| Android SDK | Platform **37**, Build-Tools **37.0.0** | Android Studio › Settings › Languages & Frameworks › Android SDK. Gradle downloads missing parts on the first build. |
| Environment variable | `ANDROID_HOME` | Usually `C:\Users\<you>\AppData\Local\Android\Sdk` |
| A device | Android **7.0 (API 24) or newer** | An emulator (Android Studio › Device Manager) or a phone with USB debugging |

Add the SDK tools to `PATH` so `adb` works in any terminal:
```powershell
[Environment]::SetEnvironmentVariable('Path', $env:Path + ";$env:LOCALAPPDATA\Android\Sdk\platform-tools", 'User')
```
Open a new terminal afterwards and check with `adb devices`.

**Phone setup (once):** Settings › About phone › tap *Build number* 7 times → Developer options → turn on **USB debugging**.
**Xiaomi / Redmi / POCO** also need, in Developer options: **Install via USB** (to install the app) and, only for automated taps from a computer, **USB debugging (Security settings)**. After turning these on, unplug and replug the cable; some HyperOS versions also need a restart.

### iOS
Building an iPhone app needs **one** of these:
- **A Mac** with **Xcode** (latest) and CocoaPods, for local builds (`npx expo run:ios`), or
- **An Expo account** plus an **Apple Developer account** (paid, $99/year) for cloud builds with EAS, which work from Windows, or
- **Expo Go** on the iPhone, for quick testing from Windows (no build needed, see [iOS](#ios)).

### Windows (when the desktop app exists)
- **Rust** (stable) via https://rustup.rs
- **Microsoft C++ Build Tools** ("Desktop development with C++")
- **WebView2** (already installed on Windows 11)

---

## 2. First-time setup

```powershell
git clone <this repository> melo-moment
```
```powershell
cd melo-moment; npm install
```

`npm install` at the root installs everything: the shared core (`packages/core`), the design package (`packages/design`) and the mobile app (`apps/mobile`). It's an npm workspace, so always install from the **root**.

---

## 3. Everyday commands

Run from the repository root:

| What | Command |
|---|---|
| All tests (file format, vault, colour contrast) | `npm test` |
| Type-check every package | `npm run typecheck` |
| Lint the mobile app | `npm run lint --workspace @melo/mobile` |
| Rebuild logo, icons and splash from `packages/design/scripts/build-brand.mjs` | `npm run brand --workspace @melo/design` |
| Check colour contrast only | `npm run contrast --workspace @melo/design` |
| Web preview of the mobile screens (layout only; saving doesn't work in a browser) | `npm run web --workspace @melo/mobile` → http://localhost:8081 |

---

## 4. Android

All commands below run in `apps/mobile`:
```powershell
cd apps\mobile
```

### Run on an emulator or a phone (development build)
1. Start an emulator (Android Studio › Device Manager › ▶), **or** plug in a phone with USB debugging on.
2. Check the device is visible:
   ```powershell
   adb devices
   ```
3. Build, install and start:
   ```powershell
   npx expo run:android
   ```
   The first build takes **5–15 minutes**; later builds take about a minute. This also starts the development server (Metro). Keep that terminal open.

   With several devices connected, pick one by name:
   ```powershell
   npx expo run:android --device 23049PCD8I
   ```

### Day-to-day (app already installed)
You only need to rebuild after changing **native** things: `app.json`, adding a package with native code, or `modules/melo-store`. For code changes in `src/`, start the server and open the app:
```powershell
npx expo start --dev-client
```
```powershell
adb reverse tcp:8081 tcp:8081
```
Then open Melo Moment on the device. In the server terminal: **`r`** reloads the app, **`j`** opens the debugger, **Ctrl+C** stops it.

> `adb reverse` lets the device reach the server over USB. It's needed when Windows Firewall blocks the emulator's normal route (`10.0.2.2:8081`, which shows as "Cannot connect to Expo CLI") and for phones on USB. Run it again after replugging.

### After changing `app.json` (permissions, icons, splash)
The `android/` folder is generated from `app.json`; never edit it by hand. Regenerate it, then build:
```powershell
npx expo prebuild --platform android --clean
```
```powershell
npx expo run:android
```

---

## 5. iOS

### Quick test from Windows with Expo Go (no Mac needed)
1. Install **Expo Go** from the App Store. It must support Expo **SDK 58**.
2. Put the iPhone on the same Wi-Fi as the PC, then in `apps\mobile`:
   ```powershell
   npx expo start --go
   ```
3. Scan the QR code with the iPhone's Camera app.

Expo Go shows its own icon and splash, not Melo Moment's. Every feature used so far is available in Expo Go, so the app should run, but it **hasn't been tried on iOS yet**. On iPhone the library lives in **Files › On My iPhone › Melo Moment** (the Android-only MediaStore module is skipped automatically).

### Development build on a Mac
```bash
cd apps/mobile
npx expo run:ios                 # simulator
npx expo run:ios --device        # a connected iPhone (needs signing in Xcode)
```

### Cloud build from Windows (EAS)
```powershell
npx eas-cli@latest login
```
```powershell
npx eas-cli@latest build:configure
```
```powershell
npx eas-cli@latest build --platform ios --profile development
```
`build:configure` creates `eas.json` (not in the repo yet). Installing on a real iPhone needs an Apple Developer account; EAS walks you through registering the device and certificates.

---

## 6. Building installable apps

Two commands, from the repository root, in a normal PowerShell window:

| You want | Command | Result |
|---|---|---|
| An **APK** to install on phones | `npm run build:apk` | `dist/MeloMoment_DDMMYYYY_vNN.apk` (e.g. `MeloMoment_13122026_v01.apk`; vNN counts that day's builds) |
| A **Google Play** release (App Bundle) | `npm run build:play` | `dist/MeloMoment-<version>-<versionCode>.aab` |

Add `-- --clean` (e.g. `npm run build:apk -- --clean`) to regenerate the Android project from scratch first. Do that after changing `app.json` plugins or permissions. The first release build takes 5–25 minutes.

**APK size.** The APK runs on every **ARM phone**, 64-bit and 32-bit (some recent phones, such as the Galaxy A13, have a 32-bit Android and refuse a 64-bit-only app), with code shrinking and compressed native libraries, which keeps it small. Other options:

| Option | For |
|---|---|
| `npm run build:apk -- --abi arm64-v8a` | Only 64-bit phones, for a quicker test build |
| `npm run build:apk -- --universal` | Every device, including emulators (larger) |

The Play bundle always contains every processor type; Google Play sends each phone only its own.

Each command checks Node, Java and the Android SDK, applies `app.json`, builds with Gradle, and copies the result to `dist/` with a clear name. It also prints which key signed it. The same steps are written up as Claude skills in `.claude/skills/` (`android-apk-build`, `google-play-build`, `windows-exe-build`).

### Android APK (sideload)
```powershell
npm run build:apk
```
Install it with `adb install -r "dist\MeloMoment_13122026_v01.apk"`, or copy the file to the phone and open it. Without an upload key (below), the APK is signed with the **debug key**: fine for your own phones and testers, not for Google Play.

### Google Play (App Bundle)
**One-time: create your upload key.** In `apps\mobile`:
```powershell
mkdir keys
```
```powershell
keytool -genkeypair -v -storetype JKS -keystore keys\melo-upload.jks -alias melo-upload -keyalg RSA -keysize 2048 -validity 10000
```
Then create `apps\mobile\keystore.properties`:
```
storeFile=keys/melo-upload.jks
keyAlias=melo-upload
storePassword=<your password>
keyPassword=<your password>
```
Leave the two password lines out (recommended): the build then asks for the password in the terminal, hidden, and never saves it. Or set the `MELO_UPLOAD_STORE_PASSWORD` and `MELO_UPLOAD_KEY_PASSWORD` environment variables.

This project's sideload release key is `keys/melo-release.jks` (alias `melo-release`, PKCS12): APKs shared on GitHub are signed with it, so updates install over each other. Both files are git-ignored. **Back up `melo-upload.jks` and its password**; losing them means asking Google to reset your upload key.

**Every release:** bump `android.versionCode` in `apps/mobile/app.json` (Play rejects a number it has seen before), then:
```powershell
npm run build:play
```
Upload the `.aab` in Play Console › your app › Test and release › a track › Create new release. The command refuses to build without the upload key, because Play rejects debug-signed bundles.

`apps/mobile/plugins/with-release-signing.js` is what makes release builds use the upload key. It re-applies itself whenever the Android project is regenerated.

**Alternative: EAS** builds in the cloud and can manage the key for you:
```powershell
npx eas-cli@latest build --platform android --profile production
```

The development build that `npx expo run:android` makes is at `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`. It needs the development server running.

### iOS for the App Store / TestFlight
Needs an Apple Developer account:
```powershell
npx eas-cli@latest build --platform ios --profile production
```
```powershell
npx eas-cli@latest submit --platform ios
```

### Windows
Not available yet; see below.

---

### Publishing an APK on GitHub (Releases)

Users download Melo Moment from <https://github.com/Siddharth692k/Melo-Moment/releases/latest>
(the website's Download button points there). Only publish APKs signed with the release key
(`keys/melo-release.jks`), so each version installs over the last one.

1. Bump `android.versionCode` by **2** (the number in between belongs to the go-back copy, step 2) (and `version` if it's a new version) in `apps/mobile/app.json`.
2. `npm run build:apk dist\MeloMoment_DDMMYYYY_vA.B.C.apk`, with the APK of the release
   **before** this one (asks for the key password). Besides the new APK it makes
   `dist/MeloMoment_back_to_vA.B.C.apk`: the same old app with a versionCode one above the new
   one, for Settings › Updates › Go back. (Android won't install a lower versionCode over a
   higher one.) Upload both to the GitHub release. Before that, check on a phone that the old
   version still opens what the new one saved; if it doesn't, leave the go-back copy out. Then copy the newest APK in `dist/` to
   `dist/release/MeloMoment_DDMMYYYY.apk`.
3. Check the signature: `apksigner verify --print-certs <apk>` must show `CN=Melo Moment`
   (certificate SHA-256 `35dca4f4…59d4320`).
4. Publish with GitHub CLI (`winget install GitHub.cli`, `gh auth login` once):
   ```powershell
   gh release create v0.1.1 dist\release\MeloMoment_DDMMYYYY.apk --title "Melo Moment 0.1.1" --notes-file dist\release\notes.md --target develop --latest
   ```

5. Update the website: in `website/index.html`, change the three places marked `RELEASE`
   (version and download link) and the size. Then write the file the app's update pop-up reads,
   with the exact APK from step 4 and 1 to 6 short lines about what's new:
   ```powershell
   node scripts/make-version-json.mjs dist\MeloMoment_DDMMYYYY_vX.Y.Z.apk "First new thing" "Second new thing" --back dist\MeloMoment_back_to_vA.B.C.apk
   ```
   Deploy the website last (§6b): phones offer the update as soon as `version.json` is live.

   To try the pop-up before a release, build a test app that counts itself as old. It offers the
   newest published version (never publish this build):
   ```powershell
   $env:EXPO_PUBLIC_UPDATE_TEST='1'; npm run build:apk; Remove-Item Env:EXPO_PUBLIC_UPDATE_TEST
   ```

Released so far: **v0.1.0** (15 Dec 2026), `MeloMoment_15122026.apk`; **v0.2.0** (16 Dec 2026), `MeloMoment_16122026.apk`; **v0.3.0** (16 Dec 2026), `MeloMoment_16122026_v0.3.0.apk`; **v0.4.0** (16 Dec 2026), `MeloMoment_16122026_v0.4.0.apk`; **v0.5.0** (21 Dec 2026), `MeloMoment_21122026_v0.5.0.apk`; **v0.6.0** (21 Dec 2026), `MeloMoment_21122026_v0.6.0.apk`; **v0.6.1** (21 Dec 2026), `MeloMoment_21122026_v0.6.1.apk`; **v0.6.2** (22 Dec 2026), `MeloMoment_22122026_v0.6.2.apk`; **v0.7.0** (22 Dec 2026), `MeloMoment_22122026_v0.7.0.apk`; **v0.8.0** (22 Dec 2026), `MeloMoment_22122026_v0.8.0.apk`; **v0.8.1** (22 Dec 2026), `MeloMoment_22122026_v0.8.1.apk`; **v0.8.2** (22 Dec 2026), `MeloMoment_22122026_v0.8.2.apk`; **v0.8.3** (23 Dec 2026), `MeloMoment_23122026_v0.8.3.apk`; **v0.9.0** (31 Dec 2026), `MeloMoment_31122026_v0.9.0.apk`; **v0.9.1** (31 Dec 2026), `MeloMoment_31122026_v0.9.1.apk`; **v0.10.0** (31 Dec 2026), `MeloMoment_31122026_v0.10.0.apk`, with `MeloMoment_back_to_v0.9.1.apk` for Go back; **v0.10.1** (31 Dec 2026), `MeloMoment_31122026_v0.10.1.apk`, with `MeloMoment_back_to_v0.10.0.apk`; **v0.11.0** (2 Jan 2027), `MeloMoment_02012027_v0.11.0.apk`; **v0.11.1** (2 Jan 2027), `MeloMoment_02012027_v0.11.1.apk`, with `MeloMoment_back_to_v0.10.1.apk`.

## 6a. Google Drive backup: one-time Google Cloud setup

Settings › Google Drive backup signs in with Google and asks for the `drive.file` scope (the
app sees only the files it creates). Google only allows that for an app registered in a
Google Cloud project. Do this once, in a browser, with the Google account that will own the
app. Nothing needs to be copied into the code: on Android, Google recognises the app by its
package name and signing key.

1. Open <https://console.cloud.google.com>, create a project (e.g. **Melo Moment**).
2. **APIs & Services › Library** → search **Google Drive API** → **Enable**.
3. **Google Auth Platform** (OAuth consent screen) → **Get started**:
   - App name **Melo Moment**, your email as support email.
   - Audience **External**. Contact email: yours.
4. **Data access** → **Add or remove scopes** → tick `.../auth/drive.file` → **Update** → **Save**.
5. **Audience** → either
   - stay in **Testing** and add your Gmail under **Test users** (Google then asks you to
     reconnect Drive backup about every 7 days); or
   - **Publish app**: `drive.file` is a non-sensitive scope, so no Google review is needed and
     sign-ins don't expire. Google first wants **Branding** completed: an app home page and a
     privacy policy page (public web links) on an authorised domain.

   Current state (project `melo-moment`): **In production** (published 15 Dec 2026). Home page
   `https://melo-moment.pages.dev/`, privacy policy `https://melo-moment.pages.dev/privacy`,
   authorised domain `melo-moment.pages.dev`. No logo uploaded (a logo would need Google review).
   Android clients: **Melo Moment Android (release)**, SHA-1 of `keys/melo-release.jks`
   `70:57:27:73:33:22:4D:A3:BC:90:5F:6A:3D:92:7E:DA:5D:1D:4C:4D` (the APKs shared on GitHub), and
   **Melo Moment Android** with the debug key (test builds; delete it once only release APKs are used).
6. **Clients** → **Create client** → type **Android**:
   - Package name: `com.melomoment.app`
   - SHA-1: the signing key of the APK you install. For `npm run build:apk` without an upload key
     (debug key) it is `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`.
     Check any APK with `apksigner verify --print-certs <apk>`.
   - If you later sign with your own upload key (§6, Google Play), add a second Android client
     with that key's SHA-1.
7. Install the app, open **Settings › Google Drive backup › Connect Google Drive**.

"Google sign-in isn't set up for this app yet" means step 6 doesn't match the installed APK
(package name or SHA-1). Changes in Google Cloud can take a few minutes to apply.

> The debug key is the same public key on every developer's machine. That's fine for your
> own phones; before giving the app to other people, sign it with your own key (§6) and
> register that SHA-1 instead.

## 6b. Website (Cloudflare Pages)

`website/` is the public site: home page and privacy policy (the privacy text is also in the app,
`apps/mobile/src/lib/privacy.ts`: change both together). It is a Cloudflare Pages project called
`melo-moment`, served at <https://melo-moment.pages.dev>. To publish changes:

```powershell
npx wrangler@4 login --scopes account:read user:read pages:write
npx wrangler@4 pages deploy website --project-name melo-moment --branch main
```

Preview locally with the `website` entry in `.claude/launch.json` (port 8090).

## 7. Windows

The Windows app (`apps/desktop`, **Tauri** with React) is planned in [ARCHITECTURE.md](ARCHITECTURE.md) (build order step 9) but **doesn't exist yet**. Once it does, the commands will be:

| What | Command (in `apps/desktop`) |
|---|---|
| Run in development | `npm run tauri dev` |
| Build the installer | `npm run tauri build` → `src-tauri/target/release/bundle/msi/*.msi` and `nsis/*-setup.exe` |
| Make app icons from the brand icon | `npx tauri icon ../../packages/design/brand/app-icon.png` |

---

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `INSTALL_FAILED_USER_RESTRICTED: Install canceled by user` | The phone's install prompt was closed or refused. On Xiaomi, turn on **Install via USB**, then install again: `adb install -r android\app\build\outputs\apk\debug\app-debug.apk` |
| App stuck on the splash / "Cannot connect to Expo CLI" | Start the server (`npx expo start --dev-client`), run `adb reverse tcp:8081 tcp:8081`, then reopen the app. |
| Code changes don't show up | Press **`r`** in the server terminal, or force-close and reopen the app. |
| `adb: more than one device/emulator` | Add `-s <serial>` (see `adb devices`), e.g. `adb -s 62d4c778 reverse tcp:8081 tcp:8081`. |
| Taps from the computer fail with `INJECT_EVENTS` (Xiaomi) | Turn on **USB debugging (Security settings)**, replug, restart the phone if needed. Only matters for automated testing. |
| "Microphone is off for Melo Moment" and no permission prompt | Make sure no plugin in `app.json` sets `microphonePermission: false` (it removes `RECORD_AUDIO` from the whole app), then `npx expo prebuild --platform android --clean` and rebuild. |
| Gradle: `Unable to establish loopback connection` | The terminal is sandboxed or blocked by security software. Run the build from a normal PowerShell window. |
| Native build errors after pulling changes | `npx expo prebuild --platform android --clean`, then `npx expo run:android`. |
| Something odd with packages | `npx expo-doctor` (in `apps/mobile`) checks versions and config. |

---

## 9. Where things are

```
packages/core     Melo photo format, vault crypto, timeline, collections logic (+ tests)
packages/design   Colours, type, logo/icon/splash generator, contrast check
apps/mobile       The Android/iOS app (Expo Router screens in src/app)
apps/mobile/modules/melo-store   Small Android native module (MediaStore: Pictures/Melo Moment)
ARCHITECTURE.md   How everything fits together, and the build order
```
