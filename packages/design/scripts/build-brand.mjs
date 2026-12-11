// Builds every Melo Moment logo, icon and splash asset from one drawing.
// Run: npm run brand -w @melo/design   → writes packages/design/brand/
//
// The mark ("Sunset record"): one circle that is both a setting sun (the stripes)
// and a record (the spindle hole). White on the Sunset gradient, or filled with it.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'brand');

const SUNSET = ['#FFC23D', '#FF7A45', '#FF3D7F'];
/** Solid colour for places that can't show a gradient (Android 12 splash background). */
const SUNSET_SOLID = '#FF7A45';
const INK = '#1B1420';
/** Dark mode background (tokens: palette.dusk). */
const DUSK = '#1A1420';
const WHITE = '#FFFFFF';

// ---- The mark (1024 grid) -------------------------------------------------

const SUN = { cx: 512, cy: 512, r: 320 };
const HOLE_R = 26;
/** Sunset stripes: they get thicker towards the bottom. */
const STRIPES = [
  { y: 590, h: 22 },
  { y: 670, h: 32 },
  { y: 760, h: 44 },
];

/** The mark painted with `paint` (a colour or url(#gradient)). */
function mark(paint, id) {
  const cuts = STRIPES.map(
    (s) => `<rect x="${SUN.cx - SUN.r - 10}" y="${s.y}" width="${SUN.r * 2 + 20}" height="${s.h}" fill="#000"/>`,
  ).join('');
  return `
  <mask id="${id}-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
    <rect width="1024" height="1024" fill="#000"/>
    <circle cx="${SUN.cx}" cy="${SUN.cy}" r="${SUN.r}" fill="#fff"/>
    <circle cx="${SUN.cx}" cy="${SUN.cy}" r="${HOLE_R}" fill="#000"/>
    ${cuts}
  </mask>
  <rect width="1024" height="1024" fill="${paint}" mask="url(#${id}-cut)"/>`;
}

