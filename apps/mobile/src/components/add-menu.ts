import { MAX_VIDEO_MS } from '@/lib/library';
import { openScreen } from '@/lib/open-screen';
import { MeloStore } from '../../modules/melo-store';
import { showDialog, type DialogButton } from './Dialog';
import type { MenuAnchor } from './GlassMenu';

/**
 * What the + button offers, instead of opening the gallery at once. `at` is the button: in the
 * Glass style the menu grows out of it. On the home screen it also makes a collection and imports.
 */
export function openAddMenu({ at, folder, onNewCollection }: { at?: MenuAnchor; folder?: string; onNewCollection?(): void }): void {
  const create = (pick: 'photos' | 'videos') => () => openScreen({ pathname: '/create', params: folder ? { folder, pick } : { pick } });
  const buttons: DialogButton[] = [{ text: 'Photos', icon: 'photo', detail: 'One or more, from your gallery', onPress: create('photos') }];
  if (MeloStore?.makeClip) buttons.push({ text: 'Short video', icon: 'video', detail: `Up to ${MAX_VIDEO_MS / 1000} seconds`, onPress: create('videos') });
  if (onNewCollection) {
    buttons.push(
      { text: 'New collection', icon: 'folderPlus', detail: 'Keep memories together', onPress: onNewCollection },
      { text: 'Import memories', icon: 'download', detail: 'From a file or a backup', onPress: () => openScreen('/settings/import') },
    );
  }
  showDialog(folder ? `Add to ${folder}` : 'Add', undefined, [...buttons, { text: 'Cancel', style: 'cancel' }], at && { at });
}
