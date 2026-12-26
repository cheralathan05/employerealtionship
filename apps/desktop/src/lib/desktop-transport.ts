import { AuthUser } from '@tekzow/shared';
import type { DesktopTransportBridge } from '@/lib/api';
import { DEFAULT_API_BASE, DesktopApiError } from './desktop-api';
import {
  clearSecureSession,
  loadSecureSession,
  saveSecureSession,
  SecureAuthVault,
  syncAgentRuntimeState,
} from './tauri-bridge';

const WS_ORIGIN = DEFAULT_API_BASE.replace(/\/api\/?$/, '');

async function refreshTokens(vault: SecureAuthVault): Promise<SecureAuthVault | null> {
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

function normalizePath(path: string): string {
  const withoutApi = path.startsWith('/api/') ? path.slice(4) : path === '/api' ? '/' : path;
  return withoutApi.startsWith('/') ? withoutApi : `/${withoutApi}`;
}

async function fetchWithVault(
  rawPath: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {},
): Promise<Response> {
  const path = normalizePath(rawPath);
  const vault = await loadSecureSession();
  const baseUrl = vault?.apiBaseUrl || DEFAULT_API_BASE;
  const headers = new Headers(options.headers);
  headers.set('X-Client-Type', 'desktop');
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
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

  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
  });

  if (
    res.status === 401 &&
    vault?.refreshToken &&
    !options.skipAuthRefresh &&
    !path.includes('/auth/')
  ) {
    const refreshed = await refreshTokens(vault);
    if (refreshed) {
      return fetchWithVault(rawPath, { ...options, skipAuthRefresh: true });
    }
  }

  return res;
}

export function installDesktopTransport(): void {
  if (typeof window === 'undefined') return;

  const bridge: DesktopTransportBridge = {
    wsOrigin: WS_ORIGIN,

    async fetchJson<T>(
      rawPath: string,
      options: RequestInit & { skipAuthRefresh?: boolean } = {},
    ): Promise<T> {
      const path = normalizePath(rawPath);
      const res = await fetchWithVault(path, options);

      if (!res.ok) {
        let payload: { message?: string | string[] } = {};
        try {
          payload = (await res.json()) as { message?: string | string[] };
        } catch {
          payload = {};
        }
        const isGatewayWait = res.status === 502 || res.status === 503 || res.status === 504;
        const defaultMsg = isGatewayWait
          ? 'Backend API server is waking up or temporarily unavailable. Please try again in a moment.'
          : `Request failed with status ${res.status}`;
        const msg = Array.isArray(payload.message)
          ? payload.message.join(', ')
          : payload.message || defaultMsg;
        throw new DesktopApiError(msg, res.status);
      }

      if (res.status === 204) {
        return undefined as T;
      }

      const data = (await res.json()) as T;

      // Persist tokens in encrypted Tauri vault on login / registration / logout
      if (
        (path.includes('/auth/employee/login') ||
          path.includes('/auth/owner/login') ||
          path === '/auth/login' ||
          path === '/auth/register-owner' ||
          path === '/invitations/accept') &&
        data &&
        typeof data === 'object' &&
        'accessToken' in data &&
        'refreshToken' in data
      ) {
        const authRes = data as unknown as {
          accessToken: string;
          refreshToken: string;
          user?: AuthUser;
        };
        const prev = await loadSecureSession();
        const nextVault: SecureAuthVault = {
          apiBaseUrl: prev?.apiBaseUrl || DEFAULT_API_BASE,
          accessToken: authRes.accessToken,
          refreshToken: authRes.refreshToken,
          deviceId: prev?.deviceId ?? null,
          deviceCredential: prev?.deviceCredential ?? null,
          deviceName: prev?.deviceName ?? null,
        };
        await saveSecureSession(nextVault);
        await syncAgentRuntimeState({
          authenticated: true,
          employeeId: authRes.user?.employeeId ?? null,
          deviceId: nextVault.deviceId,
          backendConnected: true,
          lastHeartbeatAt: new Date().toISOString(),
          lastError: null,
        });
      } else if (path === '/auth/logout') {
        await clearSecureSession();
        await syncAgentRuntimeState({
          authenticated: false,
          employeeId: null,
          deviceId: null,
          backendConnected: false,
          lastHeartbeatAt: null,
          lastError: null,
        });
      } else if (path === '/auth/me' && data && typeof data === 'object') {
        const me = data as unknown as AuthUser;
        const prev = await loadSecureSession();
        await syncAgentRuntimeState({
          authenticated: true,
          employeeId: me.employeeId ?? null,
          deviceId: prev?.deviceId ?? null,
          backendConnected: true,
          lastHeartbeatAt: new Date().toISOString(),
          lastError: null,
        });
      } else if (path === '/devices/register' && data && typeof data === 'object') {
        const reg = data as unknown as {
          device?: { id: string; deviceName: string };
          deviceCredential?: string;
        };
        const prev = await loadSecureSession();
        if (prev && reg.device?.id && reg.deviceCredential) {
          await saveSecureSession({
            ...prev,
            deviceId: reg.device.id,
            deviceCredential: reg.deviceCredential,
            deviceName: reg.device.deviceName,
          });
        }
      }

      return data;
    },

    async fetchBlob(
      rawPath: string,
      options: RequestInit & { skipAuthRefresh?: boolean } = {},
    ): Promise<{ blob: Blob; filename: string | null }> {
      const res = await fetchWithVault(rawPath, options);
      if (!res.ok) {
        throw new DesktopApiError(`Download failed with status ${res.status}`, res.status);
      }
      const cd = res.headers.get('content-disposition') ?? '';
      const match = cd.match(/filename="?([^"]+)"?/i);
      return {
        blob: await res.blob(),
        filename: match ? match[1] : null,
      };
    },
  };

  (
    window as unknown as { __TEKZOW_DESKTOP_TRANSPORT__?: DesktopTransportBridge }
  ).__TEKZOW_DESKTOP_TRANSPORT__ = bridge;
}
