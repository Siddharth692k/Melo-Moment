import { fabSide, useHand } from '@/lib/hand';
import { openScreen, tryOpenScreen } from '@/lib/open-screen';
import { onThisDay } from '@melo/core';
import { radius, space } from '@melo/design';
import { Image } from 'expo-image';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, FlatList, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useFocusEffect } from 'expo-router';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { LockedTile } from '@/components/LockedTile';
import { openCollectionMenu, useMemoryMenu } from '@/components/MemoryMenu';
import { MemoryTile } from '@/components/MemoryTile';
import { UnlockSheet } from '@/components/LockSheets';
import { NameDialog } from '@/components/NameDialog';
import { SunMark } from '@/components/SunMark';
import { BehindGlass, GlassBackdrop, GlassButton, useGlass } from '@/components/Glass';
import { anchorOf, useLifted } from '@/components/GlassMenu';
import { PAGE_BACKDROPS } from '@/components/GlassSheet';
import { BAR_HEIGHT, TabBar, TabLens, useBarBottom, useTabBar, type Tab } from '@/components/TabBar';
import { TopFade } from '@/components/Screen';
import { IconButton, Text } from '@/components/ui';
import { createCollection, type Collection } from '@/lib/collections';
import { recoverWithDialogs } from '@/lib/recover';
import type { StoredFile } from '@/lib/backend';
import { markedText, markOlder, useMarkProgress } from '@/lib/mark-older';
import { loadSettings, saveSettings } from '@/lib/settings';
import { IS_SUPPORTED, copyToCache, needsMarkChange, type Memory } from '@/lib/library';
import { CoverImage } from '@/components/CoverImage';
import { AddButton } from '@/components/AddButton';
import { openAddMenu } from '@/components/add-menu';
import { useFlightTile } from '@/components/PhotoFlight';
import { showDialog } from '@/components/Dialog';
import { toastDone, toastFailed, useToastLift } from '@/components/Toast';
import { favoriteMemories, refreshLibrary, stillLocked, useLibrary } from '@/lib/library-store';
import { gridColumns } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { SortButton } from '@/components/SortControls';
import { homeSort, setHomeSort, sortMemories, type SortKey } from '@/lib/sorting';

const GAP = space.md;
const SIDE = space.lg;

type Page = 'memories' | 'collections' | 'favourites';
/** The pages on the bottom bar, in the Glass style. Classic shows everything on the first one. */
const TABS: Tab<Page>[] = [
  { key: 'memories', icon: 'photo', label: 'Memories' },
  { key: 'collections', icon: 'folder', label: 'Collections' },
  { key: 'favourites', icon: 'heart', label: 'Favourites' },
];

