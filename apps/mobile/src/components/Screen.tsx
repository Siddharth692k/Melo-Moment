import { space } from '@melo/design';
import { createContext, useContext, useId, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View, type FlatListProps, type RefreshControlProps } from 'react-native';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLook } from '@/lib/look';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { Glass, GlassBackdrop, GlassButton, GlassGroup } from './Glass';
import { IconButton, Text } from './ui';

/**
 * A page with a back button and a title. In the Glass style the page scrolls underneath them:
 * `children` gets the room to leave free at the top (0 in Classic, where the title is above it).
 *
 * `large` (Glass only): the title stands large at the top of the page itself, and moves up between
 * the buttons once it's scrolled away. The page is a <ScreenScroll>, or a
 * <ScreenList> with a <BigTitle> at its top.
 */
export function Screen({
  title,
  onBack,
  right,
  side = 48,
  large = false,
  children,
}: {
  title: string;
  onBack(): void;
  right?: ReactNode;
  /** Width of both sides, so the title stays centred. */
  side?: number;
  large?: boolean;
  children(top: number): ReactNode;
}) {
  const id = useId();
  const glass = useLook() === 'glass';
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const top = usePageTop();
  const passed = useSharedValue(0);
  const header = glass ? (
    <GlassHeader key="head" glass={id} title={title} onBack={onBack} centred passed={large ? passed : undefined}>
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
  return (
    <Title value={passed}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>{glass ? [body, header] : [header, body]}</View>
    </Title>
  );
}

/** 0 while a page's large title is in view, 1 once it has scrolled away. */
const TitleContext = createContext<SharedValue<number> | null>(null);
const Title = TitleContext.Provider;

/** The scroll handler of a page with a large title. */
function useTitleScroll() {
  const shown = useContext(TitleContext);
  const passed = useSharedValue(false);
  return useAnimatedScrollHandler({
    onScroll: (e) => {
      const now = e.contentOffset.y > 42;
      if (now === passed.get()) return;
      passed.set(now);
      shown?.set(withTiming(now ? 1 : 0, { duration: 200 }));
    },
  });
}

/** The large title at the top of a page, in the Glass style. */
export function BigTitle({ children }: { children: string }) {
  const glass = useLook() === 'glass';
  if (!glass) return null;
  return (
    <Text variant="display" accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.big}>
      {children}
    </Text>
  );
}

/** A list that fills a `large` Screen. */
export function ScreenList<T>(props: FlatListProps<T>) {
  const onScroll = useTitleScroll();
  return <Animated.FlatList {...(props as object as FlatListProps<T> & { CellRendererComponent?: never })} onScroll={onScroll} scrollEventThrottle={16} />;
}

/** The scrolling page inside a `large` Screen. */
export function ScreenScroll({ title, top, gap = space.xl, refreshControl, children }: { title: string; top: number; gap?: number; refreshControl?: ReactElement<RefreshControlProps>; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const onScroll = useTitleScroll();
  return (
    <Animated.ScrollView
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={refreshControl}
      contentContainerStyle={[readable, { padding: space.lg, paddingTop: top + space.lg, gap, paddingBottom: insets.bottom + space.xxl }]}
    >
      <BigTitle>{title}</BigTitle>
      {children}
    </Animated.ScrollView>
  );
}

/** The top of a screen in the Glass style: the page scrolls underneath. */
export function GlassHeader({ glass, title, onBack, centred, passed, children }: { glass: string; title: string; onBack(): void; centred?: boolean; passed?: SharedValue<number>; children?: ReactNode }) {
  const { scheme, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const fade = useAnimatedStyle(() => {
    const v = passed ? passed.get() : 1;
    return { opacity: v, transform: [{ translateY: (1 - v) * 8 }] };
  });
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
        // With a large title on the page, this one only repeats it.
        <Animated.View
          pointerEvents="none"
          importantForAccessibility={passed ? 'no-hide-descendants' : 'auto'}
          style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingHorizontal: 80 }, fade]}
        >
          {name}
        </Animated.View>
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
  big: { paddingHorizontal: space.xs, marginBottom: -space.xs },
  title: { height: 48, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: space.lg },
});
