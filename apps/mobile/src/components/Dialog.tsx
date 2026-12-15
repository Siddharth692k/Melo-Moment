import { radius, space } from '@melo/design';
import { useSyncExternalStore } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useTheme } from '@/theme/theme';
import { Text } from './ui';

// The app's own popup, in the app's colours and type, replacing the system Alert.
// Same arguments as Alert.alert, so call sites read the same:
//   showDialog('Delete this memory?', 'This can’t be undone.', [{ text: 'Cancel', style: 'cancel' }, …])

export interface DialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
}

interface DialogRequest {
  title: string;
  message?: string;
  buttons: DialogButton[];
}

let current: DialogRequest | null = null;
const queue: DialogRequest[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showDialog(title: string, message?: string, buttons?: DialogButton[]): void {
  const req = { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] };
  if (current) queue.push(req);
  else current = req;
  emit();
}

function close() {
  current = queue.shift() ?? null;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => current;

/** Render once, near the root of the app. */
export function DialogHost() {
  const req = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { colors } = useTheme();
  if (!req) return null;

  const cancel = req.buttons.find((b) => b.style === 'cancel');
  const press = (b: DialogButton) => {
    close();
    b.onPress?.();
  };
  // Cancel goes last in a stack, first in a row (left of the main action).
  const stacked = req.buttons.length > 2;
  const ordered = stacked
    ? [...req.buttons.filter((b) => b !== cancel), ...(cancel ? [cancel] : [])]
    : [...(cancel ? [cancel] : []), ...req.buttons.filter((b) => b !== cancel)];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => (cancel ? press(cancel) : undefined)}>
      <View style={styles.backdrop}>
        <Pressable
          feedback={false}
          style={StyleSheet.absoluteFill}
          onPress={() => cancel && press(cancel)}
          accessibilityLabel={cancel ? cancel.text : undefined}
          accessible={!!cancel}
        />
        <View
          style={[styles.card, { backgroundColor: colors.surfaceRaised }]}
          accessibilityViewIsModal
          accessibilityRole="alert"
        >
          <Text variant="title">{req.title}</Text>
          {req.message ? <Text muted>{req.message}</Text> : null}
          <View style={stacked ? styles.stack : styles.row}>
            {ordered.map((b) => {
              const color =
                b.style === 'destructive' ? colors.alert : b.style === 'cancel' ? colors.textMuted : colors.accentText;
              return (
                <Pressable
                  key={b.text}
                  accessibilityRole="button"
                  onPress={() => press(b)}
                  style={({ pressed }) => [stacked ? styles.stackButton : styles.rowButton, { opacity: pressed ? 0.6 : 1 }]}
                  hitSlop={4}
                >
                  <Text variant="label" color={color}>
                    {b.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0009', justifyContent: 'center', padding: space.xl },
  card: { borderRadius: radius.sheet, padding: space.xl, gap: space.md },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.lg, marginTop: space.sm },
  rowButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm },
  stack: { marginTop: space.sm },
  stackButton: { minHeight: 48, justifyContent: 'center' },
});
