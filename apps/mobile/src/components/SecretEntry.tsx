import type { LockKind } from '@melo/core';
import { fonts, radius, space, type as typeScale } from '@melo/design';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { PrimaryButton, Text } from './ui';

export type SecretValue = string | number[];

interface Props {
  kind: LockKind;
  onSubmit(value: SecretValue): void;
  /** Shows the entry in the error colour (wrong PIN etc.). */
  error?: boolean;
  disabled?: boolean;
  /** Label for the password / PIN confirm button. */
  submitLabel?: string;
}

/** Pattern grid, PIN pad or password field, depending on the lock's kind. */
export function SecretEntry(props: Props) {
  if (props.kind === 'pattern') return <PatternInput {...props} />;
  if (props.kind === 'pin') return <PinPad {...props} />;
  return <PasswordInput {...props} />;
}

// ---- Pattern ------------------------------------------------------------------

const GRID = 264;
const CELL = GRID / 3;
const HIT = 30;
const centre = (i: number) => ({ x: (i % 3) * CELL + CELL / 2, y: Math.floor(i / 3) * CELL + CELL / 2 });

function PatternInput({ onSubmit, error, disabled }: Props) {
  const { colors } = useTheme();
  const [dots, setDots] = useState<number[]>([]);
  const [finger, setFinger] = useState<{ x: number; y: number } | null>(null);
  // The pattern being drawn; read in gesture callbacks only.
  const seq = useRef<number[]>([]);

  const touch = (x: number, y: number) => {
    setFinger({ x, y });
    for (let i = 0; i < 9; i++) {
      const c = centre(i);
      if ((c.x - x) ** 2 + (c.y - y) ** 2 <= HIT * HIT) {
        if (!seq.current.includes(i)) {
          seq.current = [...seq.current, i];
          setDots(seq.current);
        }
        break;
      }
    }
  };

  const pan = usePanGesture({
    minDistance: 0,
    runOnJS: true,
    enabled: !disabled,
    onBegin: (e) => {
      seq.current = [];
      setDots([]);
      touch(e.x, e.y);
    },
    onUpdate: (e) => touch(e.x, e.y),
    onFinalize: () => {
      setFinger(null);
      if (seq.current.length) onSubmit([...seq.current]);
    },
  });

  const lineColor = error ? colors.alert : colors.accentText;
  const last = dots.length ? centre(dots[dots.length - 1]!) : null;

  return (
    <View style={{ alignItems: 'center', gap: space.md }}>
      <GestureDetector gesture={pan}>
        <View style={{ width: GRID, height: GRID }} accessibilityLabel="Pattern grid. Draw your pattern by joining at least 4 dots.">
          <Svg width={GRID} height={GRID}>
            {dots.length > 1 && <Polyline points={dots.map((i) => `${centre(i).x},${centre(i).y}`).join(' ')} stroke={lineColor} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
            {last && finger && <Line x1={last.x} y1={last.y} x2={finger.x} y2={finger.y} stroke={lineColor} strokeWidth={5} strokeLinecap="round" opacity={0.5} />}
            {Array.from({ length: 9 }, (_, i) => {
              const c = centre(i);
              const on = dots.includes(i);
              return (
                <Circle key={i} cx={c.x} cy={c.y} r={on ? 14 : 8} fill={on ? lineColor : colors.textMuted} opacity={on ? 1 : 0.6} />
              );
            })}
          </Svg>
        </View>
      </GestureDetector>
    </View>
  );
}

// ---- PIN ------------------------------------------------------------------------

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'] as const;

function PinPad({ onSubmit, error, disabled, submitLabel = 'OK' }: Props) {
  const { colors } = useTheme();
  const [pin, setPin] = useState('');
  const press = (k: (typeof KEYS)[number]) => {
    if (disabled) return;
    if (k === 'back') setPin((p) => p.slice(0, -1));
    else if (k === 'ok') {
      if (pin.length >= 4) {
        onSubmit(pin);
        setPin('');
      }
    } else if (pin.length < 8) setPin((p) => p + k);
  };

  return (
    <View style={{ alignItems: 'center', gap: space.xl }}>
      <View style={styles.pinDots} accessibilityLabel={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
          <View
            key={i}
            style={[
              styles.pinDot,
              { borderColor: error ? colors.alert : colors.textMuted },
              i < pin.length && { backgroundColor: error ? colors.alert : colors.text, borderColor: 'transparent' },
            ]}
          />
        ))}
      </View>
      <View style={styles.pad}>
        {KEYS.map((k) => (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityLabel={k === 'back' ? 'Delete' : k === 'ok' ? submitLabel : k}
            disabled={disabled || (k === 'ok' && pin.length < 4)}
            onPress={() => press(k)}
            style={({ pressed }) => [
              styles.key,
              k !== 'back' && k !== 'ok' && { backgroundColor: colors.surface },
              { opacity: pressed ? 0.6 : k === 'ok' && pin.length < 4 ? 0.35 : 1 },
            ]}
          >
            {k === 'back' ? (
              <Icon name="back" size={24} color={colors.text} />
            ) : k === 'ok' ? (
              <Text variant="label" color={colors.accentText}>
                {submitLabel}
              </Text>
            ) : (
              <Text style={{ fontFamily: fonts.medium, fontSize: 26, lineHeight: 32 }}>{k}</Text>
            )}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ---- Password ---------------------------------------------------------------------

function PasswordInput({ onSubmit, error, disabled, submitLabel = 'Continue' }: Props) {
  const { colors } = useTheme();
  const [pw, setPw] = useState('');
  const submit = () => {
    if (!pw) return;
    onSubmit(pw);
    setPw('');
  };
  return (
    <View style={{ alignSelf: 'stretch', gap: space.lg }}>
      <TextInput
        value={pw}
        onChangeText={setPw}
        secureTextEntry
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        editable={!disabled}
        onSubmitEditing={submit}
        returnKeyType="done"
        placeholder="Password"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Password"
        style={[
          styles.password,
          typeScale.bodyLarge,
          { fontFamily: fonts.regular, color: colors.text, backgroundColor: colors.surface, borderColor: error ? colors.alert : colors.border },
        ]}
      />
      <PrimaryButton label={submitLabel} onPress={submit} disabled={disabled || !pw} />
    </View>
  );
}

const styles = StyleSheet.create({
  pinDots: { flexDirection: 'row', gap: space.md, minHeight: 16 },
  pinDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  pad: { width: 264, flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
  key: { width: 80, height: 64, borderRadius: radius.card, alignItems: 'center', justifyContent: 'center' },
  password: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
});
