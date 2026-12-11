import { space } from '@melo/design';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from './ui';
import { ZoomableImage } from './ZoomableImage';

/** Full-screen photo on black. Pinch or double-tap to zoom; tap to show or hide the close button. */
export function PhotoViewer({ uri, visible, onClose }: { uri: string; visible: boolean; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const [chrome, setChrome] = useState(true);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* Modals render outside the app's root view, so they need their own gesture root. */}
      <GestureHandlerRootView style={styles.fill}>
        <StatusBar style="light" hidden={!chrome} />
        <ZoomableImage uri={uri} accessibilityLabel="Photo, full screen" onTap={() => setChrome((v) => !v)} />
        {chrome && (
          <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
            <IconButton icon="close" label="Close full screen" onPress={onClose} color="#fff" background="#0006" />
          </View>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: space.md },
});
