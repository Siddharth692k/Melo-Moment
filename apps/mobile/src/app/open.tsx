import { BACKUP_MAGIC, bytesEqual, isJpeg } from '@melo/core';
import { space } from '@melo/design';
import { Directory, File, Paths } from 'expo-file-system';
import { useLinkingURL } from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { PrimaryButton, Text } from '@/components/ui';
import { IS_SUPPORTED, readMemory } from '@/lib/library';
import { addOpened, findMemory, refreshLibrary } from '@/lib/library-store';
import { restoreBackup } from '@/lib/backup';
import { useTheme } from '@/theme/theme';
import { MeloStore } from '../../modules/melo-store';

// A photo or a backup file opened with Melo Moment from another app (via +native-intent).
// The original is only read, never changed: it's copied into the private cache first.

/** Reads the whole file: content:// through the native module, file:// directly. */
async function readIncoming(uri: string): Promise<Uint8Array> {
  if (uri.startsWith('content://')) {
    if (!MeloStore) throw new Error('Opening files from other apps isn’t supported on this device yet.');
    const size = await MeloStore.size(uri);
    return MeloStore.readRange(uri, 0, size);
  }
  return new File(uri).bytes();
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
  const [backup, setBackup] = useState<{ uri: string; done?: string; busy?: boolean } | null>(null);

  async function restore() {
    if (!backup) return;
    setBackup({ ...backup, busy: true });
    try {
      const r = restoreBackup(backup.uri);
      await refreshLibrary();
      setBackup({
        uri: backup.uri,
        done:
          r.locks + r.recordings === 0
            ? 'Everything in this backup is already on this phone.'
            : `Added ${r.locks} ${r.locks === 1 ? 'lock' : 'locks'} and ${r.recordings} ${r.recordings === 1 ? 'recording' : 'recordings'}. ` +
              'Locked memories from another phone open with their recovery code.',
      });
    } catch (e) {
      setBackup(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!IS_SUPPORTED) throw new Error('Opening files works in the Android app.');
      if (!uri) throw new Error('No file was received.');
      const bytes = await readIncoming(uri);
      if (bytes.length >= 8 && bytesEqual(bytes.subarray(0, 8), BACKUP_MAGIC)) {
        const file = new File(openedDir(), `${Date.now()}.melobackup`);
        file.create();
        file.writeSync(bytes);
        if (!cancelled) setBackup({ uri: file.uri });
        return;
      }
      if (!isJpeg(bytes)) throw new Error('Melo Moment opens its memories (JPEG photos) and its backup files. This file is neither.');

      const copy = new File(openedDir(), `${Date.now()}.jpg`);
      copy.create();
      copy.writeSync(bytes);

      await refreshLibrary();
      const memory = await readMemory({ uri: copy.uri, name: copy.name, folder: '' });
      if (cancelled) return;

      if (!memory) {
        // A plain photo: start a new memory with it.
        go({ pathname: '/create', params: { photo: copy.uri } });
        return;
      }
      if (findMemory(memory.id) && !findMemory(memory.id)?.opened) {
        // Already in the library (or unlocked): open that one.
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
              'It adds the locked memories, recordings, favourites and collections from this backup file. Nothing on this phone is replaced.'}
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
        <>
          <ActivityIndicator color={colors.accentText} accessibilityLabel="Opening" />
          <Text muted>Opening…</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  center: { textAlign: 'center' },
});
