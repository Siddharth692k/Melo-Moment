import { onThisDay } from '@melo/core';
import { radius, space } from '@melo/design';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { MemoryTile } from '@/components/MemoryTile';
import { UnlockSheet } from '@/components/LockSheets';
import { NameDialog } from '@/components/NameDialog';
import { SunMark } from '@/components/SunMark';
import { IconButton, PrimaryButton, Text } from '@/components/ui';
import { createCollection, type Collection } from '@/lib/collections';
import { IS_SUPPORTED, type Memory } from '@/lib/library';
import { favoriteMemories, refreshLibrary, useLibrary } from '@/lib/library-store';
import { useTheme } from '@/theme/theme';

const GAP = space.md;
const SIDE = space.lg;

export default function Home() {
  const library = useLibrary();
  const memories = library?.memories ?? null;
  // Grid: library memories, unlocked locked ones, and a locked tile for each still-locked memory lock.
  const cells: Cell[] = library
    ? [
        ...library.memories.map((m) => ({ key: m.id, memory: m })),
        ...library.unlocked.map((m) => ({ key: `u-${m.id}`, memory: m })),
        ...library.locks
          .filter((l) => l.target.type === 'memory' && l.items.length > 0 && !library.unlocked.some((m) => m.lock?.lockId === l.lockId))
          .map((l) => ({ key: `l-${l.lockId}`, lockId: l.lockId, memoryId: l.target.id })),
      ]
    : [];
  const [unlocking, setUnlocking] = useState<{ lockId: string; memoryId: string } | null>(null);
  const collections = library?.collections ?? [];
  const favorites = library ? favoriteMemories(library) : [];
  const favIds = new Set(library?.favorites ?? []);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const columns = width >= 700 ? 3 : 2;
  const tile = (width - SIDE * 2 - GAP * (columns - 1)) / columns;
  const today = useMemo(() => (memories ? onThisDay(memories, new Date()) : []), [memories]);
  const [naming, setNaming] = useState(false);

  async function newCollection(name: string) {
    setNaming(false);
    const folder = await createCollection(name, collections.map((c) => c.folder));
    await refreshLibrary();
    router.push({ pathname: '/collection/[folder]', params: { folder } });
  }

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
      <View style={styles.brand}>
        <SunMark size={30} tight />
        <Text variant="heading">Melo Moment</Text>
      </View>
      <IconButton icon="settings" label="Settings" onPress={() => router.push('/settings')} />
    </View>
  );

  if (memories && cells.length === 0 && collections.length === 0) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        {header}
        <View style={styles.empty}>
          <SunMark size={132} tight />
          <Text variant="display" style={styles.center}>
            Your first Melo moment
          </Text>
          <Text muted style={[styles.center, { maxWidth: 320 }]}>
            Pick a photo, add a song you’ve downloaded, and keep them together. Open the photo any time to hear it again.
          </Text>
          {!IS_SUPPORTED && (
            <Text variant="caption" muted style={styles.center}>
              This is a web preview. Saving memories works in the Android and iOS apps.
            </Text>
          )}
          <View style={{ alignSelf: 'stretch', marginTop: space.lg }}>
            <PrimaryButton label="Add a memory" icon="plus" onPress={() => router.push('/create')} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        data={cells}
        key={columns}
        numColumns={columns}
        keyExtractor={(c) => c.key}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
        contentContainerStyle={{ gap: space.xl, paddingBottom: insets.bottom + 120 }}
        ListHeaderComponent={
          <View style={{ gap: space.xl }}>
            {header}
            {today.length > 0 && <OnThisDay groups={today} />}
            <Collections collections={collections} favorites={favorites} onNew={() => setNaming(true)} />
            <Text variant="title" style={{ paddingHorizontal: SIDE }}>
              All memories
            </Text>
          </View>
        }
        ListEmptyComponent={
          <Text muted style={{ paddingHorizontal: SIDE }}>
            No memories yet. Tap + to add one.
          </Text>
        }
        renderItem={({ item }) =>
          item.memory ? (
            <MemoryTile memory={item.memory} size={tile} favorite={favIds.has(item.memory.id)} />
          ) : (
            <LockedTile size={tile} onPress={() => setUnlocking({ lockId: item.lockId!, memoryId: item.memoryId! })} />
          )
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add a memory"
        onPress={() => router.push('/create')}
        style={({ pressed }) => [styles.fab, { bottom: insets.bottom + space.xl, opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={[styles.fabInner, { backgroundColor: colors.primary }]}>
          <Icon name="plus" size={30} color={colors.onPrimary} />
        </View>
      </Pressable>
      <UnlockSheet
        visible={unlocking !== null}
        lockId={unlocking?.lockId ?? null}
        title="Locked memory"
        onClose={() => setUnlocking(null)}
        onUnlocked={async () => {
          const target = unlocking;
          setUnlocking(null);
          await refreshLibrary();
          if (target) router.push({ pathname: '/memory/[id]', params: { id: target.memoryId } });
        }}
      />
      <NameDialog
        visible={naming}
        title="New collection"
        confirmLabel="Create"
        placeholder="Goa 2024, Amma’s birthday…"
        onCancel={() => setNaming(false)}
        onConfirm={newCollection}
      />
    </View>
  );
}

const CARD = 140;

interface Cell {
  key: string;
  memory?: Memory;
  lockId?: string;
  memoryId?: string;
}

/** A still-locked memory: no photo, no caption, no date, just the lock. */
function LockedTile({ size, onPress }: { size: number; onPress(): void }) {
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

function Collections({ collections, favorites, onNew }: { collections: Collection[]; favorites: Memory[]; onNew(): void }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <Text variant="title" style={{ paddingHorizontal: SIDE }}>
        Collections
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP, paddingHorizontal: SIDE }}>
        {favorites.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Favourites, ${favorites.length} ${favorites.length === 1 ? 'memory' : 'memories'}`}
            onPress={() => router.push('/favorites')}
            style={({ pressed }) => [{ width: CARD, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
          >
            <View>
              <Image source={{ uri: favorites[0]!.uri }} style={[styles.cover, { backgroundColor: colors.border }]} contentFit="cover" />
              <View style={[styles.favBadge, { backgroundColor: colors.primary }]}>
                <Icon name="heartFilled" size={16} color={colors.onPrimary} />
              </View>
            </View>
            <Text variant="label" numberOfLines={1}>
              Favourites
            </Text>
            <Text variant="caption" muted>
              {favorites.length} {favorites.length === 1 ? 'memory' : 'memories'}
            </Text>
          </Pressable>
        )}
        {collections.map((c) => (
          <Pressable
            key={c.folder}
            accessibilityRole="button"
            accessibilityLabel={`${c.name}, ${c.count} ${c.count === 1 ? 'memory' : 'memories'}`}
            onPress={() => router.push({ pathname: '/collection/[folder]', params: { folder: c.folder } })}
            style={({ pressed }) => [{ width: CARD, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
          >
            {c.lockId ? (
              <View style={[styles.cover, styles.coverEmpty, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Icon name="lock" size={32} color={colors.accentText} />
              </View>
            ) : c.cover ? (
              <Image source={{ uri: c.cover.uri }} style={[styles.cover, { backgroundColor: colors.border }]} contentFit="cover" />
            ) : (
              <View style={[styles.cover, styles.coverEmpty, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Icon name="folder" size={32} color={colors.textMuted} />
              </View>
            )}
            <Text variant="label" numberOfLines={1}>
              {c.name}
            </Text>
            <Text variant="caption" muted>
              {c.count} {c.count === 1 ? 'memory' : 'memories'}
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New collection"
          onPress={onNew}
          style={({ pressed }) => [{ width: CARD, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
        >
          <View style={[styles.cover, styles.coverEmpty, styles.dashed, { borderColor: colors.accentText }]}>
            <Icon name="folderPlus" size={32} color={colors.accentText} />
          </View>
          <Text variant="label" color={colors.accentText}>
            New collection
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function OnThisDay({ groups }: { groups: ReturnType<typeof onThisDay<Memory>> }) {
  const { colors } = useTheme();
  const items = groups.flatMap((g) => g.memories.map((m) => ({ m, yearsAgo: g.yearsAgo })));
  return (
    <View style={{ gap: space.md }}>
      <Text variant="title" style={{ paddingHorizontal: SIDE }}>
        On this day
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP, paddingHorizontal: SIDE }}>
        {items.map(({ m, yearsAgo }) => (
          <Pressable
            key={m.id}
            accessibilityRole="button"
            accessibilityLabel={`${yearsAgo} ${yearsAgo === 1 ? 'year' : 'years'} ago. Play memory`}
            onPress={() => router.push({ pathname: '/memory/[id]', params: { id: m.id } })}
            style={{ width: 220, gap: space.xs }}
          >
            <Image source={{ uri: m.uri }} style={{ width: 220, height: 150, borderRadius: radius.card, backgroundColor: colors.border }} contentFit="cover" />
            <Text variant="label" color={colors.accentText}>
              {yearsAgo} {yearsAgo === 1 ? 'year' : 'years'} ago
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIDE,
    paddingBottom: space.sm,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xxl, paddingBottom: space.xxxl },
  center: { textAlign: 'center' },
  cover: { width: CARD, height: CARD, borderRadius: radius.card },
  coverEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  dashed: { borderStyle: 'dashed', borderWidth: 1.5 },
  favBadge: { position: 'absolute', top: space.sm, left: space.sm, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', right: space.xl, width: 64, height: 64, borderRadius: 32, overflow: 'hidden', elevation: 6 },
  fabInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
