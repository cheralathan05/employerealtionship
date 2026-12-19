import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isLoopbackOrInternalHost(urlOrHost: string): boolean {
  const withoutProto = urlOrHost.replace(/^https?:\/\//i, '');
  const host = withoutProto.split('/')[0] ?? '';
  const hostname = host.startsWith('[')
    ? host.slice(1, host.indexOf(']'))
    : (host.split(':')[0] ?? '');
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1'
  ) {
    return true;
  }
  if (host.includes(':') && !hostname.includes('.')) {
    return true;
  }
  return false;
}

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const isLocal = isLoopbackOrInternalHost(trimmed);
  return `${isLocal ? 'http' : 'https'}://${trimmed}`;
}

export async function GET() {
  const explicitWs = normalizeOrigin(process.env.NEXT_PUBLIC_WS_URL ?? '');
  const apiInternalRaw = process.env.API_INTERNAL_URL?.trim() ?? '';
  const wsUrl =
    explicitWs ||
    (apiInternalRaw && !isLoopbackOrInternalHost(apiInternalRaw)
      ? normalizeOrigin(apiInternalRaw)
      : null);
  return NextResponse.json(
    {
      wsUrl,
      hasApiInternalUrl: Boolean(apiInternalRaw),
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
