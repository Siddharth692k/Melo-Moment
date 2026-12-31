import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAppLocked } from '@/lib/app-lock';
import { cancelUpdate, offerUpdate, useUpdateProgress } from '@/lib/updates';
import { ProgressWindow } from './ProgressWindow';

/**
 * Render once, near the root of the app: offers a new version, only while the home screen is in
 * front (`ready`: the opening animation is over), and shows the download.
 */
export function UpdateHost({ ready }: { ready: boolean }) {
  const path = usePathname();
  const locked = useAppLocked();
  const percent = useUpdateProgress();
  const free = ready && !locked && path === '/';

  useEffect(() => {
    if (!free) return;
    let here = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A moment after arriving, so it never lands under a finger, and the app lock closes first.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void offerUpdate(() => here && AppState.currentState === 'active'), 2000);
    };
    soon();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') soon();
      else clearTimeout(timer);
    });
    return () => {
      here = false;
      clearTimeout(timer);
      sub.remove();
    };
  }, [free]);

  if (percent === null) return null;
  return <ProgressWindow title="Downloading Melo Moment" percent={percent} waiting="Starting…" onCancel={cancelUpdate} />;
}
