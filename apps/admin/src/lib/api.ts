import { io, Socket } from 'socket.io-client';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function attemptRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export interface DesktopTransportBridge {
  fetchJson: <T>(path: string, options?: RequestInit & { skipAuthRefresh?: boolean }) => Promise<T>;
  fetchBlob: (
    path: string,
    options?: RequestInit & { skipAuthRefresh?: boolean },
  ) => Promise<{ blob: Blob; filename: string | null }>;
  wsOrigin: string;
}

function getDesktopTransport(): DesktopTransportBridge | null {
  if (typeof window === 'undefined') return null;
  return (
    (window as unknown as { __TEKZOW_DESKTOP_TRANSPORT__?: DesktopTransportBridge })
      .__TEKZOW_DESKTOP_TRANSPORT__ ?? null
  );
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {},
): Promise<T> {
  const desktopBridge = getDesktopTransport();
  if (desktopBridge) {
    return desktopBridge.fetchJson<T>(path, options);
  }
  const url = path.startsWith('/api') ? path : `/api${path.startsWith('/') ? path : `/${path}`}`;
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (
    res.status === 401 &&
    !options.skipAuthRefresh &&
    !url.includes('/auth/login') &&
    !url.includes('/auth/refresh') &&
    !url.includes('/auth/logout')
  ) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, skipAuthRefresh: true });
    }
  }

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
    throw new ApiError(msg, res.status, payload);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export async function apiFetchBlob(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {},
): Promise<{ blob: Blob; filename: string | null }> {
  const desktopBridge = getDesktopTransport();
  if (desktopBridge) {
    return desktopBridge.fetchBlob(path, options);
  }
  const url = path.startsWith('/api') ? path : `/api${path.startsWith('/') ? path : `/${path}`}`;
  const headers = new Headers(options.headers);
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !options.skipAuthRefresh) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      return apiFetchBlob(path, { ...options, skipAuthRefresh: true });
    }
  }

  if (!res.ok) {
    let message = `Download failed with status ${res.status}`;
    try {
      const payload = (await res.json()) as { message?: string | string[] };
      message = Array.isArray(payload.message)
        ? payload.message.join(', ')
        : payload.message || message;
    } catch {
      // ignore non-json
    }
    throw new ApiError(message, res.status);
  }

  const cd = res.headers.get('content-disposition') ?? '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  return {
    blob: await res.blob(),
    filename: match ? match[1] : null,
  };
}

function normalizeHttpOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const isLocal = trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1');
  return `${isLocal ? 'http' : 'https'}://${trimmed}`;
}

export function resolveWsOrigin(): string {
  const desktopBridge = getDesktopTransport();
  if (desktopBridge?.wsOrigin) {
    return normalizeHttpOrigin(desktopBridge.wsOrigin);
  }
  if (typeof window !== 'undefined') {
    const runtimeWsUrl = (window as unknown as { __TEKZOW_WS_URL__?: string }).__TEKZOW_WS_URL__;
    if (runtimeWsUrl?.trim()) {
      return normalizeHttpOrigin(runtimeWsUrl);
    }
  }
  if (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_WS_URL?.trim()) {
    return normalizeHttpOrigin(process.env.NEXT_PUBLIC_WS_URL);
  }
  if (typeof window !== 'undefined') {
    if (window.location.port === '3100') {
      return `${window.location.protocol}//${window.location.hostname}:4100`;
    }
    if (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') {
      return `${window.location.protocol}//${window.location.hostname}:4000`;
    }
    return window.location.origin;
  }
  return 'http://localhost:4000';
}

export function createRealtimeSocket(): Socket {
  const wsOrigin = resolveWsOrigin();
  return io(`${wsOrigin}/realtime`, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 10_000,
    auth: (cb) => {
      apiFetch<{ token: string }>('/auth/ws-token')
        .then((res) => cb({ token: res.token }))
        .catch(() => cb({}));
    },
  });
}
