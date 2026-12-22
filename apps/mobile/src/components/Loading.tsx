import { space } from '@melo/design';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Loader, type LoaderKind } from './Loader';
import { Text } from './ui';

/** A moving icon with a few words about what's happening. `row` is the small one, for a line inside a page. */
export function Loading({ kind, text, row, color, style }: { kind: LoaderKind; text: string; row?: boolean; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: row ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: row ? space.sm : space.md }, style]}>
      <Loader kind={kind} size={row ? 18 : 40} color={color} />
      <Text variant={row ? 'caption' : 'body'} muted color={color} accessibilityLiveRegion="polite" style={{ textAlign: 'center', flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );
}
