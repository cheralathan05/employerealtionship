import { AuthUser } from '@tekzow/shared';
import {
  loadSecureSession,
  saveSecureSession,
  SecureAuthVault,
} from './tauri-bridge';

export class DesktopApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const metaEnv = (import.meta as { env?: { PROD?: boolean; VITE_API_URL?: string } }).env;
const PRODUCTION_API_BASE = 'https://employerealtionship-2.onrender.com/api';

export function normalizeDesktopApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return metaEnv?.PROD ? PRODUCTION_API_BASE : 'http://localhost:4000/api';
  }
  const withProtocol =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `${trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1') ? 'http' : 'https'}://${trimmed}`;
  return withProtocol.endsWith('/api') ? withProtocol : `${withProtocol}/api`;
}

const envApiBase = metaEnv?.VITE_API_URL;
export const DEFAULT_API_BASE = envApiBase
  ? normalizeDesktopApiBase(envApiBase)
  : metaEnv?.PROD
    ? PRODUCTION_API_BASE
    : 'http://localhost:4000/api';

async function refreshDesktopTokens(vault: SecureAuthVault): Promise<SecureAuthVault | null> {
  try {
    const res = await fetch(`${vault.apiBaseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Type': 'desktop',
      },
      body: JSON.stringify({ refreshToken: vault.refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    };
    const updated: SecureAuthVault = {
      ...vault,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    };
    await saveSecureSession(updated);
    return updated;
  } catch {
    return null;
  }
}

export async function desktopFetch<T>(
  path: string,
  options: RequestInit & { apiBaseUrl?: string; skipRefresh?: boolean } = {},
): Promise<T> {
  const vault = await loadSecureSession();
  const baseUrl = options.apiBaseUrl ?? vault?.apiBaseUrl ?? DEFAULT_API_BASE;
  const headers = new Headers(options.headers);
  headers.set('X-Client-Type', 'desktop');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (vault?.accessToken) {
    headers.set('Authorization', `Bearer ${vault.accessToken}`);
  }
  if (vault?.deviceCredential) {
    headers.set('X-Device-Credential', vault.deviceCredential);
  }
  if (vault?.deviceId) {
    headers.set('X-Device-Id', vault.deviceId);
  }

  const res = await fetch(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && vault && !options.skipRefresh && !path.includes('/auth/login')) {
    const refreshed = await refreshDesktopTokens(vault);
    if (refreshed) {
      return desktopFetch<T>(path, { ...options, skipRefresh: true });
    }
  }

  if (!res.ok) {
    let payload: { message?: string | string[] } = {};
    try {
      payload = (await res.json()) as { message?: string | string[] };
    } catch {
      payload = {};
    }
    const msg = Array.isArray(payload.message)
      ? payload.message.join(', ')
      : payload.message || `Request failed (${res.status})`;
    throw new DesktopApiError(msg, res.status);
  }

  return (await res.json()) as T;
}

export async function desktopFetchBlob(
  path: string,
  options: RequestInit & { apiBaseUrl?: string; skipRefresh?: boolean } = {},
): Promise<{ blob: Blob; filename: string | null }> {
  const vault = await loadSecureSession();
  const baseUrl = options.apiBaseUrl ?? vault?.apiBaseUrl ?? DEFAULT_API_BASE;
  const headers = new Headers(options.headers);
  headers.set('X-Client-Type', 'desktop');
  if (vault?.accessToken) {
    headers.set('Authorization', `Bearer ${vault.accessToken}`);
  }
  if (vault?.deviceCredential) {
    headers.set('X-Device-Credential', vault.deviceCredential);
  }
  if (vault?.deviceId) {
    headers.set('X-Device-Id', vault.deviceId);
  }

  const res = await fetch(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && vault && !options.skipRefresh) {
    const refreshed = await refreshDesktopTokens(vault);
    if (refreshed) {
      return desktopFetchBlob(path, { ...options, skipRefresh: true });
    }
  }

  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const payload = (await res.json()) as { message?: string | string[] };
      message = Array.isArray(payload.message)
        ? payload.message.join(', ')
        : payload.message || message;
    } catch {
      // ignore non-json
    }
    throw new DesktopApiError(message, res.status);
  }

  const cd = res.headers.get('content-disposition') ?? '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  return {
    blob: await res.blob(),
    filename: match ? match[1] : null,
  };
}
