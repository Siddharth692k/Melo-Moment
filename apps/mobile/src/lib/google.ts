// Google sign-in for Drive backup (ARCHITECTURE.md §14). Only the `drive.file` scope:
// the app can see and change the files it created in the user's Drive, nothing else.
// Tokens stay with Google Play services on the phone; there is no Melo Moment server.

import { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } from '@react-native-google-signin/google-signin';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

let configured = false;
function configure() {
  if (configured) return;
  GoogleSignin.configure({ scopes: [DRIVE_SCOPE] });
  configured = true;
}

/** Explains sign-in failures in plain words. */
function explain(e: unknown): Error {
  if (isErrorWithCode(e)) {
    if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return new Error('Google Play services is missing or out of date on this phone.');
    if (e.code === statusCodes.IN_PROGRESS) return new Error('Signing in is already in progress.');
    // DEVELOPER_ERROR (10): the app isn't registered in Google Cloud for this package and signing key.
    if (String(e.code) === '10' || /DEVELOPER_ERROR/i.test(e.message)) {
      return new Error('Google sign-in isn’t set up for this app yet (Google Cloud: Android client with this app’s package name and SHA-1).');
    }
  }
  return e instanceof Error ? e : new Error(String(e));
}

/** Opens the Google account picker and asks for Drive access. Returns the email, or null if cancelled. */
export async function connectGoogle(): Promise<string | null> {
  configure();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const r = await GoogleSignin.signIn();
    if (!isSuccessResponse(r)) return null;
    if (!r.data.scopes.includes(DRIVE_SCOPE)) {
      const more = await GoogleSignin.addScopes({ scopes: [DRIVE_SCOPE] });
      if (!more || !isSuccessResponse(more)) throw new Error('Drive access wasn’t allowed, so backups can’t be saved.');
    }
    return r.data.user.email;
  } catch (e) {
    if (isErrorWithCode(e) && e.code === statusCodes.SIGN_IN_CANCELLED) return null;
    throw explain(e);
  }
}

/** The connected Google account's email, or null. */
export function googleEmail(): string | null {
  configure();
  return GoogleSignin.getCurrentUser()?.user.email ?? null;
}

export function isGoogleConnected(): boolean {
  configure();
  return GoogleSignin.hasPreviousSignIn();
}

/** A fresh access token for Drive (refreshed silently by Google Play services). */
export async function driveToken(): Promise<string> {
  configure();
  if (!GoogleSignin.hasPreviousSignIn()) throw new Error('Connect Google Drive first.');
  try {
    await GoogleSignin.signInSilently();
    return (await GoogleSignin.getTokens()).accessToken;
  } catch (e) {
    throw explain(e);
  }
}

/** Forget a token Drive rejected, so the next call gets a new one. */
export async function dropToken(token: string): Promise<void> {
  await GoogleSignin.clearCachedAccessToken(token).catch(() => {});
}

export async function disconnectGoogle(): Promise<void> {
  configure();
  await GoogleSignin.revokeAccess().catch(() => {});
  await GoogleSignin.signOut().catch(() => {});
}
