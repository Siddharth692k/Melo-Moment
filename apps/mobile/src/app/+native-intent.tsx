// Photos opened with Melo Moment from another app (Drive, Files, the gallery, WhatsApp
// documents) arrive as content:// or file:// addresses. Send them to the Open screen
// instead of letting the router treat them as a page path.

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/^(content|file):\/\//i.test(path)) return `/open?uri=${encodeURIComponent(path)}`;
    return path;
  } catch {
    return '/';
  }
}
