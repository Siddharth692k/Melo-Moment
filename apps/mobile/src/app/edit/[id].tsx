import { space } from "@melo/design";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { MemoryEditor, type EditorInitial } from "@/components/MemoryEditor";
import { IconButton, Text } from "@/components/ui";
import {
  buildUpdatedMemory,
  clearPlaybackCache,
  extractForEditing,
  extractTrack,
  updateMemory,
  type Memory,
} from "@/lib/library";
import { isUnlocked, moveLockedItem, replaceLockedItem } from "@/lib/vault";
import { UnlockSheet } from "@/components/LockSheets";
import {
  findMemory,
  memoryIn,
  refreshLibrary,
  stillLocked,
  useLibrary,
} from "@/lib/library-store";
import { useTheme } from "@/theme/theme";

/** Builds the editor's starting state from a saved memory (its tracks are copied out of the photo). */
async function initialFrom(m: Memory): Promise<EditorInitial> {
  const music = m.manifest.tracks.find((t) => t.role === "music");
  const voice = m.manifest.tracks.find((t) => t.role === "voice");
  const media = await extractForEditing(m);
  const photos = media.photos.map((uri, i) => ({
    uri,
    width: 0,
    height: 0,
    name: `Photo ${i + 1}`,
  }));
  return {
    photo: photos[0]!,
    morePhotos: photos.slice(1),
    // Chosen separately: one of the photos, or a picture of its own.
    cover:
      media.coverAt === 0
        ? null
        : media.coverAt > 0
          ? { uri: photos[media.coverAt]!.uri, own: false }
          : { uri: media.cover, own: true },
    caption: m.caption,
    location: m.manifest.location?.name ?? '',
    title: m.manifest.title ?? '',
    folder: m.folder,
    song: music
      ? {
          uri: await extractTrack(m, music.id),
          title: music.title ?? "Song",
          ...(music.artist ? { artist: music.artist } : {}),
          ...(music.credit ? { credit: music.credit } : {}),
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
            title: voice.title ?? "Voice note",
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
  // A memory that locked again while editing isn't missing: the editor stays, and saving asks to unlock.
  const missing =
    ready &&
    !memoryIn(library, id) &&
    !stillLocked(library).some((e) => e.memoryId === id);
  const [asking, setAsking] = useState<{
    lockId: string;
    resolve(): void;
    reject(e: Error): void;
  } | null>(null);
  const askToUnlock = (lockId: string) =>
    new Promise<void>((resolve, reject) =>
      setAsking({ lockId, resolve, reject }),
    );
  const [loaded, setLoaded] = useState<
    { memory: Memory; initial: EditorInitial } | { error: string } | null
  >(null);
  const state = missing
    ? { error: "This memory isn’t here any more." }
    : loaded;

  // Load once; later library refreshes (e.g. after saving) must not reset the form.
  useEffect(() => {
    const memory = findMemory(id);
    if (!memory) return;
    let cancelled = false;
    initialFrom(memory).then(
      (initial) => !cancelled && setLoaded({ memory, initial }),
      (e) =>
        !cancelled &&
        setLoaded({ error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [id, ready]);

  if (!state || "error" in state) {
    return (
      <View
        style={[
          styles.fill,
          styles.center,
          { backgroundColor: colors.background },
        ]}
      >
        {state ? (
          <>
            <Text variant="title" style={{ textAlign: "center" }}>
              Couldn’t open this memory for editing
            </Text>
            <Text muted style={{ textAlign: "center" }}>
              {state.error}
            </Text>
            <IconButton
              icon="back"
              label="Back"
              onPress={() => router.back()}
            />
          </>
        ) : (
          <ActivityIndicator
            color={colors.accentText}
            accessibilityLabel="Opening memory"
          />
        )}
      </View>
    );
  }

  return (
    <>
      <MemoryEditor
        editing
        initial={state.initial}
        onSave={async (result) => {
          // Use the memory as it is now (it may have moved since the editor opened).
          let current = findMemory(id) ?? state.memory;
          if (current.lock && !isUnlocked(current.lock.lockId)) {
            // It locked again while you were editing (you left the app): unlock, then save.
            await askToUnlock(current.lock.lockId);
            await refreshLibrary();
            current = findMemory(id) ?? current;
            // Its decrypted copies were removed when it locked; the editor's audio and
            // photos point at them, so copy them out again (same names).
            for (const t of current.manifest.tracks)
              await extractTrack(current, t.id);
            await extractForEditing(current);
          }
          if (current.lock) {
            // A locked memory is saved back into its lock, never into the gallery.
            const bytes = await buildUpdatedMemory(current, {
              ...result,
              folder: current.folder,
            });
            clearPlaybackCache(current);
            await replaceLockedItem(current.lock.item, bytes);
            if (result.folder !== current.folder)
              await moveLockedItem(current.lock.item, result.folder);
          } else {
            await updateMemory(current, result);
          }
          return () => router.back();
        }}
      />
      <UnlockSheet
        visible={asking !== null}
        lockId={asking?.lockId ?? null}
        title="Unlock to save your changes"
        onClose={() => {
          asking?.reject(
            new Error(
              "This memory locked again when you left the app. Unlock it to save your changes.",
            ),
          );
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: {
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    padding: space.xxl,
  },
});
