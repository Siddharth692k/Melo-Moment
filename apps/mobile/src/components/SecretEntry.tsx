import type { LockKind } from '@melo/core';
import { fonts, radius, space, type as typeScale } from '@melo/design';
import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useTheme } from '@/theme/theme';
import { Bead } from './Glass';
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

const ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['back', '0', 'ok'],
] as const;
type PinKey = (typeof ROWS)[number][number];
const KEY = 76;

function PinPad({ onSubmit, error, disabled, submitLabel = 'OK' }: Props) {
  const { colors } = useTheme();
  const [pin, setPin] = useState('');
  const ready = pin.length >= 4;
  const press = (k: PinKey) => {
    if (disabled) return;
    if (k === 'back') setPin((p) => p.slice(0, -1));
    else if (k === 'ok') {
      if (ready) {
        onSubmit(pin);
        setPin('');
      }
    } else if (pin.length < 8) setPin((p) => p + k);
  };

  const dotColor = error ? colors.alert : colors.text;
  return (
    <View style={styles.pinWrap}>
      {/* Always 4 slots, growing up to 8 as digits are added. */}
      <View style={styles.pinDots} accessibilityLabel={`${pin.length} digits entered`} accessibilityLiveRegion="polite">
        {Array.from({ length: Math.min(8, Math.max(4, pin.length)) }, (_, i) => (
          <View
            key={i}
            style={[styles.pinDot, { borderColor: error ? colors.alert : colors.textMuted }, i < pin.length && { backgroundColor: dotColor, borderColor: dotColor }]}
          />
        ))}
      </View>
      <View style={styles.pad}>
        {ROWS.map((row, r) => (
          <View key={r} style={styles.padRow}>
            {row.map((k) => {
              const isOk = k === 'ok';
              const isBack = k === 'back';
              const off = disabled || (isOk && !ready) || (isBack && pin.length === 0);
              return (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  accessibilityLabel={isBack ? 'Delete' : isOk ? submitLabel : k}
                  accessibilityState={{ disabled: off }}
                  disabled={off}
                  onPress={() => press(k)}
                  style={({ pressed }) => [
                    styles.key,
                    !isBack && !isOk && { backgroundColor: colors.surface },
                    isOk && { backgroundColor: ready ? colors.primary : colors.surface },
                    { opacity: off && !isBack ? 0.4 : pressed ? 0.6 : 1 },
                  ]}
                >
                  {!isBack && <Bead color={isOk && ready ? colors.primary : colors.surface} />}
                  {isBack ? (
                    <Icon name="back" size={26} color={pin.length ? colors.text : colors.textMuted} />
                  ) : isOk ? (
                    <Icon name="check" size={28} color={ready ? colors.onPrimary : colors.textMuted} />
                  ) : (
                    <Text style={{ fontFamily: fonts.medium, fontSize: 28, lineHeight: 34 }}>{k}</Text>
                  )}
                </Pressable>
              );
            })}
          </View>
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
  pinWrap: { alignItems: 'center', gap: space.xxl },
  pinDots: { flexDirection: 'row', gap: space.lg, height: 16, alignItems: 'center' },
  pinDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  pad: { gap: space.lg },
  padRow: { flexDirection: 'row', gap: space.xl, justifyContent: 'center' },
  key: { width: KEY, height: KEY, borderRadius: KEY / 2, alignItems: 'center', justifyContent: 'center' },
  password: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
});
