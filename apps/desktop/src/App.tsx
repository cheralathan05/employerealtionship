import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthUser, ConnectionState, WS_EVENTS } from '@tekzow/shared';
import {
  Activity,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  HelpCircle,
  Laptop,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { toast } from 'sonner';
import { AuthScreens } from './components/AuthScreens';
import { OnboardingState, OnboardingWizard } from './components/OnboardingWizard';
import {
  AnalyticsView,
  AttendanceView,
  CorrectionsView,
  DashboardPayload,
  DevicesView,
  NotificationsView,
  OverviewView,
  PortalTab,
  PrivacyView,
  SessionsView,
  SettingsView,
  SupportView,
} from './components/PortalViews';
import { Badge, Button, Card, ErrorState } from './components/ui';
import { DEFAULT_API_BASE, desktopFetch } from './lib/desktop-api';
import {
  acknowledgeOfflineBatches,
  clearSecureSession,
  drainSystemEvents,
  enqueueOfflineBatch,
  getHardwareInventory,
  getMonitoringCapabilities,
  getMonitoringDiagnostics,
  getOfflineQueue,
  getSystemTelemetry,
  HardwareInventorySnapshot,
  HardwareTelemetrySample,
  isTauriRuntime,
  loadPortalUrl,
  loadSecureSession,
  MonitoringCapabilityReport,
  MonitoringDiagnosticsSnapshot,
  QueuedActivityBatch,
  sampleActivitySnapshot,
  sampleHardwareTelemetry,
  savePortalUrl,
  saveSecureSession,
  SecureAuthVault,
  setCollectorBreakState,
  startActivityCollector,
  stopActivityCollector,
  syncAgentRuntimeState,
} from './lib/tauri-bridge';

function createBatchId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `batch-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const NAV_ITEMS: Array<{
  id: PortalTab;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', breadcrumb: 'Workspace Overview', icon: LayoutDashboard },
  { id: 'attendance', label: 'My Attendance', breadcrumb: 'Attendance & Calendar', icon: Calendar },
  { id: 'sessions', label: 'My Work Sessions', breadcrumb: 'Session History', icon: Clock },
  { id: 'analytics', label: 'My Analytics', breadcrumb: 'Personal Insights', icon: BarChart3 },
  { id: 'devices', label: 'My Devices', breadcrumb: 'Registered Devices', icon: Laptop },
  { id: 'notifications', label: 'Notifications', breadcrumb: 'Alerts & Activity', icon: Bell },
  { id: 'privacy', label: 'Privacy & Monitoring', breadcrumb: 'Trust & Privacy', icon: ShieldCheck },
  { id: 'support', label: 'Help & Support', breadcrumb: 'Support Requests', icon: HelpCircle },
  { id: 'settings', label: 'Settings', breadcrumb: 'Profile & Sync', icon: Settings },
];

export default function App() {
  const queryClient = useQueryClient();

  // Session & device vault
  const [vault, setVault] = useState<SecureAuthVault | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hydrating, setHydrating] = useState(true);
  const [deviceCache, setDeviceCache] = useState<{
    deviceId: string | null;
    deviceCredential: string | null;
    deviceName: string | null;
  }>({ deviceId: null, deviceCredential: null, deviceName: null });

  // Layout & UI state
  const [tab, setTab] = useState<PortalTab>(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#session=')) {
      return 'sessions';
    }
    return 'overview';
  });
  const [selectedSessionId, setSelectedSessionIdState] = useState<string | null>(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#session=')) {
      return window.location.hash.slice('#session='.length) || null;
    }
    return null;
  });
  const setSelectedSessionId = useCallback((id: string | null) => {
    setSelectedSessionIdState(id);
    if (typeof window !== 'undefined') {
      if (id) {
        window.history.replaceState(null, '', `#session=${id}`);
      } else if (window.location.hash.startsWith('#session=')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, []);
  const handleInspectSession = useCallback(
    (id: string) => {
      setSelectedSessionId(id);
      setTab('sessions');
    },
    [setSelectedSessionId],
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  // Tracking, connectivity & sync state
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [syncState, setSyncState] = useState<ConnectionState>('CONNECTED');
  const [pendingQueue, setPendingQueue] = useState<QueuedActivityBatch[]>([]);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [breakNote, setBreakNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [hwInventory, setHwInventory] = useState<HardwareInventorySnapshot | null>(null);
  const [hwTelemetry, setHwTelemetry] = useState<HardwareTelemetrySample | null>(null);
  const [hwCapabilities, setHwCapabilities] = useState<MonitoringCapabilityReport[]>([]);
  const [hwDiagnostics, setHwDiagnostics] = useState<MonitoringDiagnosticsSnapshot | null>(null);
  const [backendLatencyMs, setBackendLatencyMs] = useState<number | null>(null);
  const [completedSummary, setCompletedSummary] = useState<{
    elapsedSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    targetCompletionPercent: number;
  } | null>(null);

  // Sync backoff ref
  const syncAttemptRef = useRef(0);
  const syncingRef = useRef(false);

  // Monotonic timers (1-second ticker)
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Apply root theme class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('theme-light');
    } else {
      root.classList.remove('theme-light');
    }
  }, [theme]);

  // Browser online/offline listeners
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => {
      setOnline(false);
      setSyncState('OFFLINE');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Tauri Desktop Portal Parity: when running inside the native Tauri shell,
  // load the full Tekzow Web Portal (Admin & Employee) while keeping the native
  // Win32 tracker & system tray active in the background.
  useEffect(() => {
    if (!isTauriRuntime() || typeof window === 'undefined') return;
    if (window.location.search.includes('standalone=1')) return;
    let cancelled = false;
    (async () => {
      const envMeta = (import.meta as { env?: { DEV?: boolean; VITE_PORTAL_URL?: string } }).env;
      const prodPortalUrl = (
        envMeta?.VITE_PORTAL_URL?.trim() || 'https://employerealtionship-2.onrender.com'
      ).replace(/\/+$/, '');
      const saved = await loadPortalUrl();
      const isSavedLocal = Boolean(
        saved && (saved.includes('localhost') || saved.includes('127.0.0.1')),
      );
      const candidates =
        saved && (envMeta?.DEV || !isSavedLocal)
          ? [saved]
          : envMeta?.DEV
            ? ['http://localhost:3000', prodPortalUrl]
            : [prodPortalUrl];
      for (const base of candidates) {
        const clean = base.replace(/\/+$/, '');
        try {
          const controller = new AbortController();
          const tid = window.setTimeout(() => controller.abort(), 3500);
          const res = await fetch(`${clean}/api/health`, {
            method: 'GET',
            signal: controller.signal,
          });
          window.clearTimeout(tid);
          if (res.ok && !cancelled) {
            await savePortalUrl(clean);
            window.location.replace(clean);
            return;
          }
        } catch {
          // Try next candidate or stay in offline-capable Desktop shell
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Restore vault on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await loadSecureSession();
        if (stored?.deviceId) {
          setDeviceCache({
            deviceId: stored.deviceId,
            deviceCredential: stored.deviceCredential,
            deviceName: stored.deviceName,
          });
        }
        if (stored?.accessToken) {
          setVault(stored);
          try {
            const me = await desktopFetch<{ user: AuthUser }>('/auth/me');
            if (active && me.user.role === 'EMPLOYEE' && me.user.isActive) {
              setUser(me.user);
            } else if (active) {
              await clearSecureSession();
              setVault(null);
            }
          } catch {
            // Keep existing vault only if offline? If auth expired/invalid, require sign-in cleanly
            if (active && navigator.onLine) {
              await clearSecureSession();
              setVault(null);
            }
          }
        }
        const q = await getOfflineQueue();
        if (active) setPendingQueue(q);
      } finally {
        if (active) setHydrating(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Onboarding state query
  const onboardingQuery = useQuery<OnboardingState>({
    queryKey: ['emp-onboarding', user?.id],
    enabled: Boolean(user && vault?.accessToken),
    queryFn: () => desktopFetch<OnboardingState>('/employee/onboarding'),
  });

  // Registered devices query (always check active device status)
  const devicesQuery = useQuery<DashboardPayload['devices']>({
    queryKey: ['emp-devices', user?.id],
    enabled: Boolean(user && vault?.accessToken),
    queryFn: () => desktopFetch('/employee/devices'),
  });

  const activeDeviceMatch = useMemo(() => {
    if (!vault?.deviceId || !devicesQuery.data) return null;
    return (
      devicesQuery.data.find(
        (d) => d.id === vault.deviceId && d.isActive && !d.revokedAt,
      ) ?? null
    );
  }, [vault?.deviceId, devicesQuery.data]);

  const needsOnboarding = useMemo(() => {
    if (!user || !vault) return false;
    if (onboardingQuery.isLoading || devicesQuery.isLoading) return false;
    const ob = onboardingQuery.data;
    if (!ob) return false;
    const hasDevice = Boolean(vault.deviceId && vault.deviceCredential && activeDeviceMatch);
    return !ob.completed || !hasDevice;
  }, [
    user,
    vault,
    onboardingQuery.isLoading,
    onboardingQuery.data,
    devicesQuery.isLoading,
    activeDeviceMatch,
  ]);

  // Main employee dashboard query
  const dashboardQuery = useQuery<DashboardPayload>({
    queryKey: ['emp-dashboard', user?.id],
    enabled: Boolean(user && vault?.accessToken && !needsOnboarding && !onboardingQuery.isLoading),
    queryFn: () => desktopFetch<DashboardPayload>('/employee/dashboard'),
    refetchInterval: 30000,
  });

  // Sync employee preferred theme when loaded
  useEffect(() => {
    const pref = dashboardQuery.data?.employee?.preferredTheme;
    if (pref === 'light' || pref === 'dark') {
      setTheme(pref);
    }
  }, [dashboardQuery.data?.employee?.preferredTheme]);

  // Keep native Rust agent_server runtime state synchronized with auth, device & backend connectivity
  useEffect(() => {
    const authenticated = Boolean(user && vault?.accessToken);
    const employeeId = user?.employeeId ?? null;
    const deviceId = deviceCache.deviceId ?? vault?.deviceId ?? null;
    const backendConnected = Boolean(authenticated && online && !lastSyncError);
    void syncAgentRuntimeState({
      authenticated,
      employeeId,
      deviceId,
      backendConnected,
      lastHeartbeatAt: backendConnected ? new Date().toISOString() : null,
      lastError: lastSyncError,
    });
  }, [user, vault?.accessToken, vault?.deviceId, deviceCache.deviceId, online, lastSyncError]);

  // Notifications summary query (for unread badge & topbar dropdown)
  const notificationsQuery = useQuery<{
    items: Array<{
      id: string;
      type: string;
      title: string;
      message: string;
      isRead: boolean;
      createdAt: string;
    }>;
    unreadCount: number;
  }>({
    queryKey: ['emp-notifications', user?.id],
    enabled: Boolean(user && vault?.accessToken && !needsOnboarding),
    queryFn: () => desktopFetch('/employee/notifications'),
    refetchInterval: 30000,
  });

  const openSession = dashboardQuery.data?.openSession ?? null;

  // Keep local Rust/Windows Agent collector aligned with authoritative backend session status
  useEffect(() => {
    if (!openSession) {
      stopActivityCollector().catch(() => undefined);
      return;
    }
    const healthUrl = vault?.apiBaseUrl
      ? `${vault.apiBaseUrl.replace(/\/+$/, '')}/health`
      : undefined;
    startActivityCollector(openSession.id, healthUrl)
      .then(() => setCollectorBreakState(openSession.status === 'ON_BREAK'))
      .catch(() => undefined);
  }, [openSession?.id, openSession?.status, vault?.apiBaseUrl]);

  // Socket.IO realtime subscription scoped to /realtime namespace
  useEffect(() => {
    if (!vault?.accessToken || !user || needsOnboarding) return;
    const wsOrigin = vault.apiBaseUrl.replace(/\/api\/?$/, '');
    const socket = io(`${wsOrigin}/realtime`, {
      auth: { token: vault.accessToken },
      transports: ['websocket', 'polling'],
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
    });

    const invalidateRealtime = () => {
      queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['emp-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['emp-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['emp-corrections'] });
      queryClient.invalidateQueries({ queryKey: ['emp-devices'] });
    };

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    const subscribedEvents = [
      WS_EVENTS.EMPLOYEE_CLOCKED_IN,
      WS_EVENTS.EMPLOYEE_CLOCKED_OUT,
      WS_EVENTS.EMPLOYEE_BREAK_STARTED,
      WS_EVENTS.EMPLOYEE_BREAK_ENDED,
      WS_EVENTS.EMPLOYEE_ACTIVITY_UPDATED,
      WS_EVENTS.DEVICE_CONNECTED,
      WS_EVENTS.DEVICE_DISCONNECTED,
      WS_EVENTS.SYNCHRONIZATION_COMPLETED,
      WS_EVENTS.EMPLOYEE_STATUS_CHANGED,
      'correction.updated',
    ];
    for (const evt of subscribedEvents) {
      socket.on(evt, invalidateRealtime);
    }

    return () => {
      socket.disconnect();
      setSocketConnected(false);
    };
  }, [vault?.accessToken, vault?.apiBaseUrl, user, needsOnboarding, queryClient]);

  // Synchronize pending offline batches with exponential backoff + jitter
  const syncPendingBatches = useCallback(async () => {
    if (syncingRef.current) return;
    const queue = await getOfflineQueue();
    setPendingQueue(queue);
    if (queue.length === 0) {
      setSyncState(navigator.onLine ? 'CONNECTED' : 'OFFLINE');
      return;
    }
    if (!navigator.onLine) {
      setSyncState('OFFLINE');
      return;
    }

    syncingRef.current = true;
    setSyncState('SYNC_PENDING');
    try {
      const res = await desktopFetch<{
        acceptedCount?: number;
        acknowledgedBatchIds?: string[];
        acknowledged?: string[];
      }>('/tracking/activity', {
        method: 'POST',
        body: JSON.stringify({ batches: queue }),
      });
      const ackList = res.acknowledgedBatchIds ?? res.acknowledged;
      const acked =
        ackList && ackList.length > 0 ? ackList : queue.map((b) => b.batchId);
      const remaining = await acknowledgeOfflineBatches(acked);
      const updatedQueue = await getOfflineQueue();
      setPendingQueue(updatedQueue);
      syncAttemptRef.current = 0;
      setLastSyncError(null);
      setSyncState(remaining === 0 ? 'CONNECTED' : 'SYNC_PENDING');
      queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    } catch (err) {
      syncAttemptRef.current += 1;
      setLastSyncError(err instanceof Error ? err.message : 'Sync failed');
      setSyncState(navigator.onLine ? 'SYNC_PENDING' : 'OFFLINE');
    } finally {
      syncingRef.current = false;
    }
  }, [queryClient]);

  // Trigger sync automatically when back online, with exponential backoff retry timer when items remain queued
  useEffect(() => {
    if (!online || !vault?.accessToken || !vault?.deviceCredential) return;
    void syncPendingBatches();
  }, [online, vault?.accessToken, vault?.deviceCredential, syncPendingBatches]);

  useEffect(() => {
    if (pendingQueue.length === 0 || !online || !vault?.accessToken) return;
    const baseMs = Math.min(60000, 3000 * Math.pow(2, Math.min(syncAttemptRef.current, 4)));
    const jitter = Math.floor(Math.random() * 1000);
    const timer = window.setTimeout(() => {
      void syncPendingBatches();
    }, baseMs + jitter);
    return () => window.clearTimeout(timer);
  }, [pendingQueue.length, online, vault?.accessToken, lastSyncError, syncPendingBatches]);

  // 15s Hardware, Capability & System Event synchronization loop (CPU, RAM, battery, display, clock drift)
  useEffect(() => {
    if (!vault?.accessToken || !vault?.deviceId || !vault?.deviceCredential || needsOnboarding) return;
    let active = true;

    const pushInventoryAndCaps = async () => {
      try {
        const [inv, caps] = await Promise.all([
          getHardwareInventory(),
          getMonitoringCapabilities(),
        ]);
        if (!active) return;
        setHwInventory(inv);
        setHwCapabilities(caps);
        if (navigator.onLine) {
          await desktopFetch(`/devices/${vault.deviceId}/inventory`, {
            method: 'POST',
            body: JSON.stringify(inv),
          }).catch(() => undefined);
          await desktopFetch(`/devices/${vault.deviceId}/capabilities`, {
            method: 'POST',
            body: JSON.stringify({ capabilities: caps }),
          }).catch(() => undefined);
        }
      } catch {
        // Non-fatal startup telemetry error
      }
    };

    const sampleAndPushTelemetry = async () => {
      try {
        const [sample, events, diag] = await Promise.all([
          sampleHardwareTelemetry(),
          drainSystemEvents(),
          getMonitoringDiagnostics(),
        ]);
        if (!active) return;
        setHwTelemetry(sample);
        if (diag) setHwDiagnostics(diag);
        if (navigator.onLine) {
          const t0 = performance.now();
          await desktopFetch(`/devices/${vault.deviceId}/telemetry`, {
            method: 'POST',
            body: JSON.stringify({
              ...sample,
              sessionId: openSession?.id ?? null,
              backendLatencyMs: backendLatencyMs ?? null,
            }),
          }).catch(() => undefined);
          const lat = Math.round(performance.now() - t0);
          if (active) setBackendLatencyMs(lat);

          if (events.length > 0) {
            await desktopFetch(`/devices/${vault.deviceId}/system-events`, {
              method: 'POST',
              body: JSON.stringify({
                events: events.map((ev) => ({
                  sessionId: openSession?.id ?? null,
                  eventType: ev.eventType,
                  source: ev.source,
                  occurredAt: new Date(ev.occurredAtMs).toISOString(),
                })),
              }),
            }).catch(() => undefined);
          }
        }
      } catch {
        // Non-fatal periodic telemetry error
      }
    };

    void pushInventoryAndCaps();
    void sampleAndPushTelemetry();
    const id = window.setInterval(() => void sampleAndPushTelemetry(), 10000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [vault?.accessToken, vault?.deviceId, vault?.deviceCredential, needsOnboarding, openSession?.id]);

  // 30s Heartbeat + hardware/system telemetry loop while device is registered and workspace active
  useEffect(() => {
    if (!vault?.accessToken || !vault?.deviceCredential || needsOnboarding) return;
    const sendHeartbeat = async () => {
      if (!navigator.onLine) return;
      try {
        const sys = await getSystemTelemetry();
        await desktopFetch('/tracking/heartbeat', {
          method: 'POST',
          body: JSON.stringify({
            deviceId: vault.deviceId,
            sessionId: openSession?.id ?? null,
            syncPendingCount: pendingQueue.length,
            clientTimestamp: new Date().toISOString(),
            batteryPercent: sys.batteryPercent,
            isCharging: sys.isCharging,
            powerStatus: sys.powerStatus,
            monitorCount: sys.displayCount,
            systemUptimeSeconds: sys.systemUptimeSeconds,
            isDisplaySleeping: sys.isDisplaySleeping,
            isScreenLocked: sys.isScreenLocked,
            clockDriftMs: sys.clockDriftMs,
            activeAppName: sys.activeAppName,
          }),
        });
      } catch {
        // Non-fatal: dashboard will reflect stale state if unreachable
      }
    };
    void sendHeartbeat();
    const id = window.setInterval(() => void sendHeartbeat(), 30000);
    return () => window.clearInterval(id);
  }, [
    vault?.accessToken,
    vault?.deviceCredential,
    vault?.deviceId,
    needsOnboarding,
    openSession?.id,
    pendingQueue.length,
  ]);

  // 60s Privacy-preserving Activity Bucket collector loop while WORKING
  useEffect(() => {
    if (!openSession || openSession.status !== 'WORKING' || !vault?.deviceCredential) return;
    const idleThreshold = dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300;
    const bucketSeconds = dashboardQuery.data?.settings?.activityBucketSeconds ?? 60;

    const collectAndEnqueue = async () => {
      const snap = await sampleActivitySnapshot(bucketSeconds);
      const isIdle = snap.secondsSinceLastInput >= idleThreshold;
      const unavailable =
        snap.permissionLost ||
        snap.isDeviceLocked ||
        snap.isDisplaySleeping ||
        snap.isSystemSuspended;
      const batch: QueuedActivityBatch = {
        batchId: createBatchId(),
        sessionId: openSession.id,
        recordedAt: new Date().toISOString(),
        bucketSeconds,
        keyboardCount: snap.keyboardCount,
        mouseClickCount: snap.mouseClickCount,
        mouseMovementCount: snap.mouseMovementCount,
        mouseScrollCount: snap.mouseScrollCount,
        activeSeconds: unavailable || isIdle ? 0 : bucketSeconds,
        idleSeconds: !unavailable && isIdle ? bucketSeconds : 0,
        unclassifiedSeconds: unavailable ? bucketSeconds : 0,
        isDeviceLocked: snap.isDeviceLocked,
        permissionLost: snap.permissionLost,
        batteryPercent: snap.batteryPercent,
        isCharging: snap.isCharging,
        monitorCount: snap.monitorCount,
        systemUptimeSeconds: snap.systemUptimeSeconds,
        isDisplaySleeping: snap.isDisplaySleeping,
        isSystemSuspended: snap.isSystemSuspended,
        clockDriftMs: snap.clockDriftMs,
        appUsages: snap.appUsages,
      };
      await enqueueOfflineBatch(batch);
      const q = await getOfflineQueue();
      setPendingQueue(q);
      if (navigator.onLine) {
        void syncPendingBatches();
      } else {
        setSyncState('OFFLINE');
      }
    };

    const id = window.setInterval(() => void collectAndEnqueue(), bucketSeconds * 1000);
    return () => window.clearInterval(id);
  }, [
    openSession?.id,
    openSession?.status,
    vault?.deviceCredential,
    dashboardQuery.data?.settings?.idleThresholdSeconds,
    dashboardQuery.data?.settings?.activityBucketSeconds,
    syncPendingBatches,
  ]);

  // Monotonic 1-second timer computation anchored to backend clockInAt & break startedAt
  const liveTimers = useMemo(() => {
    void tick;
    if (!openSession) {
      return {
        elapsed: 0,
        breakTotal: 0,
        net: 0,
        currentBreak: 0,
      };
    }

    const nowMs = Date.now();
    const clockInMs = new Date(openSession.clockInAt).getTime();
    const elapsed = Math.max(0, Math.floor((nowMs - clockInMs) / 1000));

    let closedBreakSecs = 0;
    let currentBreak = 0;
    for (const b of openSession.breaks) {
      if (b.endedAt) {
        closedBreakSecs += b.durationSeconds;
      } else {
        currentBreak += Math.max(
          0,
          Math.floor((nowMs - new Date(b.startedAt).getTime()) / 1000),
        );
      }
    }
    const breakTotal = Math.max(openSession.breakSeconds, closedBreakSecs + currentBreak);
    const net = Math.max(0, elapsed - breakTotal);

    return {
      elapsed,
      breakTotal,
      net,
      currentBreak,
    };
  }, [tick, openSession]);

  // Actions
  const handleLogout = async () => {
    try {
      if (vault?.refreshToken && navigator.onLine) {
        await desktopFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken: vault.refreshToken }),
        });
      }
    } catch {
      // Proceed cleanly even if backend unreachable during logout
    }
    await stopActivityCollector().catch(() => undefined);
    if (vault?.deviceId) {
      setDeviceCache({
        deviceId: vault.deviceId,
        deviceCredential: vault.deviceCredential,
        deviceName: vault.deviceName,
      });
    }
    await clearSecureSession();
    setVault(null);
    setUser(null);
    setCompletedSummary(null);
    queryClient.clear();
  };

  const handleClockIn = async () => {
    if (!vault?.deviceCredential) {
      toast.error('Please register this device first');
      setTab('devices');
      return;
    }
    setActionBusy(true);
    try {
      setCompletedSummary(null);
      const clockInRes = await desktopFetch<{ id: string }>('/tracking/clock-in', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: vault.deviceId,
          monitoringAcknowledged: true,
          clientClockInAt: new Date().toISOString(),
        }),
      });
      await startActivityCollector(
        clockInRes?.id,
        vault?.apiBaseUrl ? `${vault.apiBaseUrl.replace(/\/+$/, '')}/health` : undefined,
      );
      await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['emp-sessions'] });
      toast.success('Clocked in — work session started');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Clock-in failed');
      // Refresh authoritative status in case of timeout / partial state
      await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartBreak = async () => {
    setActionBusy(true);
    try {
      await desktopFetch('/tracking/break/start', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: openSession?.id,
          note: breakNote.trim() || undefined,
        }),
      });
      setBreakNote('');
      await setCollectorBreakState(true);
      await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
      toast.success('Break started');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start break');
    } finally {
      setActionBusy(false);
    }
  };

  const handleEndBreak = async () => {
    setActionBusy(true);
    try {
      await desktopFetch('/tracking/break/end', {
        method: 'POST',
        body: JSON.stringify({ sessionId: openSession?.id }),
      });
      await setCollectorBreakState(false);
      await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
      toast.success('Break ended — resumed working');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not end break');
    } finally {
      setActionBusy(false);
    }
  };

  const handleClockOut = async () => {
    if (!openSession) return;
    setActionBusy(true);
    try {
      // Flush final buffered activity snapshot before closing session
      if (openSession.status === 'WORKING') {
        const snap = await sampleActivitySnapshot(60);
        const idleThreshold = dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300;
        const hasActivity =
          snap.keyboardCount + snap.mouseClickCount + snap.mouseMovementCount + snap.mouseScrollCount > 0 ||
          snap.secondsSinceLastInput < idleThreshold;
        const unavailable = snap.permissionLost || snap.isDeviceLocked || snap.isDisplaySleeping;
        const alreadyRecorded =
          openSession.activeSeconds +
          openSession.idleSeconds +
          openSession.unclassifiedSeconds;
        const remainingSec = Math.min(60, Math.max(0, liveTimers.net - alreadyRecorded));
        const activeSecs = !unavailable && hasActivity ? remainingSec : 0;
        const idleSecs = !unavailable && !hasActivity ? remainingSec : 0;
        const unclSecs = unavailable ? remainingSec : 0;
        const batch: QueuedActivityBatch = {
          batchId: createBatchId(),
          sessionId: openSession.id,
          recordedAt: new Date().toISOString(),
          bucketSeconds: 60,
          keyboardCount: snap.keyboardCount,
          mouseClickCount: snap.mouseClickCount,
          mouseMovementCount: snap.mouseMovementCount,
          mouseScrollCount: snap.mouseScrollCount,
          activeSeconds: activeSecs,
          idleSeconds: idleSecs,
          unclassifiedSeconds: unclSecs,
          isDeviceLocked: snap.isDeviceLocked,
          permissionLost: snap.permissionLost,
          batteryPercent: snap.batteryPercent,
          isCharging: snap.isCharging,
          monitorCount: snap.monitorCount,
          systemUptimeSeconds: snap.systemUptimeSeconds,
          isDisplaySleeping: snap.isDisplaySleeping,
          isSystemSuspended: snap.isSystemSuspended,
          clockDriftMs: snap.clockDriftMs,
          appUsages: snap.appUsages,
        };
        await enqueueOfflineBatch(batch);
        await syncPendingBatches();
      }

      const res = await desktopFetch<{
        totalSeconds: number;
        breakSeconds: number;
        netWorkSeconds: number;
        activeSeconds: number;
        idleSeconds: number;
        unclassifiedSeconds: number;
      }>('/tracking/clock-out', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: openSession.id,
          clientClockOutAt: new Date().toISOString(),
        }),
      });

      await stopActivityCollector();
      const targetMins = dashboardQuery.data?.employee?.dailyTargetMinutes ?? 480;
      const pct = Math.round((res.netWorkSeconds / Math.max(1, targetMins * 60)) * 100);
      setCompletedSummary({
        elapsedSeconds: res.totalSeconds ?? 0,
        breakSeconds: res.breakSeconds ?? 0,
        netWorkSeconds: res.netWorkSeconds ?? 0,
        activeSeconds: res.activeSeconds ?? 0,
        idleSeconds: res.idleSeconds ?? 0,
        unclassifiedSeconds: res.unclassifiedSeconds ?? 0,
        targetCompletionPercent: pct,
      });
      await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['emp-sessions'] });
      await queryClient.invalidateQueries({ queryKey: ['emp-attendance'] });
      toast.success('Clocked out — session saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Clock-out failed');
      await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    } finally {
      setActionBusy(false);
    }
  };

  // Loading splash
  if (hydrating) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)] text-[var(--text-primary)]">
        <div className="flex items-center gap-3 text-sm text-[var(--text-secondary)]">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
          Restoring encrypted session...
        </div>
      </div>
    );
  }

  // Unauthenticated -> Login / Forgot / Reset / Invitation
  if (!user || !vault) {
    return (
      <AuthScreens
        initialApiBase={DEFAULT_API_BASE}
        existingDevice={deviceCache}
        onAuthenticated={async (newVault, authUser) => {
          setVault(newVault);
          setUser(authUser);
          if (newVault.deviceId) {
            setDeviceCache({
              deviceId: newVault.deviceId,
              deviceCredential: newVault.deviceCredential,
              deviceName: newVault.deviceName,
            });
          }
          await queryClient.invalidateQueries({ queryKey: ['emp-onboarding'] });
          await queryClient.invalidateQueries({ queryKey: ['emp-devices'] });
        }}
      />
    );
  }

  // Waiting for initial onboarding & device status before rendering workspace
  if (onboardingQuery.isLoading || devicesQuery.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)] text-[var(--text-primary)]">
        <div className="flex items-center gap-3 text-sm text-[var(--text-secondary)]">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
          Verifying employee profile and device authorization...
        </div>
      </div>
    );
  }

  if (onboardingQuery.isError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)] p-6">
        <div className="max-w-md w-full space-y-4">
          <ErrorState
            message={
              onboardingQuery.error instanceof Error
                ? onboardingQuery.error.message
                : 'Could not verify onboarding state'
            }
            onRetry={() => onboardingQuery.refetch()}
          />
          <Button variant="secondary" className="w-full" onClick={handleLogout}>
            Sign Out
          </Button>
        </div>
      </div>
    );
  }

  // Persisted 6-step Onboarding Wizard (for first-time setup or unregistered/revoked device)
  if (needsOnboarding && onboardingQuery.data) {
    return (
      <OnboardingWizard
        vault={vault}
        onboarding={onboardingQuery.data}
        onVaultUpdated={(nextVault) => {
          setVault(nextVault);
          setDeviceCache({
            deviceId: nextVault.deviceId,
            deviceCredential: nextVault.deviceCredential,
            deviceName: nextVault.deviceName,
          });
          queryClient.invalidateQueries({ queryKey: ['emp-devices'] });
        }}
        onFinished={async () => {
          await queryClient.invalidateQueries({ queryKey: ['emp-onboarding'] });
          await queryClient.invalidateQueries({ queryKey: ['emp-devices'] });
          await queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
        }}
        onLogout={handleLogout}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === tab) ?? NAV_ITEMS[0];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const recentNotifs = notificationsQuery.data?.items?.slice(0, 5) ?? [];
  const istToday = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  const empInfo = dashboardQuery.data?.employee ?? {
    id: user.employeeId ?? '',
    employeeCode: user.employeeCode ?? '',
    fullName: user.fullName,
    email: user.email,
    phone: null,
    department: user.department ?? '',
    designation: user.designation ?? '',
    dailyTargetMinutes: user.dailyTargetMinutes ?? 480,
    weeklyTargetMinutes: user.weeklyTargetMinutes ?? 2400,
    monitoringAcknowledgedAt: user.monitoringAcknowledgedAt,
    preferredTheme: theme,
    notifyOnCorrectionDecision: true,
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Desktop / Mobile Sidebar */}
      <aside
        aria-label="Employee Navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-all duration-200 md:static ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${sidebarCollapsed ? 'w-16' : 'w-64'}`}
      >
        {/* Brand Header */}
        <div className="h-14 flex items-center justify-between px-3 border-b border-[var(--border-subtle)] shrink-0">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white font-bold text-xs shrink-0 shadow-xs">
                T
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight truncate">Tekzow</div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">
                  Desktop App • v1.0.0
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden md:flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden h-8 w-8 flex items-center justify-center rounded-lg text-[var(--text-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Employee Summary Card */}
        {!sidebarCollapsed && (
          <div className="mx-3 mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold truncate">{empInfo.fullName}</span>
              <Badge tone="emerald">ACTIVE</Badge>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="font-mono">{empInfo.employeeCode}</span>
              <span className="truncate">{empInfo.department}</span>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-[var(--border-subtle)] text-[10px]">
              <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span
                  className={`h-2 w-2 rounded-full ${
                    !online
                      ? 'bg-rose-400'
                      : socketConnected
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                  }`}
                />
                {!online ? 'Offline' : socketConnected ? 'Live Connected' : 'REST Connected'}
              </span>
              <span className="font-mono text-[var(--text-muted)]">
                {openSession ? openSession.status : 'IDLE'}
              </span>
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[#2563EB] dark:text-blue-400 font-semibold'
                    : 'text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#2563EB] dark:text-blue-400' : 'text-[var(--text-muted)]'
                    }`}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.id === 'notifications' && unreadCount > 0 && (
                  <span className="rounded-full bg-[#2563EB] text-white px-1.5 py-0.5 text-[10px] font-semibold">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Sign Out */}
        <div className="p-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden h-8 w-8 flex items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                <span>Tekzow Employee</span>
                <ChevronRight className="h-3 w-3" />
                <span className="truncate">{activeNav.breadcrumb}</span>
              </div>
              <h1 className="text-sm font-semibold truncate">{activeNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden lg:inline-block text-[11px] text-[var(--text-muted)] px-2">
              {istToday} (IST)
            </span>

            {/* Visible Privacy-Preserving Monitoring Active Indicator */}
            {openSession?.status === 'WORKING' && (
              <button
                type="button"
                onClick={() => setTab('privacy')}
                title="View privacy & monitoring notice"
                className="hidden sm:flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300"
              >
                <Activity className="h-3 w-3 animate-pulse" />
                Monitoring Active
              </button>
            )}

            {/* Connection & Sync Status */}
            <button
              type="button"
              onClick={() => syncPendingBatches()}
              title="Click to sync pending records"
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                !online
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  : pendingQueue.length > 0
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              <span>{online ? 'Online' : 'Offline'}</span>
              <span className="text-[var(--text-muted)]">•</span>
              <span>
                {pendingQueue.length > 0 ? `${pendingQueue.length} queued` : 'Synced'}
              </span>
              {syncState === 'SYNC_PENDING' && (
                <RefreshCw className="h-3 w-3 animate-spin" />
              )}
            </button>

            {/* Quick Theme Switch */}
            <button
              type="button"
              title="Toggle color theme"
              onClick={async () => {
                const next = theme === 'dark' ? 'light' : 'dark';
                setTheme(next);
                try {
                  await desktopFetch('/employee/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ preferredTheme: next }),
                  });
                } catch {
                  // Ignore background persistence errors
                }
              }}
              className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifDrawerOpen((o) => !o);
                  setProfileMenuOpen(false);
                }}
                className="relative h-8 w-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Bell className="h-3.5 w-3.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-4 rounded-full bg-cyan-500 px-1 text-[9px] font-bold text-slate-950 flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifDrawerOpen && (
                <Card className="absolute right-0 mt-2 w-72 p-3 z-50 shadow-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Recent Notifications</span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifDrawerOpen(false);
                        setTab('notifications');
                      }}
                      className="text-[11px] text-cyan-400 hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {recentNotifs.length === 0 ? (
                    <div className="py-3 text-center text-[var(--text-muted)]">
                      No notifications yet
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {recentNotifs.map((n) => (
                        <div
                          key={n.id}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2"
                        >
                          <div className="font-medium flex items-center justify-between">
                            <span>{n.title}</span>
                            {!n.isRead && (
                              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {n.message}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((o) => !o);
                  setNotifDrawerOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
              >
                <span className="h-5 w-5 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center font-semibold text-[10px]">
                  {empInfo.fullName.slice(0, 2).toUpperCase()}
                </span>
                <span className="hidden sm:inline max-w-28 truncate font-medium">
                  {empInfo.fullName}
                </span>
                <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" />
              </button>

              {profileMenuOpen && (
                <Card className="absolute right-0 mt-2 w-56 p-2 z-50 shadow-xl text-xs space-y-1">
                  <div className="px-2 py-1.5 border-b border-[var(--border-subtle)]">
                    <div className="font-semibold truncate">{empInfo.fullName}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {empInfo.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setTab('settings');
                    }}
                    className="w-full text-left rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                  >
                    Profile &amp; Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setTab('privacy');
                    }}
                    className="w-full text-left rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                  >
                    Privacy &amp; Monitoring
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left rounded px-2 py-1.5 text-rose-400 hover:bg-rose-500/10"
                  >
                    Sign Out
                  </button>
                </Card>
              )}
            </div>
          </div>
        </header>

        {/* Active View Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          {dashboardQuery.isLoading && tab === 'overview' ? (
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
              Loading workspace telemetry...
            </div>
          ) : dashboardQuery.isError && tab === 'overview' ? (
            <ErrorState
              message={
                dashboardQuery.error instanceof Error
                  ? dashboardQuery.error.message
                  : 'Failed to load dashboard'
              }
              onRetry={() => dashboardQuery.refetch()}
            />
          ) : (
            <>
              {tab === 'overview' && dashboardQuery.data && (
                <OverviewView
                  dashboard={dashboardQuery.data}
                  liveTimers={liveTimers}
                  breakNote={breakNote}
                  setBreakNote={setBreakNote}
                  onClockIn={handleClockIn}
                  onClockOut={handleClockOut}
                  onStartBreak={handleStartBreak}
                  onEndBreak={handleEndBreak}
                  completedSummary={completedSummary}
                  actionBusy={actionBusy}
                  onNavigate={setTab}
                  onInspectSession={handleInspectSession}
                />
              )}
              {tab === 'attendance' && <AttendanceView />}
              {tab === 'sessions' && (
                <SessionsView
                  selectedSessionId={selectedSessionId}
                  onSelectSession={setSelectedSessionId}
                />
              )}
              {tab === 'analytics' && <AnalyticsView />}
              {tab === 'devices' && (
                <DevicesView
                  vault={vault}
                  devices={devicesQuery.data ?? []}
                  hwInventory={hwInventory}
                  hwTelemetry={hwTelemetry}
                  hwCapabilities={hwCapabilities}
                  hwDiagnostics={hwDiagnostics}
                  online={online}
                  pendingQueueCount={pendingQueue.length}
                  syncState={syncState}
                  backendLatencyMs={backendLatencyMs}
                  openSession={dashboardQuery.data?.openSession ?? null}
                  onRefresh={() => devicesQuery.refetch()}
                />
              )}
              {tab === 'notifications' && <NotificationsView onNavigate={setTab} />}
              {tab === 'corrections' && <CorrectionsView />}
              {tab === 'privacy' && <PrivacyView deviceId={vault.deviceId} />}
              {tab === 'support' && <SupportView />}
              {tab === 'settings' && dashboardQuery.data && (
                <SettingsView
                  dashboard={dashboardQuery.data}
                  vault={vault}
                  online={online}
                  pendingQueue={pendingQueue}
                  syncState={syncState}
                  lastSyncError={lastSyncError}
                  onForceSync={syncPendingBatches}
                  onThemeChanged={(next) => setTheme(next)}
                  onLogout={handleLogout}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
