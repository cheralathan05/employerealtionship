import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resolveApiOrigin(): string {
  const raw = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000').trim().replace(/\/+$/, '');
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  const isLocalOrInternal =
    raw.startsWith('localhost') ||
    raw.startsWith('127.0.0.1') ||
    (!raw.includes('.') && raw.includes(':'));
  return `${isLocalOrInternal ? 'http' : 'https'}://${raw}`;
}

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const apiOrigin = resolveApiOrigin();
  const targetUrl = `${apiOrigin}/api/${path.join('/')}${req.nextUrl.search}`;

  const headers = new Headers();
  const forwardHeaders = [
    'content-type',
    'cookie',
    'authorization',
    'range',
    'x-client-type',
    'x-device-credential',
    'x-device-id',
    'x-file-name',
    'x-file-mime',
    'x-duration-seconds',
  ];
  for (const h of forwardHeaders) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const body = hasBody ? await req.arrayBuffer() : undefined;

  let upstream: Response | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      upstream = await fetch(targetUrl, {
        method: req.method,
        headers,
        body,
        redirect: 'manual',
      });
      break;
    } catch (err: any) {
      lastError = err;
      const code = err?.cause?.code ?? err?.code;
      // Single fast retry only when TCP connection was refused during NestJS --watch restart
      if (code !== 'ECONNREFUSED' || attempt === 1) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  if (!upstream) {
    const code = (lastError as any)?.cause?.code ?? (lastError as any)?.code ?? 'UPSTREAM_UNREACHABLE';
    return NextResponse.json(
      {
        message: 'Backend API server is starting or temporarily restarting. Please try again in a moment.',
        code,
      },
      { status: 503 },
    );
  }

  const outHeaders = new Headers();
  for (const h of [
    'content-type',
    'content-disposition',
    'accept-ranges',
    'content-range',
    'content-length',
    'cache-control',
    'x-content-type-options',
    'x-report-id',
    'x-export-count',
  ]) {
    const val = upstream.headers.get(h);
    if (val) outHeaders.set(h, val);
  }

  const setCookies = upstream.headers.getSetCookie?.() ?? [];
  for (const sc of setCookies) {
    outHeaders.append('set-cookie', sc);
  }

  const resBody = await upstream.arrayBuffer();
  return new NextResponse(resBody, {
    status: upstream.status,
    headers: outHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
