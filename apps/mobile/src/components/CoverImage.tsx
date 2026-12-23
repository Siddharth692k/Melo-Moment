import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { coverSource, type Memory } from '@/lib/library';

/**
 * A memory's cover in a list. The file carries the Melo mark for the gallery, in the last
 * 7.6% of the short side (lib/gallery-mark.ts). Inside the app photos are clean, so that
 * strip is kept just outside the frame.
 */
export function CoverImage({ memory, style, transition }: { memory: Memory; style: StyleProp<ViewStyle>; transition?: number }) {
  return (
    <View style={[style, styles.frame]}>
      <Image
        source={coverSource(memory)}
        style={memory.manifest.cover?.mark ? styles.pastMark : StyleSheet.absoluteFill}
        contentFit="cover"
        transition={transition}
        recyclingKey={memory.id}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  pastMark: { position: 'absolute', left: 0, top: 0, width: '108.5%', height: '108.5%' },
});
