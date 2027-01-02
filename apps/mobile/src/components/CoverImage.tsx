import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { noteShape } from '@/lib/photo-shape';
import { coverNeedsCopy, coverSource, extractCover, versionOf, type Memory } from '@/lib/library';

/**
 * A memory's cover in a list. The file carries the Melo mark for the gallery, in the last
 * 7.6% of the short side (lib/gallery-mark.ts). Inside the app photos are clean, so that
 * strip is kept just outside the frame.
 */
export function CoverImage({ memory, style, transition, whole }: { memory: Memory; style: StyleProp<ViewStyle>; transition?: number; /** All of it, with the strip. */ whole?: boolean }) {
  const version = versionOf(memory);
  // The copy made for this version of a memory with videos (see coverNeedsCopy).
  const [made, setMade] = useState<{ version: string; uri: string } | null>(null);
  useEffect(() => {
    if (!coverNeedsCopy(memory)) return;
    let live = true;
    extractCover(memory).then(
      (uri) => live && setMade({ version, uri }),
      (e) => {
        console.warn('Could not copy a cover', e);
        if (live) setMade({ version, uri: memory.uri });
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  const source = made?.version === version ? { uri: made.uri } : coverSource(memory);
  return (
    <View style={[style, styles.frame]}>
      <Image
        source={source}
        style={memory.manifest.cover?.mark && !whole ? styles.pastMark : StyleSheet.absoluteFill}
        contentFit="cover"
        transition={transition}
        recyclingKey={memory.id}
        onLoad={noteShape(memory.id)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  pastMark: { position: 'absolute', left: 0, top: 0, width: '108.5%', height: '108.5%' },
});
