export class JpegError extends Error {
  override name = 'JpegError';
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Returns the index just after the JPEG end-of-image marker (FF D9).
 *
 * Walks the marker segments properly instead of searching for FF D9, because
 * FF D9 also appears inside EXIF thumbnails, and handles progressive JPEGs
 * (several scans), byte stuffing (FF 00) and restart markers (FF D0–D7).
 */
export function findJpegEnd(b: Uint8Array): number {
  if (!isJpeg(b)) throw new JpegError('This file is not a JPEG photo.');
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new JpegError(`Damaged JPEG: expected a marker at byte ${i}.`);
    while (i < b.length && b[i] === 0xff) i++; // fill bytes
    if (i >= b.length) break;
    const marker = b[i]!;
    i++;
    if (marker === 0xd9) return i;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // no length
    if (i + 1 >= b.length) break;
    const len = (b[i]! << 8) | b[i + 1]!;
    if (len < 2) throw new JpegError(`Damaged JPEG: bad segment length at byte ${i}.`);
    i += len;
    if (marker === 0xda) {
      // Entropy-coded scan data follows the SOS header. Skip to the next real marker.
      while (i < b.length) {
        if (b[i] === 0xff) {
          const next = b[i + 1];
          if (next === undefined) break;
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
            i += 2;
            continue;
          }
          if (next === 0xff) {
            i++;
            continue;
          }
          break;
        }
        i++;
      }
    }
  }
  throw new JpegError('Damaged JPEG: the end of the image was not found.');
}
