import { space } from "@melo/design";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import { useSharedValue } from "react-native-reanimated";
import { GlassSheet } from "@/components/GlassSheet";
import { EditorHead, MemoryEditor, type EditorInitial } from "@/components/MemoryEditor";
import { Loading } from "@/components/Loading";
import { IconButton, Text } from "@/components/ui";
import {
  buildUpdatedMemory,
  clearPlaybackCache,
  extractForEditing,
  extractTrack,
  updateMemory,
  type Memory,
} from "@/lib/library";
import {
  isUnlocked,
  listVault,
  lockForCollection,
  lockMemory,
  moveLockedItem,
  replaceLockedItem,
} from "@/lib/vault";
import { showDialog } from "@/components/Dialog";
import { UnlockSheet } from "@/components/LockSheets";
import {
  findMemory,
  memoryIn,
  refreshLibrary,
  stillLocked,
  useLibrary,
} from "@/lib/library-store";
import { useLook } from "@/lib/look";
import { useTheme } from "@/theme/theme";

/** Builds the editor's starting state from a saved memory (its tracks are copied out of the photo). */
async function initialFrom(m: Memory): Promise<EditorInitial> {
  const music = m.manifest.tracks.find((t) => t.role === "music");
  const voice = m.manifest.tracks.find((t) => t.role === "voice");
  const media = await extractForEditing(m);
  const voiceUri = voice ? await extractTrack(m, voice.id) : null;
  const photos = media.photos.map((uri, i) => ({
    uri,
    width: 0,
    height: 0,
    name: `Photo ${i + 1}`,
    ...(media.videos[i]
      ? {
          video: {
            ...media.videos[i],
            // Its sound is there only when the memory uses it; kept here so it can be turned off and on.
            ...(voice?.ofClip === i ? { sound: { uri: voiceUri!, durationMs: voice.sourceDurationMs } } : {}),
          },
        }
      : {}),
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
            uri: voiceUri!,
            title: voice.title ?? "Voice note",
            durationMs: voice.sourceDurationMs,
            createdAt: m.createdAt,
            mime: voice.mime,
          },
          trimStartMs: voice.trimStartMs,
          trimEndMs: voice.trimEndMs,
          startAtMs: voice.startAtMs,
          ...(voice.ofClip !== undefined && media.videos[voice.ofClip] ? { ofVideo: media.videos[voice.ofClip]!.uri } : {}),
        }
      : null,
  };
}

/** Asks before a save takes a memory out of its locked collection. */
function confirmLeavingLock(folder: string): Promise<boolean> {
  return new Promise((resolve) =>
    showDialog(
      "Move out of the locked collection?",
      `It goes back to your gallery in “${folder || "Unsorted"}”, without a lock.`,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Move", onPress: () => resolve(true) },
      ],
    ),
  );
}

export default function EditMemory() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, scheme } = useTheme();
  // Glass: a panel over the memory, there from the start, so it doesn't rise twice.
  const glass = useLook() === "glass";
  const sheetY = useSharedValue(useSafeAreaFrame().height);
  const [leaving, setLeaving] = useState(false);
  const library = useLibrary();
  const ready = library !== null;
  // A memory that locked again while editing isn't missing: the editor stays, and saving asks to unlock.
  const missing =
    ready &&
    !memoryIn(library, id) &&
    !stillLocked(library).some((e) => e.memoryId === id);
  const [asking, setAsking] = useState<{
    lockId: string;
    title: string;
    /** Shown in the editor when the user closes the sheet without unlocking. */
    refused: string;
    resolve(): void;
    reject(e: Error): void;
  } | null>(null);
  const askToUnlock = (lockId: string, title: string, refused: string) =>
    new Promise<void>((resolve, reject) =>
      setAsking({ lockId, title, refused, resolve, reject }),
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

  // Closed while loading: it stays as it is until the panel is gone.
  if (!state || "error" in state || leaving) {
    const body = (
      <View
        style={[
          styles.fill,
          styles.center,
          !glass && { backgroundColor: colors.background },
        ]}
      >
        {state && "error" in state ? (
          <>
            <Text variant="title" style={{ textAlign: "center" }}>
              Couldn’t open this memory for editing
            </Text>
            <Text muted style={{ textAlign: "center" }}>
              {state.error}
            </Text>
            {!glass && (
              <IconButton
                icon="back"
                label="Back"
                onPress={() => router.back()}
              />
            )}
          </>
        ) : (
          <Loading kind="photo" text="Opening your memory…" />
        )}
      </View>
    );
    if (!glass) return body;
    const leave = () => setLeaving(true);
    return (
      <>
        <StatusBar style="light" />
        <GlassSheet
          head={<EditorHead sheet onClose={leave} />}
          y={sheetY}
          leaving={leaving}
          onAskToLeave={leave}
          onGone={() => router.back()}
        >
          {body}
        </GlassSheet>
      </>
    );
  }

  return (
    <>
      {/* The player underneath uses white clock and battery icons; here they follow the theme.
          Above the glass panel you still see the player. */}
      <StatusBar style={glass || scheme === "dark" ? "light" : "dark"} />
      <MemoryEditor
        editing
        initial={state.initial}
        sheetY={sheetY}
        onSave={async (result) => {
          // Use the memory as it is now (it may have moved since the editor opened).
          let current = findMemory(id) ?? state.memory;
          if (current.lock && !isUnlocked(current.lock.lockId)) {
            // It locked again while you were editing (you left the app): unlock, then save.
            await askToUnlock(
              current.lock.lockId,
              "Unlock to save your changes",
              "This memory locked again when you left the app. Unlock it to save your changes.",
            );
            await refreshLibrary();
            current = findMemory(id) ?? current;
            // Its decrypted copies were removed when it locked; the editor's audio and
            // photos point at them, so copy them out again (same names).
            for (const t of current.manifest.tracks)
              await extractTrack(current, t.id);
            await extractForEditing(current);
          }
          const locks = listVault();
          const moved = result.folder !== current.folder;
          // Saving into a locked collection puts the memory in its lock, never in the gallery.
          const target = moved
            ? lockForCollection(locks, result.folder)
            : undefined;
          if (target && !isUnlocked(target.lockId)) {
            await askToUnlock(
              target.lockId,
              `Unlock “${result.folder}” to save`,
              `“${result.folder}” is locked. Unlock it to save the memory there, or choose another collection.`,
            );
          }
          const from = current.lock && locks.find((l) => l.lockId === current.lock!.lockId);
          if (moved && !target && from?.target.type === "collection") {
            // Leaving a locked collection for a normal one takes the lock off: confirm it first.
            const stays = "Your changes aren’t saved yet. To keep this memory locked, choose its locked collection again.";
            if (!(await confirmLeavingLock(result.folder))) throw new Error(stays);
            await askToUnlock(from.lockId, "Confirm to remove its lock", stays);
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
          } else if (target) {
            const saved = await updateMemory(current, {
              ...result,
              folder: current.folder,
            });
            await lockMemory(saved, target.lockId, result.folder);
            clearPlaybackCache(saved);
          } else {
            await updateMemory(current, result);
          }
          return () => router.back();
        }}
      />
      <UnlockSheet
        visible={asking !== null}
        lockId={asking?.lockId ?? null}
        title={asking?.title ?? ""}
        onClose={() => {
          asking?.reject(
            new Error(asking.refused),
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