export default function Home() {
  const library = useLibrary();
  const memories = library?.memories ?? null;
  const [sort, setSort] = useState<SortKey>(() => homeSort());
  // Grid: library memories and unlocked locked ones, in the chosen order, then a locked tile
  // for each still-locked memory lock.
  const cells: Cell[] = library
    ? [
        ...sortMemories([...library.memories, ...library.unlocked], sort).map((m) => ({ key: m.lock ? `u-${m.id}` : m.id, memory: m })),
        // Every still-locked memory, also those in a locked collection.
        ...stillLocked(library).map((e) => ({ key: `l-${e.lockId}-${e.memoryId}`, lockId: e.lockId, memoryId: e.memoryId })),
      ]
    : [];
  const [unlocking, setUnlocking] = useState<{ lockId: string; memoryId: string } | null>(null);
  const collections = library?.collections ?? [];
  const favorites = library ? favoriteMemories(library) : [];
  const favIds = new Set(library?.favorites ?? []);
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const glass = useGlass();
  const barBottom = useBarBottom();
  // Toasts sit above the round + button, or the bottom bar.
  useToastLift(glass ? barBottom + BAR_HEIGHT : insets.bottom + space.xl + 64);
  const hand = useHand();
  const { width } = useWindowDimensions();
  const columns = gridColumns(width);
  const tile = (width - SIDE * 2 - GAP * (columns - 1)) / columns;
  // Unlocked memories count too; they drop out again when they relock.
  const unlockedNow = library?.unlocked ?? null;
  const today = useMemo(
    () => (memories ? onThisDay([...memories, ...(unlockedNow ?? [])], new Date()) : []),
    [memories, unlockedNow],
  );
  const [naming, setNaming] = useState(false);
  const memoryMenu = useMemoryMenu();

  // ---- The bottom bar's pages (Glass) ----
  const [picked, setPage] = useState<Page>('memories');
  const page = glass ? picked : 'memories';
  const at = TABS.findIndex((t) => t.key === page);
  const [from, setFrom] = useState(0);
  // A page is made once the app has settled, or when it's opened, and then keeps its place in the list.
  const [made, setMade] = useState<Page[]>(['memories']);
  const ready = glass !== null && memories !== null;
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setMade(TABS.map((t) => t.key)), 1200);
    return () => clearTimeout(timer);
  }, [ready]);
  const memoriesList = useRef<FlatList>(null);
  const collectionsList = useRef<FlatList>(null);
  const favouritesList = useRef<FlatList>(null);
  const openPage = (i: number) => {
    const next = TABS[i]!.key;
    if (next === page) {
      const list = { memories: memoriesList, collections: collectionsList, favourites: favouritesList }[next];
      list.current?.scrollToOffset({ offset: 0, animated: true });
    }
    if (!made.includes(next)) setMade([...made, next]);
    setFrom(at);
    setPage(next);
  };
  const bar = useTabBar(TABS.length, at, openPage);
  const scroll = glass ? { onScroll: bar.onScroll, scrollEventThrottle: 16 } : undefined;
  // Back goes to Memories first, and only from there out of the app.
  useFocusEffect(
    useCallback(() => {
      if (page === 'memories') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setPage('memories');
        return true;
      });
      return () => sub.remove();
    }, [page]),
  );

  async function newCollection(name: string) {
    setNaming(false);
    try {
      const folder = await createCollection(name, collections.map((c) => c.folder));
      await refreshLibrary();
      openScreen({ pathname: '/collection/[folder]', params: { folder } });
    } catch (e) {
      toastFailed('Couldn’t create the collection', e);
    }
  }

  const empty = memories && cells.length === 0 && collections.length === 0;
  const header = (
    <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
      <View style={styles.brand}>
        <SunMark size={30} tight />
        <Text variant="heading">Melo Moment</Text>
      </View>
      {/* Glass floats over the list (below), so it can't be part of it. */}
      {glass && !empty ? <View style={{ height: 48 }} /> : <IconButton icon="settings" label="Settings" onPress={() => openScreen('/settings')} />}
    </View>
  );

  if (empty) {
    return (
      <GlassBackdrop name={PAGE_BACKDROPS.index!} active={glass !== null} style={styles.fill}>
      <View style={[styles.fill, { backgroundColor: colors.background }]} collapsable={false}>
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
            <AddButton />
          </View>
        </View>
      </View>
      </GlassBackdrop>
    );
  }

  const settings = (
    <GlassButton
      glass={glass ?? ''}
      kind={scheme}
      icon="settings"
      label="Settings"
      onPress={() => openScreen('/settings')}
      color={colors.text}
      style={{ position: 'absolute', top: insets.top + space.sm, right: SIDE }}
    />
  );
  const grid = { numColumns: columns, columnWrapperStyle: { gap: GAP, paddingHorizontal: SIDE }, contentContainerStyle: { gap: space.xl, paddingBottom: insets.bottom + 120 } };

  const memoriesPage = (
    <Animated.FlatList
      ref={memoriesList}
      {...scroll}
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
          <Collections collections={collections} favorites={glass ? [] : favorites} onNew={() => setNaming(true)} />
          {library && library.plain.length > 0 && <WithoutSound photos={library.plain} />}
          {library && maybeAfterReinstall(library.collections) && <AfterReinstall />}
          {library && <MarkOffer memories={library.memories} />}
          <View style={styles.titleRow}>
            <Text variant="title">All memories</Text>
            <SortButton
              value={sort}
              onChange={(k) => {
                setSort(k);
                setHomeSort(k);
              }}
            />
          </View>
        </View>
      }
      ListEmptyComponent={
        <Text muted style={{ paddingHorizontal: SIDE }}>
          No memories yet. Tap + to add one.
        </Text>
      }
      renderItem={({ item }) =>
        item.memory ? (
          <MemoryTile list="all" memory={item.memory} size={tile} favorite={favIds.has(item.memory.id)} onLongPress={(from) => memoryMenu.open(item.memory!, from)} />
        ) : (
          <LockedTile size={tile} onPress={() => setUnlocking({ lockId: item.lockId!, memoryId: item.memoryId! })} />
        )
      }
    />
  );

  const main = glass ? (
    <>
      {/* The lens looks through this one: the pages and the bar over them. */}
      <GlassBackdrop name={`${glass}-bar`} style={styles.fill}>
        <BehindGlass glass={glass} color={colors.background}>
          <PageView i={0} at={at} from={from}>{memoriesPage}</PageView>
          {made.includes('collections') && (
            <PageView i={1} at={at} from={from}>
              <Animated.FlatList
                ref={collectionsList}
                {...scroll}
                {...grid}
                key={columns}
                data={[...collections, null]}
                keyExtractor={(c) => c?.folder ?? 'new'}
                ListHeaderComponent={<PageTitle>Collections</PageTitle>}
                renderItem={({ item }) => (item ? <CollectionTile collection={item} size={tile} /> : <NewCollectionTile size={tile} onPress={() => setNaming(true)} />)}
              />
            </PageView>
          )}
          {made.includes('favourites') && (
            <PageView i={2} at={at} from={from}>
              <Animated.FlatList
                ref={favouritesList}
                {...scroll}
                {...grid}
                key={columns}
                data={favorites}
                keyExtractor={(m) => m.id}
                ListHeaderComponent={<PageTitle>Favourites</PageTitle>}
                ListEmptyComponent={
                  <View style={styles.noFavorites}>
                    <Icon name="heart" size={56} color={colors.textMuted} />
                    <Text variant="title" style={styles.center}>
                      No favourites yet
                    </Text>
                    <Text muted style={styles.center}>
                      Tap the heart on a memory to keep it here.
                    </Text>
                  </View>
                }
                renderItem={({ item }) => <MemoryTile list="fav" memory={item} size={tile} favorite onLongPress={(from) => memoryMenu.open(item, from)} />}
              />
            </PageView>
          )}
        </BehindGlass>
        <TopFade />
        {settings}
        <TabBar bar={bar} glass={glass} tabs={TABS} onAdd={(at) => openAddMenu({ at, onNewCollection: () => setNaming(true) })} />
      </GlassBackdrop>
      <TabLens bar={bar} backdrop={`${glass}-bar`} />
    </>
  ) : (
    <>
      {memoriesPage}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add a memory"
        onPress={() => openAddMenu({ onNewCollection: () => setNaming(true) })}
        style={({ pressed }) => [styles.fab, fabSide(hand), { bottom: insets.bottom + space.xl, opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={[styles.fabInner, { backgroundColor: colors.primary }]}>
          <Icon name="plus" size={30} color={colors.onPrimary} />
        </View>
      </Pressable>
    </>
  );

  return (
    <GlassBackdrop name={PAGE_BACKDROPS.index!} active={glass !== null} style={styles.fill}>
    <View style={[styles.fill, { backgroundColor: colors.background }]} collapsable={false}>
      {main}
      <UnlockSheet
        visible={unlocking !== null}
        lockId={unlocking?.lockId ?? null}
        title="Locked memory"
        onClose={() => setUnlocking(null)}
        onUnlocked={async () => {
          const target = unlocking;
          setUnlocking(null);
          await refreshLibrary();
          if (target) openScreen({ pathname: '/memory/[id]', params: { id: target.memoryId } });
        }}
      />
      {memoryMenu.element}
      <NameDialog
        visible={naming}
        title="New collection"
        confirmLabel="Create"
        placeholder="Goa 2024, Amma’s birthday…"
        onCancel={() => setNaming(false)}
        onConfirm={newCollection}
      />
    </View>
    </GlassBackdrop>
  );
}

const CARD = 140;

interface Cell {
  key: string;
  memory?: Memory;
  lockId?: string;
  memoryId?: string;
}

/** Folders from an earlier install that show no memories. An empty collection made here is just empty. */
function maybeAfterReinstall(collections: Collection[]): boolean {
  return Platform.OS === 'android' && collections.some((c) => !c.lockId && !c.madeHere && c.count === 0);
}

/** Once, for memories made before the Melo mark: one tap marks them all. */
function MarkOffer({ memories }: { memories: Memory[] }) {
  const { colors } = useTheme();
  const progress = useMarkProgress();
  const [open, setOpen] = useState(() => {
    const s = loadSettings();
    return s.galleryMark && !s.markOfferSeen;
  });
  const older = memories.filter((m) => needsMarkChange(m, true)).length;
  if (!open || (older === 0 && !progress)) return null;
  const answered = () => {
    saveSettings({ ...loadSettings(), markOfferSeen: true });
    setOpen(false);
  };
  return (
    <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border, marginHorizontal: SIDE }]}>
      <Text variant="label">Spot your memories in the gallery</Text>
      <Text variant="caption" muted>
        New memories get a small, faint sun on the photo, so you don’t delete one by mistake. Add it to the {older === 1 ? 'one' : older} you already have?
      </Text>
      <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
        <Text
          variant="label"
          color={colors.accentText}
          accessibilityRole="button"
          style={{ paddingVertical: space.xs }}
          onPress={async () => {
            const r = await markOlder(true);
            if (!r) return;
            answered();
            const { title, message } = markedText(true, r);
            if (r.done > 0 && r.failed === 0) toastDone(title, message);
            else showDialog(title, message);
          }}
        >
          {progress ? (progress.total ? `${progress.done} of ${progress.total}…` : 'Starting…') : 'Add the mark'}
        </Text>
        {!progress && (
          <Text variant="label" muted accessibilityRole="button" style={{ paddingVertical: space.xs }} onPress={answered}>
            Not now
          </Text>
        )}
      </View>
    </View>
  );
}

