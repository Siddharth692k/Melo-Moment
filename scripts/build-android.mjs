#!/usr/bin/env node
// One-command Android builds for Melo Moment.
//
//   npm run build:apk     → dist/MeloMoment_DDMMYYYY_vNN.apk            (install directly on a phone;
//                            vNN counts that day's builds: v01, v02…; other processor types add _<abi>)
//   npm run build:play    → dist/MeloMoment-<version>-<code>.aab        (upload to Google Play)
//
// Options (after `--`):
//   --clean              regenerate android/ from scratch first
//   --universal          APK for every processor type (also emulators and very old phones); ~3× larger
//   --abi <name>         APK for one type: arm64-v8a, armeabi-v7a, x86_64, x86
//   <released apk>       also makes the "go back" copy of the last released APK (RUNNING.md § 6)
//
// The APK runs on every ARM phone by default, 64-bit and 32-bit: some recent phones
// (e.g. the Galaxy A13) come with a 32-bit Android and refuse a 64-bit-only app.
// Leaving out the two emulator types keeps the file smaller.
// The Play bundle always contains every type; Play sends each phone only its own.
//
//   npm run build:back <apk>   only the "go back" copy, without building the app
//
// Steps: check tools → (Play only) check upload key → expo prebuild → Gradle release build
//        → copy the result to dist/ with a clear name.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apkInfo, withVersionCode } from './apk.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mobile = join(root, 'apps', 'mobile');
const androidDir = join(mobile, 'android');
const isWin = process.platform === 'win32';

const kind = process.argv[2];
const args = process.argv.slice(3);
const clean = args.includes('--clean');
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];
const abiArg = args.includes('--abi') ? args[args.indexOf('--abi') + 1] : undefined;
if (abiArg && !ABIS.includes(abiArg)) {
  console.error(`Unknown --abi ${abiArg}. Use one of: ${ABIS.join(', ')}`);
  process.exit(2);
}
const ARM = 'arm64-v8a,armeabi-v7a';
// null = every type (the Play bundle, or --universal)
const abi = kind === 'aab' || args.includes('--universal') ? null : (abiArg ?? ARM);
const abiLabel = abi === null ? 'universal' : abi === ARM ? 'arm' : abi === 'arm64-v8a' ? 'arm64' : abi === 'armeabi-v7a' ? 'armv7' : abi;
/** The last released APK, to make its "go back" copy from. */
// By its ending and not with a --flag: npm in PowerShell swallows flags.
const backFrom = args.find((a) => a.endsWith('.apk'));
if ((kind !== 'apk' && kind !== 'aab' && kind !== 'back') || (kind === 'back' && !backFrom) || (kind === 'aab' && backFrom)) {
  console.error('Usage: node scripts/build-android.mjs <apk|aab> [--clean] [--universal | --abi <name>] [<released apk>]');
  console.error('       node scripts/build-android.mjs back <released apk>');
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
if (kind === 'back' && !signedWithUploadKey) fail('The go-back copy must be signed with the release key, and keystore.properties is missing.');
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
/** Environment for Gradle: the key password, when it's typed in at build time. */
const signingEnv = {};
let keyStore = null;
if (signedWithUploadKey) {
  const props = readFileSync(keystoreProps, 'utf8');
  const store = /^storeFile=(.+)$/m.exec(props)?.[1]?.trim();
  if (!store || !existsSync(join(mobile, store))) fail(`keystore.properties points to a key file that doesn't exist: ${store ?? '(storeFile missing)'}`);
  keyStore = { path: join(mobile, store), alias: /^keyAlias=(.+)$/m.exec(props)?.[1]?.trim(), props };
  // The password isn't kept in a file: unless it's in the environment (or, if you prefer,
  // in keystore.properties), it's asked for here, hidden, and only passed to Gradle.
  const inFile = /^storePassword=.+$/m.test(props);
  if (!inFile && !process.env.MELO_UPLOAD_STORE_PASSWORD) {
    const password = await askHidden('Signing key password (hidden): ');
    if (!password) fail('No password given.');
    signingEnv.MELO_UPLOAD_STORE_PASSWORD = password;
    if (!/^keyPassword=.+$/m.test(props) && !process.env.MELO_UPLOAD_KEY_PASSWORD) signingEnv.MELO_UPLOAD_KEY_PASSWORD = password;
  }
}

/** Reads a line from the terminal without showing what's typed. */
function askHidden(question) {
  if (!process.stdin.isTTY) fail('The signing key password is needed. Run this in a terminal, or set MELO_UPLOAD_STORE_PASSWORD.');
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') process.exit(130); // Ctrl-C
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    };
    stdin.on('data', onData);
  });
}

