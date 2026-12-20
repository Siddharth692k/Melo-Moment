import { space, type as typeScale } from '@melo/design';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Pressable } from '@/components/Pressable';

const COLLAPSED_LINES = 2;

/**
 * A caption that shows two lines ending in "…" with a "more" link when it's longer.
 * Tap to expand (a very long caption scrolls inside, so the photo stays visible) and
 * "less" to collapse again.
 */
export function Caption({ text, color, linkColor, small = false }: { text: string; color: string; linkColor: string; /** Body size, under the memory's name. */ small?: boolean }) {
  const { height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  // Measured from an invisible copy laid out without a line limit.
  const [lines, setLines] = useState(0);
  const long = lines > COLLAPSED_LINES;
  const toggle = () => long && setExpanded((v) => !v);
  const style = [small ? typeScale.body : typeScale.title, { color }];

  return (
    <View>
      <Text style={[style, styles.measure]} onTextLayout={(e) => setLines(e.nativeEvent.lines.length)} aria-hidden>
        {text}
      </Text>
      {expanded ? (
        <ScrollView style={{ maxHeight: height * 0.3 }} nestedScrollEnabled>
          <Pressable onPress={toggle} accessibilityRole="button" accessibilityHint="Collapses the caption">
            <Text style={style}>{text}</Text>
          </Pressable>
        </ScrollView>
      ) : (
        <Pressable
          onPress={toggle}
          disabled={!long}
          accessibilityRole={long ? 'button' : 'text'}
          accessibilityHint={long ? 'Shows the whole caption' : undefined}
        >
          <Text style={style} numberOfLines={COLLAPSED_LINES} ellipsizeMode="tail">
            {text}
          </Text>
        </Pressable>
      )}
      {long && (
        <Pressable onPress={toggle} hitSlop={8} accessibilityRole="button" style={styles.link}>
          <Text style={[typeScale.label, { color: linkColor }]}>{expanded ? 'less' : 'more'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Same width as the visible caption, but takes no space and can't be seen.
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  link: { alignSelf: 'flex-start', paddingTop: space.xs, minHeight: 28, justifyContent: 'center' },
});
