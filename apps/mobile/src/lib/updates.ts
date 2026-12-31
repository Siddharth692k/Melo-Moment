// Updates inside the app (Android, installed from an APK). Every 6 hours at most, the app reads one small
// file on the website (version.json). If it names a newer version, the app offers it; the APK
// comes from the project's GitHub releases, is checked against the file's SHA-256, and goes to
// Android's own installer, which also refuses anything not signed with the same key.
// Nothing about the phone or its user is sent.

import { compareVersions, missedReleases, parseRelease, wayBack, type AppDownload, type AppRelease, type EarlierRelease, type PreviousRelease } from '@melo/core';
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { showDialog } from '@/components/Dialog';
import { toastDone, toastFailed } from '@/components/Toast';
import { MeloStore } from '../../modules/melo-store';
import { formatBytes } from './format';
import { loadSettings } from './settings';
import { privateDir } from './storage-paths';

/** While developing, another file can stand in (EXPO_PUBLIC_UPDATE_FEED). */
const FEED = (__DEV__ && process.env.EXPO_PUBLIC_UPDATE_FEED) || 'https://melo-moment.pages.dev/version.json';
const HOUR = 60 * 60_000;
const CHECK_EVERY = 6 * HOUR;
/** After "Later", the same version isn't offered again for this long. */
const LATER = 3 * 24 * HOUR;
const MIME = 'application/vnd.android.package-archive';

/** A test build (EXPO_PUBLIC_UPDATE_TEST=1) counts itself as old, to try the update for real. */
const TEST = process.env.EXPO_PUBLIC_UPDATE_TEST === '1';
export const APP_VERSION = TEST ? '0.1.0' : (Constants.expoConfig?.version ?? '');
const CURRENT = TEST ? 1 : (Constants.expoConfig?.android?.versionCode ?? null);

export const CAN_UPDATE = Platform.OS === 'android' && !!MeloStore?.installApk && CURRENT !== null;

// ---- What was found, kept between starts ----------------------------------

interface Saved {
  /** ms since 1970; 0 = never */
  checkedAt: number;
  /** The newest version, also when it's the one on this phone. */
  release: AppRelease | null;
  /** "Later" was tapped for this version, until then. */
  later: { versionCode: number; until: number } | null;
}

let saved: Saved | null = null;
const savedFile = () => new File(privateDir(), 'updates.json');
const isNewer = (r: AppRelease | null) => (r && CURRENT !== null && r.versionCode > CURRENT ? r : null);

function load(): Saved {
  if (saved) return saved;
  saved = { checkedAt: 0, release: null, later: null };
  if (!CAN_UPDATE) return saved;
  try {
    const f = savedFile();
    if (f.exists) {
      const raw = JSON.parse(f.textSync()) as Partial<Saved>;
      saved = {
        checkedAt: typeof raw.checkedAt === 'number' ? raw.checkedAt : 0,
        release: parseRelease(raw.release),
        later: raw.later && typeof raw.later.until === 'number' ? raw.later : null,
      };
    }
  } catch {
    // unreadable: as if never checked
  }
  // Updated since: the downloaded file isn't needed any more.
  if (!isNewer(saved.release)) clearDownload();
  return saved;
}

function save(change: Partial<Saved>) {
  saved = { ...load(), ...change };
  try {
    savedFile().writeSync(JSON.stringify(saved));
  } catch {
    // only means checking again sooner
  }
  emit();
}

// ---- For the screens ------------------------------------------------------

/** Download progress 0–100; null when not downloading. */
let percent: number | null = null;
let abort: AbortController | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const setPercent = (p: number | null) => {
  if (p === percent) return;
  percent = p;
  emit();
};

