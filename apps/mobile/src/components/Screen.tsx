import { space } from '@melo/design';
import { useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLook } from '@/lib/look';
import { useTheme } from '@/theme/theme';
import { Glass, GlassBackdrop, GlassButton, GlassGroup } from './Glass';
import { IconButton, Text } from './ui';

/**
 * A page with a back button and a title. In the Glass style the page scrolls underneath them:
 * `children` gets the room to leave free at the top (0 in Classic, where the title is above it).
 */
export function Screen({
  title,
  onBack,
  right,
  side = 48,
  children,
}: {
  title: string;
  onBack(): void;
  right?: ReactNode;
  /** Width of both sides, so the title stays centred. */
  side?: number;
  children(top: number): ReactNode;
}) {
  const id = useId();
  const glass = useLook() === 'glass';
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const top = usePageTop();
  const header = glass ? (
    <GlassHeader key="head" glass={id} title={title} onBack={onBack} centred>
      {right}
    </GlassHeader>
  ) : (
    <View key="head" style={[styles.row, { paddingTop: insets.top + space.sm }]}>
      <View style={{ width: side }}>
        <IconButton icon="back" label="Back" onPress={onBack} />
      </View>
      <Text variant="title">{title}</Text>
      {right ?? <View style={{ width: side }} />}
    </View>
  );
  // Kept by its key, so changing the style in Settings doesn't start the page over.
  const body = (
    <GlassBackdrop key="body" name={id} active={glass} style={glass ? StyleSheet.absoluteFill : { flex: 1 }}>
      <View style={{ flex: 1, backgroundColor: colors.background }} collapsable={false}>
        {children(top)}
      </View>
    </GlassBackdrop>
  );
  return <View style={{ flex: 1, backgroundColor: colors.background }}>{glass ? [body, header] : [header, body]}</View>;
}

/** The top of a screen in the Glass style: the page scrolls underneath. */
export function GlassHeader({ glass, title, onBack, centred, children }: { glass: string; title: string; onBack(): void; centred?: boolean; children?: ReactNode }) {
  const { scheme, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const name = (
    <Glass backdrop={glass} kind={scheme} style={styles.title}>
      {/* The first one only gives the glass its width. The one you see has room to spare: at exactly
          its own width some phones shorten it to "…". */}
      <Text variant="label" numberOfLines={1} style={{ opacity: 0 }} accessible={false} importantForAccessibility="no">
        {title}
      </Text>
      <View style={styles.titleText}>
        <Text variant="label" numberOfLines={1} style={{ textAlign: 'center' }}>
          {title}
        </Text>
      </View>
    </Glass>
  );
  return (
    <>
    <TopFade />
    <View pointerEvents="box-none" style={[styles.header, { top: insets.top + space.sm }]}>
      {centred && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingHorizontal: 80 }]}>
          {name}
        </View>
      )}
      <GlassButton glass={glass} kind={scheme} icon="back" label="Back" onPress={onBack} color={colors.text} />
      <View style={{ flex: 1, alignItems: 'flex-start' }} pointerEvents="none">
        {!centred && name}
      </View>
      {children ? (
        <GlassGroup glass={glass} kind={scheme}>
          {children}
        </GlassGroup>
      ) : null}
    </View>
    </>
  );
}

/** The page fades out under the clock, so the two never cross. */
export function TopFade() {
  const { colors } = useTheme();
  const { top } = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: top + space.xl,
        experimental_backgroundImage: `linear-gradient(to bottom, ${colors.background}F2 0%, ${colors.background}E0 55%, ${colors.background}00 100%)`,
      }}
    />
  );
}

/** How far down a page starts so its first row isn't under the GlassHeader. */
export function useGlassHeaderSpace(): number {
  return useSafeAreaInsets().top + space.sm + 48 + space.lg;
}

/** The room `Screen` leaves for its header, for pages that build their list first. */
export function usePageTop(): number {
  const room = useGlassHeaderSpace();
  return useLook() === 'glass' ? room - space.lg : 0;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  header: { position: 'absolute', left: space.md, right: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  titleText: { position: 'absolute', top: 0, bottom: 0, left: space.sm, right: space.sm, justifyContent: 'center' },
  title: { height: 48, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: space.lg },
});
