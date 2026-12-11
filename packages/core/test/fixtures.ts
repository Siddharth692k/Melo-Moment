import { concatBytes } from '../src/bytes';

const seg = (marker: number, payload: number[] | Uint8Array) => {
  const len = payload.length + 2;
  return Uint8Array.from([0xff, marker, len >> 8, len & 0xff, ...payload]);
};

/** Builds a big-endian TIFF block with DateTimeOriginal (+ optional offset) in the EXIF IFD. */
export function exifTiff(dateTaken: string | null, offset: string | null = null): Uint8Array {
  const out: number[] = [];
  const u16 = (v: number) => out.push(v >> 8, v & 0xff);
  const u32 = (v: number) => out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  const str = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const ifd0At = 8;
  const exifAt = ifd0At + 2 + 12 + 4; // IFD0: one entry
  const exifEntries = (dateTaken ? 1 : 0) + (offset ? 1 : 0);
  const dataAt = exifAt + 2 + exifEntries * 12 + 4;
  // header
  out.push(0x4d, 0x4d);
  u16(42);
  u32(ifd0At);
  // IFD0: ExifIFD pointer
  u16(1);
  u16(0x8769); u16(4); u32(1); u32(exifAt);
  u32(0);
  // EXIF IFD
  u16(exifEntries);
  const data: number[] = [];
  if (dateTaken) {
    const s = str(dateTaken);
    u16(0x9003); u16(2); u32(s.length); u32(dataAt + data.length);
    data.push(...s);
  }
  if (offset) {
    const s = str(offset);
    u16(0x9011); u16(2); u32(s.length); u32(dataAt + data.length);
    data.push(...s);
  }
  u32(0);
  out.push(...data);
  return Uint8Array.from(out);
}

/**
 * A structurally valid (not decodable) JPEG with tricky parts: an EXIF block that
 * contains FF D9, two scans (progressive style), byte stuffing and a restart marker.
 */
export function fakeJpeg(opts: { dateTaken?: string | null; offset?: string | null } = {}): Uint8Array {
  const exif = concatBytes([
    Uint8Array.from([0x45, 0x78, 0x69, 0x66, 0, 0]),
    exifTiff(opts.dateTaken ?? null, opts.offset ?? null),
    Uint8Array.from([0xff, 0xd8, 0x12, 0xff, 0xd9]), // embedded thumbnail-like bytes
  ]);
  return concatBytes([
    Uint8Array.from([0xff, 0xd8]),
    seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    seg(0xe1, exif),
    seg(0xdb, new Array(65).fill(1)),
    seg(0xda, [1, 1, 0, 0, 63, 0]),
    Uint8Array.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
    seg(0xc4, [0, 1, 2, 3]),
    seg(0xda, [1, 1, 0, 0, 63, 0]),
    Uint8Array.from([0x78, 0xff, 0x00, 0x9a]),
    Uint8Array.from([0xff, 0xd9]),
  ]);
}

export const bytesOf = (...v: number[]) => Uint8Array.from(v);
