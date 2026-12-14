// Screen rotation (Settings › Screen rotation).

import * as ScreenOrientation from 'expo-screen-orientation';
import { Dimensions } from 'react-native';
import type { Rotation } from './settings';
import { isPhoneSize } from '@/theme/layout';

/** device: phones upright, tablets free. auto: follows how the phone is held. portrait: always upright. */
export function applyRotation(rotation: Rotation): void {
  const { width, height } = Dimensions.get('screen');
  const upright = rotation === 'portrait' || (rotation === 'device' && isPhoneSize(width, height));
  const p = upright
    ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
    : ScreenOrientation.unlockAsync();
  p.catch(() => {});
}
