// Long-press menus. Memories: open, favourite, rename, share, move, delete. Collections: open,
// rename, delete (done on the collection screen, so its checks for locked memories apply).
//
// Locked memories offer only Open and favourite here: sharing, moving and deleting them
// ask for the PIN, which happens on their own screen.

import { router } from 'expo-router';
import { useState } from 'react';
import { CollectionPicker } from './CollectionPicker';
import { NameDialog } from './NameDialog';
import { showDialog, type DialogButton } from './Dialog';
import { memoryTitle } from './MemoryTile';
import type { Collection } from '@/lib/collections';
import { deleteMemory, moveMemory, renameMemory, type Memory } from '@/lib/library';
import { refreshLibrary, toggleFavorite, useLibrary } from '@/lib/library-store';
import { shareWithChoice } from './ShareMemory';
import { lockForCollection, lockMemory, isUnlocked } from '@/lib/vault';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The memory long-press menu. Render `element` once in the screen. */
export function useMemoryMenu() {
  const library = useLibrary();
  const [moving, setMoving] = useState<Memory | null>(null);
  const [renaming, setRenaming] = useState<Memory | null>(null);

  function open(m: Memory, extra: DialogButton[] = []) {
    const favorite = library?.favorites.includes(m.id) ?? false;
    const buttons: DialogButton[] = [
      { text: 'Open', onPress: () => router.push({ pathname: '/memory/[id]', params: { id: m.id } }) },
      { text: favorite ? 'Remove from favourites' : 'Add to favourites', onPress: () => toggleFavorite(m.id) },
    ];
    if (!m.lock && !m.opened) {
      buttons.push(
        ...extra,
        { text: m.manifest.title ? 'Rename' : 'Name it', onPress: () => setRenaming(m) },
        {
          text: 'Share',
          onPress: () => {
            shareWithChoice(m);
          },
        },
        { text: 'Move to…', onPress: () => setMoving(m) },
        {
          text: 'Delete',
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
                  } catch (e) {
                    showDialog('Couldn’t delete the memory', errorText(e));
                  }
                },
              },
            ]),
        },
      );
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    showDialog(memoryTitle(m), m.lock ? 'Open it to share, move or delete it; that asks for its PIN.' : undefined, buttons);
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
    } catch (e) {
      showDialog('Couldn’t move the memory', errorText(e));
    }
  }

  async function rename(title: string) {
    const m = renaming;
    setRenaming(null);
    if (!m) return;
    try {
      await renameMemory(m, title);
      await refreshLibrary();
    } catch (e) {
      showDialog('Couldn’t rename the memory', errorText(e));
    }
  }

  const element = (
    <>
      <CollectionPicker visible={moving !== null} title="Move to" selected={moving?.folder ?? ''} onClose={() => setMoving(null)} onPick={move} />
      <NameDialog
        visible={renaming !== null}
        title={renaming?.manifest.title ? 'Rename memory' : 'Name this memory'}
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
export function openCollectionMenu(c: Collection) {
  const go = (action?: 'rename' | 'delete') =>
    router.push({ pathname: '/collection/[folder]', params: action ? { folder: c.folder, action } : { folder: c.folder } });
  const buttons: DialogButton[] = [{ text: 'Open', onPress: () => go() }];
  if (!c.lockId) {
    buttons.push({ text: 'Rename', onPress: () => go('rename') }, { text: 'Delete', style: 'destructive', onPress: () => go('delete') });
  }
  buttons.push({ text: 'Cancel', style: 'cancel' });
  showDialog(c.name, c.lockId ? 'This collection is locked. Open it to remove the lock first.' : undefined, buttons);
}
