import { space } from '@melo/design';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Loader, type LoaderKind } from './Loader';
import { Pressable } from './Pressable';
import { Text } from './ui';

/** Top right on pages that can look again (the phone's files, new versions). Give the left side SCAN_WIDTH too, so the title stays centred. */
export function ScanButton({ text = 'Scan', loader = 'search', scanning, disabled, label, onPress }: { text?: string; loader?: LoaderKind; scanning: boolean; disabled?: boolean; /** For screen readers, e.g. "Scan for new memories". */ label: string; onPress(): void }) {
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
      {scanning ? <Loader kind={loader} color={colors.accentText} /> : <Text variant="label" color={colors.accentText}>{text}</Text>}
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

export const SCAN_WIDTH = 72;

const styles = StyleSheet.create({
  button: { width: SCAN_WIDTH, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  tag: { paddingHorizontal: space.sm, borderRadius: 999 },
});