/** Sunset gradient, top-left to bottom-right, across the given box (user space). */
function sunsetGradient(id, x1, y1, x2, y2) {
  const stops = SUNSET.map((c, i) => `<stop offset="${i / (SUNSET.length - 1)}" stop-color="${c}"/>`).join('');
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`;
}

/** Mark filled with the gradient (on transparent or light backgrounds). */
const markGradient = (id) =>
  `<defs>${sunsetGradient(`${id}-g`, SUN.cx - SUN.r, SUN.cy - SUN.r, SUN.cx + SUN.r, SUN.cy + SUN.r)}</defs>${mark(`url(#${id}-g)`, id)}`;

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const place = (body, x, y, size) => `<g transform="translate(${x} ${y}) scale(${size / 1024})">${body}</g>`;
const gradientBg = (id, w, h, rx = 0) =>
  `<defs>${sunsetGradient(id, 0, 0, w, h)}</defs><rect width="${w}" height="${h}" rx="${rx}" fill="url(#${id})"/>`;

// ---- Wordmark ------------------------------------------------------------

const onest = opentype.parse(readFileSync(require.resolve('@fontsource/onest/files/onest-latin-600-normal.woff')).buffer);

/** "Melo Moment" as outlines, so SVGs display without the font installed. */
function wordmark(fontSize, tracking = -0.02) {
  const glyphs = onest.stringToGlyphs('Melo Moment');
  let x = 0;
  const parts = [];
  glyphs.forEach((g, i) => {
    parts.push(g.getPath(x, 0, fontSize).toPathData(2));
    const next = glyphs[i + 1];
    const kern = next ? onest.getKerningValue(g, next) : 0;
    x += ((g.advanceWidth + kern) / onest.unitsPerEm) * fontSize + (next ? tracking * fontSize : 0);
  });
  return { d: parts.join(' '), width: x, capHeight: (onest.tables.os2.sCapHeight / onest.unitsPerEm) * fontSize };
}

// ---- Outputs ---------------------------------------------------------------

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const write = (name, text) => writeFile(join(out, name), text);
const png = (name, svgText, w, h = w) =>
  sharp(Buffer.from(svgText), { density: 300 }).resize(w, h).png({ compressionLevel: 9 }).toFile(join(out, name));

// 1. The mark on its own
for (const [name, body] of [
  ['logo-mark', markGradient('lm')],
  ['logo-mark-white', mark(WHITE, 'lw')],
  ['logo-mark-black', mark('#000', 'lb')],
]) {
  const s = svg(1024, 1024, body);
  await write(`${name}.svg`, s);
  await png(`${name}.png`, s, 1024);
}

// 2. App icon (iOS, Windows, stores): full-bleed gradient; the OS rounds the corners.
const iconSvg = svg(1024, 1024, gradientBg('ib', 1024, 1024) + mark(WHITE, 'im'));
await write('app-icon.svg', iconSvg);
await png('app-icon.png', iconSvg, 1024);
await png('favicon-256.png', iconSvg, 256);
await png('favicon-48.png', iconSvg, 48);
// Rounded preview (how it looks on a home screen), for docs and the website.
await png('app-icon-rounded.png', svg(1024, 1024, gradientBg('rb', 1024, 1024, 230) + mark(WHITE, 'rm')), 1024);

// 3. Android adaptive icon: gradient background layer + white mark inside the safe zone.
await png('android-background.png', svg(1024, 1024, gradientBg('ab', 1024, 1024)), 1024);
const fgSvg = svg(1024, 1024, place(mark(WHITE, 'af'), 96, 96, 832));
await write('android-foreground.svg', fgSvg);
await png('android-foreground.png', fgSvg, 1024);
await png('android-monochrome.png', fgSvg, 1024); // themed icons use the shape only

// 3b. iOS 18 dark and tinted app icons. Dark: the gradient sun on a dark background.
//     Tinted: a greyscale icon that iOS colours with the user's chosen tint.
await png('app-icon-dark.png', svg(1024, 1024, `<rect width="1024" height="1024" fill="${DUSK}"/>` + markGradient('id')), 1024);
await png('app-icon-tinted.png', svg(1024, 1024, `<rect width="1024" height="1024" fill="#000"/>` + mark(WHITE, 'it')), 1024);

// 4. Native splash icon: white mark; the OS fills the background with SUNSET_SOLID.
const splashIconSvg = svg(1024, 1024, place(mark(WHITE, 'si'), 32, 32, 960));
await write('splash-icon.svg', splashIconSvg);
await png('splash-icon.png', splashIconSvg, 1024);

// 5. Lockups: mark + name
const wm = wordmark(240);
for (const [name, textColor] of [
  ['logo-lockup-on-light', INK],
  ['logo-lockup-on-dark', WHITE],
]) {
  const markSize = 420; // the sun itself is 62.5% of this box
  const sun = markSize * 0.625;
  const pad = (markSize - sun) / 2;
  const gap = 56;
  const m = 24; // margin so nothing touches the edge
  const w = Math.ceil(m + sun + gap + wm.width + m);
  const h = Math.ceil(m + sun + m);
  const body =
    place(markGradient(name), m - pad, m - pad, markSize) +
    `<path transform="translate(${m + sun + gap} ${h / 2 + wm.capHeight / 2})" d="${wm.d}" fill="${textColor}"/>`;
  const s = svg(w, h, body);
  await write(`${name}.svg`, s);
  await png(`${name}.png`, s, w, h);
}

// 4b. Dark native splash: the gradient sun; the OS fills the background with DUSK.
await png('splash-icon-dark.png', svg(1024, 1024, place(markGradient('sid'), 32, 32, 960)), 1024);

// 6. Full splash screen (phone, 1290 × 2796): what the animated splash ends on.
{
  const W = 1290;
  const H = 2796;
  const markSize = 760;
  const wmS = wordmark(112);
  const markY = H / 2 - markSize * 0.62;
  const body =
    gradientBg('sb', W, H) +
    place(mark(WHITE, 'sm'), W / 2 - markSize / 2, markY, markSize) +
    `<path transform="translate(${(W - wmS.width) / 2} ${markY + markSize * 0.94 + wmS.capHeight})" d="${wmS.d}" fill="${WHITE}"/>`;
  const s = svg(W, H, body);
  await write('splash-screen.svg', s);
  await png('splash-screen.png', s, W, H);
}

// 6b. Dark full splash: dusk background, gradient sun, white name.
{
  const W = 1290;
  const H = 2796;
  const markSize = 760;
  const wmS = wordmark(112);
  const markY = H / 2 - markSize * 0.62;
  const body =
    `<rect width="${W}" height="${H}" fill="${DUSK}"/>` +
    place(markGradient('sdk'), W / 2 - markSize / 2, markY, markSize) +
    `<path transform="translate(${(W - wmS.width) / 2} ${markY + markSize * 0.94 + wmS.capHeight})" d="${wmS.d}" fill="${WHITE}"/>`;
  const s = svg(W, H, body);
  await write('splash-screen-dark.svg', s);
  await png('splash-screen-dark.png', s, W, H);
}

// 7. Animated splash preview. Starts on the native splash frame (solid colour, white sun),
//    the gradient blooms in, the sun turns like a record and settles with its stripes level,
//    then the name appears.
{
  const wmS = wordmark(100);
  const html = `<!doctype html>
<html lang="en"><head>
<script>
  // Theme follows the system; ?theme=light or ?theme=dark forces one (for previews).
  const forced = new URLSearchParams(location.search).get('theme');
  const dark = forced ? forced === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
</script><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Melo Moment splash</title>
<style>
  html,body{margin:0;height:100%}
  body{display:grid;place-items:center;background:${SUNSET_SOLID};overflow:hidden;font-family:system-ui,sans-serif}
  .bloom{position:fixed;inset:0;background:linear-gradient(160deg,${SUNSET.join(',')});opacity:0;
    animation:bloom 600ms ease-out 100ms forwards}
  .stage{position:relative;display:grid;justify-items:center;width:min(70vw,380px)}
  svg.mark{width:100%;height:auto;transform-origin:50% 50%;
    animation:turn 1000ms cubic-bezier(.22,1,.36,1) 150ms both}
  svg.word{width:88%;height:auto;margin-top:0;opacity:0;transform:translateY(10px);
    animation:word 500ms cubic-bezier(.22,1,.36,1) 950ms forwards}
  @keyframes bloom{to{opacity:1}}
  @keyframes turn{from{transform:rotate(-200deg) scale(.82)}to{transform:none}}
  @keyframes word{to{opacity:1;transform:none}}
  button{position:fixed;bottom:24px;left:50%;translate:-50% 0;background:#ffffff22;border:1px solid #ffffff88;color:#fff;
    border-radius:999px;padding:10px 18px;font:inherit;cursor:pointer}
  button:focus-visible{outline:2px solid #fff;outline-offset:3px}
  .mark-dark{display:none}
  /* Dark mode: dusk background, no gradient bloom, the sun itself carries the gradient. */
  html[data-theme=dark] body{background:${DUSK}}
  html[data-theme=dark] .bloom{display:none}
  html[data-theme=dark] .mark-light{display:none}
  html[data-theme=dark] .mark-dark{display:block}
  @media (prefers-reduced-motion: reduce){.bloom,svg.mark,svg.word{animation:none;opacity:1;transform:none}}
</style></head>
<body>
  <div class="bloom" id="bloom"></div>
  <div class="stage" id="stage">
    <svg class="mark mark-light" viewBox="0 0 1024 1024" role="img" aria-label="Melo Moment">${mark(WHITE, 'pv')}</svg>
    <svg class="mark mark-dark" viewBox="0 0 1024 1024" role="img" aria-label="Melo Moment">${markGradient('pvd')}</svg>
    <svg class="word" viewBox="0 ${-wmS.capHeight - 14} ${wmS.width} ${wmS.capHeight + 44}" aria-hidden="true"><path d="${wmS.d}" fill="#fff"/></svg>
  </div>
  <button type="button" onclick="for(const id of ['bloom','stage']){const e=document.getElementById(id);e.replaceWith(e.cloneNode(true))}">Play again</button>
</body></html>`;
  await write('splash-preview.html', html);
}

// 8. Geometry for rebuilding the mark and the splash animation in React Native.
await write(
  'mark.json',
  JSON.stringify({ grid: 1024, sun: SUN, holeR: HOLE_R, stripes: STRIPES, gradient: SUNSET, solid: SUNSET_SOLID, darkBackground: DUSK }, null, 2),
);

console.log('Brand assets written to', out);
