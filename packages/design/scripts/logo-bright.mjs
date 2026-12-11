// Bright colourways for the minimal logo shapes. Writes packages/design/explorations/logo-bright.png
// Run: node packages/design/scripts/logo-bright.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { options } from './logo-glyphs.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'explorations');
await mkdir(out, { recursive: true });

// Gradients run from top-left to bottom-right.
const colourways = {
  sunset: { label: 'Sunset', stops: ['#FFC23D', '#FF7A45', '#FF3D7F'] },
  mango: { label: 'Mango', stops: ['#FFD43B', '#FF9F1C'] },
  berry: { label: 'Berry', stops: ['#FF5FA2', '#8B5CF6'] },
  lagoon: { label: 'Lagoon', stops: ['#34E3C4', '#1C8CFF'] },
  citrus: { label: 'Citrus', stops: ['#C6F432', '#21C47B'] },
};

const grad = (id, stops) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${stops
    .map((c, i) => `<stop offset="${stops.length === 1 ? 0 : i / (stops.length - 1)}" stop-color="${c}"/>`)
    .join('')}</linearGradient>`;

/** Icon tile: gradient background with white mark, or white background with gradient mark. */
function tile(shape, size, way, id, inverse = false) {
  const g = grad(`${id}-g`, way.stops);
  const bg = inverse ? '#FFFFFF' : `url(#${id}-g)`;
  const fg = inverse ? `url(#${id}-g)` : '#FFFFFF';
  const border = inverse ? ` stroke="#E6E9EC" stroke-width="${size / 256}"` : '';
  // The gradient is defined in user space of the 1024 grid so it spans the whole tile.
  const g1024 = g.replace('x1="0" y1="0" x2="1" y2="1"', 'gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1024" y2="1024"');
  return `<defs>${g1024}</defs>
    <g transform="scale(${size / 1024})">
      <rect width="1024" height="1024" rx="230" fill="${bg}"${border}/>
      ${shape.glyph(fg, `${id}-m`)}
    </g>`;
}

const label = (x, y, text, size = 34) =>
  `<text x="${x}" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="${size}" fill="#102326">${text}</text>`;

const W = 1840;
let body = `<rect width="${W}" height="1500" fill="#FFFFFF"/>`;

// Row 1: the three shapes in Sunset, big.
Object.entries(options).forEach(([key, o], i) => {
  const x = 80 + i * 580;
  body += `<g transform="translate(${x} 60)">${tile(o, 440, colourways.sunset, `r1-${key}`)}</g>`;
  body += `<g transform="translate(${x} 530)">${tile(o, 110, colourways.sunset, `r1s-${key}`)}</g>`;
  body += `<g transform="translate(${x + 130} 530)">${tile(o, 110, colourways.sunset, `r1i-${key}`, true)}</g>`;
  body += `<g transform="translate(${x + 260} 553)">${tile(o, 64, colourways.sunset, `r1t-${key}`)}</g>`;
  body += label(x, 700, o.label.replace(/"/g, '&quot;'));
});

// Row 2: every colourway with shape A (white mark on gradient, then gradient mark on white).
body += label(80, 800, 'Colourways (shown with A)', 30);
Object.entries(colourways).forEach(([key, way], i) => {
  const x = 80 + i * 345;
  body += `<g transform="translate(${x} 830)">${tile(options.a, 290, way, `r2-${key}`)}</g>`;
  body += `<g transform="translate(${x} 1140)">${tile(options.a, 140, way, `r2i-${key}`, true)}</g>`;
  body += `<g transform="translate(${x + 160} 1140)">${tile(options.c, 140, way, `r2c-${key}`)}</g>`;
  body += label(x, 1330, way.label);
});

const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="1380" viewBox="0 0 ${W} 1380">${body}</svg>`;
await writeFile(join(out, 'logo-bright.svg'), sheet);
await sharp(Buffer.from(sheet)).png().toFile(join(out, 'logo-bright.png'));
console.log('Written', join(out, 'logo-bright.png'));
