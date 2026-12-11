// Minimal single-colour logo explorations. Writes packages/design/explorations/.
// Run: node packages/design/scripts/logo-options.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'explorations');
await mkdir(out, { recursive: true });

const TEAL = '#0E3B43';
const MIST = '#EDF3F1';

import { options } from './logo-glyphs.mjs';

const tile = (glyph, size, bg, fg, id, radius = 0.225) =>
  `<g><rect width="${size}" height="${size}" rx="${size * radius}" fill="${bg}"/>
     <g transform="scale(${size / 1024})">${glyph(fg, id)}</g></g>`;

// Each option on its own, plus one comparison sheet.
for (const [key, o] of Object.entries(options)) {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${o.glyph(
    '#000',
    `solo-${key}`,
  )}</svg>`;
  await writeFile(join(out, `option-${key}.svg`), s);
}

const COL = 560;
const W = COL * 3 + 80;
const H = 1060;
let body = `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`;
Object.entries(options).forEach(([key, o], i) => {
  const x = 40 + i * COL + 40;
  body += `<g transform="translate(${x} 40)">${tile(o.glyph, 480, TEAL, MIST, `big-${key}`)}</g>`;
  // small sizes: home screen, then a tiny favicon, then black on white
  body += `<g transform="translate(${x} 560)">${tile(o.glyph, 120, TEAL, MIST, `m-${key}`)}</g>`;
  body += `<g transform="translate(${x + 150} 588)">${tile(o.glyph, 64, TEAL, MIST, `s-${key}`)}</g>`;
  body += `<g transform="translate(${x + 240} 560)">${tile(o.glyph, 120, '#FFFFFF', '#000000', `w-${key}`)}</g>`;
  body += `<g transform="translate(${x + 380} 560)">${tile(o.glyph, 120, '#000000', '#FFFFFF', `k-${key}`)}</g>`;
  body += `<text x="${x}" y="780" font-family="Segoe UI, Arial, sans-serif" font-size="40" fill="#102326">${o.label.replace('"', '&quot;').replace('"', '&quot;')}</text>`;
});
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="820" viewBox="0 0 ${W} 820">${body}</svg>`;
await writeFile(join(out, 'logo-options.svg'), sheet);
await sharp(Buffer.from(sheet)).png().toFile(join(out, 'logo-options.png'));
console.log('Written to', out);
