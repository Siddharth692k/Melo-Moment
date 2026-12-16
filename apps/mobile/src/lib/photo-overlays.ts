// Text and emoji placed on a photo. Drawn with Skia, the same way on screen and when saving.
//
// Positions are fractions of the photo (0..1), so they survive any photo size. Sizes are in
// units of a photo 1000 wide: a paragraph is laid out once in those units and then scaled,
// so line breaks are identical on screen and in the saved file.
import { FontWeight, Skia, TextAlign, type SkCanvas, type SkParagraph, type SkTypefaceFontProvider } from '@shopify/react-native-skia';

/** Width of the reference photo, in units. */
export const REF = 1000;
/** Text and emoji sizes in units (a third of a phone screen is about 26 points of text). */
export const TEXT_SIZE = 72;
export const EMOJI_SIZE = 190;
/** Longest line before text wraps, in units. */
const WRAP = 860;

export type FontKey = 'modern' | 'classic' | 'strong' | 'typewriter' | 'script' | 'neon';
export type Background = 'none' | 'solid' | 'soft';
export type Align = 'left' | 'center' | 'right';

/**
 * Fonts: Onest ships with the app; the rest are the phone's own families (a phone without
 * one falls back to its normal font). `rn` is the same font for React Native text.
 */
export const FONTS: { key: FontKey; name: string; families: string[]; weight: FontWeight; rn: string; glow?: boolean }[] = [
  { key: 'modern', name: 'Modern', families: ['Onest'], weight: FontWeight.Bold, rn: 'Onest-Bold' },
  { key: 'classic', name: 'Classic', families: ['serif'], weight: FontWeight.Normal, rn: 'serif' },
  { key: 'strong', name: 'Strong', families: ['sans-serif-black', 'sans-serif'], weight: FontWeight.Black, rn: 'sans-serif-black' },
  { key: 'typewriter', name: 'Typewriter', families: ['serif-monospace', 'monospace'], weight: FontWeight.Normal, rn: 'serif-monospace' },
  { key: 'script', name: 'Script', families: ['cursive'], weight: FontWeight.Normal, rn: 'cursive' },
  { key: 'neon', name: 'Neon', families: ['sans-serif-condensed'], weight: FontWeight.Medium, rn: 'sans-serif-condensed', glow: true },
];

export const COLOURS = [
  '#FFFFFF', '#000000', '#F05A28', '#FFB020', '#FFE14D', '#3DDC84',
  '#22C3E6', '#2D6BFF', '#9B5CFF', '#FF4FA3', '#E53935', '#8D6E63',
];

export interface Overlay {
  id: string;
  kind: 'text' | 'emoji';
  text: string;
  font: FontKey;
  color: string;
  background: Background;
  bgColor: string;
  align: Align;
  /** Centre, as fractions of the photo's width and height. */
  x: number;
  y: number;
  scale: number;
  /** Radians, clockwise. */
  rotation: number;
}

/** A laid-out overlay: its paragraph and size in units. */
export interface Laid {
  paragraph: SkParagraph;
  width: number;
  height: number;
  /** Extra room the background box takes around the text. */
  padX: number;
  padY: number;
}

let counter = 0;
export function newId() {
  counter += 1;
  return `o${Date.now().toString(36)}${counter}`;
}

export function newText(text: string): Overlay {
  return {
    id: newId(),
    kind: 'text',
    text,
    font: 'modern',
    color: '#FFFFFF',
    background: 'none',
    bgColor: '#FFFFFF',
    align: 'center',
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
  };
}

export function newEmoji(emoji: string): Overlay {
  return { ...newText(emoji), kind: 'emoji' };
}

