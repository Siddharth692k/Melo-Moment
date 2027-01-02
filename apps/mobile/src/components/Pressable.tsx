import { Pressable as RNPressable, type GestureResponderEvent, type PressableProps } from 'react-native';
import { noteTouch } from '@/lib/last-touch';
import { longPress, ownClickSounds, tap } from '@/lib/feedback';

/**
 * React Native's Pressable with touch feedback: a tap vibrates and/or clicks at the levels set
 * in Settings > Sound and vibration; a long press is a little firmer.
 * Pass feedback={false} where a tap shouldn't be felt (tapping a photo to hide the controls).
 */
export function Pressable({
  onPress,
  onLongPress,
  feedback = true,
  android_disableSound,
  ...rest
}: PressableProps & { feedback?: boolean }) {
  return (
    <RNPressable
      {...rest}
      // When the app plays its own click, Android's touch sound would make it a double click.
      android_disableSound={android_disableSound ?? ownClickSounds()}
      onPress={
        onPress &&
        ((e: GestureResponderEvent) => {
          noteTouch(e);
          if (feedback) tap();
          onPress(e);
        })
      }
      onLongPress={
        onLongPress &&
        ((e: GestureResponderEvent) => {
          noteTouch(e);
          if (feedback) longPress();
          onLongPress(e);
        })
      }
    />
  );
}
