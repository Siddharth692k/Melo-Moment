#!/usr/bin/env node
// Writes website/version.json, which tells the app about the newest version (Settings › Updates).
//
//   node scripts/make-version-json.mjs dist/MeloMoment_DDMMYYYY_vX.Y.Z.apk "What's new, one line" "Another line" \
//     --back dist/MeloMoment_back_to_vA.B.C.apk
//
// --back is the go-back copy of the release before (npm run build:apk <its APK>), for
// Settings › Updates › Go back. It is uploaded to the same GitHub release.
//
// Run it at release time with the exact APK that goes on GitHub, and publish the GitHub release
// BEFORE deploying the website: phones offer the update as soon as this file is live.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apkInfo } from './apk.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const at = args.indexOf('--back');
const back = at >= 0 ? args.splice(at, 2)[1] : undefined;
const [apk, ...notes] = args;
if (!apk?.endsWith('.apk') || (at >= 0 && !back?.endsWith('.apk')) || notes.length === 0 || notes.length > 6 || notes.some((n) => n.length > 160)) {
  console.error('Usage: node scripts/make-version-json.mjs <apk> "note" ["note"…]   [--back <go-back apk>]   (1 to 6 notes, 160 characters each at most)');
  process.exit(2);
}
const { version, android } = JSON.parse(readFileSync(join(root, 'apps/mobile/app.json'), 'utf8')).expo;
if (!basename(apk).includes(`_v${version}.apk`)) {
  console.error(`The file name should end in _v${version}.apk, the version in app.json. Is this the right APK?`);
  process.exit(1);
}
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const inside = apkInfo(apk);
if (inside.version !== version || inside.versionCode !== android.versionCode) stop(`The APK holds ${inside.version} (${inside.versionCode}), but app.json says ${version} (${android.versionCode}).`);
if (!inside.abis.includes('arm64-v8a') || !inside.abis.includes('armeabi-v7a')) stop(`The APK only has ${inside.abis.join(', ')}: phones with a 32-bit or a 64-bit Android would refuse it.`);
// The version that was newest until now joins the earlier ones: the app shows what someone missed.
const out = join(root, 'website/version.json');
const last = JSON.parse(readFileSync(out, 'utf8'));
const earlier = [{ version: last.version, versionCode: last.versionCode, date: last.date, notes: last.notes }, ...last.earlier].filter(
  (r) => r.versionCode !== android.versionCode,
);
if (earlier.some((r) => r.versionCode > android.versionCode)) {
  console.error(`The website already offers a newer version than ${version} (${android.versionCode}). Raise versionCode in app.json.`);
  process.exit(1);
}
// A phone that went back has the go-back copy's number: the next release must be higher than that too.
if (last.versionCode !== android.versionCode && last.previous && last.previous.versionCode >= android.versionCode) {
  stop(`versionCode ${last.previous.versionCode} was used by the go-back copy of ${last.previous.version}. Use at least ${last.previous.versionCode + 1} in app.json.`);
}
const describe = (path) => {
  const bytes = readFileSync(path);
  return {
    url: `https://github.com/Siddharth692k/Melo-Moment/releases/download/v${version}/${basename(path)}`,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
};
let previous;
if (back) {
  const b = apkInfo(back);
  if (b.version !== earlier[0]?.version) stop(`The go-back copy is ${b.version}, but the release before ${version} is ${earlier[0]?.version}.`);
  if (b.versionCode !== android.versionCode + 1) stop(`The go-back copy has versionCode ${b.versionCode}; it should be ${android.versionCode + 1}. Make it again.`);
  previous = { version: b.version, versionCode: b.versionCode, ...describe(back), abis: b.abis };
}
const now = new Date();
const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
const info = {
  version,
  versionCode: android.versionCode,
  date,
  ...describe(apk),
  notes,
  ...(previous ? { previous } : {}),
  earlier,
};
writeFileSync(out, JSON.stringify(info, null, 2) + '\n');
console.log(info);
