// Long-press menus. Memories: open, favourite, rename, change cover, share, move, delete. Collections: open,
// rename, delete (done on the collection screen, so its checks for locked memories apply).
//
// Locked memories offer only Open and favourite here: sharing, moving and deleting them
// ask for the PIN, which happens on their own screen.


import { useState } from 'react';
import { CollectionPicker } from './CollectionPicker';
import { CoverSheet, pickCoverPicture } from './CoverSheet';
import { NameDialog } from './NameDialog';
import { showDialog, type DialogButton } from './Dialog';
import type { MenuFrom } from './GlassMenu';
import { toastDone, toastFailed } from './Toast';
import { memoryTitle } from './MemoryTile';
import type { Collection } from '@/lib/collections';
import { openScreen } from '@/lib/open-screen';
import { changeCover, deleteMemory, extractForEditing, moveMemory, renameMemory, type CoverInput, type Memory } from '@/lib/library';
import { refreshLibrary, toggleFavorite, useLibrary } from '@/lib/library-store';
import { shareWithChoice } from './ShareMemory';
import { lockForCollection, lockMemory, isUnlocked } from '@/lib/vault';

/** The memory long-press menu. Render `element` once in the screen. */
export function useMemoryMenu() {
  const library = useLibrary();
  const [moving, setMoving] = useState<Memory | null>(null);
  const [renaming, setRenaming] = useState<Memory | null>(null);
  /** The memory whose cover is being chosen, with its photos copied out to show them. */
  const [covering, setCovering] = useState<({ memory: Memory } & Awaited<ReturnType<typeof extractForEditing>>) | null>(null);

  /** `from` is the picture that was held. */
  function open(m: Memory, from?: MenuFrom, extra: DialogButton[] = []) {
    const favorite = library?.favorites.includes(m.id) ?? false;
    const buttons: DialogButton[] = [
      { text: 'Open', icon: 'expand', onPress: () => openScreen({ pathname: '/memory/[id]', params: { id: m.id } }) },
      { text: favorite ? 'Remove from favourites' : 'Add to favourites', icon: favorite ? 'heartFilled' : 'heart', onPress: () => toggleFavorite(m.id) },
    ];
    if (!m.lock && !m.opened) {
      buttons.push(
        ...extra,
        { text: m.manifest.title ? 'Edit title' : 'Add title', icon: 'edit', onPress: () => setRenaming(m) },
        { text: 'Change cover', icon: 'photo', onPress: () => void openCover(m) },
        {
          text: 'Share',
          icon: 'share',
          onPress: () => {
            shareWithChoice(m);
          },
        },
        { text: 'Move to…', icon: 'folder', onPress: () => setMoving(m) },
        {
          text: 'Delete',
          icon: 'trash',
          style: 'destructive',
          onPress: () =>
            showDialog('Delete this memory?', 'The photo and its sound are removed from your phone. This can’t be undone.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await deleteMemory(m);
                    await refreshLibrary();
                    toastDone('Memory deleted');
                  } catch (e) {
                    toastFailed('Couldn’t delete the memory', e);
                  }
                },
              },
            ]),
        },
      );
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    showDialog(memoryTitle(m), m.lock ? 'Open it to share, move or delete it; that asks for its PIN.' : undefined, buttons, from);
  }

  async function move(to: string) {
    const m = moving;
    setMoving(null);
    if (!m) return;
    try {
      const target = lockForCollection(library?.locks ?? [], to);
      if (target) {
        if (!isUnlocked(target.lockId)) throw new Error(`Open “${to}” first, then move the memory into it.`);
        await lockMemory(m, target.lockId, to);
      } else {
        await moveMemory(m, to);
      }
      await refreshLibrary();
      toastDone(`Moved to “${to || 'Unsorted'}”`);
    } catch (e) {
      toastFailed('Couldn’t move the memory', e);
    }
  }

  async function openCover(m: Memory) {
    try {
      setCovering({ memory: m, ...(await extractForEditing(m)) });
    } catch (e) {
      toastFailed('Couldn’t open the photos', e);
    }
  }

  async function saveCover(m: Memory, cover: CoverInput) {
    setCovering(null);
    try {
      await changeCover(m, cover);
      await refreshLibrary();
      toastDone('Cover changed');
    } catch (e) {
      toastFailed('Couldn’t change the cover', e);
    }
  }

  async function otherCover(m: Memory) {
    setCovering(null);
    try {
      const uri = await pickCoverPicture();
      if (uri) await saveCover(m, { type: 'picture', uri });
    } catch (e) {
      toastFailed('Couldn’t open your gallery', e);
    }
  }

  async function rename(title: string) {
    const m = renaming;
    setRenaming(null);
    if (!m) return;
    try {
      await renameMemory(m, title);
      await refreshLibrary();
      toastDone(title.trim() ? 'Title saved' : 'Title removed');
    } catch (e) {
      toastFailed('Couldn’t save the title', e);
    }
  }

  const element = (
    <>
      <CollectionPicker visible={moving !== null} title="Move to" selected={moving?.folder ?? ''} onClose={() => setMoving(null)} onPick={move} />
      <CoverSheet
        visible={covering !== null}
        photos={covering?.photos ?? []}
        selected={covering?.coverAt ?? 0}
        picture={covering && covering.coverAt < 0 ? covering.cover : null}
        onClose={() => setCovering(null)}
        onPick={(pick) => covering && void saveCover(covering.memory, pick)}
        onOther={() => covering && void otherCover(covering.memory)}
      />
      <NameDialog
        visible={renaming !== null}
        title={renaming?.manifest.title ? 'Edit title' : 'Add title'}
        confirmLabel="Save"
        initial={renaming?.manifest.title ?? ''}
        placeholder="Goa sunset, Amma’s birthday…"
        onCancel={() => setRenaming(null)}
        onConfirm={(name) => void rename(name)}
      />
    </>
  );
  return { open, element };
}

/** The collection long-press menu (Rename and Delete run on the collection screen). */
export function openCollectionMenu(c: Collection, from?: MenuFrom) {
  const go = (action?: 'rename' | 'delete') =>
    openScreen({ pathname: '/collection/[folder]', params: action ? { folder: c.folder, action } : { folder: c.folder } });
  const buttons: DialogButton[] = [{ text: 'Open', icon: 'expand', onPress: () => go() }];
  if (!c.lockId) {
    buttons.push({ text: 'Rename', icon: 'edit', onPress: () => go('rename') }, { text: 'Delete', icon: 'trash', style: 'destructive', onPress: () => go('delete') });
  }
  buttons.push({ text: 'Cancel', style: 'cancel' });
  showDialog(c.name, c.lockId ? 'This collection is locked. Open it to remove the lock first.' : undefined, buttons, from);
}
