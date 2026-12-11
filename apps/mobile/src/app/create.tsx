import { router, useLocalSearchParams } from 'expo-router';
import { MemoryEditor } from '@/components/MemoryEditor';
import { saveMemory } from '@/lib/library';

/** New memory. Opened from a collection, it starts in that collection. */
export default function Create() {
  const params = useLocalSearchParams<{ folder?: string }>();
  return (
    <MemoryEditor
      initial={{ photo: null, song: null, voice: null, caption: '', folder: params.folder ?? '' }}
      onSave={async ({ photoChanged: _p, ...input }) => {
        const memory = await saveMemory(input);
        return () => router.replace({ pathname: '/memory/[id]', params: { id: memory.id } });
      }}
    />
  );
}
