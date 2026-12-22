import { space } from '@melo/design';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Pressable } from './Pressable';
import { Text } from './ui';

/** Top right on lists of what's on the phone: look again. Give the left side SCAN_WIDTH too, so the title stays centred. */
export function ScanButton({ scanning, disabled, label, onPress }: { scanning: boolean; disabled?: boolean; /** For screen readers, e.g. "Scan for new memories". */ label: string; onPress(): void }) {
  const { colors } = useTheme();
  const off = disabled || scanning;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: scanning }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 }]}
    >
      {scanning ? <ActivityIndicator color={colors.accentText} /> : <Text variant="label" color={colors.accentText}>Scan</Text>}
    </Pressable>
  );
}

/** "New": found since the list was opened. */
export function NewTag() {
  const { colors } = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: colors.primary }]}>
      <Text variant="caption" color={colors.onPrimary}>
        New
      </Text>
    </View>
  );
}

export const SCAN_WIDTH = 64;

const styles = StyleSheet.create({
  button: { width: SCAN_WIDTH, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  tag: { paddingHorizontal: space.sm, borderRadius: 999 },
});
