import { radius, space } from '@melo/design';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createCollection } from '@/lib/collections';
import { refreshLibrary, useLibrary } from '@/lib/library-store';
import { useFullHeight } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { NameDialog } from './NameDialog';
import { toastFailed } from './Toast';
import { Text } from './ui';

interface Props {
  visible: boolean;
  title: string;
  /** The current choice ("" = Unsorted). */
  selected: string;
  onClose(): void;
  onPick(folder: string): void;
}

/** Bottom sheet listing Unsorted, every collection, and "New collection". */
export function CollectionPicker({ visible, title, selected, onClose, onPick }: Props) {
  const { colors } = useTheme();
  const full = useFullHeight();
  const insets = useSafeAreaInsets();
  const library = useLibrary();
  const [naming, setNaming] = useState(false);
  const collections = library?.collections ?? [];

  async function create(name: string) {
    setNaming(false);
    try {
      const folder = await createCollection(name, collections.map((c) => c.folder));
      await refreshLibrary();
      onPick(folder);
    } catch (e) {
      toastFailed('Couldn’t create the collection', e);
    }
  }

  const row = (folder: string, label: string, detail: string, icon: 'folder' | 'photo' | 'lock') => {
    const isSelected = folder === selected;
    return (
      <Pressable
        key={folder || '(unsorted)'}
        accessibilityRole="radio"
        accessibilityState={{ checked: isSelected }}
        accessibilityLabel={`${label}, ${detail}`}
        onPress={() => onPick(folder)}
        style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name={icon} size={22} color={colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Text variant="label">{label}</Text>
          <Text variant="caption" muted>
            {detail}
          </Text>
        </View>
        {isSelected && <Icon name="check" size={22} color={colors.accentText} />}
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.window, full]}>
        <Pressable feedback={false} style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <Text variant="title" style={{ paddingHorizontal: space.xl }}>
            {title}
          </Text>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ paddingHorizontal: space.md }}>
            {row('', 'Unsorted', 'Not in a collection', 'photo')}
            {collections.map((c) =>
              row(
                c.folder,
                c.name,
                c.lockId
                  ? library?.openLocks.includes(c.lockId)
                    ? 'Locked · unlocked for now'
                    : 'Locked · unlock it first'
                  : `${c.count} ${c.count === 1 ? 'memory' : 'memories'}`,
                c.lockId ? 'lock' : 'folder',
              ),
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => setNaming(true)}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Icon name="folderPlus" size={22} color={colors.accentText} />
              <Text variant="label" color={colors.accentText}>
                New collection
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
      <NameDialog
        visible={naming}
        title="New collection"
        confirmLabel="Create"
        placeholder="Goa 2024, Amma’s birthday…"
        onCancel={() => setNaming(false)}
        onConfirm={create}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  window: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: '#0006' },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: space.sm, gap: space.md },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.md },
});
