import { radius, space } from '@melo/design';
import { useId, useRef } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { formatMemoryDate } from '@/lib/format';
import { tryOpenScreen } from '@/lib/open-screen';
import { photoIds, type Memory } from '@/lib/library';
import { memoryName } from '@/lib/sorting';
import { useTheme } from '@/theme/theme';
import { CoverImage } from './CoverImage';
import { anchorOf, useLifted, type MenuFrom } from './GlassMenu';
import { Icon } from './Icon';
import { useFlightTile } from './PhotoFlight';
import { SunMark } from './SunMark';
import { Text } from './ui';

export function memoryTitle(m: Memory): string {
  return memoryName(m) || formatMemoryDate(m);
}

/** A square photo with its title and date. Tapping plays the memory. */
export function MemoryTile({
  memory,
  size,
  favorite,
  onLongPress,
  list,
  onPress,
}: {
  memory: Memory;
  /** The list it's shown in ('all', 'fav', 'c:<folder>'), so the player can swipe through it. */
  list?: string;
  /** Instead of opening the memory's own player (a collection with its own song). */
  onPress?(): void;
  size: number;
  favorite?: boolean;
  /** `from` is the picture, for a menu that lifts it. */
  onLongPress?(from: MenuFrom): void;
}) {
  const { colors } = useTheme();
  const date = formatMemoryDate(memory);
  const title = memoryTitle(memory);
  const photoCount = photoIds(memory).length;
  const videoCount = memory.manifest.clips?.length ?? 0;
  // Without a title or story the date is the title; it isn't repeated below.
  const dated = title !== date;
  const id = useId();
  const picture = useRef<HostInstance>(null);
  const lifted = useLifted(id);
  const flight = useFlightTile(memory, list, radius.photo, picture);
  const hold = () =>
    anchorOf(picture.current, (at) =>
      onLongPress?.({
        at,
        lift: { id, corner: radius.photo, picture: (s) => <CoverImage memory={memory} style={{ width: s, height: s, backgroundColor: colors.border }} /> },
      }),
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}${dated ? `, ${date}` : ''}${photoCount > 1 ? `, ${photoCount} photos` : ''}${videoCount > 0 ? ', with video' : ''}${favorite ? ', favourite' : ''}. Play memory`}
      accessibilityHint={onLongPress ? 'Long press for more options' : undefined}
      onPress={onPress ?? (() => flight.open(() => tryOpenScreen({ pathname: '/memory/[id]', params: list ? { id: memory.id, list } : { id: memory.id } })))}
      onLongPress={onLongPress && hold}
      style={({ pressed }) => [{ width: size, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
    >
      <View ref={picture} collapsable={false} style={(lifted || flight.away) && { opacity: 0 }}>
        <CoverImage memory={memory} style={{ width: size, height: size, borderRadius: radius.photo, backgroundColor: colors.border }} transition={150} />
        <View style={styles.badge}>
          <SunMark size={14} tight color="#FFFFFF" />
        </View>
        {memory.lock && (
          <View style={[styles.badge, styles.lockBadge]} accessibilityLabel="Unlocked until you leave the app">
            <Icon name="unlock" size={15} color="#FFFFFF" />
          </View>
        )}
        {(photoCount > 1 || videoCount > 0) && (
          <View style={[styles.badge, styles.count]}>
            {videoCount > 0 && <Icon name="video" size={14} color="#FFFFFF" />}
            {photoCount > 1 && (
              <Text variant="caption" style={{ color: '#FFFFFF', fontSize: 12, lineHeight: 16 }}>
                {photoCount}
              </Text>
            )}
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
        {dated ? date : ' '}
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
  count: { left: undefined, bottom: undefined, top: space.sm, right: space.sm, width: undefined, minWidth: 26, paddingHorizontal: 6, flexDirection: 'row', gap: 3 },
});
