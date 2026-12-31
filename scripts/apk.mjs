// Small helpers for APK files (an APK is a zip): what's inside, and the "go back" copy.

import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MANIFEST = 'AndroidManifest.xml';
const CONFIG = 'assets/app.config';

/** Every file in the zip, with its packed bytes. */
function readZip(path) {
  const b = readFileSync(path);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== EOCD) e--;
  if (e < 0) throw new Error(`${path} is not an APK.`);
  const entries = [];
  let p = b.readUInt32LE(e + 16);
  for (let i = b.readUInt16LE(e + 10); i > 0; i--) {
    if (b.readUInt32LE(p) !== CENTRAL) throw new Error(`${path} is damaged.`);
    const nameLength = b.readUInt16LE(p + 28);
    const size = b.readUInt32LE(p + 20);
    const at = b.readUInt32LE(p + 42);
    const data = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    entries.push({
      name: b.toString('utf8', p + 46, p + 46 + nameLength),
      flags: b.readUInt16LE(p + 8) & 0x0800, // names in UTF-8; sizes are always written up front
      method: b.readUInt16LE(p + 10),
      time: b.readUInt32LE(p + 12),
      crc: b.readUInt32LE(p + 16),
      realSize: b.readUInt32LE(p + 24),
      attributes: b.readUInt32LE(p + 38),
      packed: b.subarray(data, data + size),
    });
    p += 46 + nameLength + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return entries;
}

function writeZip(path, entries) {
  const parts = [];
  const central = [];
  let at = 0;
  const push = (list, b) => list.push(b);
  for (const f of entries) {
    const name = Buffer.from(f.name, 'utf8');
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(f.flags, 2);
    common.writeUInt16LE(f.method, 4);
    common.writeUInt32LE(f.time, 6);
    common.writeUInt32LE(f.crc, 10);
    common.writeUInt32LE(f.packed.length, 14);
    common.writeUInt32LE(f.realSize, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(LOCAL);
    const head = Buffer.alloc(6);
    head.writeUInt32LE(CENTRAL);
    head.writeUInt16LE(20, 4);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(f.attributes, 6);
    tail.writeUInt32LE(at, 10);
    push(central, Buffer.concat([head, common, tail, name]));
    for (const b of [local, common, name, f.packed]) push(parts, b);
    at += 30 + name.length + f.packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  writeFileSync(path, Buffer.concat([...parts, directory, end]));
}

const unpack = (f) => (f.method === 0 ? Buffer.from(f.packed) : inflateRawSync(f.packed));
const repack = (f, data) => ({ ...f, crc: crc32(data), realSize: data.length, packed: f.method === 0 ? data : deflateRawSync(data, { level: 9 }) });
const find = (entries, name) => {
  const f = entries.find((x) => x.name === name);
  if (!f) throw new Error(`The APK has no ${name}.`);
  return f;
};

/** Where android:versionCode's number sits in the packed manifest (Android's binary XML). */
function versionCodeAt(xml) {
  const VERSION_CODE = 0x0101021b;
  let ids = [];
  for (let p = 8; p < xml.length; p += xml.readUInt32LE(p + 4)) {
    const type = xml.readUInt16LE(p);
    if (type === 0x0180) {
      ids = Array.from({ length: (xml.readUInt32LE(p + 4) - 8) / 4 }, (_, i) => xml.readUInt32LE(p + 8 + i * 4));
    } else if (type === 0x0102) {
      // The first element is <manifest>.
      const first = p + 16 + xml.readUInt16LE(p + 24);
      const each = xml.readUInt16LE(p + 26);
      for (let i = 0; i < xml.readUInt16LE(p + 28); i++) {
        const a = first + i * each;
        if (ids[xml.readUInt32LE(a + 4)] === VERSION_CODE) return a + 16;
      }
      break;
    }
  }
  throw new Error('No versionCode in the manifest.');
}

/** { version, versionCode, abis } of an APK built from this project. */
export function apkInfo(path) {
  const entries = readZip(path);
  const xml = unpack(find(entries, MANIFEST));
  const config = JSON.parse(unpack(find(entries, CONFIG)).toString('utf8'));
  return {
    version: config.version,
    versionCode: xml.readUInt32LE(versionCodeAt(xml)),
    abis: [...new Set(entries.map((f) => /^lib\/([^/]+)\//.exec(f.name)?.[1]).filter(Boolean))].sort(),
  };
}

/**
 * The same app with a higher versionCode: Android only installs over a version with a lower one.
 * Written both where Android looks (the manifest) and where the app itself looks (app.config).
 * The result still has to be aligned and signed.
 */
export function withVersionCode(from, to, versionCode) {
  writeZip(
    to,
    readZip(from).map((f) => {
      if (f.name === MANIFEST) {
        const xml = unpack(f);
        xml.writeUInt32LE(versionCode, versionCodeAt(xml));
        return repack(f, xml);
      }
      if (f.name === CONFIG) {
        const config = JSON.parse(unpack(f).toString('utf8'));
        config.android.versionCode = versionCode;
        return repack(f, Buffer.from(JSON.stringify(config)));
      }
      return f;
    }),
  );
}
