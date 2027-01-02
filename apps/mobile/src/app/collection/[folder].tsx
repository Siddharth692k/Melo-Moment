import { fabSide, useHand } from '@/lib/hand';
import { openScreen } from '@/lib/open-screen';
import { space } from '@melo/design';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog } from '@/components/Dialog';
import { toastDone, toastFailed, useToastLift } from '@/components/Toast';
import { CollectionPicker } from '@/components/CollectionPicker';
import { Icon } from '@/components/Icon';
import { LockedTile } from '@/components/LockedTile';
import { useMemoryMenu } from '@/components/MemoryMenu';
import { MemoryTile } from '@/components/MemoryTile';
import { LockSetupSheet, UnlockSheet } from '@/components/LockSheets';
import { NameDialog } from '@/components/NameDialog';
import { ChoiceRow, IconButton, PrimaryButton, Text } from '@/components/ui';
import { MusicPicker } from '@/components/MusicPicker';
import { getCollectionSong, removeCollectionSong, renameCollectionSong, songFromFiles, songFromFreeMusic, songFromPhone, type CollectionSong } from '@/lib/collection-song';
import { deleteCollection, rememberCollection, renameCollection, setCollectionCover } from '@/lib/collections';
import { backend } from '@/lib/backend';
import { moveMemory, type Memory } from '@/lib/library';
import { refreshLibrary, stillLocked, useLibrary, type LockedEntry } from '@/lib/library-store';
import { lockMemory, removeLock } from '@/lib/vault';
import { gridColumns } from '@/theme/layout';
import { BehindGlass, GlassBackdrop, GlassButton, useGlass } from '@/components/Glass';
import { PAGE_BACKDROPS } from '@/components/GlassSheet';
import { anchorOf, type MenuFrom } from '@/components/GlassMenu';
import { GlassHeader, useGlassHeaderSpace } from '@/components/Screen';
import { useTheme } from '@/theme/theme';
import { ArrangeSheet, SortButton } from '@/components/SortControls';
import { collectionSort, removeCollectionSort, renameCollectionSort, setCollectionSort, sortMemories, type SortKey } from '@/lib/sorting';

interface Cell {
  key: string;
  memory?: Memory;
  locked?: LockedEntry;
}

const GAP = space.md;
const SIDE = space.lg;

