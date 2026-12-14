// A small Google Drive v3 client: folders, listing, uploads and downloads, straight from
// the phone to the user's Drive. With the `drive.file` scope, Drive only shows the app the
// files and folders it created itself.

import { File, UploadType } from 'expo-file-system';
import { driveToken, dropToken } from './google';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  appProperties?: Record<string, string>;
}

const FIELDS = 'id,name,mimeType,size,modifiedTime,parents,appProperties';

export class DriveError extends Error {
  override name = 'DriveError';
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function readable(status: number, body: string): string {
  if (status === 403 && /storageQuotaExceeded|quota/i.test(body)) return 'Your Google Drive is full.';
  if (status === 403 && /rateLimit/i.test(body)) return 'Google Drive is busy. Try again in a minute.';
  if (status === 401) return 'Google sign-in expired. Connect Google Drive again.';
  if (status === 404) return 'A backup file was not found in Google Drive.';
  return `Google Drive error ${status}.`;
}

/** Calls the Drive API with a fresh token; a rejected token is refreshed once. */
async function call(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const token = await driveToken();
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
  } catch {
    throw new DriveError('No internet connection.', 0);
  }
  if (res.status === 401 && retry) {
    await dropToken(token);
    return call(url, init, false);
  }
  if (!res.ok) throw new DriveError(readable(res.status, await res.text().catch(() => '')), res.status);
  return res;
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Every (non-trashed) file in a folder. */
export async function listFolder(folderId: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let page: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${q(folderId)}' in parents and trashed = false`,
      fields: `nextPageToken,files(${FIELDS})`,
      pageSize: '1000',
      spaces: 'drive',
      ...(page ? { pageToken: page } : {}),
    });
    const res = (await (await call(`${API}/files?${params}`)).json()) as { files: DriveFile[]; nextPageToken?: string };
    out.push(...res.files);
    page = res.nextPageToken;
  } while (page);
  return out;
}

/** Finds a folder this app made (by name, under `parent` or in My Drive), or creates it. */
export async function ensureFolder(name: string, parent: string | null): Promise<string> {
  const params = new URLSearchParams({
    q: `name = '${q(name)}' and mimeType = '${FOLDER_MIME}' and trashed = false and '${parent ? q(parent) : 'root'}' in parents`,
    fields: 'files(id)',
    spaces: 'drive',
  });
  const found = (await (await call(`${API}/files?${params}`)).json()) as { files: { id: string }[] };
  if (found.files[0]) return found.files[0].id;
  const res = await call(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent ?? 'root'] }),
  });
  return ((await res.json()) as { id: string }).id;
}

/** Finds a folder by name directly in My Drive (without creating it). */
export async function findRootFolder(name: string): Promise<string | null> {
  const params = new URLSearchParams({
    q: `name = '${q(name)}' and mimeType = '${FOLDER_MIME}' and trashed = false and 'root' in parents`,
    fields: 'files(id)',
    spaces: 'drive',
  });
  const found = (await (await call(`${API}/files?${params}`)).json()) as { files: { id: string }[] };
  return found.files[0]?.id ?? null;
}

/**
 * Uploads a local file: creates a new Drive file, or replaces the contents of `existingId`
 * (moving it to `parent` if needed). Uses a resumable session, so big files are sent as
 * one stream from disk instead of being loaded into memory.
 */
export async function uploadFile(
  local: File,
  meta: { name: string; parent: string; mimeType: string; appProperties?: Record<string, string> },
  existing?: { id: string; parent?: string },
): Promise<DriveFile> {
  const params = new URLSearchParams({ uploadType: 'resumable', fields: FIELDS });
  let url: string;
  let body: Record<string, unknown>;
  if (existing) {
    if (existing.parent && existing.parent !== meta.parent) {
      params.set('addParents', meta.parent);
      params.set('removeParents', existing.parent);
    }
    url = `${UPLOAD}/files/${existing.id}?${params}`;
    body = { name: meta.name, appProperties: meta.appProperties };
  } else {
    url = `${UPLOAD}/files?${params}`;
    body = { name: meta.name, parents: [meta.parent], mimeType: meta.mimeType, appProperties: meta.appProperties };
  }
  const start = await call(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': meta.mimeType },
    body: JSON.stringify(body),
  });
  const session = start.headers.get('location') ?? start.headers.get('Location');
  if (!session) throw new DriveError('Google Drive didn’t start the upload.', start.status);
  const result = await local.upload(session, {
    httpMethod: 'PUT',
    uploadType: UploadType.BINARY_CONTENT,
    headers: { 'Content-Type': meta.mimeType },
  });
  if (result.status < 200 || result.status >= 300) throw new DriveError(readable(result.status, result.body), result.status);
  return JSON.parse(result.body) as DriveFile;
}

/** Moves a Drive file to the trash (the user can still restore it from Drive for 30 days). */
export async function trashFile(id: string): Promise<void> {
  try {
    await call(`${API}/files/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
  } catch (e) {
    if (e instanceof DriveError && e.status === 404) return; // already gone
    throw e;
  }
}

/** Downloads a Drive file into `to` (overwriting it). */
export async function downloadFile(id: string, to: File): Promise<File> {
  const token = await driveToken();
  if (to.exists) to.delete();
  try {
    return await File.downloadFileAsync(`${API}/files/${id}?alt=media`, to, {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
    });
  } catch (e) {
    await dropToken(token);
    throw new DriveError(`Couldn’t download from Google Drive (${e instanceof Error ? e.message : String(e)}).`, 0);
  }
}
