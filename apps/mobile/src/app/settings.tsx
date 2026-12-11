import { radius, space } from '@melo/design';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { IconButton, Text } from '@/components/ui';
import { backend } from '@/lib/backend';
import type { Appearance } from '@/lib/settings';
import { useTheme } from '@/theme/theme';

const OPTIONS: { value: Appearance; label: string; detail: string }[] = [
  { value: 'system', label: 'Match system', detail: 'Light or dark, the same as your phone' },
  { value: 'light', label: 'Light', detail: 'Always light' },
  { value: 'dark', label: 'Dark', detail: 'Always dark' },
];

export default function Settings() {
  const { colors, appearance, setAppearance } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">Settings</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: insets.bottom + space.xxl }}>
        <View style={{ gap: space.sm }}>
          <Text variant="label" muted>
            Appearance
          </Text>
          <View
            accessibilityRole="radiogroup"
            style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            {OPTIONS.map((o, i) => {
              const selected = appearance === o.value;
              return (
                <Pressable
                  key={o.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${o.label}. ${o.detail}`}
                  onPress={() => setAppearance(o.value)}
                  style={({ pressed }) => [
                    styles.option,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    { opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="label">{o.label}</Text>
                    <Text variant="caption" muted>
                      {o.detail}
                    </Text>
                  </View>
                  {selected && <Icon name="check" size={22} color={colors.accentText} />}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: space.sm }}>
          <Text variant="label" muted>
            Where your memories are kept
          </Text>
          <Text>{backend.location}</Text>
          <Text muted>
            Each memory is a normal photo with its song saved inside, and each collection is a folder. Your gallery shows
            them as ordinary photos; only Melo Moment plays the song.
          </Text>
          <Text variant="caption" muted>
            Nothing is uploaded. Melo Moment has no account and no cloud.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  group: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60 },
});
