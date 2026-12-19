/**
 * Normalize a configured web origin URL so email links, password resets,
 * invitations, and payment callbacks never generate broken relative URLs
 * when an environment variable omits the protocol scheme.
 */
export function resolveAdminWebUrl(): string {
  const raw = (
    process.env.ADMIN_WEB_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    'http://localhost:3000'
  )
    .trim()
    .replace(/\/+$/, '');

  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }

  const isLocal = raw.startsWith('localhost') || raw.startsWith('127.0.0.1');
  return `${isLocal ? 'http' : 'https'}://${raw}`;
}
