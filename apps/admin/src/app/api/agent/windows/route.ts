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

function resolveRequestOrigin(req: NextRequest): { proto: string; host: string } {
  const rawProto =
    req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '') ?? 'https';
  const rawHost =
    req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? 'localhost:3000';
  return {
    proto: rawProto.split(',')[0]?.trim() || 'https',
    host: rawHost.split(',')[0]?.trim() || 'localhost:3000',
  };
}

function resolveHealthUrl(req: NextRequest): string {
  const explicitWs = (process.env.NEXT_PUBLIC_WS_URL ?? '').trim().replace(/\/+$/, '');
  const apiInternal = (process.env.API_INTERNAL_URL ?? '').trim().replace(/\/+$/, '');
  const wsOrApi = explicitWs || (apiInternal && !isLoopbackOrInternalHost(apiInternal) ? apiInternal : '');
  if (wsOrApi) {
    const normalized =
      wsOrApi.startsWith('http://') || wsOrApi.startsWith('https://')
        ? wsOrApi
        : `${isLoopbackOrInternalHost(wsOrApi) ? 'http' : 'https'}://${wsOrApi}`;
    return `${normalized}/api/health`;
  }
  const { proto, host } = resolveRequestOrigin(req);
  return `${proto}://${host}/api/health`;
}

export async function GET(req: NextRequest) {
  const configuredInstallerUrl =
    process.env.WINDOWS_INSTALLER_URL?.trim() ||
    process.env.NEXT_PUBLIC_WINDOWS_INSTALLER_URL?.trim();
  if (configuredInstallerUrl && /^https?:\/\//i.test(configuredInstallerUrl)) {
    return NextResponse.redirect(configuredInstallerUrl, 302);
  }

  const format = req.nextUrl.searchParams.get('format') ?? 'ps1';
  const scriptPath = resolveAgentScriptPath();
  if (!scriptPath) {
    return NextResponse.json(
      { message: 'Windows telemetry agent script is not available on this server.' },
      { status: 404 },
    );
  }

  if (format === 'cmd') {
    const { proto, host } = resolveRequestOrigin(req);
    const portalOrigin = `${proto}://${host}`;
    const healthUrl = resolveHealthUrl(req);
    const cmdContent = [
      '@echo off',
      'setlocal',
      'set "AGENT_DIR=%LOCALAPPDATA%\\Tekzow"',
      'set "AGENT_PS1=%AGENT_DIR%\\tekzow-agent.ps1"',
      'set "LAUNCHER_CMD=%AGENT_DIR%\\TekzowDesktop.cmd"',
      'if not exist "%AGENT_DIR%" mkdir "%AGENT_DIR%"',
      `echo Installing Tekzow Windows Desktop App from ${portalOrigin}...`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing -Uri '${portalOrigin}/api/agent/windows?format=ps1' -OutFile '%AGENT_PS1%'"`,
      'if errorlevel 1 (',
      '  echo Failed to download Tekzow Desktop Tracker. Check your internet connection.',
      '  pause',
      '  exit /b 1',
      ')',
      `> "%LAUNCHER_CMD%" echo @echo off`,
      `>> "%LAUNCHER_CMD%" echo setlocal`,
      `>> "%LAUNCHER_CMD%" echo set "AGENT_DIR=%%LOCALAPPDATA%%\\Tekzow"`,
      `>> "%LAUNCHER_CMD%" echo set "AGENT_PS1=%%AGENT_DIR%%\\tekzow-agent.ps1"`,
      `>> "%LAUNCHER_CMD%" echo powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%%AGENT_PS1%%','-BackendHealthUrl','${healthUrl}'; for ($i=0; $i -lt 12; $i++) { try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:43111/health' -TimeoutSec 1 -ErrorAction Stop; if ($r.ok) { break } } catch {}; Start-Sleep -Milliseconds 500 }"`,
      `>> "%LAUNCHER_CMD%" echo set "APP_URL=${portalOrigin}/employee"`,
      `>> "%LAUNCHER_CMD%" echo set "EDGE_EXE=%%ProgramFiles(x86)%%\\Microsoft\\Edge\\Application\\msedge.exe"`,
      `>> "%LAUNCHER_CMD%" echo if not exist "%%EDGE_EXE%%" set "EDGE_EXE=%%ProgramFiles%%\\Microsoft\\Edge\\Application\\msedge.exe"`,
      `>> "%LAUNCHER_CMD%" echo set "CHROME_EXE=%%ProgramFiles%%\\Google\\Chrome\\Application\\chrome.exe"`,
      `>> "%LAUNCHER_CMD%" echo if exist "%%EDGE_EXE%%" start "" "%%EDGE_EXE%%" --app="%%APP_URL%%" ^& exit /b 0`,
      `>> "%LAUNCHER_CMD%" echo if exist "%%CHROME_EXE%%" start "" "%%CHROME_EXE%%" --app="%%APP_URL%%" ^& exit /b 0`,
      `>> "%LAUNCHER_CMD%" echo start "" "%%APP_URL%%"`,
      'echo Registering employee-tracker:// launch protocol and shortcuts...',
      `reg add "HKCU\\Software\\Classes\\employee-tracker" /ve /d "URL:Tekzow Employee Tracker" /f >nul`,
      `reg add "HKCU\\Software\\Classes\\employee-tracker" /v "URL Protocol" /d "" /f >nul`,
      `reg add "HKCU\\Software\\Classes\\employee-tracker\\shell\\open\\command" /ve /d "\\"%LAUNCHER_CMD%\\" \\"%1\\"" /f >nul`,
      `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "TekzowWorkforceTracker" /t REG_SZ /d "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \\"%AGENT_PS1%\\" -BackendHealthUrl \\"${healthUrl}\\"" /f >nul`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) { $sc = $ws.CreateShortcut((Join-Path $dir 'Tekzow Workforce.lnk')); $sc.TargetPath = '%LAUNCHER_CMD%'; $sc.WorkingDirectory = '%AGENT_DIR%'; $sc.Description = 'Tekzow Employee Workforce Desktop'; $sc.Save() }"`,
      'echo Launching Tekzow Workforce Desktop...',
      'call "%LAUNCHER_CMD%"',
      'exit /b 0',
      '',
    ].join('\r\n');

    return new NextResponse(cmdContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="Tekzow-Windows-Installer.cmd"',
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
