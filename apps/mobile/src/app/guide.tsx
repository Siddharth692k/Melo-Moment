import { radius, space } from '@melo/design';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { SunMark } from '@/components/SunMark';
import { IconButton, PrimaryButton, Text } from '@/components/ui';
import { GUIDE } from '@/lib/guide';
import { openScreen } from '@/lib/open-screen';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

/** Settings › How to use: every guide step with its numbered how-to, and a way to replay the tour. */
export default function Guide() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">How to use</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={[readable, { padding: space.lg, gap: space.lg, paddingBottom: insets.bottom + space.xxl }]}>
        {GUIDE.map((step) => (
          <View key={step.title} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.titleRow}>
              {step.icon ? <Icon name={step.icon} size={24} color={colors.accentText} /> : <SunMark size={24} tight />}
              <Text variant="title" style={{ flex: 1 }}>
                {step.title}
              </Text>
            </View>
            {step.how.map((line, i) => (
              <View key={line} style={styles.line}>
                <Text variant="label" color={colors.accentText} style={styles.num}>
                  {i + 1}.
                </Text>
                <Text style={{ flex: 1 }}>{line}</Text>
              </View>
            ))}
          </View>
        ))}
        <PrimaryButton label="Watch the tour again" icon="play" variant="secondary" onPress={() => openScreen('/tour')} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
  line: { flexDirection: 'row', gap: space.sm },
  num: { minWidth: 20 },
});