export default function CollectionScreen() {
  const { folder, action } = useLocalSearchParams<{ folder: string; action?: 'rename' | 'delete' }>();
  const memoryMenu = useMemoryMenu();
  const library = useLibrary();
  const { colors, scheme } = useTheme();
  const glass = useGlass();
  const glassTop = useGlassHeaderSpace();
  const hand = useHand();
  const insets = useSafeAreaInsets();
  // Toasts sit above the round + button.
  useToastLift(insets.bottom + space.xl + 64);
  const { width } = useWindowDimensions();
  const columns = gridColumns(width);
  const tile = (width - SIDE * 2 - GAP * (columns - 1)) / columns;
  const [renaming, setRenaming] = useState(action === 'rename');
  const [moving, setMoving] = useState<Memory | null>(null);
  const more = useRef<HostInstance>(null);

  const collection = library?.collections.find((c) => c.folder === folder);
  const lockId = collection?.lockId;
  const isOpen = !!lockId && (library?.openLocks.includes(lockId) ?? false);
  // A locked collection shows its (decrypted) memories only while unlocked.
  const memories = lockId
    ? (library?.unlocked.filter((m) => m.lock?.lockId === lockId) ?? [])
    : (library?.memories.filter((m) => m.folder === folder) ?? []);
  // Memories in this collection locked one by one: open ones as photos, the rest as lock tiles.
  const ownLocked = library?.unlocked.filter((m) => m.folder === folder && m.lock && m.lock.lockId !== lockId) ?? [];
  const lockedHere = stillLocked(library, folder).filter((e) => e.lockId !== lockId);
  // The order chosen for this collection (or arranged by hand).
  const [sorting, setSorting] = useState<{ folder: string; sort: SortKey; order: string[] }>(() => ({ folder, ...collectionSort(folder) }));
  const current = sorting.folder === folder ? sorting : { folder, ...collectionSort(folder) };
  const [arranging, setArranging] = useState(false);
  // The collection's own song, for Play collection.
  const [song, setSong] = useState<{ folder: string; song: CollectionSong | null }>(() => ({ folder, song: getCollectionSong(folder) }));
  const collectionSong = song.folder === folder ? song.song : getCollectionSong(folder);
  const [pickingSong, setPickingSong] = useState(false);
  const [songBusy, setSongBusy] = useState(false);

  async function chooseSong(get: () => Promise<CollectionSong | null>) {
    setPickingSong(false);
    setSongBusy(true);
    try {
      const s = await get();
      if (s) setSong({ folder, song: s });
    } catch (e) {
      toastFailed('Couldn’t use that song', e);
    } finally {
      setSongBusy(false);
    }
  }

  function removeSong() {
    removeCollectionSong(folder);
    setSong({ folder, song: null });
  }
  const shown = sortMemories([...memories, ...ownLocked], current.sort, current.order);
  const cells: Cell[] = [
    ...shown.map((m) => ({ key: m.lock && m.lock.lockId !== lockId ? `u-${m.id}` : m.id, memory: m })),
    ...lockedHere.map((e) => ({ key: `l-${e.lockId}-${e.memoryId}`, locked: e })),
  ];
  const [unlockingItem, setUnlockingItem] = useState<LockedEntry | null>(null);
  const [locking, setLocking] = useState(false);
  const [unlocking, setUnlocking] = useState(false);

  async function lockCollection(newLockId: string) {
    rememberCollection(folder);
    for (const m of memories) await lockMemory(m, newLockId);
    await backend.removeFolder(folder);
    await refreshLibrary();
  }

  // Removing a lock always asks for its PIN, pattern or password, even while it's open.
  const [removing, setRemoving] = useState(false);
  function confirmRemoveLock() {
    showDialog(`Remove the lock on “${folder}”?`, 'Its memories go back to your gallery and file manager, unencrypted.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove lock', onPress: () => setRemoving(true) },
    ]);
  }
  async function removeAfterConfirm() {
    setRemoving(false);
    try {
      await removeLock(lockId!);
      await refreshLibrary();
      toastDone('Lock removed');
    } catch (e) {
      toastFailed('Couldn’t remove the lock', e);
    }
  }
  const allFolders = library?.collections.map((c) => c.folder) ?? [];

  async function rename(name: string) {
    setRenaming(false);
    try {
      const to = await renameCollection(folder, name, allFolders);
      renameCollectionSort(folder, to);
      renameCollectionSong(folder, to);
      await refreshLibrary();
      router.setParams({ folder: to });
      toastDone(`Renamed to “${to}”`);
    } catch (e) {
      toastFailed('Couldn’t rename the collection', e);
    }
  }

  function confirmDelete() {
    if (lockedHere.length + ownLocked.length > 0) {
      showDialog(
        'This collection has locked memories',
        'Remove their locks first (open each one, then Remove lock), or move them to another collection. Then you can delete it.',
      );
      return;
    }
    const n = memories.length;
    const done = async (mode: 'keep' | 'delete') => {
      try {
        await deleteCollection(folder, library?.memories ?? [], mode);
        removeCollectionSong(folder);
        removeCollectionSort(folder);
        await refreshLibrary();
        router.back();
        toastDone('Collection deleted', n === 0 ? undefined : mode === 'keep' ? n === 1 ? 'Its memory is in Unsorted.' : 'Its memories are in Unsorted.' : n === 1 ? 'Its memory is deleted too.' : 'Its memories are deleted too.');
      } catch (e) {
        toastFailed('Couldn’t delete the collection', e);
      }
    };
    if (n === 0) {
      showDialog(`Delete “${folder}”?`, 'This collection is empty.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => done('keep') },
      ]);
      return;
    }
    showDialog(
      `Delete “${folder}”?`,
      `It has ${n} ${n === 1 ? 'memory' : 'memories'}. Keep ${n === 1 ? 'it' : 'them'} in Unsorted, or delete ${n === 1 ? 'it' : 'them'} too? Deleting can’t be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: n === 1 ? 'Keep the memory' : 'Keep memories', onPress: () => done('keep') },
        { text: n === 1 ? 'Delete the memory' : 'Delete memories', style: 'destructive', onPress: () => done('delete') },
      ],
    );
  }

  function options(m: Memory, from: MenuFrom) {
    memoryMenu.open(m, from, [
      {
        text: 'Use as cover',
        icon: 'photo',
        onPress: async () => {
          setCollectionCover(folder, m.id);
          await refreshLibrary();
          toastDone('Collection cover changed');
        },
      },
    ]);
  }

  async function move(to: string) {
    const m = moving;
    setMoving(null);
    if (!m) return;
    try {
      await moveMemory(m, to);
      await refreshLibrary();
      toastDone(`Moved to “${to || 'Unsorted'}”`);
    } catch (e) {
      toastFailed('Couldn’t move the memory', e);
    }
  }

  // Delete chosen in the Home long-press menu: ask once, here (Rename opens via its state).
  const deleteAsked = useRef(false);
  useEffect(() => {
    if (!action || deleteAsked.current || !collection) return;
    deleteAsked.current = true;
    if (action === 'delete') confirmDelete();
    else if (lockedHere.length + ownLocked.length > 0) {
      showDialog(
        'This collection has locked memories',
        'Remove their locks first (open each one, then Remove lock), or move them to another collection. Then you can rename it.',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, collection]);

  if (library && !collection) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background, padding: space.xxl, gap: space.md }]}>
        <Text variant="title">This collection isn’t here any more</Text>
        <Text muted style={{ textAlign: 'center' }}>
          Its folder may have been renamed or deleted in your file manager.
        </Text>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
      </View>
    );
  }

  const startRename = () =>
    lockedHere.length + ownLocked.length > 0
      ? showDialog(
          'This collection has locked memories',
          'Remove their locks first (open each one, then Remove lock), or move them to another collection. Then you can rename it.',
        )
      : setRenaming(true);
  // Glass: one ⋯ instead of three buttons.
  const openMore = () =>
    anchorOf(more.current, (at) =>
      showDialog(
        collection?.name ?? folder,
        undefined,
        [
          { text: 'Rename collection', icon: 'edit', onPress: startRename },
          { text: 'Lock collection', icon: 'lock', onPress: () => setLocking(true) },
          { text: 'Delete collection', icon: 'trash', style: 'destructive', onPress: confirmDelete },
          { text: 'Cancel', style: 'cancel' },
        ],
        { at },
      ),
    );

  const actions = lockId ? (
          // Asks for the secret itself, so it's offered whether or not the collection is open.
          <IconButton icon="unlock" label="Remove lock" onPress={confirmRemoveLock} />
        ) : glass ? (
          <View ref={more} collapsable={false}>
            <IconButton icon="dots" label="More" onPress={openMore} />
          </View>
        ) : (
          <>
            <IconButton icon="lock" label="Lock collection" onPress={() => setLocking(true)} />
            <IconButton
              icon="edit"
              label="Rename collection"
              onPress={startRename}
            />
            <IconButton icon="trash" label="Delete collection" onPress={confirmDelete} />
          </>
        );

  return (
    <GlassBackdrop name={PAGE_BACKDROPS['collection/[folder]']!} active={glass !== null} style={styles.fill}>
    <View style={[styles.fill, { backgroundColor: colors.background }]} collapsable={false}>
      {!glass && (
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
          {collection?.name ?? folder}
        </Text>
        {actions}
      </View>
      )}

      <BehindGlass glass={glass} color={colors.background}>
      {lockId && !isOpen ? (
        <View style={[styles.fill, styles.center, { padding: space.xxl, gap: space.md }]}>
          <Icon name="lock" size={56} color={colors.accentText} />
          <Text variant="title" style={{ textAlign: 'center' }}>
            This collection is locked
          </Text>
          <Text muted style={{ textAlign: 'center' }}>
            {collection?.count ?? 0} {collection?.count === 1 ? 'memory' : 'memories'}, hidden from your gallery and encrypted on this phone.
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: space.md }}>
            <PrimaryButton label="Unlock" icon="unlock" onPress={() => setUnlocking(true)} />
          </View>
        </View>
      ) : null}

      {lockId && !isOpen ? null : cells.length === 0 ? (
        <View style={[styles.fill, styles.center, { padding: space.xxl, gap: space.md }]}>
          <Icon name="folder" size={56} color={colors.textMuted} />
          <Text variant="title" style={{ textAlign: 'center' }}>
            Nothing here yet
          </Text>
          <Text muted style={{ textAlign: 'center' }}>
            Add a memory to this collection, or move one here from its player screen.
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: space.md }}>
            <PrimaryButton label="Add a memory" icon="plus" onPress={() => openScreen({ pathname: '/create', params: { folder } })} />
          </View>
        </View>
      ) : (
        <FlatList
          data={cells}
          key={columns}
          numColumns={columns}
          keyExtractor={(c) => c.key}
          columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
          contentContainerStyle={{ gap: space.xl, paddingTop: glass ? glassTop : space.md, paddingBottom: insets.bottom + 120 }}
          ListHeaderComponent={
            <View style={{ gap: space.md }}>
            <View style={{ paddingHorizontal: SIDE }}>
              <ChoiceRow
                icon="music"
                title={songBusy ? 'Opening song…' : collectionSong ? collectionSong.title : 'Add a collection song'}
                detail={collectionSong ? 'Plays over every memory here · tap to change' : 'One song for a slideshow of every memory here'}
                accent={colors.music}
                onPress={() => setPickingSong(true)}
              >
                {collectionSong ? (
                  <>
                    <IconButton icon="close" label="Remove the collection song" size={40} onPress={removeSong} />
                    <IconButton
                      icon="play"
                      label="Play collection"
                      size={44}
                      color={colors.onPrimary}
                      background={colors.primary}
                      // A new route: typed-route names are regenerated at build time.
                      onPress={() => openScreen({ pathname: '/collection-play/[folder]', params: { folder } } as unknown as Href)}
                    />
                  </>
                ) : null}
              </ChoiceRow>
            </View>
            <View style={styles.listHead}>
              <Text variant="caption" muted style={{ flex: 1 }}>
                {cells.length} {cells.length === 1 ? 'memory' : 'memories'} · long-press a photo for more
              </Text>
              <SortButton
                value={current.sort}
                onChange={(k) => {
                  setSorting({ ...current, sort: k });
                  setCollectionSort(folder, k);
                }}
                onArrange={() => setArranging(true)}
              />
            </View>
            </View>
          }
          renderItem={({ item }) =>
            item.memory ? (
              <MemoryTile
                list={`c:${folder}`}
                // With a collection song, memories play in the collection player, under that song.
                onPress={
                  collectionSong
                    ? () => openScreen({ pathname: '/collection-play/[folder]', params: { folder, start: item.memory!.id } } as unknown as Href)
                    : undefined
                }
                memory={item.memory}
                size={tile}
                favorite={library?.favorites.includes(item.memory.id)}
                // Locked memories are managed from their player screen.
                onLongPress={(from) => options(item.memory!, from)}
              />
            ) : (
              <LockedTile size={tile} onPress={() => setUnlockingItem(item.locked!)} />
            )
          }
        />
      )}
      </BehindGlass>
      {glass && (
        <GlassHeader glass={glass} title={collection?.name ?? folder} onBack={() => router.back()}>
          {actions}
        </GlassHeader>
      )}

      <MusicPicker
        visible={pickingSong}
        onClose={() => setPickingSong(false)}
        onPick={(p) => void chooseSong(() => songFromPhone(folder, p))}
        onPickFree={(t) => void chooseSong(() => songFromFreeMusic(folder, t))}
        onBrowse={() => void chooseSong(() => songFromFiles(folder))}
      />
      <ArrangeSheet
        visible={arranging}
        memories={shown}
        onCancel={() => setArranging(false)}
        onDone={(order) => {
          setArranging(false);
          setSorting({ folder, sort: 'custom', order });
          setCollectionSort(folder, 'custom', order);
        }}
      />

      {cells.length > 0 && (!lockId || isOpen) && glass && (
        <GlassButton
          glass={glass}
          kind={scheme}
          icon="plus"
          label={`Add a memory to ${folder}`}
          onPress={() => openScreen({ pathname: '/create', params: { folder } })}
          color={colors.text}
          size={64}
          iconSize={30}
          style={[{ position: 'absolute', bottom: insets.bottom + space.xl }, fabSide(hand)]}
        />
      )}
      {cells.length > 0 && (!lockId || isOpen) && !glass && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add a memory to ${folder}`}
          onPress={() => openScreen({ pathname: '/create', params: { folder } })}
          style={({ pressed }) => [styles.fab, fabSide(hand), { bottom: insets.bottom + space.xl, opacity: pressed ? 0.85 : 1 }]}
        >
          <View style={[styles.fabInner, { backgroundColor: colors.primary }]}>
            <Icon name="plus" size={30} color={colors.onPrimary} />
          </View>
        </Pressable>
      )}

      <LockSetupSheet
        visible={locking}
        target={{ type: 'collection', id: folder }}
        title={`Lock “${folder}”`}
        onClose={() => setLocking(false)}
        onLocked={lockCollection}
      />
      <UnlockSheet
        visible={unlocking}
        lockId={lockId ?? null}
        title={`Unlock “${folder}”`}
        onClose={() => setUnlocking(false)}
        onUnlocked={async () => {
          setUnlocking(false);
          await refreshLibrary();
        }}
      />
      <UnlockSheet visible={removing} lockId={lockId ?? null} title="Confirm to remove the lock" onClose={() => setRemoving(false)} onUnlocked={removeAfterConfirm} />
      <UnlockSheet
        visible={unlockingItem !== null}
        lockId={unlockingItem?.lockId ?? null}
        title="Locked memory"
        onClose={() => setUnlockingItem(null)}
        onUnlocked={async () => {
          const target = unlockingItem;
          setUnlockingItem(null);
          await refreshLibrary();
          if (target) openScreen({ pathname: '/memory/[id]', params: { id: target.memoryId } });
        }}
      />
      <NameDialog
        // Not while it holds locked memories (they'd stay under the old name).
        visible={renaming && lockedHere.length + ownLocked.length === 0}
        title="Rename collection"
        confirmLabel="Rename"
        initial={folder}
        onCancel={() => setRenaming(false)}
        onConfirm={rename}
      />
      {memoryMenu.element}
      <CollectionPicker
        visible={moving !== null}
        title="Move to"
        selected={folder}
        onClose={() => setMoving(null)}
        onPick={move}
      />
    </View>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  listHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: SIDE },
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingBottom: space.sm },
  fab: { position: 'absolute', width: 64, height: 64, borderRadius: 32, overflow: 'hidden', elevation: 6 },
  fabInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
