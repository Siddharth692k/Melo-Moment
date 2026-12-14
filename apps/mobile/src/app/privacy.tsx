import { radius, space } from '@melo/design';
import { router } from 'expo-router';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, Text } from '@/components/ui';
import { PRIVACY, PRIVACY_UPDATED, PRIVACY_URL } from '@/lib/privacy';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

/** Settings › Privacy policy: the same text as the website, readable offline. */
export default function Privacy() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">Privacy policy</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={[readable, { padding: space.lg, gap: space.lg, paddingBottom: insets.bottom + space.xxl }]}>
        <Text variant="caption" muted>
          Last updated {PRIVACY_UPDATED}
        </Text>
        {PRIVACY.map((section) => (
          <View key={section.title} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text variant="title" accessibilityRole="header">
              {section.title}
            </Text>
            {section.paragraphs.map((p) => (
              <Text key={p} style={{ lineHeight: 22 }}>
                {p}
              </Text>
            ))}
          </View>
        ))}
        <Text
          variant="label"
          color={colors.accentText}
          accessibilityRole="link"
          onPress={() => Linking.openURL(PRIVACY_URL)}
          style={{ paddingVertical: space.sm }}
        >
          Read it on the web
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
});
