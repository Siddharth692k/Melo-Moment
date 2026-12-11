import { radius, space } from '@melo/design';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatMemoryDate } from '@/lib/format';
import type { Memory } from '@/lib/library';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { SunMark } from './SunMark';
import { Text } from './ui';

export function memoryTitle(m: Memory): string {
  return m.caption || m.manifest.tracks[0]?.title || formatMemoryDate(m);
}

/** A square photo with its title and date. Tapping plays the memory. */
export function MemoryTile({
  memory,
  size,
  favorite,
  onLongPress,
}: {
  memory: Memory;
  size: number;
  favorite?: boolean;
  onLongPress?(): void;
}) {
  const { colors } = useTheme();
  const title = memoryTitle(memory);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${formatMemoryDate(memory)}${favorite ? ', favourite' : ''}. Play memory`}
      accessibilityHint={onLongPress ? 'Long press for more options' : undefined}
      onPress={() => router.push({ pathname: '/memory/[id]', params: { id: memory.id } })}
      onLongPress={onLongPress}
      style={({ pressed }) => [{ width: size, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
    >
      <View>
        <Image
          source={{ uri: memory.uri }}
          style={{ width: size, height: size, borderRadius: radius.photo, backgroundColor: colors.border }}
          contentFit="cover"
          transition={150}
          recyclingKey={memory.id}
        />
        <View style={styles.badge}>
          <SunMark size={14} tight color="#FFFFFF" />
        </View>
        {memory.lock && (
          <View style={[styles.badge, styles.lockBadge]} accessibilityLabel="Unlocked until you leave the app">
            <Icon name="unlock" size={15} color="#FFFFFF" />
          </View>
        )}
        {favorite && (
          <View style={[styles.badge, styles.heart]}>
            <Icon name="heartFilled" size={15} color="#FFFFFF" />
          </View>
        )}
      </View>
      <Text variant="label" numberOfLines={1}>
        {title}
      </Text>
      <Text variant="caption" muted numberOfLines={1}>
        {formatMemoryDate(memory)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    left: space.sm,
    bottom: space.sm,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#0008',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heart: { left: undefined, right: space.sm },
  lockBadge: { bottom: undefined, top: space.sm },
});
