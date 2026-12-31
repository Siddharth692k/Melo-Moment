import { BACKUP_MAGIC, bytesEqual, isJpeg } from '@melo/core';
import { space } from '@melo/design';
import { Directory, File, Paths } from 'expo-file-system';
import { useLinkingURL } from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Loading } from '@/components/Loading';
import { PrimaryButton, Text } from '@/components/ui';
import { IS_SUPPORTED, readMemory } from '@/lib/library';
import { addOpened, findMemory, isStillLocked, refreshLibrary } from '@/lib/library-store';
import { pausePlaying } from '@/lib/audio-focus';
import { FOUND_TITLE, foundMessage, RestoreCancelled, restoredText, restoreEverything } from '@/lib/backup';
import { showDialog } from '@/components/Dialog';
import { useTheme } from '@/theme/theme';
import { inPieces, readAll, writeAll } from '@/lib/big-files';
import { MeloStore } from '../../modules/melo-store';

// A photo or a backup file opened with Melo Moment from another app (via +native-intent).
// The original is only read, never changed: it's copied into the private cache first.

/** Reads the whole file: content:// through the native module, file:// directly. */
async function readIncoming(uri: string): Promise<Uint8Array> {
  if (uri.startsWith('content://')) {
    if (!MeloStore) throw new Error('Opening files from other apps isn’t supported on this device yet.');
    const size = await MeloStore.size(uri);
    const store = MeloStore;
    return inPieces(size, (at, n) => store.readRange(uri, at, n));
  }
  return readAll(new File(uri));
}

/** Size and a byte range of the incoming file, without reading all of it. */
async function incomingSize(uri: string): Promise<number> {
  if (uri.startsWith('content://')) return MeloStore!.size(uri);
  return new File(uri).size;
}
async function incomingRange(uri: string, offset: number, length: number): Promise<Uint8Array> {
  if (uri.startsWith('content://')) return MeloStore!.readRange(uri, offset, length);
  const h = new File(uri).open();
  try {
    h.offset = offset;
    return h.readBytesSync(length);
  } finally {
    h.close();
  }
}

/** Copies a (possibly large) file into the cache in 4 MB pieces, so it never fills the memory. */
async function copyInPieces(uri: string, to: File): Promise<void> {
  const size = await incomingSize(uri);
  to.create();
  const h = to.open();
  try {
    const PIECE = 4 * 1024 * 1024;
    for (let at = 0; at < size; at += PIECE) h.writeBytesSync(await incomingRange(uri, at, Math.min(PIECE, size - at)));
  } finally {
    h.close();
  }
}

function openedDir(): Directory {
  const d = new Directory(Paths.cache, 'opened');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/** Replaces this screen with `target`, with Home underneath so Back goes somewhere useful. */
function go(target: Parameters<typeof router.push>[0]) {
  if (router.canGoBack()) router.replace(target);
  else {
    router.replace('/');
    router.push(target);
  }
}

export default function Open() {
  const params = useLocalSearchParams<{ uri: string }>();
  // Use the address exactly as Android delivered it. Android grants read access to that exact
  // string; passed through the router it comes back un-escaped (%3D → =) and access is denied.
  const raw = useLinkingURL();
  const uri = raw && /^(content|file):\/\//i.test(raw) ? raw : params.uri;
  const { colors } = useTheme();
  const [error, setError] = useState<string | null>(null);
  // A backup file (.melobackup): asks before restoring, then shows what was added.
  const [backup, setBackup] = useState<{ uri: string; done?: string; busy?: boolean; progress?: string } | null>(null);

  async function restore() {
    if (!backup) return;
    setBackup({ ...backup, busy: true });
    try {
      const r = await restoreEverything(
        backup.uri,
        (progress) => setBackup((b) => (b ? { ...b, progress } : b)),
        (count) =>
          new Promise((resolve) =>
            showDialog(FOUND_TITLE, foundMessage(count), [
              { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Continue', onPress: () => resolve(true) },
            ]),
          ),
      );
      await refreshLibrary();
      setBackup({ uri: backup.uri, done: restoredText(r) });
    } catch (e) {
      if (e instanceof RestoreCancelled) {
        setBackup({ uri: backup.uri }); // back to "Restore this backup?"
        return;
      }
      setBackup(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    // A memory left open underneath goes quiet at once, also when this file has no sound.
    pausePlaying();
    let cancelled = false;
    (async () => {
      if (!IS_SUPPORTED) throw new Error('Opening files works in the Android app.');
      if (!uri) throw new Error('No file was received.');
      if (uri.startsWith('content://') && !MeloStore) throw new Error('Opening files from other apps isn’t supported on this device yet.');
      const head = await incomingRange(uri, 0, 8);
      if (head.length === 8 && bytesEqual(head, BACKUP_MAGIC)) {
        const file = new File(openedDir(), `${Date.now()}.melobackup`);
        await copyInPieces(uri, file);
        if (!cancelled) setBackup({ uri: file.uri });
        return;
      }
      const bytes = await readIncoming(uri);
      if (!isJpeg(bytes)) throw new Error('Melo Moment opens its memories (JPEG photos) and its backup files. This file is neither.');

      const copy = new File(openedDir(), `${Date.now()}.jpg`);
      writeAll(copy, bytes);

      await refreshLibrary();
      const memory = await readMemory({ uri: copy.uri, name: copy.name, folder: '' });
      if (cancelled) return;

      if (!memory) {
        // A plain photo: start a new memory with it.
        go({ pathname: '/create', params: { photo: copy.uri } });
        return;
      }
      if (isStillLocked(memory.id) || (findMemory(memory.id) && !findMemory(memory.id)?.opened)) {
        // Already in the library: open that one. If it's locked, its screen asks to unlock it
        // (shown as a new memory, saving it would put an open copy in the gallery).
        go({ pathname: '/memory/[id]', params: { id: memory.id } });
        return;
      }
      addOpened(memory);
      go({ pathname: '/memory/[id]', params: { id: memory.id } });
    })().catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [uri]);

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      {backup ? (
        <>
          <Text variant="title" style={styles.center}>
            {backup.done ? 'Backup restored' : 'Restore this backup?'}
          </Text>
          <Text muted style={styles.center}>
            {backup.done ??
              (backup.busy
                ? (backup.progress ?? 'Restoring…')
                : 'It adds the memories, locked memories, recordings, favourites, collections and settings from this backup file that aren’t on this phone yet. Nothing on this phone is replaced.')}
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: space.md, gap: space.md }}>
            {backup.done ? (
              <PrimaryButton label="Go to Melo Moment" onPress={() => router.replace('/')} />
            ) : (
              <>
                <PrimaryButton label="Restore" icon="check" busy={backup.busy} onPress={restore} />
                <PrimaryButton label="Cancel" variant="secondary" onPress={() => router.replace('/')} />
              </>
            )}
          </View>
        </>
      ) : error ? (
        <>
          <Text variant="title" style={styles.center}>
            Couldn’t open this file
          </Text>
          <Text muted style={styles.center}>
            {error}
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: space.md }}>
            <PrimaryButton label="Go to Melo Moment" onPress={() => router.replace('/')} />
          </View>
        </>
      ) : (
        <Loading kind="photo" text="Opening…" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  center: { textAlign: 'center' },
});
