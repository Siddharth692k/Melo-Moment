# @melo/design — Melo Moment brand

## The mark: "Sunset record"
One circle that is both a **setting sun** (the stripes across its lower half) and a **record** (the small spindle hole in the centre). A moment and its music, in one shape. It's a single solid silhouette, so it works in one colour at any size.

- **Sunset gradient** (gold `#FFC23D` → orange `#FF7A45` → pink `#FF3D7F`, top-left to bottom-right): the logo, app icon and splash only.
- **Solid orange** `#FF7A45` with ink labels: every button and control in the app (main buttons, the + button, play, progress). Never a gradient on controls.
- **Violet** `#8B5CF6`: your voice (voice-note waveform, recording state).
- Where a gradient isn't possible (Android 12 splash background), use solid **`#FF7A45`**.

The mark's one bit of motion is turning like a record. It plays once on the splash and is the "now playing" indicator in the app (one turn every 1.8 s, the speed of a real record at 33⅓ rpm).

## Colour
| Token | Hex | Use |
|---|---|---|
| sunsetGold / sunsetOrange / sunsetPink | `#FFC23D` / `#FF7A45` / `#FF3D7F` | Brand gradient, primary actions, music |
| ember | `#E5531A` | Orange text and icons on white |
| violet / violetSoft | `#8B5CF6` / `#C9B5FF` | Voice notes; lock icons in dark mode |
| white / cloud / line | `#FFFFFF` / `#F6F4F8` / `#E8E4EC` | Light surfaces |
| ink / inkSoft | `#1B1420` / `#6B6272` | Text |
| dusk / duskRaised | `#000000` / `#141217` | Dark mode surfaces |

## Type
**Onest** in four weights (Regular, Medium, SemiBold, Bold) for everything, including the "Melo Moment" name (SemiBold, tracking −2%). It's clean and geometric, like the mark. Scale ratio ≈ 1.25 from 16 (see `src/tokens.ts`).

## Assets
`npm run brand -w @melo/design` regenerates everything in `brand/` from `scripts/build-brand.mjs`:

| File | Use |
|---|---|
| `app-icon.png` (1024, square) | iOS icon, Windows icon source (`tauri icon`), store listing |
| `app-icon-rounded.png` | How it looks on a home screen (docs, website) |
| `android-foreground.png` + `android-background.png` | Android adaptive icon |
| `android-monochrome.png` | Android 13+ themed icon |
| `splash-icon.png` + background `#FF7A45` | Native splash (Android 12 splash API, expo-splash-screen) |
| `splash-screen.png` | Full splash: what the animated splash ends on |
| `app-icon-dark.png`, `app-icon-tinted.png` | iOS 18+ dark and tinted app icons |
| `splash-icon-dark.png` + background `#000000` | Native splash in dark mode |
| `splash-screen-dark.png` | Full splash in dark mode |
| `splash-preview.html` | The animated splash (follows the system theme; add `?theme=dark` or `?theme=light` to force one) |
| `mark.json` | Mark geometry and colours, for drawing it in React Native |
| `logo-mark.*` (gradient), `logo-mark-white.*`, `logo-mark-black.*` | The mark alone |
| `logo-lockup-on-light.*`, `logo-lockup-on-dark.*` | Mark + name |
| `favicon-256.png`, `favicon-48.png` | Small sizes |

The name is converted to outlines, so the SVGs display correctly without the font installed.

## How the splash works
1. **Native splash** (shown by the phone while the app loads): solid `#FF7A45` with the white sun in the centre. Android 12+ only allows an icon here, so the name isn't part of it.
2. **Animated splash** (first screen the app draws, about 1.5 s): starts on that same frame. The Sunset gradient blooms in, the sun turns like a record and settles with its stripes level, then "Melo Moment" fades in underneath. With *reduce motion* turned on, it shows the final frame without moving.
3. **In dark mode** the native splash is the gradient sun on `#000000`, and the animated splash skips the gradient bloom: the gradient sun turns and settles on the dark background.

## Dark mode
Every colour has a light and a dark value in `src/tokens.ts`. In dark mode the background is true black (`#000000`) and the sun carries the gradient itself. Labels on the Sunset gradient are always ink (`#1B1420`), because white fails contrast on the gold and orange parts.

`npm run contrast -w @melo/design` checks every text, icon and waveform colour pair in both modes against WCAG AA (4.5:1 for text, 3:1 for icons and graphics), and fails if one drops below.

## Explorations
`explorations/` keeps the logo options that were compared (`logo-options.png`, `logo-bright.png`). The scripts `logo-options.mjs` and `logo-bright.mjs` regenerate them.
