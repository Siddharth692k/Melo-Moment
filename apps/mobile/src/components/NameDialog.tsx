import { fonts, radius, space, type as typeScale } from '@melo/design';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, StyleSheet, TextInput, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useTheme } from '@/theme/theme';
import { Text } from './ui';

interface Props {
  visible: boolean;
  title: string;
  confirmLabel: string;
  initial?: string;
  placeholder?: string;
  onCancel(): void;
  onConfirm(name: string): void;
}

/** A small dialog asking for a name (new collection, rename collection). Works the same on both platforms. */
export function NameDialog(props: Props) {
  // Remount the inner form each time the dialog opens, so it starts from `initial`.
  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onCancel}>
      {props.visible && <NameForm {...props} />}
    </Modal>
  );
}

function NameForm({ title, confirmLabel, initial = '', placeholder, onCancel, onConfirm }: Props) {
  const { colors } = useTheme();
  const [name, setName] = useState(initial);
  const valid = name.trim().length > 0;
  const submit = () => valid && onConfirm(name.trim());

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
      <Pressable feedback={false} style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cancel" />
      <View style={[styles.card, { backgroundColor: colors.surface }]} accessibilityViewIsModal>
        <Text variant="title">{title}</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          autoFocus
          maxLength={64}
          returnKeyType="done"
          onSubmitEditing={submit}
          accessibilityLabel={title}
          style={[
            styles.input,
            typeScale.body,
            { fontFamily: fonts.regular, color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
          ]}
        />
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={onCancel} style={styles.action} hitSlop={6}>
            <Text variant="label" muted>
              Cancel
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !valid }}
            disabled={!valid}
            onPress={submit}
            style={[styles.action, { opacity: valid ? 1 : 0.4 }]}
            hitSlop={6}
          >
            <Text variant="label" color={colors.accentText}>
              {confirmLabel}
            </Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: space.xl },
  card: { borderRadius: radius.sheet, padding: space.xl, gap: space.lg },
  input: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.xl },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm },
});
