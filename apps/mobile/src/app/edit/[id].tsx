import { space } from '@melo/design';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { MemoryEditor, type EditorInitial } from '@/components/MemoryEditor';
import { IconButton, Text } from '@/components/ui';
import { buildUpdatedMemory, clearPlaybackCache, extractPhoto, extractTrack, updateMemory, type Memory } from '@/lib/library';
import { moveLockedItem, replaceLockedItem } from '@/lib/vault';
import { findMemory, memoryIn, useLibrary } from '@/lib/library-store';
import { useTheme } from '@/theme/theme';

/** Builds the editor's starting state from a saved memory (its tracks are copied out of the photo). */
async function initialFrom(m: Memory): Promise<EditorInitial> {
  const music = m.manifest.tracks.find((t) => t.role === 'music');
  const voice = m.manifest.tracks.find((t) => t.role === 'voice');
  return {
    photo: { uri: m.uri, width: 0, height: 0, name: 'Current photo' },
    morePhotos: await Promise.all(
      m.manifest.photos.map(async (p, i) => ({ uri: await extractPhoto(m, p.id), width: 0, height: 0, name: `Photo ${i + 2}` })),
    ),
    caption: m.caption,
    folder: m.folder,
    song: music
      ? {
          uri: await extractTrack(m, music.id),
          title: music.title ?? 'Song',
          mime: music.mime,
          durationMs: music.sourceDurationMs,
          trimStartMs: music.trimStartMs,
          trimEndMs: music.trimEndMs,
          gain: music.gain,
        }
      : null,
    voice: voice
      ? {
          recording: {
            // Not a saved recording: the voice note that lives inside this memory.
            id: `memory-${m.id}-${voice.id}`,
            uri: await extractTrack(m, voice.id),
            title: voice.title ?? 'Voice note',
            durationMs: voice.sourceDurationMs,
            createdAt: m.createdAt,
            mime: voice.mime,
          },
          trimStartMs: voice.trimStartMs,
          trimEndMs: voice.trimEndMs,
          startAtMs: voice.startAtMs,
        }
      : null,
  };
}

export default function EditMemory() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const library = useLibrary();
  const ready = library !== null;
  const missing = ready && !memoryIn(library, id);
  const [loaded, setLoaded] = useState<{ memory: Memory; initial: EditorInitial } | { error: string } | null>(null);
  const state = missing ? { error: 'This memory isn’t here any more.' } : loaded;

  // Load once; later library refreshes (e.g. after saving) must not reset the form.
  useEffect(() => {
    const memory = findMemory(id);
    if (!memory) return;
    let cancelled = false;
    initialFrom(memory).then(
      (initial) => !cancelled && setLoaded({ memory, initial }),
      (e) => !cancelled && setLoaded({ error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [id, ready]);

  if (!state || 'error' in state) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background }]}>
        {state ? (
          <>
            <Text variant="title" style={{ textAlign: 'center' }}>
              Couldn’t open this memory for editing
            </Text>
            <Text muted style={{ textAlign: 'center' }}>
              {state.error}
            </Text>
            <IconButton icon="back" label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <ActivityIndicator color={colors.accentText} accessibilityLabel="Opening memory" />
        )}
      </View>
    );
  }

  return (
    <MemoryEditor
      editing
      initial={state.initial}
      onSave={async (result) => {
        // Use the memory as it is now (it may have moved since the editor opened).
        const current = findMemory(id) ?? state.memory;
        if (current.lock) {
          // A locked memory is saved back into its lock, never into the gallery.
          const bytes = await buildUpdatedMemory(current, { ...result, folder: current.folder });
          clearPlaybackCache(current);
          await replaceLockedItem(current.lock.item, bytes);
          if (result.folder !== current.folder) await moveLockedItem(current.lock.item, result.folder);
        } else {
          await updateMemory(current, result);
        }
        return () => router.back();
      }}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
});
