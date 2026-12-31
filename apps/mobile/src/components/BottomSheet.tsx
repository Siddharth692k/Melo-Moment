import { radius, space } from '@melo/design';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/theme';
import { GLASS_DIM, usePanel } from './Glass';
import { Pressable } from './Pressable';

/** A sheet from the bottom, inside a Modal. Tap above it to close. In the Glass style it floats. */
export function BottomSheet({ onClose, style, children }: { onClose(): void; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { glass, box, back } = usePanel(colors.surface, CORNER);
  if (glass) {
    return (
      <>
        <Pressable feedback={false} style={[StyleSheet.absoluteFill, { backgroundColor: GLASS_DIM }]} onPress={onClose} accessibilityLabel="Close" />
        <View style={{ flex: 1 }} pointerEvents="none" />
        <View style={[styles.sheet, style, box, { marginHorizontal: space.sm, marginBottom: Math.max(insets.bottom, space.sm), paddingBottom: space.lg }]} accessibilityViewIsModal>
          {back}
          {children}
        </View>
      </>
    );
  }
  return (
    <>
      <Pressable feedback={false} style={{ flex: 1, backgroundColor: '#0006' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, style, box, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
        {children}
      </View>
    </>
  );
}

const CORNER = 34;

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
});
