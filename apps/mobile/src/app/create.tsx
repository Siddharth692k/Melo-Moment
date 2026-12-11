import { router, useLocalSearchParams } from 'expo-router';
import { MemoryEditor } from '@/components/MemoryEditor';
import { buildNewMemory, saveMemory } from '@/lib/library';
import { refreshLibrary } from '@/lib/library-store';
import { isUnlocked, listVault, lockForCollection, saveIntoLock } from '@/lib/vault';

/**
 * New memory. Opened from a collection, it starts in that collection; opened with a
 * photo from another app ("Open with Melo Moment"), that photo is already chosen.
 */
export default function Create() {
  const params = useLocalSearchParams<{ folder?: string; photo?: string }>();
  return (
    <MemoryEditor
      initial={{
        photo: params.photo ? { uri: params.photo, width: 0, height: 0, name: 'Opened photo' } : null,
        song: null,
        voice: null,
        caption: '',
        folder: params.folder ?? '',
      }}
      onSave={async ({ photoChanged: _p, ...input }) => {
        const lock = input.folder ? lockForCollection(listVault(), input.folder) : undefined;
        if (lock) {
          // A locked collection: the new memory goes straight into the vault, never the public folder.
          if (!isUnlocked(lock.lockId)) throw new Error(`“${input.folder}” is locked. Unlock it first, then add the memory.`);
          const { bytes, id, fileName } = await buildNewMemory(input);
          await saveIntoLock(lock.lockId, { id, folder: input.folder, fileName }, bytes);
          await refreshLibrary();
          return () => router.replace({ pathname: '/memory/[id]', params: { id } });
        }
        const memory = await saveMemory(input);
        return () => router.replace({ pathname: '/memory/[id]', params: { id: memory.id } });
      }}
    />
  );
}
