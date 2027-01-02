// Expo config plugin: how pages slide in the Glass style (app/_layout.tsx).
//
// react-native-screens plays Android animation files, and its iPhone-like slide is short and ends
// abruptly. An app's own resource wins over a library's with the same name, so the files of a slide
// the app doesn't use otherwise ('ios_from_left') are replaced: a longer slide from the right that
// slows down softly, with the page behind moving a little and darkening. Classic keeps the
// library's 'ios_from_right'.

const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

const OPEN_MS = 460;
const CLOSE_MS = 400;
/** The page behind, over black (see _layout.tsx). */
const DARK = 0.82;

const slide = (ms, from, to, alpha) => `<?xml version="1.0" encoding="utf-8"?>
<set xmlns:android="http://schemas.android.com/apk/res/android"
    android:shareInterpolator="true"
    android:interpolator="@anim/melo_soft"
    android:duration="${ms}">
    <translate android:fromXDelta="${from}" android:toXDelta="${to}" />${alpha ? `\n    <alpha android:fromAlpha="${alpha[0]}" android:toAlpha="${alpha[1]}" />` : ''}
</set>
`;

const FILES = {
  // Quick to answer, then a long soft landing.
  melo_soft: `<?xml version="1.0" encoding="utf-8"?>
<pathInterpolator xmlns:android="http://schemas.android.com/apk/res/android"
    android:controlX1="0.32" android:controlY1="0.72"
    android:controlX2="0" android:controlY2="1" />
`,
  rns_ios_from_left_foreground_open: slide(OPEN_MS, '100%', '0%'),
  rns_ios_from_left_background_open: slide(OPEN_MS, '0%', '-30%', [1, DARK]),
  rns_ios_from_left_background_close: slide(CLOSE_MS, '-30%', '0%', [DARK, 1]),
  rns_ios_from_left_foreground_close: slide(CLOSE_MS, '0%', '100%'),
};

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/anim');
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, xml] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, `${name}.xml`), xml);
      return c;
    },
  ]);
