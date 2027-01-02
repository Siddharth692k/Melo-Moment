import { radius, space } from '@melo/design';
import { StyleSheet, View } from 'react-native';
import { useFullHeight } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { usePanel } from './Glass';
import { PopCard, PopDim, PopUp } from './PopUp';
import { Pressable } from './Pressable';
import { Text } from './ui';

/** A window for something that takes a moment and can be cancelled: a video, an update. */
export function ProgressWindow({ title, percent, waiting, onCancel }: { title: string; /** null: closed. */ percent: number | null; /** Shown until there's a percentage. */ waiting: string; onCancel(): void }) {
  return (
    <PopUp open={percent !== null} onRequestClose={onCancel}>
      {percent !== null && <Progress title={title} percent={percent} waiting={waiting} onCancel={onCancel} />}
    </PopUp>
  );
}

function Progress({ title, percent, waiting, onCancel }: { title: string; percent: number; waiting: string; onCancel(): void }) {
  const { colors } = useTheme();
  const full = useFullHeight();
  const panel = usePanel(colors.surfaceRaised, 32);
  return (
    <View style={[styles.backdrop, full, panel.glass && { backgroundColor: 'transparent' }]}>
      <PopDim />
      <PopCard style={[styles.card, panel.box]} accessibilityViewIsModal>
        {panel.back}
        <Text variant="title">{title}</Text>
        <Text muted>{percent > 0 ? `${percent}%` : waiting}</Text>
        <View
          style={[styles.track, { backgroundColor: colors.border }]}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
        >
          <View style={[styles.fill, { width: `${Math.max(2, percent)}%`, backgroundColor: colors.primary }]} />
        </View>
        <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={6} style={styles.cancel}>
          <Text muted>Cancel</Text>
        </Pressable>
      </PopCard>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0000008C', justifyContent: 'center', padding: space.xl },
  card: { borderRadius: radius.sheet - 6, paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.md, gap: space.md, elevation: 12 },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
});
