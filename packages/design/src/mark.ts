// Geometry of the "Sunset record" mark on a 1024 grid. Must match scripts/build-brand.mjs.

export const MARK_GRID = 1024;
export const MARK_SUN = { cx: 512, cy: 512, r: 320 } as const;
export const MARK_HOLE_R = 26;
/** Sunset stripes cut out of the lower half; they get thicker towards the bottom. */
export const MARK_STRIPES = [
  { y: 590, h: 22 },
  { y: 670, h: 32 },
  { y: 760, h: 44 },
] as const;