// Checked before the long build, so a wrong file is noticed at once.
const backInfo = backFrom ? checkBack() : null;
if (kind === 'back') {
  makeBack();
  process.exit(0);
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
// Only build native code for the chosen processor type (APK); every type for the bundle.
const gradleArgs = [task, ...(abi ? [`-PreactNativeArchitectures=${abi}`] : [])];
say(`Building (${task}, ${abi ?? 'all processor types'}). The first release build takes several minutes.`);
// Full path: some Windows setups don't run programs from the current folder by name
// (NoDefaultCurrentDirectoryInExePath). The path has spaces, so cmd gets it quoted.
const gradle = isWin
  ? // cmd /s drops the outermost quotes, so wrap the quoted path in one more pair.
    spawnSync('cmd.exe', ['/d', '/s', '/c', `""${join(androidDir, 'gradlew.bat')}" ${gradleArgs.join(' ')}"`], {
      cwd: androidDir,
      stdio: 'inherit',
      windowsVerbatimArguments: true,
      env: { ...process.env, ...signingEnv },
    })
  : spawnSync(join(androidDir, 'gradlew'), gradleArgs, { cwd: androidDir, stdio: 'inherit', env: { ...process.env, ...signingEnv } });
if (gradle.status !== 0) fail(`Gradle ${task} failed (see above). RUNNING.md › Troubleshooting has common fixes.`);

// ---- 5. Copy to dist/ -------------------------------------------------------

/**
 * MeloMoment_DDMMYYYY_vNN.apk: the build date and that day's build number (v01, v02…).
 * Builds for other processor types get a suffix: MeloMoment_13122026_v02_universal.apk.
 */
function apkName() {
  const d = new Date();
  const date = `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`;
  const prefix = `MeloMoment_${date}_v`;
  const dir = join(root, 'dist');
  const taken = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.startsWith(prefix) && f.endsWith('.apk'))
        .map((f) => Number.parseInt(f.slice(prefix.length, prefix.length + 2), 10))
        .filter((n) => Number.isFinite(n))
    : [];
  const n = String((taken.length ? Math.max(...taken) : 0) + 1).padStart(2, '0');
  const suffix = abiLabel === 'arm' ? '' : `_${abiLabel}`;
  return `${prefix}${n}${suffix}.apk`;
}
const built =
  kind === 'apk'
    ? join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
    : join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
if (!existsSync(built)) fail(`Build finished but ${relative(root, built)} is missing.`);

const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });
const out = join(dist, kind === 'apk' ? apkName() : `MeloMoment-${version}-${versionCode}.aab`);
copyFileSync(built, out);
const mb = (statSync(out).size / 1024 / 1024).toFixed(1);

console.log(`\n✔ ${kind === 'apk' ? 'APK' : 'App Bundle'} ready: ${relative(root, out)} (${mb} MB)`);
console.log(`  Version ${version} (versionCode ${versionCode}), signed with the ${signedWithUploadKey ? 'upload key' : 'debug key'}.`);
if (kind === 'apk') {
  console.log(
    abi === null
      ? '  Universal: runs on every Android device, including emulators.'
      : abi === ARM
        ? '  For ARM phones, 64-bit and 32-bit. Emulators: -- --universal.'
        : `  Only for ${abi} devices.`,
  );
}
if (kind === 'apk') {
  console.log('  Install: copy it to the phone and open it, or run');
  console.log(`    adb install -r "${relative(root, out)}"`);
  if (!signedWithUploadKey) console.log('  Note: debug-signed. Fine for your own phones; Google Play needs `npm run build:play`.');
} else {
  console.log('  Upload it in Play Console › your app › Test and release › (a track) › Create new release.');
  console.log('  Each upload needs a higher versionCode: bump "android.versionCode" in apps/mobile/app.json.');
}

