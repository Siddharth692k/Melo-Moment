import { radius, space } from '@melo/design';
import { StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { Icon } from './Icon';
import { Text } from './ui';
import { useTheme } from '@/theme/theme';

/** A still-locked memory: no photo, no caption, no date, just the lock. */
export function LockedTile({ size, onPress }: { size: number; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Locked memory. Unlock to open"
      onPress={onPress}
      style={({ pressed }) => [{ width: size, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: radius.photo,
          backgroundColor: colors.surface,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="lock" size={36} color={colors.accentText} />
      </View>
      <Text variant="label">Locked memory</Text>
      <Text variant="caption" muted>
        Tap to unlock
      </Text>
    </Pressable>
  );
}
