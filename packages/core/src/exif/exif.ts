// Reads "date taken" from a JPEG's EXIF block, for "On this day".

const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const TYPE_ASCII = 2;
const TYPE_LONG = 4;

/**
 * Returns the time the photo was taken as an ISO-8601 local time
 * ("2024-05-02T18:04:11", or with "+05:30" when the camera recorded the offset),
 * or null when the photo has no usable date.
 */
export function readDateTaken(jpeg: Uint8Array): string | null {
  const tiff = findExifTiff(jpeg);
  if (!tiff) return null;
  try {
    const r = new TiffReader(tiff);
    const ifd0 = r.readIfd(r.u32(4));
    const exifPtr = ifd0.get(TAG_EXIF_IFD);
    const exif = exifPtr && exifPtr.type === TYPE_LONG ? r.readIfd(exifPtr.value) : new Map<number, Entry>();
    const original = r.ascii(exif.get(TAG_DATETIME_ORIGINAL));
    const offset = r.ascii(exif.get(TAG_OFFSET_TIME_ORIGINAL));
    const date = original ?? r.ascii(ifd0.get(TAG_DATETIME));
    return date ? toIso(date, original ? offset : null) : null;
  } catch {
    return null; // damaged EXIF is common; treat as "no date"
  }
}

function findExifTiff(b: Uint8Array): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker === 0xda || marker === 0xd9) return null; // image data starts: no EXIF
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    const start = i + 4;
    if (
      marker === 0xe1 &&
      len >= 8 &&
      b[start] === 0x45 && // "Exif\0\0"
      b[start + 1] === 0x78 &&
      b[start + 2] === 0x69 &&
      b[start + 3] === 0x66 &&
      b[start + 4] === 0 &&
      b[start + 5] === 0
    ) {
      return b.subarray(start + 6, Math.min(b.length, i + 2 + len));
    }
    i += 2 + len;
  }
  return null;
}

interface Entry {
  type: number;
  count: number;
  /** Inline value or offset into the TIFF block. */
  value: number;
}

class TiffReader {
  private readonly little: boolean;
  constructor(private readonly b: Uint8Array) {
    if (b[0] === 0x49 && b[1] === 0x49) this.little = true;
    else if (b[0] === 0x4d && b[1] === 0x4d) this.little = false;
    else throw new Error('bad TIFF byte order');
  }
  u16(at: number): number {
    this.check(at, 2);
    const b = this.b;
    return this.little ? b[at]! | (b[at + 1]! << 8) : (b[at]! << 8) | b[at + 1]!;
  }
  u32(at: number): number {
    this.check(at, 4);
    const b = this.b;
    return this.little
      ? (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0
      : ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
  }
  readIfd(at: number): Map<number, Entry> {
    const out = new Map<number, Entry>();
    const n = this.u16(at);
    for (let k = 0; k < n; k++) {
      const e = at + 2 + k * 12;
      const tag = this.u16(e);
      const type = this.u16(e + 2);
      const count = this.u32(e + 4);
      // Values of 4 bytes or less are stored inline; for ASCII keep the entry position.
      const value = type === TYPE_ASCII && count <= 4 ? e + 8 : type === TYPE_LONG ? this.u32(e + 8) : this.u32(e + 8);
      out.set(tag, { type, count, value });
    }
    return out;
  }
  ascii(e: Entry | undefined): string | null {
    if (!e || e.type !== TYPE_ASCII || e.count === 0) return null;
    this.check(e.value, e.count);
    let s = '';
    for (let k = 0; k < e.count; k++) {
      const c = this.b[e.value + k]!;
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    s = s.trim();
    return s || null;
  }
  private check(at: number, n: number) {
    if (at < 0 || at + n > this.b.length) throw new Error('EXIF out of range');
  }
}

function toIso(exifDate: string, offset: string | null): string | null {
  // "YYYY:MM:DD HH:MM:SS"
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(exifDate);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  if (y === '0000' || mo === '00' || d === '00') return null; // "unknown" placeholder
  const off = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : '';
  return `${y}-${mo}-${d}T${h}:${mi}:${s}${off}`;
}
