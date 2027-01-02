import { useRef } from 'react';
import { View, type HostInstance } from 'react-native';
import { openAddMenu } from './add-menu';
import { anchorOf } from './GlassMenu';
import { PrimaryButton } from './ui';

/** "Add a memory", on a page that has none yet. */
export function AddButton({ folder }: { folder?: string }) {
  const box = useRef<HostInstance>(null);
  return (
    <View ref={box} collapsable={false}>
      <PrimaryButton label="Add a memory" icon="plus" onPress={() => anchorOf(box.current, (at) => openAddMenu({ at, folder }))} />
    </View>
  );
}
