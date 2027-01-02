import { space } from '@melo/design';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useFullHeight } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { GlassVeil, usePanel } from './Glass';
import { Icon, type IconName } from './Icon';
import { Pressable } from './Pressable';
import { Text } from './ui';

export interface MenuItem {
  icon?: IconName;
  label: string;
  /** A smaller line under it. */
  detail?: string;
  onPress(): void;
  /** Shown in red, apart from the others. */
  destructive?: boolean;
  /** The current choice, in a menu where one is always chosen. */
  selected?: boolean;
}

/** Where a button or picture is in the window. */
export interface MenuAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a menu grows out of: a button, or a picture that lifts off the page. */
export interface MenuFrom {
  at: MenuAnchor;
  lift?: {
    /** See useLifted. */
    id: string;
    /** The picture, filling a square of this size. */
    picture(size: number): ReactNode;
    corner: number;
  };
}

/** Measures a button, to open a menu from it. */
export function anchorOf(view: HostInstance | null, open: (at: MenuAnchor) => void) {
  view?.measureInWindow((x, y, width, height) => open({ x, y, width, height }));
}

// ---- The picture that's lifted: its own place on the page stays empty meanwhile ----

let lifted: string | null = null;
const listeners = new Set<() => void>();
const setLifted = (id: string | null) => {
  lifted = id;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Whether the picture with this id is lifted off the page just now, so it's hidden there. */
export function useLifted(id: string): boolean {
  const is = () => lifted === id;
  return useSyncExternalStore(subscribe, is, is);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The Glass style's menu. It grows out of what it belongs to and shrinks back into it; what was
 * chosen happens once it's gone. With `lift` the picture comes forward too, and the page behind
 * it blurs. Render it only while it's open.
 */
export function GlassMenu({ from, label, note, items, onClose }: { from: MenuFrom; /** For screen readers. */ label?: string; /** A line above the choices. */ note?: string; items: MenuItem[]; onClose(): void }) {
  const { colors, scheme } = useTheme();
  const full = useFullHeight();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useSafeAreaFrame();
  const fontScale = clamp(useWindowDimensions().fontScale, 1, 1.6);
  const panel = usePanel(colors.surfaceRaised, CORNER);
  const open = useSharedValue(0);
  const chosen = useRef<(() => void) | null>(null);
  const closing = useRef(false);
  const { at, lift } = from;
  const liftId = lift?.id;

  useEffect(() => {
    open.set(withSpring(1, liftId ? { damping: 22, stiffness: 240, mass: 0.9 } : { damping: 20, stiffness: 300, mass: 0.9 }));
  }, [open, liftId]);
  useEffect(() => {
    if (!liftId) return;
    setLifted(liftId);
    return () => setLifted(null);
  }, [liftId]);

  const finish = () => {
    onClose();
    chosen.current?.();
  };
  const close = (then?: () => void) => {
    // A second tap while it shrinks doesn't count.
    if (closing.current) return;
    closing.current = true;
    chosen.current = then ?? null;
    open.set(
      withTiming(0, { duration: liftId ? 190 : 130 }, () => {
        scheduleOnRN(finish);
      }),
    );
  };

  // ---- Where everything goes ----
  const width = Math.min(W - 2 * space.lg, WIDTH * fontScale);
  const rows = items.reduce((sum, i) => sum + Math.max(48, (i.detail ? 46 : 24) * fontScale + 12) + (i.destructive ? 13 : 0), 0);
  // Close enough: only used to keep the menu on the screen.
  const tall = rows + 18 + (note ? Math.ceil((note.length * 7.4 * fontScale) / (width - 44)) * 18 * fontScale + 16 : 0);
  const top = insets.top + space.sm;
  const bottom = H - insets.bottom - space.sm;
  const size = lift ? clamp(bottom - top - space.md - tall, 96, Math.min(W * 0.62, 300)) : 0;
  const block = Math.min(bottom - top, (lift ? size + space.md : 0) + tall);
  // A picture keeps to its own side of the screen; a button's menu ends where the button ends.
  const leftSide = lift ? at.x + at.width / 2 < W / 2 : at.x + at.width - width < space.sm;
  const wide = Math.max(width, size);
  const edge = leftSide ? clamp(at.x, space.sm, W - wide - space.sm) : clamp(W - at.x - at.width, space.sm, W - wide - space.sm);
  const side = leftSide ? { left: edge } : { right: edge };
  const upward = !lift && at.y + block > bottom;
  const y = lift ? clamp(at.y, top, bottom - block) : at.y;
  const place = upward ? { bottom: H - at.y - at.height } : { top: lift ? y + size + space.md : y };
  const room = upward ? at.y + at.height - top : bottom - (lift ? y + size + space.md : y);

  const grow = useAnimatedStyle(() => ({
    opacity: Math.min(1, open.get() * 3),
    transform: [{ scale: 0.2 + open.get() * 0.8 }],
  }));
  const fade = useAnimatedStyle(() => ({ opacity: Math.min(1, open.get()) }));

  // The picture is laid out at its final size and starts shrunk onto its place on the page.
  const px = leftSide ? edge : W - edge - size;
  const small = lift ? at.width / size : 1;
  const dx = at.x + at.width / 2 - (px + size / 2);
  const dy = at.y + at.height / 2 - (y + size / 2);
  const corner = lift?.corner ?? 0;
  const fly = useAnimatedStyle(() => {
    const p = open.get();
    const back = 1 - p;
    return {
      borderRadius: Math.max(0, (corner / small) * back + 26 * p),
      transform: [{ translateX: dx * back }, { translateY: dy * back }, { scale: small * back + p }],
    };
  });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close()}>
      <View style={[{ flex: 1 }, full]}>
        {lift && (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, fade]}>
            <GlassVeil />
          </Animated.View>
        )}
        <Pressable feedback={false} style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityRole="button" accessibilityLabel="Close menu" />
        {lift && (
          <Animated.View pointerEvents="none" style={[styles.picture, { left: px, top: y, width: size, height: size }, fly]}>
            {lift.picture(size)}
          </Animated.View>
        )}
        <Animated.View
          accessibilityViewIsModal
          accessibilityRole="menu"
          accessibilityLabel={label}
          style={[
            styles.menu,
            panel.box,
            side,
            place,
            // Out of the middle of the round button, or from under the picture.
            { width, maxHeight: room, transformOrigin: [leftSide ? '10%' : '90%', lift ? 0 : upward ? '100%' : Math.min(24, at.height / 2), 0] },
            grow,
          ]}
        >
          {panel.back}
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 9 }} alwaysBounceVertical={false} overScrollMode="never" showsVerticalScrollIndicator={false}>
            {note ? (
              <Text variant="caption" muted style={styles.note}>
                {note}
              </Text>
            ) : null}
            {items.map((item) => {
              // Light glass over a dark photo turns a little grey: the stronger red still reads on it.
              const color = item.destructive ? (scheme === 'dark' ? colors.alert : '#B91C22') : item.selected ? colors.accentText : colors.text;
              return (
                <View key={item.label}>
                  {item.destructive && <View style={[styles.line, { backgroundColor: colors.border }]} />}
                  <Pressable
                    accessibilityRole="menuitem"
                    accessibilityState={item.selected === undefined ? undefined : { selected: item.selected }}
                    onPress={() => close(item.onPress)}
                    style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.text + '1F' }]}
                  >
                    {item.icon ? <Icon name={item.icon} size={22} color={color} /> : <View style={{ width: 22 }} />}
                    <View style={{ flex: 1 }}>
                      <Text color={color}>{item.label}</Text>
                      {item.detail ? (
                        <Text variant="caption" muted>
                          {item.detail}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const CORNER = 30;
const WIDTH = 292;

const styles = StyleSheet.create({
  picture: { position: 'absolute', overflow: 'hidden' },
  menu: { position: 'absolute', borderRadius: CORNER },
  note: { paddingHorizontal: 13, paddingTop: 7, paddingBottom: 9 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 48, paddingHorizontal: 13, paddingVertical: 6, borderRadius: 21 },
  line: { height: StyleSheet.hairlineWidth, marginVertical: 6, marginHorizontal: 13 },
});
