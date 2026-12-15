import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { loadSettings, type FeedbackLevel } from './settings';
import { MeloStore } from '../../modules/melo-store';

/**
 * Touch feedback: a vibration and/or a click on taps, at the levels chosen in
 * Settings > Sound and vibration.
 *
 * The click is the app's own short clap (played natively with SoundPool): it never takes
 * audio focus, so a memory's song keeps playing, and it's silent when the phone is on silent.
 */

let levels: { vibration: FeedbackLevel; click: FeedbackLevel } | null = null;

function current() {
  if (!levels) {
    const s = loadSettings();
    levels = { vibration: s.vibration, click: s.clickSound };
    if (levels.click !== 'off') prepare();
  }
  return levels;
}

/** Called when the settings change, so the next tap uses the new levels. */
export function setFeedbackLevels(vibration: FeedbackLevel, click: FeedbackLevel): void {
  levels = { vibration, click };
  if (click !== 'off') prepare();
}

/** Loads the tap sound (6 KB) so the first click isn't silent; the settings page calls it on open. */
export function prepare() {
  try {
    MeloStore?.prepareClick?.();
  } catch {}
}

const IMPACT: Record<Exclude<FeedbackLevel, 'off'>, Haptics.ImpactFeedbackStyle> = {
  low: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  high: Haptics.ImpactFeedbackStyle.Heavy,
};
const STRONGER: Record<Exclude<FeedbackLevel, 'off'>, Haptics.ImpactFeedbackStyle> = {
  low: Haptics.ImpactFeedbackStyle.Medium,
  medium: Haptics.ImpactFeedbackStyle.Heavy,
  high: Haptics.ImpactFeedbackStyle.Heavy,
};
const CLICK_VOLUME: Record<Exclude<FeedbackLevel, 'off'>, number> = { low: 0.25, medium: 0.55, high: 1 };

const native = Platform.OS === 'android' || Platform.OS === 'ios';

function vibrate(style: Haptics.ImpactFeedbackStyle) {
  if (native) Haptics.impactAsync(style).catch(() => {});
}

function click() {
  const c = current().click;
  if (c !== 'off') {
    try {
      MeloStore?.playClick?.(CLICK_VOLUME[c]);
    } catch {}
  }
}

/** True when the app plays its own click, so the system's touch sound should stay quiet (no double click). */
export function ownClickSounds(): boolean {
  return current().click !== 'off';
}

/** A button, a tab, a row. */
export function tap(): void {
  const v = current().vibration;
  if (v !== 'off') vibrate(IMPACT[v]);
  click();
}

/** A long press that opens a menu: a little firmer than a tap. */
export function longPress(): void {
  const v = current().vibration;
  if (v !== 'off') vibrate(STRONGER[v]);
  click();
}

let lastTick = 0;
/** A slider moving past a step: tiny ticks, at most every 50 ms, and no sound. */
export function tick(): void {
  const v = current().vibration;
  if (v === 'off' || !native) return;
  const now = Date.now();
  if (now - lastTick < 50) return;
  lastTick = now;
  if (v === 'high') vibrate(Haptics.ImpactFeedbackStyle.Light);
  else Haptics.selectionAsync().catch(() => {});
}

/** Something finished well: a memory saved, a backup done. */
export function success(): void {
  if (current().vibration !== 'off' && native) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Something needs attention: a wrong PIN, about to delete. */
export function warning(): void {
  if (current().vibration !== 'off' && native) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}

/** Plays a level once, so the settings page can let you feel and hear it. */
export function sample(kind: 'vibration' | 'click', level: FeedbackLevel): void {
  if (level === 'off') return;
  if (kind === 'vibration') vibrate(IMPACT[level]);
  else {
    prepare();
    try {
      MeloStore?.playClick?.(CLICK_VOLUME[level]);
    } catch {}
  }
}