const getRelease = () => isNewer(load().release);
/** The newer version, if one was found. */
export const useUpdate = () => useSyncExternalStore(subscribe, getRelease, () => null);
const ABIS = CAN_UPDATE ? (MeloStore?.abis?.() ?? []) : [];
const getWayBack = () => {
  const { release } = load();
  return release && CURRENT !== null ? wayBack(release, CURRENT, ABIS) : null;
};
/** The version before this one, when this phone can go back to it. */
export const useWayBack = () => useSyncExternalStore(subscribe, getWayBack, () => null);
const getWentBack = () => {
  const { release } = load();
  return !!release && !isNewer(release) && compareVersions(release.version, APP_VERSION) > 0;
};
/** Whether this phone went back to an older version, and waits for the next one. */
export const useWentBack = () => useSyncExternalStore(subscribe, getWentBack, () => false);
const getPercent = () => percent;
const getCheckedAt = () => load().checkedAt;
/** When the website last answered (ms since 1970; 0 = never). */
export const useLastCheck = () => useSyncExternalStore(subscribe, getCheckedAt, () => 0);

/** The versions this phone doesn't have yet, newest first. */
export const missed = (r: AppRelease): EarlierRelease[] => missedReleases(r, APP_VERSION);

/** "1 version behind" */
export function behindText(r: AppRelease): string {
  const n = missed(r).length;
  return `${n} ${n === 1 ? 'version' : 'versions'} behind`;
}

export const useUpdateProgress = () => useSyncExternalStore(subscribe, getPercent, () => null);

// ---- Checking -------------------------------------------------------------

let checking: Promise<AppRelease | null> | null = null;

/** Asks the website now. The newer version, or null when this one is the newest. */
export function checkForUpdate(): Promise<AppRelease | null> {
  checking ??= readFeed().finally(() => {
    checking = null;
  });
  return checking;
}

