// The Melo mark: a small, see-through grey sun drawn on the picture other apps show, so a memory can be told
// apart from the original photo in the gallery. The photos inside the memory stay clean.
//
// It sits right in the photo's bottom right corner. Gallery grids crop photos to a square, so
// there it can be cut off; it shows with the photo open.

import { withDateTaken } from '@melo/core';
import { MARK_HOLE_R, MARK_STRIPES, MARK_SUN } from '@melo/design';
import { ClipOp, ImageFormat, Skia } from '@shopify/react-native-skia';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Longest side of the gallery picture; the photo inside the memory keeps its full size. */
const MAX_SIDE = 2048;

/** Translucent greys: no colour, so the mark stays quiet on any photo. */
const SUN = 'rgba(232, 232, 232, 0.72)';
const BACK = 'rgba(40, 40, 40, 0.3)';

function remove(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // only cache files, cleaned at the next start
  }
}

/** A marked copy of a JPEG, with its date taken; null if it can't be made (the memory is then saved unmarked). */
export async function markForGallery(jpeg: Uint8Array, takenAt: string | null): Promise<Uint8Array | null> {
  const temp: string[] = [];
  try {
    const folder = new Directory(Paths.cache, 'ImageManipulator');
    folder.create({ intermediates: true, idempotent: true });
    const write = (ext: string, bytes: Uint8Array) => {
      const f = new File(folder, `mark-${Crypto.randomUUID()}.${ext}`);
      f.create();
      f.writeSync(bytes);
      temp.push(f.uri);
      return f.uri;
    };

    // Upright and no larger than needed.
    const sized = await ImageManipulator.manipulate(write('jpg', jpeg), { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
    const { width, height } = sized;
    let plain: string;
    try {
      plain = (await sized.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 })).uri;
      temp.push(plain);
    } finally {
      sized.release();
    }

    const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(plain));
    const surface = Skia.Surface.Make(width, height);
    if (!image || !surface) return null;
    const canvas = surface.getCanvas();
    canvas.drawImage(image, 0, 0);

    const square = Math.min(width, height);
    const r = square * 0.028;
    const gap = square * 0.02;
    const cx = width - gap - r;
    const cy = height - gap - r;
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    // A faint dark disc keeps the light sun visible on a bright photo.
    paint.setColor(Skia.Color(BACK));
    canvas.drawCircle(cx, cy, r, paint);
    // The sun, with the record's hole and stripes left out.
    const scale = (r * 0.68) / MARK_SUN.r;
    canvas.save();
    canvas.translate(cx - MARK_SUN.cx * scale, cy - MARK_SUN.cy * scale);
    canvas.scale(scale, scale);
    for (const s of MARK_STRIPES) {
      canvas.clipRect(Skia.XYWHRect(MARK_SUN.cx - MARK_SUN.r - 10, s.y, MARK_SUN.r * 2 + 20, s.h), ClipOp.Difference, true);
    }
    const hole = Skia.XYWHRect(MARK_SUN.cx - MARK_HOLE_R, MARK_SUN.cy - MARK_HOLE_R, MARK_HOLE_R * 2, MARK_HOLE_R * 2);
    canvas.clipRRect(Skia.RRectXY(hole, MARK_HOLE_R, MARK_HOLE_R), ClipOp.Difference, true);
    paint.setColor(Skia.Color(SUN));
    canvas.drawCircle(MARK_SUN.cx, MARK_SUN.cy, MARK_SUN.r, paint);
    canvas.restore();
    surface.flush();

    // As in the photo editor: Skia hands over a PNG and the image manipulator makes the JPEG.
    const png = surface.makeImageSnapshot().encodeToBytes(ImageFormat.PNG, 100);
    if (!png || png.length === 0) return null;
    const drawn = await ImageManipulator.manipulate(write('png', png)).renderAsync();
    try {
      if (drawn.width !== width || drawn.height !== height) return null;
      const out = await drawn.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
      temp.push(out.uri);
      return withDateTaken(await new File(out.uri).bytes(), takenAt);
    } finally {
      drawn.release();
    }
  } catch (e) {
    console.warn('Could not add the Melo mark', e);
    return null;
  } finally {
    temp.forEach(remove);
  }
}
