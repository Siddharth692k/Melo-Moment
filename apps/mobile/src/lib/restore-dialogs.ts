import { showDialog } from '@/components/Dialog';
import { FOUND_TITLE, foundMessage, RestoreCancelled, restoredText, restoreEverything } from './backup';
import { refreshLibrary } from './library-store';

/** Restores a backup file, with the questions and the outcome in pop-ups. */
export async function restoreWithDialogs(uri: string, onProgress?: (text: string) => void): Promise<void> {
  try {
    const r = await restoreEverything(uri, onProgress, (count) =>
      new Promise((resolve) =>
        showDialog(FOUND_TITLE, foundMessage(count), [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Continue', onPress: () => resolve(true) },
        ]),
      ),
    );
    await refreshLibrary();
    showDialog('Backup restored', restoredText(r));
  } catch (e) {
    if (!(e instanceof RestoreCancelled)) showDialog('Couldn’t restore the backup', e instanceof Error ? e.message : String(e));
  }
}

/** Asks first; `before` is anything to say about other files. True when the user said Restore. */
export function askRestore(before = ''): Promise<boolean> {
  return new Promise((resolve) =>
    showDialog('Restore this backup?', [before, 'It adds what isn’t on this phone yet. Nothing on this phone is replaced.'].filter(Boolean).join('\n\n'), [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Restore', onPress: () => resolve(true) },
    ]),
  );
}
