// Sizes that adapt to phones, tablets and landscape.

import type { ViewStyle } from 'react-native';
import { useSafeAreaFrame } from 'react-native-safe-area-context';

/** Text, forms and sheets never get wider than this (comfortable to read on a tablet). */
export const READABLE_WIDTH = 680;

/** A column of content centred on wide screens, full width on phones. */
export const readable: ViewStyle = { width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' };

/** Photo grid columns: 2 on phones, more as the screen gets wider (tiles about 180–260 pt). */
export function gridColumns(width: number): number {
  return Math.max(2, Math.min(6, Math.floor(width / 200)));
}

/** Side margin that centres a READABLE_WIDTH block on a wide screen (0 on phones). */
export function centredInset(width: number): number {
  return Math.max(0, (width - READABLE_WIDTH) / 2);
}

/** A phone (portrait-only); tablets and foldables open up can rotate. */
export function isPhoneSize(width: number, height: number): boolean {
  return Math.min(width, height) < 600;
}

/**
 * For what a pop-up window shows: at least as tall as the app's own window. While a video moves
 * behind it, React Native can keep an earlier, shorter size for the pop-up, which left a strip
 * at the bottom uncovered.
 */
export function useFullHeight(): ViewStyle {
  return { minHeight: useSafeAreaFrame().height };
}
