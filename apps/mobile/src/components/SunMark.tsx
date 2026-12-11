import { MARK_GRID, MARK_HOLE_R, MARK_STRIPES, MARK_SUN, sunsetGradient } from '@melo/design';
import { useId } from 'react';
import { decorative } from './decorative';
import Svg, { Circle, Defs, LinearGradient, Mask, Rect, Stop } from 'react-native-svg';

interface Props {
  size: number;
  /** A solid colour, or omit for the Sunset gradient. */
  color?: string;
  /** Crop to the sun itself (no empty margin around it). */
  tight?: boolean;
}

/** The "Sunset record" mark: a setting sun that is also a record. */
export function SunMark({ size, color, tight = false }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { cx, cy, r } = MARK_SUN;
  const viewBox = tight ? `${cx - r} ${cy - r} ${r * 2} ${r * 2}` : `0 0 ${MARK_GRID} ${MARK_GRID}`;
  const fill = color ?? `url(#g${id})`;
  return (
    <Svg width={size} height={size} viewBox={viewBox} {...decorative}>
      <Defs>
        <LinearGradient id={`g${id}`} x1={cx - r} y1={cy - r} x2={cx + r} y2={cy + r} gradientUnits="userSpaceOnUse">
          {sunsetGradient.map((c, i) => (
            <Stop key={c} offset={i / (sunsetGradient.length - 1)} stopColor={c} />
          ))}
        </LinearGradient>
        <Mask id={`m${id}`} x={0} y={0} width={MARK_GRID} height={MARK_GRID} maskUnits="userSpaceOnUse">
          <Rect width={MARK_GRID} height={MARK_GRID} fill="#000" />
          <Circle cx={cx} cy={cy} r={r} fill="#fff" />
          <Circle cx={cx} cy={cy} r={MARK_HOLE_R} fill="#000" />
          {MARK_STRIPES.map((s) => (
            <Rect key={s.y} x={cx - r - 10} y={s.y} width={r * 2 + 20} height={s.h} fill="#000" />
          ))}
        </Mask>
      </Defs>
      <Rect width={MARK_GRID} height={MARK_GRID} fill={fill} mask={`url(#m${id})`} />
    </Svg>
  );
}
