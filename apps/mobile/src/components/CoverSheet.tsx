import { radius, space } from '@melo/design';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onePicker } from '@/lib/one-picker';
import { useTheme } from '@/theme/theme';
import { Pressable } from './Pressable';
import { ChoiceRow, Text } from './ui';

export type CoverPick = { type: 'first' } | { type: 'photo'; index: number } | { type: 'picture'; uri: string };

/** Opens the gallery for one picture to use only as the cover; null when nothing was chosen. */
export async function pickCoverPicture(): Promise<string | null> {
  const r = await onePicker(() =>
    ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
      exif: false,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    }),
  );
  return r && !r.canceled ? (r.assets[0]?.uri ?? null) : null;
}

/** Chooses a memory's cover: one of its photos, or a picture that is only the cover. */
export function CoverSheet({
  visible,
  photos,
  selected,
  picture,
  onPick,
  onOther,
  onClose,
}: {
  visible: boolean;
  /** The memory's photos in slide order. */
  photos: string[];
  /** Which photo is the cover now; -1 when it is a picture of its own. */
  selected: number;
  /** The picture of its own in use now, if any. */
  picture: string | null;
  onPick(pick: CoverPick): void;
  /** "Choose another picture" (the sheet should close first, then open the gallery). */
  onOther(): void;
  onClose(): void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tile = (uri: string, label: string, on: boolean, onPress: () => void, key: string) => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.item, { opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={[styles.frame, { borderColor: on ? colors.primary : 'transparent' }]}>
        <Image source={{ uri }} style={[styles.image, { backgroundColor: colors.border }]} contentFit="cover" />
      </View>
      <Text variant="caption" muted={!on} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: '#0006' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
        <View style={{ paddingHorizontal: space.xl, gap: space.xs }}>
          <Text variant="title">Cover</Text>
          <Text variant="caption" muted>
            Shown on your home screen and in your gallery. Your photos and their order don’t change.
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingHorizontal: space.xl }}>
          {picture ? tile(picture, 'Only the cover', true, onClose, 'own') : null}
          {photos.map((uri, i) =>
            tile(uri, i === 0 ? 'First photo' : `Photo ${i + 1}`, i === selected, () => onPick(i === 0 ? { type: 'first' } : { type: 'photo', index: i }), `${uri}-${i}`),
          )}
        </ScrollView>
        <View style={{ paddingHorizontal: space.xl }}>
          <ChoiceRow icon="photo" title="Choose another picture" detail="Used only as the cover" accent={colors.accentText} onPress={onOther} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: space.xl, gap: space.lg },
  item: { width: 92, gap: space.xs, alignItems: 'center' },
  frame: { width: 92, height: 92, borderRadius: 16, borderWidth: 3, padding: 2 },
  image: { width: '100%', height: '100%', borderRadius: 11 },
});
