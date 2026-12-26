'use client';

import { useQuery } from '@tanstack/react-query';
import { AuthUser } from '@tekzow/shared';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Loader2,
  MonitorCheck,
  RefreshCw,
  ShieldAlert,
  Square,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

export type InstallationState = 'NOT_VERIFIED' | 'INSTALLED_CONFIRMED' | 'INSTALLATION_UNKNOWN';
export type ProcessState = 'NOT_RUNNING' | 'STARTING' | 'RUNNING';
export type DesktopAuthState = 'SIGNED_OUT' | 'SIGNED_IN';
export type DesktopConnectionState = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED';
export type DesktopTrackingState =
  | 'STOPPED'
  | 'PERMISSION_REQUIRED'
  | 'TRACKING_ACTIVE'
  | 'TRACKING_ERROR';

interface NativeHandshakeResponse {
  ok: boolean;
  challenge?: string;
  source?: string;
  appId?: string;
  appVersion?: string;
  installationId?: string;
  processState?: string;
  authenticated?: boolean;
  employeeId?: string | null;
  deviceId?: string | null;
  backendConnected?: boolean;
  lastHeartbeatAt?: string | null;
  lastError?: string | null;
  collecting?: boolean;
  lifecycleState?: string;
  permissionLost?: boolean;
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

interface CheckResult {
  checkedAt: string;
  handshakeOk: boolean;
  authOk: boolean;
  deviceOk: boolean;
  heartbeatOk: boolean;
  summary: string;
  errorDetail: string | null;
}

interface DesktopTrackerBannerProps {
  externalOnline?: boolean;
  onOpenDevices?: () => void;
  compact?: boolean;
  fetchEmployeeStatus?: boolean;
}

const WINDOWS_INSTALLER_URL =
  process.env.NEXT_PUBLIC_WINDOWS_INSTALLER_URL?.trim() || '/api/agent/windows?format=exe';

const NATIVE_AGENT_PORTS = [43112, 43113, 43114, 43111] as const;

function createChallengeNonce(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `tkz-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function WindowsLogoIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M3 5.45 10.94 4.3v7.15H3V5.45Zm0 13.1 7.94 1.15v-7.05H3v5.9Zm8.86 1.28L21 21v-8.35h-9.14v7.18Zm0-15.66v7.28H21V3l-9.14 1.17Z" />
    </svg>
  );
}

export function DesktopTrackerBanner({
  onOpenDevices,
  compact = false,
  fetchEmployeeStatus = false,
}: DesktopTrackerBannerProps) {
  const [handshake, setHandshake] = useState<NativeHandshakeResponse | null>(null);
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [checking, setChecking] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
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
    refetchInterval: 15_000,
    retry: false,
  });

  const activeDevices = useMemo(
    () => (statusQuery.data?.devices ?? []).filter((d) => d.isActive && !d.revokedAt),
    [statusQuery.data?.devices],
  );
  const latestDevice = activeDevices[0] ?? null;
  const lastHeartbeatAt = handshake?.lastHeartbeatAt ?? latestDevice?.lastSeenAt ?? null;
  const backendHeartbeatFresh = useMemo(() => {
    if (!lastHeartbeatAt) return false;
    return Date.now() - new Date(lastHeartbeatAt).getTime() <= 120_000;
  }, [lastHeartbeatAt]);

  const previouslyRegistered = activeDevices.length > 0;
  const openSession = statusQuery.data?.openSession ?? null;

  const probeNativeDesktop = async (): Promise<NativeHandshakeResponse | null> => {
    const challenge = createChallengeNonce();
    for (const port of NATIVE_AGENT_PORTS) {
      try {
        const controller = new AbortController();
        const tid = window.setTimeout(() => controller.abort(), 1200);
        const res = await fetch(`http://127.0.0.1:${port}/handshake`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challenge }),
          signal: controller.signal,
        });
        window.clearTimeout(tid);
        if (!res.ok) continue;
        const json = (await res.json()) as NativeHandshakeResponse;
        const isAuthenticTauri =
          json.ok === true &&
          json.challenge === challenge &&
          json.source === 'tekzow-tauri-native' &&
          typeof json.installationId === 'string' &&
          json.installationId.length >= 16 &&
          typeof json.appVersion === 'string' &&
          json.appVersion.length > 0;

        if (!isAuthenticTauri) continue;

        setHandshake(json);
        setIsStarting(false);
        if (typeof window !== 'undefined') {
          (window as unknown as { __TEKZOW_NATIVE_PORT__?: number }).__TEKZOW_NATIVE_PORT__ = port;
          window.dispatchEvent(
            new CustomEvent('tekzow:agent-status', { detail: { online: true, port } }),
          );
        }
        return json;
      } catch {
        // try next candidate port
      }
    }

    setHandshake(null);
    if (typeof window !== 'undefined') {
      (window as unknown as { __TEKZOW_NATIVE_PORT__?: number }).__TEKZOW_NATIVE_PORT__ = undefined;
      window.dispatchEvent(new CustomEvent('tekzow:agent-status', { detail: { online: false } }));
    }
    return null;
  };

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await probeNativeDesktop();
    };
    void run();
    const id = window.setInterval(() => void run(), 10_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const installationState: InstallationState = useMemo(() => {
    if (handshake) return 'INSTALLED_CONFIRMED';
    if (previouslyRegistered) return 'INSTALLATION_UNKNOWN';
    return 'NOT_VERIFIED';
  }, [handshake, previouslyRegistered]);

  const processState: ProcessState = useMemo(() => {
    if (handshake) return 'RUNNING';
    if (isStarting) return 'STARTING';
    return 'NOT_RUNNING';
  }, [handshake, isStarting]);

  const authState: DesktopAuthState = useMemo(() => {
    if (!handshake?.authenticated) return 'SIGNED_OUT';
    if (
      meQuery.data?.employeeId &&
      handshake.employeeId &&
      handshake.employeeId !== meQuery.data.employeeId
    ) {
      return 'SIGNED_OUT';
    }
    return 'SIGNED_IN';
  }, [handshake, meQuery.data?.employeeId]);

  const connectionState: DesktopConnectionState = useMemo(() => {
    if (isStarting && !handshake) return 'CONNECTING';
    if (
      handshake &&
      authState === 'SIGNED_IN' &&
      (handshake.backendConnected || backendHeartbeatFresh)
    ) {
      return 'CONNECTED';
    }
    return 'DISCONNECTED';
  }, [isStarting, handshake, authState, backendHeartbeatFresh]);

  const trackingState: DesktopTrackingState = useMemo(() => {
    if (handshake?.permissionLost) return 'PERMISSION_REQUIRED';
    if (handshake?.lastError) return 'TRACKING_ERROR';
    if (
      connectionState === 'CONNECTED' &&
      openSession &&
      (handshake?.collecting || openSession.status === 'WORKING')
    ) {
      return 'TRACKING_ACTIVE';
    }
    return 'STOPPED';
  }, [handshake, connectionState, openSession]);

  // Only expose version when verified via authentic local desktop handshake
  const verifiedAppVersion =
    installationState === 'INSTALLED_CONFIRMED' ? (handshake?.appVersion ?? null) : null;

  const handleOpenDesktopApp = (action: 'open' | 'signin' | 'permissions' = 'open') => {
    setIsStarting(true);
    if (typeof window !== 'undefined') {
      window.location.href = `tekzow://${action}`;
    }
    window.setTimeout(() => {
      void probeNativeDesktop().then((res) => {
        if (!res) setIsStarting(false);
      });
    }, 3500);
  };

  const handleDownloadInstaller = async () => {
    setDownloading(true);
    setDownloadError(null);
    setShowInstructions(true);
    try {
      const checkUrl = WINDOWS_INSTALLER_URL.includes('?')
        ? `${WINDOWS_INSTALLER_URL}&check=1`
        : `${WINDOWS_INSTALLER_URL}?check=1`;
      const res = await fetch(checkUrl, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        available?: boolean;
        downloadUrl?: string;
        filename?: string;
        message?: string;
      };
      if (!res.ok || !data.available) {
        setDownloadError(
          data.message ||
            'Tekzow-Desktop-Setup.exe is not available for download yet. Please publish the Windows release.',
        );
        return;
      }
      const a = document.createElement('a');
      a.href = data.downloadUrl || WINDOWS_INSTALLER_URL;
      a.download = data.filename || 'Tekzow-Desktop-Setup.exe';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      setDownloadError('Unable to verify Windows installer availability. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCheckConnection = async () => {
    setChecking(true);
    try {
      const hs = await probeNativeDesktop();
      const handshakeOk = Boolean(hs?.ok);
      const authOk = Boolean(
        hs?.authenticated &&
          (!meQuery.data?.employeeId || !hs.employeeId || hs.employeeId === meQuery.data.employeeId),
      );
      let deviceOk = previouslyRegistered;
      let heartbeatOk = Boolean(hs?.backendConnected || backendHeartbeatFresh);
      let errorDetail: string | null = null;

      if (fetchEmployeeStatus && meQuery.data?.role === 'EMPLOYEE') {
        try {
          const st = await statusQuery.refetch();
          const devs = (st.data?.devices ?? []).filter(
            (d) => d.isActive && !d.revokedAt && d.platform === 'windows',
          );
          deviceOk = devs.length > 0;
          const latestSeen = devs[0]?.lastSeenAt ?? null;
          heartbeatOk = Boolean(
            hs?.backendConnected ||
              (latestSeen && Date.now() - new Date(latestSeen).getTime() <= 120_000),
          );
        } catch (err) {
          errorDetail = err instanceof ApiError ? err.message : 'Backend status check failed';
        }
      }

      if (!handshakeOk) {
        errorDetail =
          'Tekzow Desktop App is not responding on this workstation. Install or open the Tekzow Windows Desktop App.';
      } else if (hs?.permissionLost) {
        errorDetail = 'Input monitoring permission is required in the desktop app.';
      } else if (!authOk) {
        errorDetail = 'Desktop app is running, but you need to sign in with your employee account.';
      } else if (fetchEmployeeStatus && !deviceOk) {
        errorDetail = 'Desktop app is not registered as an active device for this employee yet.';
      } else if (!heartbeatOk) {
        errorDetail = 'Desktop app is running, but cannot reach the production backend.';
      }

      const summary =
        handshakeOk && authOk && heartbeatOk
          ? `Connected${hs?.appVersion ? ` (v${hs.appVersion})` : ''}${latestDevice ? ` · ${latestDevice.deviceName}` : ''}`
          : 'Not connected';

      setCheckResult({
        checkedAt: new Date().toISOString(),
        handshakeOk,
        authOk,
        deviceOk,
        heartbeatOk,
        summary,
        errorDetail,
      });
    } finally {
      setChecking(false);
    }
  };

  if (compact) return null;

  const isFullyConnected =
    installationState === 'INSTALLED_CONFIRMED' &&
    processState === 'RUNNING' &&
    connectionState === 'CONNECTED';

  if (isFullyConnected && !checkResult?.errorDetail) {
    return (
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#2563EB] text-white shrink-0">
            <WindowsLogoIcon className="h-3.5 w-3.5" />
          </span>
          <span className="font-semibold text-[var(--text-primary)] whitespace-nowrap">
            Tekzow Desktop App
          </span>
          <Badge tone="emerald">
            <MonitorCheck className="h-3 w-3 mr-1" />
            Installed{verifiedAppVersion ? ` v${verifiedAppVersion}` : ''}
          </Badge>
          <Badge tone="emerald">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 mr-1.5" />
            Connected
          </Badge>
          {trackingState === 'TRACKING_ACTIVE' ? (
            <Badge tone="cyan">
              <Activity className="h-3 w-3 mr-1" />
              Tracking Active
            </Badge>
          ) : trackingState === 'PERMISSION_REQUIRED' ? (
            <Badge tone="rose">
              <ShieldAlert className="h-3 w-3 mr-1" />
              Permission Required
            </Badge>
          ) : (
            <Badge tone="neutral">
              <Square className="h-3 w-3 mr-1" />
              Tracking Stopped
            </Badge>
          )}
          {latestDevice && (
            <span className="hidden lg:inline text-[11px] text-[var(--text-secondary)] truncate">
              {latestDevice.deviceName}
              {lastHeartbeatAt ? ` · Last heartbeat ${formatIstTimestamp(lastHeartbeatAt)}` : ''}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="secondary"
            disabled={checking}
            onClick={() => void handleCheckConnection()}
          >
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Check Connection
          </Button>
          {onOpenDevices && (
            <Button size="sm" variant="secondary" onClick={onOpenDevices}>
              Device Setup
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (minimized) {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <WindowsLogoIcon className="h-3.5 w-3.5 text-[#2563EB]" />
          <span className="font-semibold text-[var(--text-primary)]">Tekzow Desktop App</span>
          <Badge tone={installationState === 'NOT_VERIFIED' ? 'rose' : 'amber'}>
            {installationState === 'INSTALLED_CONFIRMED'
              ? `Installed${verifiedAppVersion ? ` v${verifiedAppVersion}` : ''}`
              : installationState === 'INSTALLATION_UNKNOWN'
                ? 'Previously Registered'
                : 'Not Detected'}
          </Badge>
          <Badge tone={connectionState === 'CONNECTED' ? 'emerald' : 'neutral'}>
            {connectionState}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setMinimized(false)}>
            Expand
          </Button>
        </div>
      </div>
    );
  }

  const installBadge =
    installationState === 'INSTALLED_CONFIRMED'
      ? {
          label: `Installed${verifiedAppVersion ? ` v${verifiedAppVersion}` : ''}`,
          tone: 'emerald' as const,
        }
      : installationState === 'INSTALLATION_UNKNOWN'
        ? { label: 'Installed · Not Running', tone: 'amber' as const }
        : { label: 'Not Installed', tone: 'rose' as const };

  const processBadge =
    processState === 'RUNNING'
      ? { label: 'Running', tone: 'emerald' as const }
      : processState === 'STARTING'
        ? { label: 'Starting…', tone: 'cyan' as const }
        : { label: 'Not Running', tone: 'neutral' as const };

  const connectionBadge =
    connectionState === 'CONNECTING'
      ? { label: 'Connecting…', tone: 'cyan' as const }
      : connectionState === 'CONNECTED'
        ? { label: 'Connected', tone: 'emerald' as const }
        : processState === 'RUNNING' && authState === 'SIGNED_OUT'
          ? { label: 'Sign-In Required', tone: 'amber' as const }
          : processState === 'RUNNING'
            ? { label: 'Backend Disconnected', tone: 'amber' as const }
            : { label: 'Disconnected', tone: 'neutral' as const };

  const statusDescription = (() => {
    if (processState === 'STARTING') {
      return 'Launching Tekzow Desktop App and waiting for the authenticated local handshake…';
    }
    if (trackingState === 'PERMISSION_REQUIRED') {
      return 'Input monitoring permission is required before activity can be tracked. Open the desktop app to grant permission.';
    }
    if (processState === 'RUNNING' && authState === 'SIGNED_OUT') {
      return 'Tekzow Desktop App is running on this machine, but you are not signed in to it with this employee account.';
    }
    if (processState === 'RUNNING' && connectionState === 'DISCONNECTED') {
      return `Tekzow Desktop App is running locally, but cannot confirm a live backend connection${lastHeartbeatAt ? ` (last heartbeat ${formatIstTimestamp(lastHeartbeatAt)})` : ''}.`;
    }
    if (installationState === 'INSTALLATION_UNKNOWN') {
      return `This account has a previously registered device (${latestDevice?.deviceName ?? 'Windows PC'}), but the desktop app is not currently running on this workstation.`;
    }
    return 'No running Tekzow Desktop App was detected on this workstation. Download and install the Windows desktop application to enable attendance and system-wide activity tracking.';
  })();

  return (
    <Card className="mb-5 p-4 text-xs">
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2563EB] text-white shrink-0">
              <WindowsLogoIcon className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-[var(--text-primary)] whitespace-nowrap">
              Tekzow Desktop App
            </span>
            <Badge tone={installBadge.tone}>{installBadge.label}</Badge>
            <Badge tone={processBadge.tone}>{processBadge.label}</Badge>
            <Badge tone={connectionBadge.tone}>
              {connectionState === 'DISCONNECTED' && <WifiOff className="h-3 w-3 mr-1" />}
              {trackingState === 'PERMISSION_REQUIRED' && <ShieldAlert className="h-3 w-3 mr-1" />}
              {connectionState === 'CONNECTING' && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
              {connectionBadge.label}
            </Badge>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {statusDescription}
          </p>
          {checkResult?.errorDetail && (
            <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{checkResult.errorDetail}</span>
            </div>
          )}
          {downloadError && (
            <div className="flex items-center gap-1.5 text-[11px] text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{downloadError}</span>
            </div>
          )}
          {checkResult && !checkResult.errorDetail && (
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{checkResult.summary}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {installationState !== 'INSTALLED_CONFIRMED' && (
            <Button
              size="sm"
              variant="primary"
              disabled={downloading}
              onClick={() => void handleDownloadInstaller()}
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {downloading ? 'Checking Installer...' : 'Download for Windows'}
            </Button>
          )}

          {processState !== 'RUNNING' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                handleOpenDesktopApp(
                  trackingState === 'PERMISSION_REQUIRED' ? 'permissions' : 'open',
                )
              }
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open Desktop App
            </Button>
          )}

          <Button
            size="sm"
            variant="secondary"
            disabled={checking}
            onClick={() => void handleCheckConnection()}
          >
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Check Connection
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShowInstructions((v) => !v)}
          >
            {showInstructions ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Hide Instructions
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Installation Instructions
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
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showInstructions && (
        <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-4 gap-2.5 text-[11px] text-[var(--text-secondary)]">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">1. Download</div>
            Click <strong>Download for Windows</strong> to save the Windows installer.
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">2. Install</div>
            Run the installer to install Tekzow Workforce, Start Menu shortcuts, and the <code>tekzow://</code> protocol.
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">3. Sign In</div>
            Open the desktop app and sign in with your Employee Portal email and password.
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">4. Clock In</div>
            Tracking starts only after clock-in and permission approval, and stops at clock-out.
          </div>
        </div>
      )}
    </Card>
  );
}
