import { space } from '@melo/design';
import { router } from 'expo-router';
import { FlatList, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { useMemoryMenu } from '@/components/MemoryMenu';
import { MemoryTile } from '@/components/MemoryTile';
import { BehindGlass, useGlass } from '@/components/Glass';
import { GlassHeader, useGlassHeaderSpace } from '@/components/Screen';
import { IconButton, Text } from '@/components/ui';
import { favoriteMemories, useLibrary } from '@/lib/library-store';
import { gridColumns } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

const GAP = space.md;
const SIDE = space.lg;

/** Every favourite memory, whichever collection it is in. Newest favourite first. */
export default function Favorites() {
  const library = useLibrary();
  const { colors } = useTheme();
  const glass = useGlass();
  const glassTop = useGlassHeaderSpace();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const columns = gridColumns(width);
  const tile = (width - SIDE * 2 - GAP * (columns - 1)) / columns;
  const memories = library ? favoriteMemories(library) : [];
  const memoryMenu = useMemoryMenu();

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      {!glass && (
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title" style={{ flex: 1 }}>
          Favourites
        </Text>
      </View>
      )}
      <BehindGlass glass={glass} color={colors.background}>
      {memories.length === 0 ? (
        <View style={[styles.fill, styles.center]}>
          <Icon name="heart" size={56} color={colors.textMuted} />
          <Text variant="title" style={{ textAlign: 'center' }}>
            No favourites yet
          </Text>
          <Text muted style={{ textAlign: 'center' }}>
            Tap the heart on a memory to keep it here.
          </Text>
        </View>
      ) : (
        <FlatList
          data={memories}
          key={columns}
          numColumns={columns}
          keyExtractor={(m) => m.id}
          columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
          contentContainerStyle={{ gap: space.xl, paddingTop: glass ? glassTop : space.md, paddingBottom: insets.bottom + space.xxl }}
          renderItem={({ item }) => <MemoryTile list="fav" memory={item} size={tile} favorite onLongPress={(from) => memoryMenu.open(item, from)} />}
        />
      )}
      </BehindGlass>
      {glass && <GlassHeader glass={glass} title="Favourites" onBack={() => router.back()} />}
      {memoryMenu.element}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingBottom: space.sm },
});
