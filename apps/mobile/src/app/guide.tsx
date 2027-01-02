import { space } from '@melo/design';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { SunMark } from '@/components/SunMark';
import { PrimaryButton, Text } from '@/components/ui';
import { Card } from '@/components/Card';
import { Screen, ScreenScroll } from '@/components/Screen';
import { GUIDE, linesFor } from '@/lib/guide';
import { useLook } from '@/lib/look';
import { openScreen } from '@/lib/open-screen';
import { useTheme } from '@/theme/theme';

/** Settings › How to use: every guide step with its numbered how-to, and a way to replay the tour. */
export default function Guide() {
  const look = useLook();
  const { colors } = useTheme();

  return (
    <Screen title="How to use" large onBack={() => router.back()}>
      {(top) => (
      <ScreenScroll title="How to use" top={top} gap={space.lg}>
        {GUIDE.map((step) => (
          <Card key={step.title} style={styles.card}>
            <View style={styles.titleRow}>
              {step.icon ? <Icon name={step.icon} size={24} color={colors.accentText} /> : <SunMark size={24} tight />}
              <Text variant="title" style={{ flex: 1 }}>
                {step.title}
              </Text>
            </View>
            {linesFor(step, look).map((line, i) => (
              <View key={line} style={styles.line}>
                <Text variant="label" color={colors.accentText} style={styles.num}>
                  {i + 1}.
                </Text>
                <Text style={{ flex: 1 }}>{line}</Text>
              </View>
            ))}
          </Card>
        ))}
        <PrimaryButton label="Watch the tour again" icon="play" variant="secondary" onPress={() => openScreen('/tour')} />
      </ScreenScroll>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
  line: { flexDirection: 'row', gap: space.sm },
  num: { minWidth: 20 },
});