if (backFrom) makeBack();

// ---- 6. The "go back" copy --------------------------------------------------

/** Android's build tools, newest version. */
function buildTools() {
  const home = sdk || /^sdk\.dir=(.+)$/m.exec(readFileSync(localProps, 'utf8'))?.[1]?.trim().replace(/\\(.)/g, '$1');
  const dir = join(home, 'build-tools');
  const newest = readdirSync(dir).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  return join(dir, newest);
}

// A function, not a const: makeBack() above runs before this line is reached.
function signerOf(apk) {
  return /SHA-256 digest: ([0-9a-f]{64})/.exec(spawnSync('java', ['-jar', join(buildTools(), 'lib', 'apksigner.jar'), 'verify', '--print-certs', apk], { encoding: 'utf8' }).stdout ?? '')?.[1];
}

function checkBack() {
  if (!existsSync(backFrom)) fail(`Not found: ${backFrom}`);
  const info = apkInfo(backFrom);
  const app = JSON.parse(readFileSync(join(mobile, 'app.json'), 'utf8')).expo;
  if (info.versionCode >= app.android.versionCode) {
    fail(`${backFrom} has versionCode ${info.versionCode}, and app.json has ${app.android.versionCode}. Bump app.json first, and give the APK of the release before it.`);
  }
  return { ...info, code: app.android.versionCode + 1 };
}

/**
 * The last release again, with a higher versionCode than the new one: Android refuses to install
 * an older app over a newer one, and uninstalling first would delete people's locked memories.
 */
function makeBack() {
  say(`Making the go-back copy of ${backInfo.version} (versionCode ${backInfo.code})`);
  const dir = join(root, 'dist');
  const out = join(dir, `MeloMoment_back_to_v${backInfo.version}.apk`);
  const raw = `${out}.raw`;
  const aligned = `${out}.aligned`;
  try {
    withVersionCode(backFrom, raw, backInfo.code);
    if (spawnSync(join(buildTools(), isWin ? 'zipalign.exe' : 'zipalign'), ['-P', '16', '-f', '4', raw, aligned], { stdio: 'inherit' }).status !== 0) fail('zipalign failed.');
    // The passwords go through the environment, never on the command line.
    const inFile = (name) => new RegExp(`^${name}=(.+)$`, 'm').exec(keyStore.props)?.[1]?.trim();
    const storePass = signingEnv.MELO_UPLOAD_STORE_PASSWORD ?? process.env.MELO_UPLOAD_STORE_PASSWORD ?? inFile('storePassword') ?? '';
    const keyPass = signingEnv.MELO_UPLOAD_KEY_PASSWORD ?? process.env.MELO_UPLOAD_KEY_PASSWORD ?? inFile('keyPassword') ?? storePass;
    const signed = spawnSync(
      'java',
      ['-jar', join(buildTools(), 'lib', 'apksigner.jar'), 'sign', '--ks', keyStore.path, '--ks-key-alias', keyStore.alias, '--ks-pass', 'env:MELO_KS', '--key-pass', 'env:MELO_KEY', '--v4-signing-enabled', 'false', '--out', out, aligned],
      { stdio: 'inherit', env: { ...process.env, MELO_KS: storePass, MELO_KEY: keyPass } },
    );
    if (signed.status !== 0) fail('Signing the go-back copy failed (wrong password?).');
  } finally {
    rmSync(raw, { force: true });
    rmSync(aligned, { force: true });
  }
  const signer = signerOf(out);
  if (!signer || signer !== signerOf(backFrom)) {
    rmSync(out, { force: true });
    fail('The go-back copy isn\u2019t signed with the same key as the release, so phones would refuse it.');
  }
  const made = apkInfo(out);
  console.log(`\n\u2714 Go-back copy ready: ${relative(root, out)} (version ${made.version}, versionCode ${made.versionCode}, ${made.abis.join(' + ')})`);
  console.log('  Upload it to the new GitHub release next to the new APK, and pass it to make-version-json.mjs with --back.');
}
