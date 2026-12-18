import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resolveAgentScriptPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'scripts', 'windows-agent', 'agent.ps1'),
    path.resolve(process.cwd(), '..', '..', 'scripts', 'windows-agent', 'agent.ps1'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveHealthUrl(req: NextRequest): string {
  const wsOrApi = (
    process.env.NEXT_PUBLIC_WS_URL ??
    process.env.API_INTERNAL_URL ??
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (wsOrApi) {
    const normalized =
      wsOrApi.startsWith('http://') || wsOrApi.startsWith('https://')
        ? wsOrApi
        : `${wsOrApi.startsWith('localhost') || wsOrApi.startsWith('127.0.0.1') ? 'http' : 'https'}://${wsOrApi}`;
    return `${normalized}/api/health`;
  }
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '') ?? 'https';
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? 'localhost:3000';
  return `${proto}://${host}/api/health`;
}

export async function GET(req: NextRequest) {
  const format = req.nextUrl.searchParams.get('format') ?? 'ps1';
  const scriptPath = resolveAgentScriptPath();
  if (!scriptPath) {
    return NextResponse.json(
      { message: 'Windows telemetry agent script is not available on this server.' },
      { status: 404 },
    );
  }

  if (format === 'cmd') {
    const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '') ?? 'https';
    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? 'localhost:3000';
    const portalOrigin = `${proto}://${host}`;
    const healthUrl = resolveHealthUrl(req);
    const cmdContent = [
      '@echo off',
      'setlocal',
      'set "AGENT_DIR=%LOCALAPPDATA%\\Tekzow"',
      'set "AGENT_PS1=%AGENT_DIR%\\tekzow-agent.ps1"',
      'if not exist "%AGENT_DIR%" mkdir "%AGENT_DIR%"',
      `echo Downloading Tekzow Windows Telemetry Agent from ${portalOrigin}...`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing -Uri '${portalOrigin}/api/agent/windows?format=ps1' -OutFile '%AGENT_PS1%'"`,
      'if errorlevel 1 (',
      '  echo Failed to download tekzow-agent.ps1. Check your internet connection.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo Starting Tekzow Windows Telemetry Agent on http://127.0.0.1:43111 ...',
      `powershell -NoProfile -ExecutionPolicy Bypass -File "%AGENT_PS1%" -BackendHealthUrl "${healthUrl}"`,
      'pause',
      '',
    ].join('\r\n');

    return new NextResponse(cmdContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="Start-Tekzow-Agent.cmd"',
        'Cache-Control': 'no-store',
      },
    });
  }

  const content = await fs.promises.readFile(scriptPath, 'utf8');
  return new NextResponse(content, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': 'attachment; filename="tekzow-agent.ps1"',
      'Cache-Control': 'no-store',
    },
  });
}
