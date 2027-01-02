import { space } from '@melo/design';
import { useEffect, useRef } from 'react';
import { Modal, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useFullHeight } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { usePanel } from './Glass';
import { Icon, type IconName } from './Icon';
import { Pressable } from './Pressable';
import { Text } from './ui';

export interface MenuItem {
  icon: IconName;
  label: string;
  onPress(): void;
  /** Shown in red, apart from the others. */
  destructive?: boolean;
}

/** Where a button is in the window. */
export interface MenuAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Measures a button, to open a menu from it. */
export function anchorOf(view: HostInstance | null, open: (at: MenuAnchor) => void) {
  view?.measureInWindow((x, y, width, height) => open({ x, y, width, height }));
}

/**
 * The Glass style's menu. It grows out of the button it belongs to (the right end of `at`) and
 * shrinks back into it; what was chosen happens once it's gone. Render it only while it's open.
 */
export function GlassMenu({ at, items, onClose }: { at: MenuAnchor; items: MenuItem[]; onClose(): void }) {
  const { colors, scheme } = useTheme();
  const full = useFullHeight();
  const window = useWindowDimensions();
  const panel = usePanel(colors.surfaceRaised, CORNER);
  const open = useSharedValue(0);
  const chosen = useRef<(() => void) | null>(null);
  const closing = useRef(false);

  useEffect(() => {
    open.set(withSpring(1, { damping: 20, stiffness: 300, mass: 0.9 }));
  }, [open]);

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
      withTiming(0, { duration: 130 }, () => {
        scheduleOnRN(finish);
      }),
    );
  };

  const grow = useAnimatedStyle(() => ({
    opacity: Math.min(1, open.get() * 3),
    transform: [{ scale: 0.2 + open.get() * 0.8 }],
  }));

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close()}>
      <View style={[{ flex: 1 }, full]}>
        <Pressable feedback={false} style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityRole="button" accessibilityLabel="Close menu" />
        <Animated.View
          accessibilityViewIsModal
          accessibilityRole="menu"
          style={[
            styles.menu,
            panel.box,
            {
              top: at.y,
              right: Math.max(space.sm, window.width - at.x - at.width),
              maxWidth: window.width - 2 * space.lg,
              // The middle of the round button at the right end.
              transformOrigin: ['90%', at.height / 2, 0],
            },
            grow,
          ]}
        >
          {panel.back}
          {items.map((item) => {
            // Light glass over a dark photo turns a little grey: the stronger red still reads on it.
            const color = item.destructive ? (scheme === 'dark' ? colors.alert : '#B91C22') : colors.text;
            return (
              <View key={item.label}>
                {item.destructive && <View style={[styles.line, { backgroundColor: colors.border }]} />}
                <Pressable
                  accessibilityRole="menuitem"
                  onPress={() => close(item.onPress)}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.text + '1F' }]}
                >
                  <Icon name={item.icon} size={22} color={color} />
                  <Text color={color} style={{ flexShrink: 1 }}>
                    {item.label}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </Animated.View>
      </View>
    </Modal>
  );
}

const CORNER = 30;

const styles = StyleSheet.create({
  menu: { position: 'absolute', minWidth: 250, borderRadius: CORNER, padding: 9 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 48, paddingHorizontal: 13, paddingVertical: 6, borderRadius: 21 },
  line: { height: StyleSheet.hairlineWidth, marginVertical: 6, marginHorizontal: 13 },
});