async function readFeed(): Promise<AppRelease | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15_000);
  let raw: unknown;
  try {
    const res = await fetch(FEED, { signal: stop.signal, cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    raw = await res.json();
  } catch {
    throw new Error('Check your internet connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  const release = parseRelease(raw);
  if (!release) throw new Error('The website’s answer couldn’t be read. Try again later.');
  save({ checkedAt: Date.now(), release });
  return getRelease();
}

let refreshing = false;
const isRefreshing = () => refreshing;
/** Whether a check the user asked for is running. */
export const useRefreshing = () => useSyncExternalStore(subscribe, isRefreshing, () => false);

/** The user asked (Settings › Updates): checks now and says what came out. */
export async function refreshUpdates(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  emit();
  try {
    const r = await checkForUpdate();
    toastDone(r ? `Version ${r.version} is here` : getWentBack() ? 'No newer version yet' : 'You have the newest version');
  } catch (e) {
    toastFailed('Couldn’t check for updates', e);
  } finally {
    refreshing = false;
    emit();
  }
}

/**
 * The regular check, and the pop-up when there's a newer version. `stillFree` says whether the
 * home screen is still in front: the check takes a moment, and the pop-up shouldn't interrupt
 * a playing memory, a recording or the lock screen.
 */
export async function offerUpdate(stillFree: () => boolean): Promise<void> {
  const settings = loadSettings();
  if (!CAN_UPDATE || !settings.updateCheck || !settings.tourSeen || offering || percent !== null) return;
  const since = Date.now() - load().checkedAt;
  if (since < 0 || since > CHECK_EVERY) await checkForUpdate().catch(() => null); // offline: next time
  const { later } = load();
  const release = getRelease();
  if (!release || offering || percent !== null || !stillFree()) return;
  if (later && later.versionCode === release.versionCode && Date.now() < later.until) return;
  askUpdate(release);
}

let offering = false;

/** The pop-up: what's new, Update or Later. */
function askUpdate(r: AppRelease) {
  offering = true;
  const lines = r.notes.slice(0, 4).map((n) => `•  ${n}`);
  showDialog(`Update to Melo Moment ${r.version}?`, [`You have ${APP_VERSION}, ${behindText(r)}.`, '', ...lines, lines.length ? '' : null, updateNote(r)].filter((l) => l !== null).join('\n'), [
    {
      text: 'Update',
      onPress: () => {
        offering = false;
        void startUpdate(r);
      },
    },
    {
      text: 'Later',
      style: 'cancel',
      onPress: () => {
        offering = false;
        save({ later: { versionCode: r.versionCode, until: Date.now() + LATER } });
      },
    },
  ]);
}

/** Asks before going back to the version before this one. */
export function askGoBack(p: PreviousRelease, openBackup: () => void) {
  showDialog(
    `Go back to Melo Moment ${p.version}?`,
    [
      'Your memories stay on this phone. Whatever is new in this version goes away.',
      `You keep ${p.version} until the next version comes out.`,
      'To be safe, make a backup first.',
    ].join('\n\n'),
    [
      { text: `Go back to ${p.version}`, onPress: () => void startUpdate(p) },
      { text: 'Make a backup first', onPress: openBackup },
      { text: 'Cancel', style: 'cancel' },
    ],
  );
}

/** Size, and what to expect the first time. */
export function updateNote(r: AppDownload): string {
  const first = MeloStore?.canInstallApks?.() === false ? ' This first time, Android asks you to allow Melo Moment to install apps.' : '';
  return `${formatBytes(r.size)} to download. Your memories stay as they are.${first}`;
}

// ---- Downloading and installing -------------------------------------------

const downloadDir = () => new Directory(Paths.cache, 'update');

function clearDownload() {
  try {
    const d = downloadDir();
    if (d.exists) d.delete();
  } catch {
    // Android clears the cache by itself when it needs the space
  }
}

const isIntact = async (f: File, r: AppDownload) => f.exists && f.size === r.size && (await f.digest('SHA-256')).toLowerCase() === r.sha256;

/** Downloads (or reuses the finished download), checks the file, and opens Android's installer. */
export async function startUpdate(r: AppDownload): Promise<void> {
  if (percent !== null) return;
  setPercent(0);
  const stop = new AbortController();
  abort = stop;
  const file = new File(downloadDir(), `MeloMoment-${r.version}-${r.versionCode}.apk`);
  try {
    if (!(await isIntact(file, r))) {
      clearDownload();
      if (Paths.availableDiskSpace < r.size * 3) throw new Error(`Free up about ${formatBytes(r.size * 3)} on this phone, then try again.`);
      downloadDir().create({ intermediates: true });
      try {
        await File.createDownloadTask(r.url, file, {
          signal: stop.signal,
          onProgress: ({ bytesWritten }) => {
            if (!stop.signal.aborted) setPercent(Math.min(99, Math.floor((bytesWritten / r.size) * 100)));
          },
        }).downloadAsync();
      } catch {
        throw new Error('The download stopped. Check your internet connection and try again.');
      }
      if (stop.signal.aborted) throw new Error('cancelled');
      if (!(await isIntact(file, r))) throw new Error('The downloaded file isn’t the original, so it wasn’t installed. Try again.');
    }
    if (stop.signal.aborted) throw new Error('cancelled');
  } catch (e) {
    clearDownload();
    setPercent(null);
    if (!stop.signal.aborted) toastFailed(r.version === load().release?.version ? 'Couldn’t update' : 'Couldn’t go back', e);
    return;
  } finally {
    abort = null;
  }
  setPercent(null);
  // Android doesn't let an app in the background open another screen.
  if (AppState.currentState === 'active') return install(file);
  showDialog(`Melo Moment ${r.version} is ready`, 'It’s downloaded and checked.', [
    { text: 'Install', onPress: () => install(file) },
    { text: 'Later', style: 'cancel' },
  ]);
}

export function cancelUpdate(): void {
  abort?.abort();
}

async function install(file: File): Promise<void> {
  try {
    await MeloStore!.installApk!(file.contentUri, MIME);
  } catch (e) {
    toastFailed('Couldn’t open Android’s installer', e);
  }
}
