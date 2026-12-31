import { requireOptionalNativeModule } from 'expo';

export interface MediaStoreEntry {
  uri: string;
  name: string;
  /** e.g. "Pictures/Melo Moment/Goa 2024/" */
  relativePath: string;
  /** Seconds since 1970. */
  modified: number;
  /** False for files from an earlier install (or another app): visible only with photo permission. */
  owned?: boolean;
}

export interface PhoneSong {
  uri: string;
  title: string;
  artist: string;
  durationMs: number;
  /** File name, e.g. "Song.mp3" */
  name: string;
  mime: string;
  size: number;
  /** When it was added to the phone (ms since 1970). */
  addedMs: number;
  category: AudioCategory;
}

/** How the song picker groups the phone's audio. */
export type AudioCategory = 'music' | 'recording' | 'whatsapp' | 'podcast' | 'alert' | 'other';

/** A memory or backup found in the phone's shared storage. */
export interface MeloFile {
  /** file:// */
  uri: string;
  path: string;
  name: string;
  size: number;
  /** ms since 1970 */
  modified: number;
  kind: 'memory' | 'backup';
}

/** A short video made for a memory (all file:// in the cache). */
export interface MadeClip {
  /** MP4 without sound. */
  video: string;
  /** Its first frame, JPEG. */
  photo: string;
  /** Its sound (M4A), or null when the video has none. */
  sound: string | null;
  soundMs: number;
  durationMs: number;
  size: number;
  width: number;
  height: number;
  /** When it was filmed, as the file says it: "20261226T101530.000Z". */
  date: string | null;
}

interface MeloStoreNative {
  isSupported: boolean;
  list(rootRelativePath: string): Promise<MediaStoreEntry[]>;
  size(uri: string): Promise<number>;
  readRange(uri: string, offset: number, length: number): Promise<Uint8Array>;
  create(relativePath: string, name: string, bytes: Uint8Array): Promise<{ uri: string; name: string; relativePath: string }>;
  /** Like create, copied from a file://. */
  createFromFile(relativePath: string, name: string, from: string): Promise<{ uri: string; name: string; relativePath: string }>;
  overwrite(uri: string, bytes: Uint8Array): Promise<void>;
  overwriteFromFile(uri: string, from: string): Promise<void>;
  move(uri: string, relativePath: string): Promise<void>;
  remove(uri: string): Promise<boolean>;
  /** Best effort; false if Android doesn't allow it. */
  removeEmptyFolder(relativePath: string): Promise<boolean>;
  rename?(uri: string, name: string): Promise<void>;
  /** The phone's music (audio permission needed). */
  /** The app's tap sound at volume 0..1 (follows system volume; silent on silent mode; never interrupts music). */
  /** Loudness of a song in `buckets` slices, 0..1 (for the clip picker). */
  waveform?(uri: string, buckets: number): Promise<number[]>;
  /** Pauses other music while a memory plays (nothing during a call). */
  holdAudioFocus?(): boolean;
  releaseAudioFocus?(): void;
  playClick?(volume: number): void;
  /** Loads the tap sound ahead of the first tap. */
  prepareClick?(): void;
  /** Copies an AAC sound (e.g. a raw .aac file) into an M4A without re-encoding. False if it isn't AAC. */
  remuxToM4a?(from: string, to: string): Promise<boolean>;
  /** Makes an MP4 of a memory; `spec` is JSON (see VideoExporter.kt). Resolves with the file path. */
  /** Places matching typed words, from the phone's address lookup (names only). */
  searchPlaces?(query: string, max: number): Promise<PhoneAddress[]>;
  exportVideo?(spec: string): Promise<string>;
  /** Cuts and shrinks a part of a video for a memory (see ClipMaker.kt). */
  makeClip?(uri: string, startMs: number, endMs: number): Promise<MadeClip>;
  /** Small pictures along a video, for choosing a part. */
  videoFrames?(uri: string, count: number, height: number): Promise<string[]>;
  /** Stops the video being made (exportVideo then rejects with "cancelled"). */
  cancelVideo?(): void;
  addListener?(event: 'onVideoProgress', listener: (e: { progress: number }) => void): { remove(): void };
  addListener?(event: 'onAudioFocusLost', listener: () => void): { remove(): void };
  /** Every audio file in the media library, each with a category. */
  listAudio?(): Promise<PhoneSong[]>;
  /** Deletes files this app doesn't own, after Android's confirmation dialog. True if allowed. */
  deleteWithConsent?(uris: string[]): Promise<boolean>;
  /** Whether Android's "All files access" is on for the app (Android 11+). */
  hasAllFilesAccess?(): boolean;
  openAllFilesSettings?(): Promise<void>;
  /** Memories and backups outside the library folder (all files access needed). */
  findMeloFiles?(): Promise<MeloFile[]>;
  /** Whether the user already allowed this app to install apps (Android 8+; true before that). */
  canInstallApks?(): boolean;
  /** The processor types this phone's Android runs apps for, e.g. "arm64-v8a". */
  abis?(): string[];
  /** Hands a downloaded APK to Android's installer, which asks the user. */
  installApk?(contentUri: string, mime: string): Promise<void>;
  /** Native PBKDF2-HMAC-SHA256 (much faster than JavaScript). */
  pbkdf2Sha256?(secret: Uint8Array, salt: Uint8Array, iterations: number, length: number): Promise<Uint8Array>;
}

/** Android-only MediaStore access. null on iOS, web, and in Expo Go. */
export const MeloStore = requireOptionalNativeModule<MeloStoreNative>('MeloStore');

/** One place from the phone's address lookup. */
export interface PhoneAddress {
  name: string | null;
  street: string | null;
  streetNumber: string | null;
  district: string | null;
  city: string | null;
  subregion: string | null;
  region: string | null;
  country: string | null;
}
