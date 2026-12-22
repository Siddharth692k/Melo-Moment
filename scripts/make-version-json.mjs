#!/usr/bin/env node
// Writes website/version.json, which tells the app about the newest version (Settings › Updates).
//
//   node scripts/make-version-json.mjs dist/MeloMoment_DDMMYYYY_vX.Y.Z.apk "What's new, one line" "Another line"
//
// Run it at release time with the exact APK that goes on GitHub, and publish the GitHub release
// BEFORE deploying the website: phones offer the update as soon as this file is live.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [apk, ...notes] = process.argv.slice(2);
if (!apk?.endsWith('.apk') || notes.length === 0 || notes.length > 6 || notes.some((n) => n.length > 160)) {
  console.error('Usage: node scripts/make-version-json.mjs <apk> "note" ["note"…]   (1 to 6 notes, 160 characters each at most)');
  process.exit(2);
}
const { version, android } = JSON.parse(readFileSync(join(root, 'apps/mobile/app.json'), 'utf8')).expo;
if (!basename(apk).includes(`_v${version}.apk`)) {
  console.error(`The file name should end in _v${version}.apk, the version in app.json. Is this the right APK?`);
  process.exit(1);
}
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
const now = new Date();
const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
const bytes = readFileSync(apk);
const info = {
  version,
  versionCode: android.versionCode,
  date,
  url: `https://github.com/Siddharth692k/Melo-Moment/releases/download/v${version}/${basename(apk)}`,
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  notes,
  earlier,
};
writeFileSync(out, JSON.stringify(info, null, 2) + '\n');
console.log(info);
