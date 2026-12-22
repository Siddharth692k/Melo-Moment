import { fonts, radius, space, type as typeScale } from '@melo/design';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { Loading } from './Loading';
import { Pressable } from './Pressable';
import { PrimaryButton, Text } from './ui';
import { PlaceError, placeNamesHere, searchPlaces, type PlaceSuggestion } from '@/lib/location';
import { useTheme } from '@/theme/theme';

/** Longest place name. */
const MAX_LENGTH = 80;

/**
 * Where the moment happened: type any place, or let the phone find where you are and pick
 * one of the names it suggests. Only the name is saved.
 */
export function LocationSheet({
  visible,
  initial,
  onClose,
  onSave,
}: {
  visible: boolean;
  initial: string;
  onClose(): void;
  /** "" removes the location. */
  onSave(name: string): void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible && <SheetBody initial={initial} onClose={onClose} onSave={onSave} />}
    </Modal>
  );
}

function SheetBody({ initial, onClose, onSave }: { initial: string; onClose(): void; onSave(name: string): void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(initial);
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  /** Set once you type, so a name filled in for you isn't searched. */
  const [typed, setTyped] = useState(false);
  const [matches, setMatches] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);

  // Places matching what you type, after a short pause.
  useEffect(() => {
    if (!typed) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (name.trim().length < 2) {
        setMatches([]);
        return;
      }
      setSearching(true);
      try {
        const found = await searchPlaces(name, controller.signal);
        if (controller.signal.aborted) return;
        setMatches(found);
        setSearchFailed(false);
      } catch {
        if (!controller.signal.aborted) {
          setMatches([]);
          setSearchFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [name, typed]);

  function choose(label: string) {
    setName(label);
    setTyped(false);
    setMatches([]);
    setSearching(false);
  }

  async function locate() {
    setProblem(null);
    setFinding(true);
    try {
      const names = await placeNamesHere();
      setSuggestions(names);
      choose(names[0]);
    } catch (e) {
      setProblem(e instanceof PlaceError ? e.message : 'Couldn’t find where you are. Try again, or type the place.');
    } finally {
      setFinding(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable feedback={false} style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
        <View style={[styles.handle, { backgroundColor: colors.border }]} />
        <Text variant="title">Location</Text>

        <TextInput
          value={name}
          onChangeText={(t) => {
            setName(t.replace(/\n/g, ' '));
            setTyped(true);
          }}
          placeholder="Type a place, like Baga Beach, Goa"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Place name"
          maxLength={MAX_LENGTH}
          returnKeyType="done"
          onSubmitEditing={() => onSave(name.trim())}
          style={[styles.input, typeScale.body, { color: colors.text, backgroundColor: colors.background, borderColor: colors.border, fontFamily: fonts.regular }]}
        />

        {typed && (matches.length > 0 || searching || searchFailed) && (
          <View style={[styles.matches, { borderColor: colors.border, backgroundColor: colors.background }]}>
            {searching && matches.length === 0 && <Loading row kind="pin" text="Finding places…" style={{ padding: space.md }} />}
            {searchFailed && matches.length === 0 && !searching && (
              <Text variant="caption" muted style={{ padding: space.md }}>
                Couldn’t look up places just now. You can still save what you typed.
              </Text>
            )}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 240 }}>
              {matches.map((m, i) => (
                <Pressable
                  key={m.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.label}${m.detail ? `, ${m.detail}` : ''}`}
                  onPress={() => choose(m.label)}
                  style={({ pressed }) => [
                    styles.match,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    { opacity: pressed ? 0.6 : 1 },
                  ]}
                >
                  <Icon name="pin" size={18} color={colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text variant="label" numberOfLines={1}>
                      {m.label}
                    </Text>
                    {m.detail ? (
                      <Text variant="caption" muted numberOfLines={1}>
                        {m.detail}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: finding, disabled: finding }}
          disabled={finding}
          onPress={() => void locate()}
          style={({ pressed }) => [styles.locate, { borderColor: colors.border, opacity: finding ? 0.6 : pressed ? 0.7 : 1 }]}
        >
          <Icon name="pin" size={20} color={colors.accentText} />
          <Text variant="label" color={colors.accentText}>
            {finding ? 'Finding where you are…' : 'Use my location'}
          </Text>
        </Pressable>

        {problem && (
          <Text variant="caption" color={colors.alert} accessibilityLiveRegion="polite">
            {problem}
          </Text>
        )}

        {suggestions.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.sm }}>
            {suggestions.map((s) => (
              <Pressable
                key={s}
                accessibilityRole="button"
                accessibilityState={{ selected: s === name }}
                onPress={() => choose(s)}
                style={[styles.chip, { backgroundColor: s === name ? colors.primary : colors.background, borderColor: colors.border }]}
              >
                <Text variant="caption" color={s === name ? colors.onPrimary : colors.text}>
                  {s}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <Text variant="caption" muted>
          Only the place name is saved with the memory, never your exact position. Suggestions come from your phone’s place lookup and OpenStreetMap.
        </Text>

        <View style={styles.buttons}>
          {initial ? (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Remove" variant="secondary" onPress={() => onSave('')} />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <PrimaryButton label="Save" icon="check" onPress={() => onSave(name.trim())} disabled={!name.trim() && !initial} />
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0006' },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: space.sm, paddingHorizontal: space.xl, gap: space.md },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: space.sm },
  input: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg, paddingVertical: space.md },
  locate: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, paddingHorizontal: space.lg, minHeight: 52 },
  chip: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  buttons: { flexDirection: 'row', gap: space.md },
  matches: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, overflow: 'hidden' },
  match: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
});
