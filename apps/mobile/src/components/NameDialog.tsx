import { fonts, radius, space, type as typeScale } from '@melo/design';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, StyleSheet, TextInput, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useTheme } from '@/theme/theme';
import { Bead, usePanel } from './Glass';
import { PopCard, PopDim, PopUp } from './PopUp';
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
    <PopUp open={props.visible} onRequestClose={props.onCancel}>
      {props.visible && <NameForm {...props} />}
    </PopUp>
  );
}

function NameForm({ title, confirmLabel, initial = '', placeholder, onCancel, onConfirm }: Props) {
  const { colors } = useTheme();
  const panel = usePanel(colors.surfaceRaised, 32);
  const [name, setName] = useState(initial);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Focused while its window is still opening, Android shows no keyboard.
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 280);
    return () => clearTimeout(timer);
  }, []);
  const valid = name.trim().length > 0;
  const submit = () => valid && onConfirm(name.trim());

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.backdrop, panel.glass && { backgroundColor: 'transparent' }]}>
      <PopDim />
      <Pressable feedback={false} style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cancel" />
      <PopCard style={[styles.card, panel.box]} accessibilityViewIsModal>
        {panel.back}
        <Text variant="title">{title}</Text>
        <TextInput
          ref={input}
          value={name}
          onChangeText={setName}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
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
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !valid }}
            disabled={!valid}
            onPress={submit}
            style={({ pressed }) => [styles.pill, { backgroundColor: colors.primary, opacity: !valid ? 0.4 : pressed ? 0.8 : 1 }]}
          >
            <Bead color={colors.primary} />
            <Text variant="label" color={colors.onPrimary}>
              {confirmLabel}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel} hitSlop={6}>
            <Text muted>Cancel</Text>
          </Pressable>
        </View>
      </PopCard>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0000008C', justifyContent: 'center', padding: space.xl },
  card: { borderRadius: radius.sheet - 6, paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.md, gap: space.lg, elevation: 12 },
  input: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
  actions: { gap: space.xs },
  pill: { minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
