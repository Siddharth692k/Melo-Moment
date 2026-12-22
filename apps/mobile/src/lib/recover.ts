// "Find memories from before reinstalling" (Android).
//
// Android lets an app see the photos it created without photo permission. Uninstalling the
// app erases that ownership, so after a reinstall the memories are still in
// Pictures › Melo Moment but the new install can't see or change them. This finds them
// (with photo permission) and makes the app their owner again: each file is copied (same
// bytes), the old copies are removed after Android's own confirmation, and the copies get
// the original names back. Nothing is lost if the user says no: the copies are removed.

import { PermissionsAndroid, Platform } from 'react-native';
import { folderFromRelativePath, MEDIA_ROOT, mediaStore } from './backend';
import { IS_SUPPORTED } from './library';
import type { MediaStoreEntry } from '../../modules/melo-store';

/** Asks for permission to see photos. Partial access ("selected photos") counts too. */
export async function askPhotoAccess(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (mediaStore().hasAllFilesAccess?.()) return true; // allowed for Import memories; covers photos
  const api = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version);
  if (api >= 33) {
    const r = await PermissionsAndroid.requestMultiple([
      'android.permission.READ_MEDIA_IMAGES' as never,
      ...(api >= 34 ? ['android.permission.READ_MEDIA_VISUAL_USER_SELECTED' as never] : []),
    ]);
    return Object.values(r).some((v) => v === PermissionsAndroid.RESULTS.GRANTED);
  }
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

/** Memories in the Melo Moment folder that this install doesn't own (needs photo permission). */
export async function findOrphans(): Promise<MediaStoreEntry[]> {
  if (!IS_SUPPORTED || Platform.OS !== 'android') return [];
  const entries = await mediaStore().list(MEDIA_ROOT);
  return entries.filter(
    (e) => e.owned === false && /\.jpe?g$/i.test(e.name) && folderFromRelativePath(e.relativePath) !== null,
  );
}

export type RecoverResult = { found: number; recovered: number; declined: boolean };

/** Finds and takes back the memories from an earlier install (or only those with the given addresses). */
export async function recoverOrphans(onProgress?: (text: string) => void, only?: ReadonlySet<string>): Promise<RecoverResult> {
  if (!(await askPhotoAccess())) throw new Error('Melo Moment needs to see your photos to find them. You can allow it in Android Settings › Apps › Melo Moment › Permissions.');
  const orphans = (await findOrphans()).filter((o) => !only || only.has(o.uri));
  if (orphans.length === 0) return { found: 0, recovered: 0, declined: false };
  const store = mediaStore();
  if (!store.deleteWithConsent || !store.rename) throw new Error('This build can’t recover memories yet. Update the app.');

  // 1. Copy each one (same bytes) under a temporary name in the same folder.
  const copies: { copy: string; old: string; name: string }[] = [];
  try {
    let n = 0;
    for (const o of orphans) {
      n++;
      onProgress?.(`Copying ${n} of ${orphans.length}…`);
      const size = await store.size(o.uri);
      const bytes = await store.readRange(o.uri, 0, size);
      const made = await store.create(o.relativePath, `restoring-${Date.now()}-${o.name}`, bytes);
      if ((await store.size(made.uri)) !== size) throw new Error(`Couldn’t copy ${o.name}.`);
      copies.push({ copy: made.uri, old: o.uri, name: o.name });
    }
  } catch (e) {
    for (const c of copies) await store.remove(c.copy).catch(() => false);
    throw e;
  }

  // 2. Android asks the user to allow removing the old copies.
  onProgress?.('Waiting for your OK…');
  const allowed = await store.deleteWithConsent(copies.map((c) => c.old));
  if (!allowed) {
    for (const c of copies) await store.remove(c.copy).catch(() => false);
    return { found: orphans.length, recovered: 0, declined: true };
  }

  // 3. The copies take the original names back.
  for (const c of copies) await store.rename(c.copy, c.name).catch((e) => console.warn('Rename failed', e));
  return { found: orphans.length, recovered: copies.length, declined: false };
}

/** Runs the recovery with Melo Moment's own dialogs for the outcome. */
export async function recoverWithDialogs(show: (title: string, message?: string) => void, refresh: () => Promise<void>): Promise<void> {
  try {
    const r = await recoverOrphans();
    await refresh();
    if (r.found === 0) show('Nothing to bring back', 'Every memory in Pictures › Melo Moment is already in the app.');
    else if (r.declined) show('Nothing changed', 'Your memories are still in Pictures › Melo Moment. Try again and tap Allow to bring them back into the app.');
    else show('Memories are back', `${r.recovered} ${r.recovered === 1 ? 'memory is' : 'memories are'} back in Melo Moment.`);
  } catch (e) {
    show('Couldn’t bring them back', e instanceof Error ? e.message : String(e));
  }
}