function withAlpha(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Lays the overlay out in units. Needs the app font provider (from Skia's useFonts). */
export function layOut(o: Overlay, fonts: SkTypefaceFontProvider | null): Laid {
  const font = FONTS.find((f) => f.key === o.font) ?? FONTS[0];
  const emoji = o.kind === 'emoji';
  const size = emoji ? EMOJI_SIZE : TEXT_SIZE;
  const colour = Skia.Color(o.color);
  const builder = Skia.ParagraphBuilder.Make(
    { textAlign: o.align === 'left' ? TextAlign.Left : o.align === 'right' ? TextAlign.Right : TextAlign.Center },
    fonts ?? undefined,
  );
  builder.pushStyle({
    color: colour,
    fontSize: size,
    fontFamilies: emoji ? [] : font.families,
    fontStyle: { weight: emoji ? FontWeight.Normal : font.weight },
    heightMultiplier: emoji ? 1.15 : 1.2,
    shadows:
      !emoji && font.glow
        ? [
            { color: Skia.Color(withAlpha(o.color, 0.9)), blurRadius: 22 },
            { color: Skia.Color(withAlpha(o.color, 0.8)), blurRadius: 8 },
          ]
        : [],
  });
  builder.addText(o.text);
  builder.pop();
  const paragraph = builder.build();
  paragraph.layout(WRAP);
  // Shrink the box to the longest line so alignment happens inside the text, not the wrap width.
  const width = Math.max(1, Math.min(WRAP, Math.ceil(paragraph.getMaxIntrinsicWidth()) + 1));
  paragraph.layout(width);
  const boxed = !emoji && o.background !== 'none';
  return {
    paragraph,
    width,
    height: paragraph.getHeight(),
    padX: boxed ? size * 0.3 : 0,
    padY: boxed ? size * 0.12 : 0,
  };
}

/** Draws a laid-out overlay centred on (0, 0), in units. */
export function drawLocal(canvas: SkCanvas, o: Pick<Overlay, 'kind' | 'background' | 'bgColor'>, laid: Laid) {
  const left = -laid.width / 2;
  const top = -laid.height / 2;
  if (o.kind === 'text' && o.background !== 'none') {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(o.background === 'soft' ? withAlpha(o.bgColor, 0.55) : o.bgColor));
    const r = TEXT_SIZE * 0.24;
    for (const line of laid.paragraph.getLineMetrics()) {
      if (line.width < 1) continue;
      const rect = Skia.XYWHRect(
        left + line.left - laid.padX,
        top + line.baseline - line.ascent - laid.padY,
        line.width + laid.padX * 2,
        line.ascent + line.descent + laid.padY * 2,
      );
      canvas.drawRRect(Skia.RRectXY(rect, r, r), paint);
    }
  }
  laid.paragraph.paint(canvas, left, top);
}

/** Draws an overlay onto a photo of the given size (in pixels). */
export function drawOnPhoto(canvas: SkCanvas, o: Overlay, laid: Laid, width: number, height: number) {
  const unit = (width / REF) * o.scale;
  canvas.save();
  canvas.translate(o.x * width, o.y * height);
  canvas.rotate((o.rotation * 180) / Math.PI, 0, 0);
  canvas.scale(unit, unit);
  drawLocal(canvas, o, laid);
  canvas.restore();
}

/** Half the size of an overlay's touch area, in units. */
export function halfSize(laid: Laid) {
  return { w: laid.width / 2 + laid.padX + 24, h: laid.height / 2 + laid.padY + 24 };
}

/** Where an overlay sits, for finding which one a finger touched (on the UI thread). */
export interface HitBox {
  id: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  /** Half width and height in units. */
  hw: number;
  hh: number;
}

/** The topmost overlay under a point (in pixels of a photo of this size), or null. */
export function hitTest(boxes: HitBox[], px: number, py: number, width: number, height: number): HitBox | null {
  'worklet';
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    const unit = (width / REF) * b.scale;
    const dx = px - b.x * width;
    const dy = py - b.y * height;
    const c = Math.cos(-b.rotation);
    const s = Math.sin(-b.rotation);
    const lx = (dx * c - dy * s) / unit;
    const ly = (dx * s + dy * c) / unit;
    if (Math.abs(lx) <= b.hw && Math.abs(ly) <= b.hh) return b;
  }
  return null;
}
