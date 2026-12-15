import { radius, space } from '@melo/design';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { SunMark } from '@/components/SunMark';
import { PrimaryButton, Text } from '@/components/ui';
import { GUIDE } from '@/lib/guide';
import { loadSettings, saveSettings } from '@/lib/settings';
import { useTheme } from '@/theme/theme';

/**
 * The first-launch tour: one page per guide step, swipe or tap Next. Shown once (finishing
 * or skipping marks it seen); Settings › How to use can replay it.
 */
export default function Tour() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [page, setPage] = useState(0);
  const last = page === GUIDE.length - 1;

  // Turning a tablet changes the page width: stay on the same page.
  useEffect(() => {
    scroller.current?.scrollTo({ x: page * width, animated: false });
    // Only when the width changes, not on every page turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  function finish() {
    saveSettings({ ...loadSettings(), tourSeen: true });
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function next() {
    if (last) return finish();
    scroller.current?.scrollTo({ x: (page + 1) * width, animated: true });
    setPage(page + 1);
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }]}>
      <View style={styles.top}>
        {!last && (
          <Text variant="label" color={colors.accentText} onPress={finish} accessibilityRole="button" style={styles.skip}>
            Skip
          </Text>
        )}
      </View>

      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        style={styles.fill}
      >
        {GUIDE.map((step, i) => (
          <View key={step.title} style={[styles.page, { width }]} accessibilityLabel={`Step ${i + 1} of ${GUIDE.length}`}>
            <View style={[styles.badge, step.icon ? { backgroundColor: colors.surface, borderColor: colors.border } : { borderWidth: 0 }]}>
              {step.icon ? <Icon name={step.icon} size={56} color={colors.accentText} /> : <SunMark size={132} tight />}
            </View>
            <Text variant="display" style={styles.center}>
              {step.title}
            </Text>
            <Text muted style={[styles.center, { maxWidth: 340 }]}>
              {step.summary}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {GUIDE.map((s, i) => (
          <View key={s.title} style={[styles.dot, { backgroundColor: i === page ? colors.primary : colors.border, width: i === page ? 20 : 8 }]} />
        ))}
      </View>
      <View style={{ paddingHorizontal: space.xl }}>
        <PrimaryButton label={last ? 'Get started' : 'Next'} icon={last ? 'check' : 'chevron'} onPress={next} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { height: 52, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: space.lg },
  skip: { padding: space.sm },
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, paddingHorizontal: space.xl },
  badge: { width: 132, height: 132, borderRadius: radius.photo * 2, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  center: { textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: space.lg },
  dot: { height: 8, borderRadius: 4 },
});