/** "Memories missing?": finds the ones from before reinstalling and brings them back. */
function AfterReinstall() {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border, marginHorizontal: SIDE }]}>
      <Text variant="label">Memories missing?</Text>
      <Text variant="caption" muted>
        After reinstalling Melo Moment, Android hides the memories you made before from the app (they’re still in your
        gallery). Melo Moment can bring them back.
      </Text>
      <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
        <Text
          variant="label"
          color={colors.accentText}
          accessibilityRole="button"
          style={{ paddingVertical: space.xs }}
          onPress={async () => {
            if (busy) return;
            setBusy(true);
            await recoverWithDialogs(showDialog, refreshLibrary);
            setBusy(false);
          }}
        >
          {busy ? 'Looking…' : 'Find them'}
        </Text>
        <Text variant="label" muted accessibilityRole="button" style={{ paddingVertical: space.xs }} onPress={() => setHidden(true)}>
          Not now
        </Text>
      </View>
    </View>
  );
}

/**
 * Plain photos in the Melo Moment folder: usually memories edited in a gallery app, which
 * saves a new photo without the sound. Tapping one starts a memory with it; once saved,
 * the plain copy is removed.
 */
function WithoutSound({ photos }: { photos: StoredFile[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ paddingHorizontal: SIDE, gap: 2 }}>
        <Text variant="title">Photos without sound</Text>
        <Text variant="caption" muted>
          In your Melo Moment folder, but with no song. Editing a memory in a gallery app does this. Tap one to add sound.
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingHorizontal: SIDE }}>
        {photos.map((p) => (
          <Pressable
            key={p.uri}
            accessibilityRole="button"
            accessibilityLabel={`${p.name}, no sound. Add sound`}
            onPress={async () => {
              try {
                const photo = await copyToCache(p);
                openScreen({ pathname: '/create', params: { photo, replace: p.uri, replaceName: p.name, folder: p.folder } });
              } catch (e) {
                toastFailed('Couldn’t open the photo', e);
              }
            }}
            style={({ pressed }) => ({ width: 96, gap: 4, opacity: pressed ? 0.8 : 1 })}
          >
            <Image source={{ uri: p.uri }} style={{ width: 96, height: 96, borderRadius: radius.photo, backgroundColor: colors.border }} contentFit="cover" />
            <Text variant="caption" muted numberOfLines={1}>
              {p.folder || 'Unsorted'}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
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
            onPress={() => openScreen('/favorites')}
            style={({ pressed }) => [{ width: CARD, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
          >
            <View>
              <CoverImage memory={favorites[0]!} style={[styles.cover, { backgroundColor: colors.border }]} />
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
          <CollectionTile key={c.folder} collection={c} size={CARD} />
        ))}
        <NewCollectionTile size={CARD} onPress={onNew} />
      </ScrollView>
    </View>
  );
}

/** A collection's cover with its name. Press and hold for more. */
function CollectionTile({ collection: c, size }: { collection: Collection; size: number }) {
  const { colors } = useTheme();
  const id = useId();
  const held = useRef<HostInstance>(null);
  const lifted = useLifted(id);
  // At this size, here and lifted off the page.
  const picture = (s: number) =>
    c.cover && !c.lockId ? (
      <CoverImage memory={c.cover} style={[styles.cover, { width: s, height: s }, { backgroundColor: colors.border }]} />
    ) : (
      <View style={[styles.cover, { width: s, height: s }, styles.coverEmpty, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Icon name={c.lockId ? 'lock' : 'folder'} size={32} color={c.lockId ? colors.accentText : colors.textMuted} />
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${c.name}, ${c.count} ${c.count === 1 ? 'memory' : 'memories'}`}
      onPress={() => openScreen({ pathname: '/collection/[folder]', params: { folder: c.folder } })}
      onLongPress={() => anchorOf(held.current, (at) => openCollectionMenu(c, { at, lift: { id, corner: radius.card, picture } }))}
      accessibilityHint="Long press for more options"
      style={({ pressed }) => [{ width: size, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
    >
      <View ref={held} collapsable={false} style={lifted && { opacity: 0 }}>
        {picture(size)}
      </View>
      <Text variant="label" numberOfLines={1}>
        {c.name}
      </Text>
      <Text variant="caption" muted>
        {c.count} {c.count === 1 ? 'memory' : 'memories'}
      </Text>
    </Pressable>
  );
}

function NewCollectionTile({ size, onPress }: { size: number; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="New collection"
      onPress={onPress}
      style={({ pressed }) => [{ width: size, gap: space.xs, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={[styles.cover, { width: size, height: size }, styles.coverEmpty, styles.dashed, { borderColor: colors.accentText }]}>
        <Icon name="folderPlus" size={32} color={colors.accentText} />
      </View>
      <Text variant="label" color={colors.accentText}>
        New collection
      </Text>
    </Pressable>
  );
}

const SLIDE = { duration: 420, easing: Easing.bezier(0.32, 0.72, 0, 1) };

/**
 * One of the bottom bar's pages. They lie on each other in the bar's order: a page further right
 * slides in over the others, and the one under it moves aside a little and darkens, like the
 * app's other pages. `i` is this page, `at` the open one, `from` the one before it.
 */
function PageView({ i, at, from, children }: { i: number; at: number; from: number; children: ReactNode }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const place = Math.sign(i - at);
  // 1: off to the right, 0: open, -1: under the open page.
  const v = useSharedValue(Math.sign(i - (i === at ? from : at)));
  useEffect(() => {
    // A page that is only passed by isn't seen.
    if (place !== 0 && Math.abs(v.get()) === 1) v.set(place);
    else v.set(withTiming(place, SLIDE));
  }, [place, v]);
  const slide = useAnimatedStyle(() => {
    const now = v.get();
    return { opacity: Math.abs(now) === 1 ? 0 : 1, transform: [{ translateX: now * width * (now > 0 ? 1 : 0.3) }] };
  });
  const dim = useAnimatedStyle(() => ({ opacity: Math.max(0, -v.get()) * 0.18 }));
  const open = place === 0;
  return (
    <Animated.View
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }, slide]}
    >
      {children}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, dim]} />
    </Animated.View>
  );
}

/** Scrolls away with the page; Settings floats beside it. */
function PageTitle({ children }: { children: string }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top + space.sm, paddingHorizontal: SIDE, paddingRight: SIDE + 64 }}>
      <View style={{ height: 48, justifyContent: 'center' }}>
        <Text variant="heading" accessibilityRole="header" numberOfLines={1}>
          {children}
        </Text>
      </View>
    </View>
  );
}

function OnThisDay({ groups }: { groups: ReturnType<typeof onThisDay<Memory>> }) {
  const items = groups.flatMap((g) => g.memories.map((m) => ({ m, yearsAgo: g.yearsAgo })));
  return (
    <View style={{ gap: space.md }}>
      <Text variant="title" style={{ paddingHorizontal: SIDE }}>
        On this day
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP, paddingHorizontal: SIDE }}>
        {items.map(({ m, yearsAgo }) => (
          <OnThisDayCard key={m.id} memory={m} yearsAgo={yearsAgo} />
        ))}
      </ScrollView>
    </View>
  );
}

function OnThisDayCard({ memory, yearsAgo }: { memory: Memory; yearsAgo: number }) {
  const { colors } = useTheme();
  const picture = useRef<HostInstance>(null);
  const flight = useFlightTile(memory, undefined, radius.card, picture);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${yearsAgo} ${yearsAgo === 1 ? 'year' : 'years'} ago. Play memory`}
      onPress={() => flight.open(() => tryOpenScreen({ pathname: '/memory/[id]', params: { id: memory.id } }))}
      style={{ width: 220, gap: space.xs }}
    >
      <View ref={picture} collapsable={false} style={flight.away && { opacity: 0 }}>
        <CoverImage memory={memory} style={{ width: 220, height: 150, borderRadius: radius.card, backgroundColor: colors.border }} />
      </View>
      <Text variant="label" color={colors.accentText}>
        {yearsAgo} {yearsAgo === 1 ? 'year' : 'years'} ago
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIDE },
  notice: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.xs },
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
  noFavorites: { alignItems: 'center', gap: space.md, paddingHorizontal: space.xxl, paddingTop: 96 },
  center: { textAlign: 'center' },
  cover: { width: CARD, height: CARD, borderRadius: radius.card },
  coverEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  dashed: { borderStyle: 'dashed', borderWidth: 1.5 },
  favBadge: { position: 'absolute', top: space.sm, left: space.sm, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', width: 64, height: 64, borderRadius: 32, overflow: 'hidden', elevation: 6 },
  fabInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
