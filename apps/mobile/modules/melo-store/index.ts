import { requireOptionalNativeModule } from 'expo';

export interface MediaStoreEntry {
  uri: string;
  name: string;
  /** e.g. "Pictures/Melo Moment/Goa 2024/" */
  relativePath: string;
  /** Seconds since 1970. */
  modified: number;
}

interface MeloStoreNative {
  isSupported: boolean;
  list(rootRelativePath: string): Promise<MediaStoreEntry[]>;
  size(uri: string): Promise<number>;
  readRange(uri: string, offset: number, length: number): Promise<Uint8Array>;
  create(relativePath: string, name: string, bytes: Uint8Array): Promise<{ uri: string; name: string; relativePath: string }>;
  overwrite(uri: string, bytes: Uint8Array): Promise<void>;
  move(uri: string, relativePath: string): Promise<void>;
  remove(uri: string): Promise<boolean>;
  /** Best effort; false if Android doesn't allow it. */
  removeEmptyFolder(relativePath: string): Promise<boolean>;
}

/** Android-only MediaStore access. null on iOS, web, and in Expo Go. */
export const MeloStore = requireOptionalNativeModule<MeloStoreNative>('MeloStore');
