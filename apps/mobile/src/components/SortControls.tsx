import { radius, space } from '@melo/design';
import { useRef, useState } from 'react';
import { FlatList, Modal, StyleSheet, View, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showDialog, type DialogButton } from './Dialog';
import { Bead, GlassWindow } from './Glass';
import { anchorOf } from './GlassMenu';
import { Icon } from './Icon';
import { memoryTitle } from './MemoryTile';
import { Pressable } from './Pressable';
import { IconButton, PrimaryButton, Text } from './ui';
import type { Memory } from '@/lib/library';
import { CoverImage } from './CoverImage';
import { SORTS, type SortKey } from '@/lib/sorting';
import { useTheme } from '@/theme/theme';

/**
 * "Newest first ⌄": opens the sort choices. With `onArrange` (collections), "Your order"
 * and "Arrange…" are offered too.
 */
export function SortButton({ value, onChange, onArrange }: { value: SortKey; onChange(k: SortKey): void; onArrange?: () => void }) {
  const { colors } = useTheme();
  const current = SORTS.find((s) => s.key === value) ?? SORTS[0];

  const button = useRef<HostInstance>(null);

  function open() {
    const choices = SORTS.filter((s) => s.key !== 'custom' || onArrange);
    const buttons: DialogButton[] = choices.map((s) => ({
      text: `${s.key === value ? '✓ ' : ''}${s.label}`,
      onPress: () => (s.key === 'custom' && onArrange ? onArrange() : onChange(s.key)),
    }));
    if (onArrange) buttons.push({ text: 'Arrange by hand…', onPress: onArrange });
    buttons.push({ text: 'Cancel', style: 'cancel' });
    anchorOf(button.current, (at) => showDialog('Sort memories', undefined, buttons, { at }));
  }

  return (
    <View ref={button} collapsable={false}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Sort: ${current.label}. Tap to change`}
      onPress={open}
      hitSlop={8}
      style={({ pressed }) => [styles.sort, { borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
    >
      <Bead />
      <Text variant="caption" color={colors.text}>
        {current.short}
      </Text>
      <View style={{ transform: [{ rotate: '90deg' }] }}>
        <Icon name="chevron" size={14} color={colors.textMuted} />
      </View>
    </Pressable>
    </View>
  );
}

/** Arrange a collection by hand: move each memory up or down, then Done. */
export function ArrangeSheet({ visible, memories, onCancel, onDone }: { visible: boolean; memories: Memory[]; onCancel(): void; onDone(order: string[]): void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <GlassWindow>
      {visible && <ArrangeBody memories={memories} onCancel={onCancel} onDone={onDone} />}
      </GlassWindow>
    </Modal>
  );
}

function ArrangeBody({ memories, onCancel, onDone }: { memories: Memory[]; onCancel(): void; onDone(order: string[]): void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState(memories);

  function move(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    setList((l) => {
      const next = [...l];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <IconButton bead icon="close" label="Cancel" onPress={onCancel} />
        <Text variant="title">Arrange</Text>
        <View style={{ width: 48 }} />
      </View>
      <Text muted style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
        Move memories up or down. The collection shows them in this order.
      </Text>
      <FlatList
        data={list}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.lg }}
        renderItem={({ item, index }) => (
          <View style={[styles.row, { backgroundColor: colors.surface }]}>
            <CoverImage memory={item} style={styles.thumb} />
            <Text numberOfLines={2} style={{ flex: 1 }}>
              {memoryTitle(item)}
            </Text>
            <MoveButton icon="up" label={`Move ${memoryTitle(item)} up`} disabled={index === 0} onPress={() => move(index, -1)} />
            <MoveButton icon="down" label={`Move ${memoryTitle(item)} down`} disabled={index === list.length - 1} onPress={() => move(index, 1)} />
          </View>
        )}
      />
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}>
        <PrimaryButton label="Done" icon="check" onPress={() => onDone(list.map((m) => m.id))} />
      </View>
    </View>
  );
}

function MoveButton({ icon, label, disabled, onPress }: { icon: 'up' | 'down'; label: string; disabled: boolean; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.move, { borderColor: colors.border, opacity: disabled ? 0.3 : pressed ? 0.6 : 1 }]}
    >
      <Bead />
      <View style={{ transform: [{ rotate: icon === 'up' ? '-90deg' : '90deg' }] }}>
        <Icon name="chevron" size={20} color={colors.text} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.card },
  thumb: { width: 52, height: 52, borderRadius: 10 },
  move: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
});
