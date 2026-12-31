import { radius, space } from '@melo/design';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Slider } from '@/components/Slider';
import { Text } from '@/components/ui';
import { loadSettings, saveSettings, SLIDE_SECONDS } from '@/lib/settings';
import { useTheme } from '@/theme/theme';

/** Settings › Slideshow: how fast a collection with its own song moves on by itself. */
export function SlideshowPage() {
  const { colors } = useTheme();
  const [seconds, setSeconds] = useState(() => loadSettings().slideSeconds);
  /** While dragging: the sentence follows the dot. */
  const [sliding, setSliding] = useState<number | null>(null);
  return (
    <View style={{ gap: space.sm }}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text variant="label">{`Each photo shows for ${sliding ?? seconds} seconds`}</Text>
        <Slider
          value={seconds}
          min={SLIDE_SECONDS.min}
          max={SLIDE_SECONDS.max}
          color={colors.primary}
          label="Seconds per photo"
          format={(v) => `${v} s`}
          onSliding={setSliding}
          onChange={(v) => {
            setSliding(null);
            setSeconds(v);
            saveSettings({ ...loadSettings(), slideSeconds: v });
          }}
        />
        <View style={styles.ends}>
          <Text variant="caption" muted>
            Faster
          </Text>
          <Text variant="caption" muted>
            Slower
          </Text>
        </View>
      </View>
      <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
        For collections with their own song: how long a photo stays before the next one slides in. Short videos play to their end first. You can still swipe any time, or tap to pause.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.xs },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
});
