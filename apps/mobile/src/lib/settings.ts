import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { privateDir } from './storage-paths';

export type Appearance = 'system' | 'light' | 'dark';

export interface Settings {
  appearance: Appearance;
  /** Classic, or see-through glass for the floating buttons and controls. */
  look: Look;
  /** The "how to keep the song when sharing" tip has been shown. */
  shareTipSeen: boolean;
  /** Open locked memories lock again after this many idle minutes (0 = only when leaving the app). */
  autoLockMinutes: AutoLockMinutes;
  /** The first-launch tour was shown (finished or skipped). */
  tourSeen: boolean;
  /** Google Drive: back up by itself once a day. */
  driveAuto: boolean;
  /** Google Drive: automatic backups only on Wi-Fi. */
  driveWifiOnly: boolean;
  /** Open locks and the app lock with the phone's fingerprint (or face) as well. */
  biometricUnlock: boolean;
  /** Screen rotation: phones upright and tablets free ('device'), always free, or always upright. */
  rotation: Rotation;
  /** How strongly taps vibrate. */
  vibration: FeedbackLevel;
  /** How loud the tap sound is (the app's own short clap, on the system volume). */
  clickSound: FeedbackLevel;
  /** Which hand the main buttons are placed for. */
  hand: Hand;
  /** Put the Melo mark on the picture the gallery shows. */
  galleryMark: boolean;
  /** The home screen's offer to mark older memories was answered. */
  markOfferSeen: boolean;
  /** Look for a new version every few hours and offer it on the home screen. */
  updateCheck: boolean;
  /** Playing a collection with its song: how long each photo shows before the next. */
  slideSeconds: number;
}

export const SLIDE_SECONDS = { min: 2, max: 15 };

export type Look = 'classic' | 'glass';

export type Hand = 'both' | 'right' | 'left';

export type FeedbackLevel = 'off' | 'low' | 'medium' | 'high';
export const FEEDBACK_LEVELS: FeedbackLevel[] = ['off', 'low', 'medium', 'high'];
const isLevel = (v: unknown): v is FeedbackLevel => FEEDBACK_LEVELS.includes(v as FeedbackLevel);

export type Rotation = 'device' | 'auto' | 'portrait';

export type AutoLockMinutes = 0 | 1 | 5 | 15;
export const AUTO_LOCK_CHOICES: AutoLockMinutes[] = [1, 5, 15, 0];

const DEFAULTS: Settings = { appearance: 'system', look: 'classic', shareTipSeen: false, autoLockMinutes: 5, tourSeen: false, driveAuto: true, driveWifiOnly: true, biometricUnlock: false, rotation: 'device', vibration: 'low', clickSound: 'off', hand: 'both', galleryMark: true, markOfferSeen: false, updateCheck: true, slideSeconds: 5 };

function settingsFile(): File {
  return new File(privateDir(), 'settings.json');
}

export function loadSettings(): Settings {
  if (Platform.OS === 'web') return DEFAULTS;
  try {
    const f = settingsFile();
    if (!f.exists) return DEFAULTS;
    const raw = JSON.parse(f.textSync()) as Partial<Settings>;
    return {
      appearance: raw.appearance === 'light' || raw.appearance === 'dark' ? raw.appearance : 'system',
      look: raw.look === 'glass' ? 'glass' : 'classic',
      shareTipSeen: raw.shareTipSeen === true,
      autoLockMinutes: AUTO_LOCK_CHOICES.includes(raw.autoLockMinutes as AutoLockMinutes)
        ? (raw.autoLockMinutes as AutoLockMinutes)
        : DEFAULTS.autoLockMinutes,
      tourSeen: raw.tourSeen === true,
      driveAuto: raw.driveAuto !== false,
      driveWifiOnly: raw.driveWifiOnly !== false,
      biometricUnlock: raw.biometricUnlock === true,
      rotation: raw.rotation === 'auto' || raw.rotation === 'portrait' ? raw.rotation : 'device',
      vibration: isLevel(raw.vibration) ? raw.vibration : DEFAULTS.vibration,
      clickSound: isLevel(raw.clickSound) ? raw.clickSound : DEFAULTS.clickSound,
      hand: raw.hand === 'right' || raw.hand === 'left' ? raw.hand : 'both',
      galleryMark: raw.galleryMark !== false,
      markOfferSeen: raw.markOfferSeen === true,
      updateCheck: raw.updateCheck !== false,
      slideSeconds:
        typeof raw.slideSeconds === 'number' && raw.slideSeconds >= SLIDE_SECONDS.min && raw.slideSeconds <= SLIDE_SECONDS.max
          ? raw.slideSeconds
          : DEFAULTS.slideSeconds,
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings): void {
  if (Platform.OS === 'web') return;
  settingsFile().writeSync(JSON.stringify(s, null, 2));
}
