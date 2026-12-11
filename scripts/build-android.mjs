#!/usr/bin/env node
// One-command Android builds for Melo Moment.
//
//   npm run build:apk     → dist/MeloMoment-<version>.apk   (install directly on a phone)
//   npm run build:play    → dist/MeloMoment-<version>.aab   (upload to Google Play)
//
// Options (after `--`):  --clean   regenerate android/ from scratch first
//
// Steps: check tools → (Play only) check upload key → expo prebuild → Gradle release build
//        → copy the result to dist/ with a clear name.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mobile = join(root, 'apps', 'mobile');
const androidDir = join(mobile, 'android');
const isWin = process.platform === 'win32';

const kind = process.argv[2];
const clean = process.argv.includes('--clean');
if (kind !== 'apk' && kind !== 'aab') {
  console.error('Usage: node scripts/build-android.mjs <apk|aab> [--clean]');
  process.exit(2);
}

const say = (msg) => console.log(`\n› ${msg}`);
const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

// ---- 1. Tools -------------------------------------------------------------
say('Checking tools');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) fail(`Node ${process.versions.node} is too old: Expo SDK 58 needs 22.13 or newer.`);

// `java -version` prints to stderr.
const java = spawnSync('java', ['-version'], { encoding: 'utf8' });
const javaMajor = Number(/version "(\d+)/.exec(`${java.stderr}${java.stdout}`)?.[1] ?? 0);
if (java.error || javaMajor < 17) fail('Java (JDK 17 or newer) was not found. Install JDK 17 and make sure `java -version` works.');

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const localProps = join(androidDir, 'local.properties');
if (!sdk && !existsSync(localProps)) {
  fail('ANDROID_HOME is not set. Point it at your Android SDK, e.g. %LOCALAPPDATA%\\Android\\Sdk (see RUNNING.md).');
}

// ---- 2. Upload key (Google Play only) ------------------------------------
const keystoreProps = join(mobile, 'keystore.properties');
const signedWithUploadKey = existsSync(keystoreProps);
if (kind === 'aab' && !signedWithUploadKey) {
  fail(
    [
      'Google Play needs the app signed with your upload key, and none is set up yet.',
      'Create it once (RUNNING.md › "Google Play"), which makes:',
      '  apps/mobile/keys/melo-upload.jks',
      '  apps/mobile/keystore.properties',
      'Keep both safe and private: they are git-ignored on purpose.',
    ].join('\n'),
  );
}
if (signedWithUploadKey) {
  const props = readFileSync(keystoreProps, 'utf8');
  const store = /^storeFile=(.+)$/m.exec(props)?.[1]?.trim();
  if (!store || !existsSync(join(mobile, store))) fail(`keystore.properties points to a key file that doesn't exist: ${store ?? '(storeFile missing)'}`);
}

// ---- 3. Generate android/ from app.json -----------------------------------
const appJson = JSON.parse(readFileSync(join(mobile, 'app.json'), 'utf8')).expo;
const version = appJson.version;
const versionCode = appJson.android?.versionCode ?? 1;

say(`Preparing the Android project${clean ? ' (clean)' : ''}`);
const npx = isWin ? 'npx.cmd' : 'npx';
const prebuild = spawnSync(npx, ['expo', 'prebuild', '--platform', 'android', '--no-install', ...(clean ? ['--clean'] : [])], {
  cwd: mobile,
  stdio: 'inherit',
  shell: isWin,
  env: { ...process.env, CI: '1' },
});
if (prebuild.status !== 0) fail('expo prebuild failed (see above).');

// ---- 4. Gradle release build ---------------------------------------------
const task = kind === 'apk' ? 'assembleRelease' : 'bundleRelease';
say(`Building (${task}). The first release build takes several minutes.`);
// Full path: some Windows setups don't run programs from the current folder by name
// (NoDefaultCurrentDirectoryInExePath). The path has spaces, so cmd gets it quoted.
const gradle = isWin
  ? // cmd /s drops the outermost quotes, so wrap the quoted path in one more pair.
    spawnSync('cmd.exe', ['/d', '/s', '/c', `""${join(androidDir, 'gradlew.bat')}" ${task}"`], {
      cwd: androidDir,
      stdio: 'inherit',
      windowsVerbatimArguments: true,
    })
  : spawnSync(join(androidDir, 'gradlew'), [task], { cwd: androidDir, stdio: 'inherit' });
if (gradle.status !== 0) fail(`Gradle ${task} failed (see above). RUNNING.md › Troubleshooting has common fixes.`);

// ---- 5. Copy to dist/ -------------------------------------------------------
const built =
  kind === 'apk'
    ? join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
    : join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
if (!existsSync(built)) fail(`Build finished but ${relative(root, built)} is missing.`);

const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });
const out = join(dist, `MeloMoment-${version}-${versionCode}.${kind}`);
copyFileSync(built, out);
const mb = (statSync(out).size / 1024 / 1024).toFixed(1);

console.log(`\n✔ ${kind === 'apk' ? 'APK' : 'App Bundle'} ready: ${relative(root, out)} (${mb} MB)`);
console.log(`  Version ${version} (versionCode ${versionCode}), signed with the ${signedWithUploadKey ? 'upload key' : 'debug key'}.`);
if (kind === 'apk') {
  console.log('  Install: copy it to the phone and open it, or run');
  console.log(`    adb install -r "${relative(root, out)}"`);
  if (!signedWithUploadKey) console.log('  Note: debug-signed. Fine for your own phones; Google Play needs `npm run build:play`.');
} else {
  console.log('  Upload it in Play Console › your app › Test and release › (a track) › Create new release.');
  console.log('  Each upload needs a higher versionCode: bump "android.versionCode" in apps/mobile/app.json.');
}
