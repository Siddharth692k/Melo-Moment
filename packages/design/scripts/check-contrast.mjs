// Checks WCAG contrast of the colour tokens in light and dark mode.
// Run: npm run contrast -w @melo/design   (exits with code 1 if any pair fails)

import { colors, palette, sunsetGradient } from '../src/tokens.ts';

const lin = (c) => {
  const v = parseInt(c, 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lum = (hex) => {
  const h = hex.replace('#', '');
  return 0.2126 * lin(h.slice(0, 2)) + 0.7152 * lin(h.slice(2, 4)) + 0.0722 * lin(h.slice(4, 6));
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const TEXT = 4.5; // body text
const GRAPHIC = 3; // icons, waveforms, large text, focus rings

let failures = 0;
for (const mode of ['light', 'dark']) {
  const c = colors[mode];
  const checks = [
    ['text on background', c.text, c.background, TEXT],
    ['text on surface', c.text, c.surface, TEXT],
    ['text on raised surface', c.text, c.surfaceRaised, TEXT],
    ['muted text on background', c.textMuted, c.background, TEXT],
    ['muted text on surface', c.textMuted, c.surface, TEXT],
    ['accent text on surface', c.accentText, c.surface, GRAPHIC],
    ['music waveform on surface', c.music, c.surface, GRAPHIC],
    ['voice waveform on surface', c.voice, c.surface, GRAPHIC],
    ['lock icon on surface', c.locked, c.surface, GRAPHIC],
    ['error on surface', c.alert, c.surface, GRAPHIC],
    ['white label on Delete button', '#FFFFFF', c.alertFill, GRAPHIC],
    ['error on raised surface', c.alert, c.surfaceRaised, GRAPHIC],
    ['focus ring on background', c.focus, c.background, GRAPHIC],
    ...sunsetGradient.map((stop) => [`button label on gradient ${stop}`, c.onPrimary, stop, TEXT]),
  ];
  console.log(`\n${mode.toUpperCase()}`);
  for (const [name, fg, bg, min] of checks) {
    const r = ratio(fg, bg);
    const ok = r >= min;
    if (!ok) failures++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.toFixed(2).padStart(5)} (min ${min})  ${name}  ${fg} on ${bg}`);
  }
}
console.log(failures ? `\n${failures} pair(s) below the minimum.` : '\nAll pairs pass.');
void palette;
process.exit(failures ? 1 : 0);
