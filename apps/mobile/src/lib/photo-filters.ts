// Photo filters and adjustments as 4x5 colour matrices (Skia's layout: rows R, G, B, A;
// columns r, g, b, a, offset, with colours and offsets in 0..1).

export type Matrix = number[];

/** Light/dark weights of red, green and blue (Rec. 709). */
const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;

export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** Both matrices in one: `b` is applied first, then `a`. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  const out: Matrix = new Array(20).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let v = c === 4 ? a[r * 5 + 4] : 0;
      for (let k = 0; k < 4; k++) v += a[r * 5 + k] * b[k * 5 + c];
      out[r * 5 + c] = v;
    }
  }
  return out;
}

/** Applies the matrices in order (the first one first). */
export function chain(...ms: Matrix[]): Matrix {
  return ms.reduce((acc, m) => multiply(m, acc), IDENTITY);
}

/** Between no change (0) and the full matrix (1). */
export function mix(m: Matrix, amount: number): Matrix {
  return m.map((v, i) => IDENTITY[i] + (v - IDENTITY[i]) * amount);
}

/** -1 (grey) .. 0 (as is) .. 1 (twice as colourful). */
export function saturation(amount: number): Matrix {
  const s = 1 + amount;
  return [
    LR * (1 - s) + s, LG * (1 - s), LB * (1 - s), 0, 0,
    LR * (1 - s), LG * (1 - s) + s, LB * (1 - s), 0, 0,
    LR * (1 - s), LG * (1 - s), LB * (1 - s) + s, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

/** -1 .. 1: darker or lighter. */
export function brightness(amount: number): Matrix {
  const o = amount * 0.2;
  return [1, 0, 0, 0, o, 0, 1, 0, 0, o, 0, 0, 1, 0, o, 0, 0, 0, 1, 0];
}

/** -1 .. 1: flatter or punchier, around middle grey. */
export function contrast(amount: number): Matrix {
  const k = 1 + amount * 0.6;
  const o = 0.5 * (1 - k);
  return [k, 0, 0, 0, o, 0, k, 0, 0, o, 0, 0, k, 0, o, 0, 0, 0, 1, 0];
}

/** -1 (cooler, bluer) .. 1 (warmer, more orange). */
export function warmth(amount: number): Matrix {
  const r = 1 + amount * 0.14;
  const g = 1 + amount * 0.03;
  const b = 1 - amount * 0.14;
  return [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0];
}

/** 0 .. 1: lifts the blacks and softens the whites, like old prints. */
export function fade(amount: number): Matrix {
  const k = 1 - amount * 0.28;
  const o = amount * 0.14;
  return [k, 0, 0, 0, o, 0, k, 0, 0, o, 0, 0, k, 0, o, 0, 0, 0, 1, 0];
}

/** Each channel multiplied, then shifted. */
function tint(r: number, g: number, b: number, or = 0, og = 0, ob = 0): Matrix {
  return [r, 0, 0, 0, or, 0, g, 0, 0, og, 0, 0, b, 0, ob, 0, 0, 0, 1, 0];
}

const SEPIA: Matrix = [0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0];

export interface Filter {
  key: string;
  name: string;
  matrix: Matrix;
}

export const FILTERS: Filter[] = [
  { key: 'original', name: 'Original', matrix: IDENTITY },
  { key: 'warm', name: 'Warm', matrix: chain(warmth(0.6), saturation(0.1)) },
  { key: 'cool', name: 'Cool', matrix: chain(warmth(-0.6), saturation(0.05)) },
  { key: 'vivid', name: 'Vivid', matrix: chain(saturation(0.45), contrast(0.15)) },
  { key: 'fade', name: 'Fade', matrix: chain(fade(0.8), saturation(-0.15)) },
  { key: 'mono', name: 'Mono', matrix: chain(saturation(-1), contrast(0.1)) },
  { key: 'noir', name: 'Noir', matrix: chain(saturation(-1), contrast(0.5), brightness(-0.1)) },
  { key: 'vintage', name: 'Vintage', matrix: chain(mix(SEPIA, 0.6), fade(0.45), contrast(0.05)) },
  { key: 'golden', name: 'Golden', matrix: chain(warmth(0.35), tint(1.06, 1.03, 0.86), contrast(0.08)) },
  { key: 'film', name: 'Film', matrix: chain(fade(0.35), contrast(0.2), saturation(-0.1), tint(1, 1.01, 1, -0.015, 0, 0.03)) },
];

export type AdjustKey = 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'fade' | 'vignette';

export const ADJUSTMENTS: { key: AdjustKey; name: string; /** Lowest value: -100 or 0. */ min: number }[] = [
  { key: 'brightness', name: 'Brightness', min: -100 },
  { key: 'contrast', name: 'Contrast', min: -100 },
  { key: 'saturation', name: 'Saturation', min: -100 },
  { key: 'warmth', name: 'Warmth', min: -100 },
  { key: 'fade', name: 'Fade', min: 0 },
  { key: 'vignette', name: 'Vignette', min: 0 },
];

/** Everything chosen on the Filters tab. Adjustments run from -100 (or 0) to 100. */
export interface Look {
  filter: string;
  /** 0..100 */
  strength: number;
  adjust: Record<AdjustKey, number>;
}

export const PLAIN_LOOK: Look = {
  filter: 'original',
  strength: 100,
  adjust: { brightness: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0, vignette: 0 },
};

/** True when the look leaves the photo as it is. */
export function isPlain(look: Look): boolean {
  return (look.filter === 'original' || look.strength === 0) && Object.values(look.adjust).every((v) => v === 0);
}

/** The colour matrix for a look: the filter first, then the adjustments. */
export function lookMatrix(look: Look): Matrix {
  const f = FILTERS.find((x) => x.key === look.filter) ?? FILTERS[0];
  const a = look.adjust;
  return chain(
    mix(f.matrix, look.strength / 100),
    brightness(a.brightness / 100),
    contrast(a.contrast / 100),
    saturation(a.saturation / 100),
    warmth(a.warmth / 100),
    fade(a.fade / 100),
  );
}

/** How dark the vignette's edge gets (0..1); drawn as a radial gradient over the photo. */
export function vignetteAlpha(look: Look): number {
  return (look.adjust.vignette / 100) * 0.7;
}
