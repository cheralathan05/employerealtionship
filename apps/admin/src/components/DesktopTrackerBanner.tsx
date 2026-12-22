'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  MonitorCheck,
  RefreshCw,
  ShieldAlert,
  Square,
  WifiOff,
  X,
} from 'lucide-react';
import { AuthUser } from '@tekzow/shared';
import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

export type DesktopBannerState =
  | 'UNKNOWN'
  | 'DOWNLOAD_STARTED'
  | 'INSTALLED_NOT_RUNNING'
  | 'SIGNED_OUT'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'PERMISSION_REQUIRED'
  | 'CLOCKED_OUT'
  | 'UPDATE_AVAILABLE';

interface AgentHealthResponse {
  ok: boolean;
  source?: string;
  collecting?: boolean;
  lifecycleState?: string;
  permissionLost?: boolean;
  appVersion?: string;
}

interface TrackingStatusResponse {
  openSession?: {
    id: string;
    status: string;
    clockInAt: string;
  } | null;
  devices?: Array<{
    id: string;
    deviceName: string;
    platform: string;
    appVersion: string | null;
    lastSeenAt: string | null;
    isActive: boolean;
    revokedAt: string | null;
  }>;
}

interface DesktopTrackerBannerProps {
  /** Optional external agent state when parent already polls 127.0.0.1:43111 */
  externalOnline?: boolean;
  /** Optional callback to navigate to the Devices/Setup view */
  onOpenDevices?: () => void;
  /** Optional compact mode for full-height routes like chat */
  compact?: boolean;
  /** Whether to query /tracking/my-status for authenticated backend heartbeat */
  fetchEmployeeStatus?: boolean;
}

const LATEST_DESKTOP_VERSION =
  process.env.NEXT_PUBLIC_DESKTOP_LATEST_VERSION?.trim() || '1.0.0';
const WINDOWS_INSTALLER_URL =
  process.env.NEXT_PUBLIC_WINDOWS_INSTALLER_URL?.trim() || '/api/agent/windows?format=cmd';

function WindowsLogoIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 5.45 10.94 4.3v7.15H3V5.45Zm0 13.1 7.94 1.15v-7.05H3v5.9Zm8.86 1.28L21 21v-8.35h-9.14v7.18Zm0-15.66v7.28H21V3l-9.14 1.17Z" />
    </svg>
  );
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export function DesktopTrackerBanner({
  externalOnline,
  onOpenDevices,
  compact = false,
  fetchEmployeeStatus = false,
}: DesktopTrackerBannerProps) {
  const [agentHealth, setAgentHealth] = useState<AgentHealthResponse | null>(null);
  const [everConnected, setEverConnected] = useState<boolean>(false);
  const [downloadStarted, setDownloadStarted] = useState<boolean>(false);
  const [protocolPrompted, setProtocolPrompted] = useState<boolean>(false);
  const [showInstructions, setShowInstructions] = useState<boolean>(false);
  const [minimized, setMinimized] = useState<boolean>(false);

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<AuthUser>('/auth/me'),
    enabled: fetchEmployeeStatus,
    retry: (failureCount, err) => {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) return false;
      return failureCount < 1;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const statusQuery = useQuery({
    queryKey: ['desktop-banner-tracking-status'],
    queryFn: () => apiFetch<TrackingStatusResponse>('/tracking/my-status'),
    enabled: fetchEmployeeStatus && meQuery.data?.role === 'EMPLOYEE',
    refetchInterval: 20_000,
    retry: false,
  });

  const activeDevices = useMemo(
    () =>
      (statusQuery.data?.devices ?? []).filter(
        (d) => d.isActive && !d.revokedAt && d.platform === 'windows',
      ),
    [statusQuery.data?.devices],
  );
  const latestDevice = activeDevices[0] ?? null;
  const lastHeartbeatAt = latestDevice?.lastSeenAt ?? null;
  const backendHeartbeatFresh = useMemo(() => {
    if (!lastHeartbeatAt) return false;
    const ageMs = Date.now() - new Date(lastHeartbeatAt).getTime();
    return ageMs <= 120_000;
  }, [lastHeartbeatAt]);

  const shouldProbeLocalAgent = Boolean(
    agentHealth?.ok ||
      downloadStarted ||
      protocolPrompted ||
      backendHeartbeatFresh ||
      (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window),
  );

  const probeOnce = async () => {
    try {
      const controller = new AbortController();
      const tid = window.setTimeout(() => controller.abort(), 1200);
      const res = await fetch('http://127.0.0.1:43111/health', { signal: controller.signal });
      window.clearTimeout(tid);
      if (res.ok) {
        const json = (await res.json()) as AgentHealthResponse;
        setAgentHealth(json);
        setEverConnected(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tekzow:agent-status', { detail: { online: true } }));
        }
        return true;
      }
      setAgentHealth(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tekzow:agent-status', { detail: { online: false } }));
      }
      return false;
    } catch {
      setAgentHealth(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tekzow:agent-status', { detail: { online: false } }));
      }
      return false;
    }
  };

  useEffect(() => {
    if (!shouldProbeLocalAgent) return;
    let active = true;
    const run = async () => {
      if (!active) return;
      await probeOnce();
    };
    void run();
    const id = window.setInterval(() => void run(), 15_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [shouldProbeLocalAgent]);

  const localOnline = Boolean(
    typeof externalOnline === 'boolean' ? externalOnline || agentHealth?.ok : agentHealth?.ok,
  );

  const installedOnBackend = activeDevices.length > 0;
  const installedVersion = agentHealth?.appVersion || latestDevice?.appVersion || null;
  const updateAvailable = Boolean(
    installedVersion && compareSemver(installedVersion, LATEST_DESKTOP_VERSION) < 0,
  );

  const openSession = statusQuery.data?.openSession ?? null;

  const bannerState: DesktopBannerState = useMemo(() => {
    if (agentHealth?.permissionLost) return 'PERMISSION_REQUIRED';
    if (localOnline) {
      if (updateAvailable) return 'UPDATE_AVAILABLE';
      if (fetchEmployeeStatus && !backendHeartbeatFresh && !installedOnBackend) {
        return 'SIGNED_OUT';
      }
      if (fetchEmployeeStatus && statusQuery.isSuccess && !openSession) {
        return 'CLOCKED_OUT';
      }
      return 'CONNECTED';
    }
    if (everConnected || backendHeartbeatFresh) return 'DISCONNECTED';
    if (installedOnBackend) return 'INSTALLED_NOT_RUNNING';
    if (downloadStarted) return 'DOWNLOAD_STARTED';
    return 'UNKNOWN';
  }, [
    agentHealth?.permissionLost,
    localOnline,
    updateAvailable,
    fetchEmployeeStatus,
    backendHeartbeatFresh,
    installedOnBackend,
    statusQuery.isSuccess,
    openSession,
    everConnected,
    downloadStarted,
  ]);

  const handleDownloadClick = () => {
    setDownloadStarted(true);
    setShowInstructions(true);
  };

  const handleOpenDesktopApp = (action: 'open' | 'signin' | 'permissions' = 'open') => {
    setProtocolPrompted(true);
    if (typeof window !== 'undefined') {
      window.location.href = `employee-tracker://${action}`;
    }
  };

  if (compact) return null;

  // Compact banner once connected (or clocked out with tracker ready)
  if (bannerState === 'CONNECTED' || bannerState === 'CLOCKED_OUT') {
    const isStopped = bannerState === 'CLOCKED_OUT';
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs shadow-[3px_3px_0_var(--shadow-ink)]">
        <div className="flex flex-wrap items-center gap-2.5">
          {isStopped ? (
            <Square className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          ) : (
            <MonitorCheck className="h-4 w-4 text-emerald-500 shrink-0" />
          )}
          <WindowsLogoIcon className="h-3.5 w-3.5 text-[#2563EB] shrink-0" />
          <span className="font-semibold text-[var(--text-primary)]">
            Tekzow Windows Desktop App
          </span>
          {isStopped ? (
            <Badge tone="neutral">Tracking Stopped</Badge>
          ) : (
            <Badge tone="emerald">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 mr-1" />
              Connected
            </Badge>
          )}
          <span className="hidden md:inline text-[11px] text-[var(--text-secondary)]">
            {isStopped
              ? 'Clock in to start activity tracking. Tracking stops immediately at clock-out.'
              : 'System-wide keyboard, mouse, click, scroll, and app tracking synchronized.'}
          </span>
        </div>
        {onOpenDevices && (
          <Button size="sm" variant="secondary" onClick={onOpenDevices}>
            Device &amp; Diagnostics
          </Button>
        )}
      </div>
    );
  }

  if (minimized) {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-4 py-2 text-xs shadow-[2px_2px_0_var(--shadow-ink)]">
        <div className="flex items-center gap-2">
          <WindowsLogoIcon className="h-3.5 w-3.5 text-[#2563EB]" />
          <span className="font-semibold text-[var(--text-primary)]">
            Tekzow Windows Desktop App
          </span>
          <Badge tone={bannerState === 'DISCONNECTED' ? 'amber' : 'rose'}>
            {bannerState === 'DISCONNECTED' ? 'Disconnected' : 'Not Connected'}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={WINDOWS_INSTALLER_URL}
            download="tekzow-windows-installer.cmd"
            onClick={handleDownloadClick}
            className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#0a0a0a] bg-[#8BAC0F] px-2.5 py-1 text-[11px] font-bold text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a]"
          >
            <Download className="h-3 w-3" />
            Download for Windows
          </a>
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
          >
            Expand
          </button>
        </div>
      </div>
    );
  }

  const statusMeta: Record<
    Exclude<DesktopBannerState, 'CONNECTED' | 'CLOCKED_OUT'>,
    { badgeLabel: string; badgeTone: 'amber' | 'rose' | 'cyan' | 'neutral'; message: string }
  > = {
    UNKNOWN: {
      badgeLabel: 'Not Installed / Not Detected',
      badgeTone: 'rose',
      message:
        'Install the Windows desktop app to start tracking your work activity. Without the desktop tracker, this website cannot detect keyboard, mouse, or activity in other applications.',
    },
    DOWNLOAD_STARTED: {
      badgeLabel: 'Download Started',
      badgeTone: 'cyan',
      message:
        'Run the downloaded Windows installer, sign in with your existing Tekzow employee account, and click Open Desktop App once installed.',
    },
    INSTALLED_NOT_RUNNING: {
      badgeLabel: 'Installed · Not Running',
      badgeTone: 'amber',
      message:
        'Your Windows desktop app is registered but not currently running. Open the desktop app so activity in other applications can be tracked after clock-in.',
    },
    SIGNED_OUT: {
      badgeLabel: 'Signed Out',
      badgeTone: 'amber',
      message:
        'The desktop app is running but not signed in to this employee account. Sign in with your existing Employee Portal credentials to verify connection.',
    },
    DISCONNECTED: {
      badgeLabel: 'Tracker Disconnected',
      badgeTone: 'amber',
      message: `The desktop tracker lost connection${lastHeartbeatAt ? ` (last connected ${formatIstTimestamp(lastHeartbeatAt)})` : ''}. While disconnected, the website cannot detect activity in other applications.`,
    },
    PERMISSION_REQUIRED: {
      badgeLabel: 'Permissions Required',
      badgeTone: 'rose',
      message:
        'Input monitoring permissions are required before work activity can be tracked. Open the desktop app to grant the required permissions.',
    },
    UPDATE_AVAILABLE: {
      badgeLabel: `Update Available (v${LATEST_DESKTOP_VERSION})`,
      badgeTone: 'cyan',
      message:
        'A newer Windows desktop installer is available. Download and install the update to keep tracking and synchronization up to date.',
    },
  };

  const meta = statusMeta[bannerState];

  return (
    <Card className="mb-5 p-4 border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] shadow-[4px_4px_0_var(--shadow-ink)] text-xs transition-all">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[#0a0a0a] bg-[#2563EB] text-white shrink-0">
              <WindowsLogoIcon className="h-3.5 w-3.5" />
            </span>
            <span className="font-display text-sm font-bold text-[var(--text-primary)]">
              Tekzow Windows Desktop App
            </span>
            <Badge tone={meta.badgeTone}>
              {bannerState === 'DISCONNECTED' && <WifiOff className="h-3 w-3 mr-1" />}
              {bannerState === 'PERMISSION_REQUIRED' && <ShieldAlert className="h-3 w-3 mr-1" />}
              {bannerState === 'UPDATE_AVAILABLE' && <AlertTriangle className="h-3 w-3 mr-1" />}
              {meta.badgeLabel}
            </Badge>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">{meta.message}</p>
          {protocolPrompted && !localOnline && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              If the desktop app did not open automatically, run the Windows installer below and sign in with your existing employee account.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(bannerState === 'UNKNOWN' ||
            bannerState === 'DOWNLOAD_STARTED' ||
            bannerState === 'UPDATE_AVAILABLE') && (
            <a
              href={WINDOWS_INSTALLER_URL}
              download="tekzow-windows-installer.cmd"
              onClick={handleDownloadClick}
              className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#0a0a0a] bg-[#8BAC0F] px-3 py-1.5 text-xs font-bold text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a] hover:-translate-y-0.5 transition-transform"
            >
              <Download className="h-3.5 w-3.5" />
              {bannerState === 'UPDATE_AVAILABLE'
                ? 'Update Desktop App'
                : 'Download for Windows'}
            </a>
          )}

          {(bannerState === 'DOWNLOAD_STARTED' ||
            bannerState === 'INSTALLED_NOT_RUNNING') && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => handleOpenDesktopApp('open')}
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open Desktop App
            </Button>
          )}

          {bannerState === 'SIGNED_OUT' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => handleOpenDesktopApp('signin')}
            >
              <ExternalLink className="h-3.5 w-3.5" /> Sign in to Desktop App
            </Button>
          )}

          {bannerState === 'DISCONNECTED' && (
            <>
              <Button
                size="sm"
                variant="primary"
                onClick={() => handleOpenDesktopApp('open')}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reconnect Desktop App
              </Button>
              <a
                href={WINDOWS_INSTALLER_URL}
                download="tekzow-windows-installer.cmd"
                onClick={handleDownloadClick}
                className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
              >
                <Download className="h-3.5 w-3.5" /> Reinstall
              </a>
            </>
          )}

          {bannerState === 'PERMISSION_REQUIRED' && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => handleOpenDesktopApp('permissions')}
            >
              <ShieldAlert className="h-3.5 w-3.5" /> Grant Permissions in Desktop App
            </Button>
          )}

          <Button
            size="sm"
            variant="secondary"
            onClick={() => void probeOnce()}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Check Connection
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShowInstructions((v) => !v)}
          >
            {showInstructions ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Hide Steps
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Instructions
              </>
            )}
          </Button>

          {onOpenDevices && (
            <Button size="sm" variant="secondary" onClick={onOpenDevices}>
              Device Setup
            </Button>
          )}

          <button
            type="button"
            title="Minimize banner"
            aria-label="Minimize banner"
            onClick={() => setMinimized(true)}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] hover:border-[var(--border-ink)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showInstructions && (
        <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-4 gap-2.5 text-[11px] text-[var(--text-secondary)]">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">
              1. Download
            </div>
            Click <strong>Download for Windows</strong> to save the latest Windows installer.
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">
              2. Run Installer
            </div>
            Run the downloaded file to install the desktop tracker on Windows.
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">
              3. Sign In
            </div>
            Open the desktop app and sign in with your existing Employee Portal email and password.
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">
              4. Clock In
            </div>
            Tracking starts only after you clock in and grant permissions, and stops at clock-out.
          </div>
        </div>
      )}
    </Card>
  );
}
