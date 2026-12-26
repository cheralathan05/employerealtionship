import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_GITHUB_RELEASE_URL =
  'https://github.com/cheralathan05/employerealtionship/releases/latest/download/Tekzow-Desktop-Setup.exe';
const EXPECTED_DESKTOP_VERSION = process.env.WINDOWS_INSTALLER_VERSION?.trim() || '1.1.5';

function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function resolveBundledInstallerPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'downloads', 'Tekzow-Desktop-Setup.exe'),
    path.resolve(process.cwd(), 'public', 'downloads', 'Tekzow-Setup.exe'),
    path.resolve(process.cwd(), 'apps', 'admin', 'public', 'downloads', 'Tekzow-Desktop-Setup.exe'),
    path.resolve(process.cwd(), 'apps', 'admin', 'public', 'downloads', 'Tekzow-Setup.exe'),
    path.resolve(
      process.cwd(),
      '..',
      'desktop',
      'src-tauri',
      'target',
      'release',
      'bundle',
      'nsis',
      'Tekzow Desktop_1.0.0_x64-setup.exe',
    ),
    path.resolve(
      process.cwd(),
      'apps',
      'desktop',
      'src-tauri',
      'target',
      'release',
      'bundle',
      'nsis',
      'Tekzow Desktop_1.0.0_x64-setup.exe',
    ),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function probeRemoteInstaller(url: string): Promise<{
  available: boolean;
  contentLength: number | null;
}> {
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (!res.ok) {
      return { available: false, contentLength: null };
    }
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    // Reject HTML error pages or PowerShell text responses
    if (ct.includes('text/html') || ct.includes('text/plain')) {
      return { available: false, contentLength: null };
    }
    const rawLen = res.headers.get('content-length');
    const contentLength = rawLen ? Number(rawLen) : null;
    return { available: true, contentLength: Number.isFinite(contentLength) ? contentLength : null };
  } catch {
    return { available: false, contentLength: null };
  }
}

export async function GET(req: NextRequest) {
  const isCheck = req.nextUrl.searchParams.get('check') === '1';
  const configuredUrl =
    process.env.WINDOWS_INSTALLER_URL?.trim() ||
    process.env.NEXT_PUBLIC_WINDOWS_INSTALLER_URL?.trim() ||
    '';

  const bundledPath = resolveBundledInstallerPath();
  if (bundledPath) {
    if (isCheck) {
      const stat = await fs.promises.stat(bundledPath);
      return NextResponse.json({
        available: true,
        source: 'bundled',
        filename: 'Tekzow-Desktop-Setup.exe',
        version: EXPECTED_DESKTOP_VERSION,
        sizeBytes: stat.size,
        downloadUrl: '/api/agent/windows?format=exe',
      });
    }
    const buf = await fs.promises.readFile(bundledPath);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.microsoft.portable-executable',
        'Content-Disposition': 'attachment; filename="Tekzow-Desktop-Setup.exe"',
        'Content-Length': String(buf.length),
        'Cache-Control': 'no-store',
      },
    });
  }

  const allowConfigured =
    Boolean(configuredUrl) &&
    /^https?:\/\//i.test(configuredUrl) &&
    !(process.env.NODE_ENV === 'production' && isLocalhostUrl(configuredUrl));
  const candidateUrl = allowConfigured ? configuredUrl : DEFAULT_GITHUB_RELEASE_URL;

  const probe = await probeRemoteInstaller(candidateUrl);
  if (probe.available) {
    if (isCheck) {
      return NextResponse.json({
        available: true,
        source: configuredUrl ? 'configured-release' : 'github-release',
        filename: 'Tekzow-Desktop-Setup.exe',
        version: EXPECTED_DESKTOP_VERSION,
        sizeBytes: probe.contentLength,
        downloadUrl: candidateUrl,
      });
    }
    return NextResponse.redirect(candidateUrl, 302);
  }

  if (isCheck) {
    return NextResponse.json(
      {
        available: false,
        version: EXPECTED_DESKTOP_VERSION,
        message:
          'Tekzow-Desktop-Setup.exe is not published to Releases yet. Run the "Build Windows Desktop Installer" GitHub Actions workflow or build locally with MSVC.',
      },
      { status: 503 },
    );
  }

  return NextResponse.json(
    {
      available: false,
      message:
        'Tekzow Windows Desktop installer (.exe) is not available yet. Please publish a release via GitHub Actions or set WINDOWS_INSTALLER_URL.',
    },
    { status: 503 },
  );
}
