import { space } from '@melo/design';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClipView } from './ClipView';
import { BehindGlass, GlassButton, useGlass } from './Glass';
import { IconButton } from './ui';
import { ZoomableImage } from './ZoomableImage';

interface Props {
  uris: string[];
  /** Each photo's short video, if it has one. */
  videos?: (string | undefined)[];
  index: number;
  onIndex(i: number): void;
  visible: boolean;
  onClose(): void;
}

/**
 * The chosen photos full screen on black. Swipe sideways for the others, pinch or double-tap
 * to zoom; tap to show or hide the close button.
 */
export function PhotoViewer(props: Props) {
  return (
    <Modal visible={props.visible} animationType="fade" onRequestClose={props.onClose} statusBarTranslucent navigationBarTranslucent>
      {/* Modals render outside the app's root view, so they need their own gesture root. */}
      <GestureHandlerRootView style={styles.fill}>{props.visible && <ViewerBody {...props} />}</GestureHandlerRootView>
    </Modal>
  );
}

function ViewerBody({ uris, videos, index, onIndex, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const glass = useGlass();
  const width = useWindowDimensions().width;
  const [chrome, setChrome] = useState(true);
  // The same strip as a memory's photos in the player: photo k sits at k widths.
  const base = useSharedValue(-index * width);
  const drag = useSharedValue(0);
  useEffect(() => {
    base.set(-index * width);
  }, [index, width, base]);
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: base.get() + drag.get() }] }));

  return (
    <>
      <StatusBar style="light" hidden={!chrome} />
      <BehindGlass glass={glass} color="#000">
      <Animated.View style={[StyleSheet.absoluteFill, strip]}>
        {uris.map((uri, k) => {
          if (Math.abs(k - index) > 1) return null;
          const live = k === index;
          return (
            <View key={`${uri}-${k}`} style={[StyleSheet.absoluteFill, { transform: [{ translateX: k * width }] }]} pointerEvents={live ? 'auto' : 'none'}>
              <ZoomableImage
                uri={uri}
                accessibilityLabel={live ? `Photo ${k + 1} of ${uris.length}, full screen` : ''}
                {...(live
                  ? {
                      dragX: drag,
                      baseX: base,
                      hasPrevPhoto: index > 0,
                      hasNextPhoto: index < uris.length - 1,
                      onTap: () => setChrome((v) => !v),
                      onSwipe: uris.length > 1 ? (d: 1 | -1) => onIndex(Math.min(uris.length - 1, Math.max(0, index + d))) : undefined,
                    }
                  : {})}
              >
                {live && videos?.[k] ? <ClipView key={videos[k]} uri={videos[k]} with="alone" /> : null}
              </ZoomableImage>
            </View>
          );
        })}
      </Animated.View>
      </BehindGlass>
      {chrome && (
        <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
          {glass ? (
            <GlassButton glass={glass} kind="media" icon="close" label="Close full screen" onPress={onClose} color="#fff" />
          ) : (
            <IconButton icon="close" label="Close full screen" onPress={onClose} color="#fff" background="#0006" />
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: space.md },
});
