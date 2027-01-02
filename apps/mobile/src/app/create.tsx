import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { UnlockSheet } from '@/components/LockSheets';
import { MemoryEditor } from '@/components/MemoryEditor';
import { buildNewMemory, saveMemory, storeFor } from '@/lib/library';
import { findMemory, refreshLibrary } from '@/lib/library-store';
import { isUnlocked, listVault, lockForCollection, saveIntoLock } from '@/lib/vault';

/**
 * New memory. Opened from a collection, it starts in that collection; opened with a
 * photo from another app ("Open with Melo Moment"), that photo is already chosen.
 * With `replace` (a plain photo in the library that lost its sound), that photo is used
 * and the plain copy is removed once the memory is saved.
 */
export default function Create() {
  const params = useLocalSearchParams<{ folder?: string; photo?: string; replace?: string; replaceName?: string; pick?: 'photos' | 'videos' }>();
  // Saving into a closed locked collection asks for its secret first.
  const [asking, setAsking] = useState<{ lockId: string; folder: string; resolve(): void; reject(e: Error): void } | null>(null);

  function askToUnlock(lockId: string, folder: string): Promise<void> {
    return new Promise((resolve, reject) => setAsking({ lockId, folder, resolve, reject }));
  }

  return (
    <>
      <MemoryEditor
        pick={params.pick}
        initial={{
          photo: params.photo ? { uri: params.photo, width: 0, height: 0, name: params.replace ? 'Photo without sound' : 'Opened photo' } : null,
          song: null,
          voice: null,
          caption: '',
          folder: params.folder ?? '',
        }}
        onSave={async ({ photoChanged: _p, ...input }) => {
          const lock = input.folder ? lockForCollection(listVault(), input.folder) : undefined;
          let id: string;
          if (lock) {
            // A locked collection: the new memory goes straight into the vault, never the public folder.
            if (!isUnlocked(lock.lockId)) await askToUnlock(lock.lockId, input.folder);
            const built = await buildNewMemory(input);
            await saveIntoLock(lock.lockId, { id: built.id, folder: input.folder, fileName: built.fileName }, built.bytes);
            id = built.id;
          } else {
            id = (await saveMemory(input)).id;
          }
          if (params.replace) await removePlainPhoto(params.replace, params.replaceName ?? '', params.folder ?? '');
          await refreshLibrary();
          return () => router.replace({ pathname: '/memory/[id]', params: { id } });
        }}
      />
      <UnlockSheet
        visible={asking !== null}
        lockId={asking?.lockId ?? null}
        title={asking ? `Unlock “${asking.folder}” to save` : ''}
        onClose={() => {
          asking?.reject(new Error(`“${asking.folder}” is locked. Unlock it to save the memory there, or choose another collection.`));
          setAsking(null);
        }}
        onUnlocked={() => {
          asking?.resolve();
          setAsking(null);
        }}
      />
    </>
  );
}

/** Removes the plain photo the new memory replaces (best effort: the memory is already saved). */
async function removePlainPhoto(uri: string, name: string, folder: string) {
  try {
    if (findMemory(uri)) return; // never a real memory
    await storeFor({ uri, name, folder }).remove({ uri, name, folder });
  } catch (e) {
    console.warn('Could not remove the plain photo', e);
  }
}
