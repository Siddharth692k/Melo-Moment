import type { LockKind } from '@melo/core';
import { space } from '@melo/design';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassWindow } from './Glass';
import { AppLockPrompt } from './LockSheets';
import { appLockStatus, unlockApp, useAppLocked } from '@/lib/app-lock';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

/** Covers the whole app while the app lock is closed (on start and after coming back). */
export function AppLockGate() {
  const locked = useAppLocked();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<LockKind | null>(null);

  useEffect(() => {
    if (!locked) return;
    let cancelled = false;
    appLockStatus().then((s) => {
      if (cancelled) return;
      if (s.set) setKind(s.kind);
      else unlockApp(); // removed meanwhile
    });
    return () => {
      cancelled = true;
    };
  }, [locked]);

  if (!locked) return null;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <GlassWindow>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }]}>
          <View style={[styles.fill, readable, { paddingHorizontal: space.xl }]}>
            {kind && <AppLockPrompt key={String(locked)} kind={kind} onPassed={unlockApp} />}
          </View>
        </View>
      </GestureHandlerRootView>
      </GlassWindow>
    </Modal>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
