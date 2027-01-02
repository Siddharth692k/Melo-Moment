import { space } from '@melo/design';
import { router } from 'expo-router';
import { Linking, StyleSheet } from 'react-native';
import { Text } from '@/components/ui';
import { Card } from '@/components/Card';
import { Screen, ScreenScroll } from '@/components/Screen';
import { CONTACT_EMAIL, PRIVACY, PRIVACY_UPDATED, PRIVACY_URL } from '@/lib/privacy';
import { useTheme } from '@/theme/theme';

/** Settings › Privacy policy: the same text as the website, readable offline. */
export default function Privacy() {
  const { colors } = useTheme();

  return (
    <Screen title="Privacy policy" large onBack={() => router.back()}>
      {(top) => (
      <ScreenScroll title="Privacy policy" top={top} gap={space.lg}>
        <Text variant="caption" muted>
          Last updated {PRIVACY_UPDATED}
        </Text>
        {PRIVACY.map((section) => (
          <Card key={section.title} style={styles.card}>
            <Text variant="title" accessibilityRole="header">
              {section.title}
            </Text>
            {section.paragraphs.map((p) => (
              <Text key={p} style={{ lineHeight: 22 }}>
                {p}
              </Text>
            ))}
          </Card>
        ))}
        <Text
          variant="label"
          color={colors.accentText}
          accessibilityRole="link"
          onPress={() => Linking.openURL(`mailto:${CONTACT_EMAIL}`).catch(() => {})}
          style={{ paddingVertical: space.sm }}
        >
          Email us
        </Text>
        <Text
          variant="label"
          color={colors.accentText}
          accessibilityRole="link"
          onPress={() => Linking.openURL(PRIVACY_URL)}
          style={{ paddingVertical: space.sm }}
        >
          Read it on the web
        </Text>
      </ScreenScroll>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, gap: space.sm },
});
