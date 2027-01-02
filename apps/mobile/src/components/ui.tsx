import { radius, space, type, fonts } from '@melo/design';
import type { ReactNode } from 'react';
import { StyleSheet, Text as RNText, View, type GestureResponderEvent, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { tap } from '@/lib/feedback';
import { useLook } from '@/lib/look';
import { useTheme, type Palette } from '@/theme/theme';
import { Bead } from './Glass';
import { Icon, type IconName } from './Icon';
import { Loader, type LoaderKind } from './Loader';

type Variant = keyof typeof type;

/** Text in the brand type scale, coloured by the theme. With onPress it's a link, and taps feel and sound like a button's. */
export function Text({
  variant = 'body',
  muted,
  color,
  style,
  onPress,
  ...rest
}: TextProps & { variant?: Variant; muted?: boolean; color?: string }) {
  const { colors } = useTheme();
  return (
    <RNText
      {...rest}
      onPress={
        onPress
          ? (e: GestureResponderEvent) => {
              tap();
              onPress(e);
            }
          : undefined
      }
      style={[type[variant], { color: color ?? (muted ? colors.textMuted : colors.text) }, style]}
      maxFontSizeMultiplier={rest.maxFontSizeMultiplier ?? 1.6}
    />
  );
}

/** The main action: solid brand orange, ink label. */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  busy,
  loader = 'sound',
  icon,
  variant = 'primary',
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  busy?: boolean;
  /** The moving icon shown while busy. */
  loader?: LoaderKind;
  icon?: IconName;
  /** secondary: the quieter choice next to a primary button (outlined, no fill colour). */
  variant?: 'primary' | 'secondary';
}) {
  const { colors } = useTheme();
  const glass = useLook() === 'glass';
  const inactive = disabled || busy;
  const fill = variant === 'primary' ? colors.primary : colors.surface;
  const ink = variant === 'primary' ? colors.onPrimary : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [styles.primaryWrap, glass && { overflow: 'visible' }, { opacity: busy ? 0.8 : disabled ? 0.45 : pressed ? 0.85 : 1 }]}
    >
      <View
        style={[
          styles.primary,
          !glass && { backgroundColor: fill },
          !glass && variant === 'secondary' && { borderWidth: 1, borderColor: colors.border },
        ]}
      >
        <Bead color={fill} />
        {busy ? (
          <Loader kind={loader} color={ink} />
        ) : (
          <>
            {icon && <Icon name={icon} size={20} color={ink} />}
            <RNText style={[type.label, { fontFamily: fonts.semiBold, color: ink }]}>{label}</RNText>
          </>
        )}
      </View>
    </Pressable>
  );
}

/** Round icon-only button with a 48pt touch target. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
  background,
  bead,
  size = 48,
}: {
  icon: IconName;
  label: string;
  onPress(): void;
  color?: string;
  background?: string;
  /** A header button: a round piece of glass in the Glass style. */
  bead?: boolean;
  size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' },
        { backgroundColor: background ?? 'transparent', opacity: pressed ? 0.6 : 1 },
      ]}
    >
      {bead && <Bead />}
      <Icon name={icon} size={Math.round(size * 0.5)} color={color ?? colors.text} />
    </Pressable>
  );
}

/** A tappable row that shows what was chosen (photo, song…) or invites choosing one. */
export function ChoiceRow({
  icon,
  title,
  detail,
  onPress,
  accent,
  children,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  onPress(): void;
  accent: string;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}: ${detail}` : title}
      onPress={onPress}
      style={({ pressed }) => [card(colors), { opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={[styles.choiceIcon, { backgroundColor: accent + '22' }]}>
        <Icon name={icon} size={22} color={accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="label">{title}</Text>
        {detail ? (
          <Text variant="caption" muted numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {children}
    </Pressable>
  );
}

export function card(colors: Palette): StyleProp<ViewStyle> {
  return {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  };
}

const styles = StyleSheet.create({
  primaryWrap: { borderRadius: radius.pill, overflow: 'hidden', alignSelf: 'stretch' },
  primary: {
    minHeight: 54,
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
