import { invoke } from '@tauri-apps/api/core';
import type { MonitoringCapabilityStatus } from '@tekzow/shared';

export interface SecureAuthVault {
  apiBaseUrl: string;
  accessToken: string;
  refreshToken: string;
  deviceId: string | null;
  deviceCredential: string | null;
  deviceName: string | null;
}

export interface AppUsageEntry {
  appName: string;
  windowTitle?: string | null;
  seconds: number;
}

export interface HardwareInventorySnapshot {
  hostname: string;
  manufacturer: string | null;
  model: string | null;
  windowsEdition: string | null;
  windowsVersion: string | null;
  windowsBuild: string | null;
  architecture: string;
  cpuManufacturer: string | null;
  cpuModel: string | null;
  cpuCores: number | null;
  logicalProcessors: number;
  ramTotalMb: number | null;
  displayCount: number;
  primaryResolution: string | null;
  refreshRateHz: number | null;
  batteryPresent: boolean | null;
  batteryHealthPct: number | null;
  networkAdapters: Array<{ name: string; type: string; status: string }>;
  activeInterface: string | null;
  bootTimeAt: string | null;
  appVersion: string;
  source: string;
}

export interface HardwareTelemetrySample {
  cpuUsagePct: number | null;
  ramTotalMb: number | null;
  ramAvailableMb: number | null;
  ramUsedMb: number | null;
  ramUsagePct: number | null;
  systemUptimeSeconds: number | null;
  batteryPresent: boolean | null;
  batteryPercent: number | null;
  batteryHealthPct: number | null;
  isCharging: boolean | null;
  acConnected: boolean | null;
  powerStatus: string;
  remainingBatteryMin: number | null;
  displayCount: number;
  primaryResolution: string | null;
  refreshRateHz: number | null;
  isDisplaySleeping: boolean;
  isScreenLocked: boolean;
  networkConnected: boolean;
  wifiConnected?: boolean;
  ethernetConnected?: boolean;
  internetReachable: boolean;
  backendReachable?: boolean;
  backendLatencyMs?: number | null;
  activeInterface: string | null;
  connectionType: string;
  clockDriftMs: number;
  timezoneName: string | null;
  activeAppName: string | null;
  keyboardCount?: number;
  mouseClickCount?: number;
  mouseScrollCount?: number;
  mouseMovementCount?: number;
  lastKeyboardAtMs?: number;
  lastMouseAtMs?: number;
  collectorState?: string;
  rawInputActive?: boolean;
  status: MonitoringCapabilityStatus;
  source: string;
  collectedAt: string;
}

export interface MonitoringDiagnosticsSnapshot {
  lifecycleState: string;
  rawInputRegistered?: boolean;
  rawInputKeyboardActive?: boolean;
  rawInputMouseActive?: boolean;
  wtsRegistered?: boolean;
  powerSettingRegistered?: boolean;
  hooksActive?: boolean;
  permissionLost?: boolean;
  initResult?: string;
  lastError: string | null;
  lastKeyboardAtMs?: number;
  lastMouseAtMs?: number;
  lastSampleAtMs?: number;
  lastSystemEventAtMs?: number;
  recoveryCount?: number;
  checkedAt?: string;
}

export interface MonitoringCapabilityReport {
  capability: string;
  status: MonitoringCapabilityStatus;
  detail: string;
  checkedAt: string;
}

export interface SystemEventRecord {
  eventType: string;
  source: string;
  occurredAtMs: number;
}

export type SystemTelemetrySnapshot = HardwareTelemetrySample;

export interface QueuedActivityBatch {
  batchId: string;
  sessionId: string;
  recordedAt: string;
  bucketSeconds: number;
  keyboardCount: number;
  mouseClickCount: number;
  mouseMovementCount: number;
  mouseScrollCount?: number;
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  isDeviceLocked: boolean;
  permissionLost: boolean;
  batteryPercent?: number | null;
  isCharging?: boolean | null;
  monitorCount?: number;
  systemUptimeSeconds?: number | null;
  isDisplaySleeping?: boolean;
  isSystemSuspended?: boolean;
  clockDriftMs?: number;
  appUsages?: AppUsageEntry[];
}

export interface ActivitySnapshot {
  keyboardCount: number;
  mouseClickCount: number;
  mouseMovementCount: number;
  mouseScrollCount: number;
  lastKeyboardAtMs: number;
  lastMouseAtMs: number;
  secondsSinceLastInput: number;
  monotonicElapsedMs: number;
  isCollecting: boolean;
  isOnBreak: boolean;
  permissionLost: boolean;
  isDeviceLocked: boolean;
  batteryPercent: number | null;
  isCharging: boolean | null;
  powerStatus: string;
  monitorCount: number;
  systemUptimeSeconds: number | null;
  isDisplaySleeping: boolean;
  isSystemSuspended: boolean;
  clockDriftMs: number;
  activeAppName: string | null;
  appUsages: AppUsageEntry[];
}

export interface MachineInfo {
  deviceName: string;
  platform: string;
  osVersion: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function loadPortalUrl(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string | null>('load_portal_url');
  } catch {
    return null;
  }
}

export async function savePortalUrl(url: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('save_portal_url', { url });
  } catch {
    // non-fatal
  }
}

const AGENT_BASE = 'http://127.0.0.1:43111';

async function agentFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${AGENT_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
    clearTimeout(tid);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

// Memory-only fallback when running in non-Tauri browser preview (never stores tokens in localStorage)
let memoryVault: SecureAuthVault | null = null;
const memoryQueue: QueuedActivityBatch[] = [];
const browserSystemEvents: SystemEventRecord[] = [];
let browserLastInputAt = Date.now();
let browserLastKeyboardAt = 0;
let browserLastMouseAt = 0;
let browserCollecting = false;
let browserOnBreak = false;
let browserSessionStartMs = 0;
let browserLastSampleWallMs = 0;
let browserLastSampleMonoMs = 0;
let browserLastClockDriftMs = 0;
let browserKb = 0;
let browserClicks = 0;
let browserMoves = 0;
let browserScrolls = 0;
let browserVisibilityHidden = false;
let browserSuspended = false;
let browserListenersAttached = false;

function computeBrowserClockDriftMs(): number {
  const nowWall = Date.now();
  const nowMono = typeof performance !== 'undefined' ? performance.now() : 0;
  if (browserLastSampleWallMs === 0) {
    browserLastSampleWallMs = nowWall;
    browserLastSampleMonoMs = nowMono;
    return 0;
  }
  const wallDelta = nowWall - browserLastSampleWallMs;
  const monoDelta = nowMono - browserLastSampleMonoMs;
  browserLastSampleWallMs = nowWall;
  browserLastSampleMonoMs = nowMono;
  const drift = Math.round(wallDelta - monoDelta);
  if (Math.abs(drift) > 5000) {
    browserLastClockDriftMs = drift;
    browserSystemEvents.push({
      eventType: 'CLOCK_ANOMALY',
      source: 'browser_clock',
      occurredAtMs: nowWall,
    });
  }
  return drift;
}

async function readBrowserBattery(): Promise<{
  batteryPresent: boolean | null;
  batteryPercent: number | null;
  isCharging: boolean | null;
  acConnected: boolean | null;
  powerStatus: string;
  remainingBatteryMin: number | null;
}> {
  if (typeof navigator === 'undefined') {
    return {
      batteryPresent: null,
      batteryPercent: null,
      isCharging: null,
      acConnected: null,
      powerStatus: 'UNAVAILABLE',
      remainingBatteryMin: null,
    };
  }
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{
      level: number;
      charging: boolean;
      dischargingTime: number;
    }>;
  };
  if (typeof nav.getBattery !== 'function') {
    return {
      batteryPresent: null,
      batteryPercent: null,
      isCharging: null,
      acConnected: null,
      powerStatus: 'UNAVAILABLE',
      remainingBatteryMin: null,
    };
  }
  try {
    const bat = await nav.getBattery();
    const pct = Math.round((bat.level ?? 1) * 100);
    const status = bat.charging
      ? 'CHARGING'
      : pct <= 5
        ? 'CRITICAL_BATTERY'
        : pct <= 15
          ? 'LOW_BATTERY'
          : 'DISCHARGING';
    const remMin =
      !bat.charging &&
      Number.isFinite(bat.dischargingTime) &&
      bat.dischargingTime > 0
        ? Math.floor(bat.dischargingTime / 60)
        : null;
    return {
      batteryPresent: true,
      batteryPercent: pct,
      isCharging: bat.charging,
      acConnected: bat.charging,
      powerStatus: status,
      remainingBatteryMin: remMin,
    };
  } catch {
    return {
      batteryPresent: null,
      batteryPercent: null,
      isCharging: null,
      acConnected: null,
      powerStatus: 'UNAVAILABLE',
      remainingBatteryMin: null,
    };
  }
}

function attachBrowserListeners() {
  if (browserListenersAttached || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  browserListenersAttached = true;
  window.addEventListener('keydown', () => {
    if (browserCollecting && !browserOnBreak) {
      browserKb += 1;
      browserLastInputAt = Date.now();
      browserLastKeyboardAt = browserLastInputAt;
    }
  });
  window.addEventListener('mousedown', () => {
    if (browserCollecting && !browserOnBreak) {
      browserClicks += 1;
      browserLastInputAt = Date.now();
      browserLastMouseAt = browserLastInputAt;
    }
  });
  window.addEventListener('mousemove', () => {
    if (browserCollecting && !browserOnBreak) {
      browserMoves += 1;
      browserLastInputAt = Date.now();
      browserLastMouseAt = browserLastInputAt;
    }
  });
  window.addEventListener(
    'wheel',
    () => {
      if (browserCollecting && !browserOnBreak) {
        browserScrolls += 1;
        browserLastInputAt = Date.now();
        browserLastMouseAt = browserLastInputAt;
      }
    },
    { passive: true },
  );
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      browserVisibilityHidden = document.visibilityState === 'hidden';
      browserSystemEvents.push({
        eventType: browserVisibilityHidden ? 'DISPLAY_HIDDEN' : 'DISPLAY_VISIBLE',
        source: 'browser_visibility',
        occurredAtMs: Date.now(),
      });
      const drift = computeBrowserClockDriftMs();
      if (Math.abs(drift) > 15000) {
        browserSuspended = true;
      }
    });
  }
}

export async function getMachineInfo(): Promise<MachineInfo> {
  if (isTauriRuntime()) {
    return invoke<MachineInfo>('get_machine_info');
  }
  return {
    deviceName: 'Windows-Desktop-Workstation',
    platform: 'windows',
    osVersion: typeof navigator !== 'undefined' ? navigator.platform || 'Win32' : 'Win32',
  };
}

export async function getHardwareInventory(): Promise<HardwareInventorySnapshot> {
  if (isTauriRuntime()) {
    return invoke<HardwareInventorySnapshot>('get_hardware_inventory');
  }
  const agentInv = await agentFetch<HardwareInventorySnapshot>('/inventory');
  if (agentInv && agentInv.hostname) {
    return agentInv;
  }
  const bat = await readBrowserBattery();
  const ext =
    typeof window !== 'undefined' &&
    Boolean((window.screen as unknown as { isExtended?: boolean })?.isExtended);
  const res =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : null;
  const memGb =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null
      : null;
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { effectiveType?: string; type?: string } })
          .connection
      : undefined;
  return {
    hostname:
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'browser-workstation',
    manufacturer: null,
    model: null,
    windowsEdition: null,
    windowsVersion: null,
    windowsBuild: null,
    architecture: typeof navigator !== 'undefined' ? navigator.platform || 'Win32' : 'Win32',
    cpuManufacturer: null,
    cpuModel: null,
    cpuCores: null,
    logicalProcessors:
      typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1,
    ramTotalMb: memGb ? Math.round(memGb * 1024) : null,
    displayCount: ext ? 2 : 1,
    primaryResolution: res,
    refreshRateHz: null,
    batteryPresent: bat.batteryPresent,
    batteryHealthPct: null,
    networkAdapters: conn
      ? [
          {
            name: conn.type ?? 'browser-network',
            type: conn.type ?? conn.effectiveType ?? 'unknown',
            status: navigator.onLine ? 'UP' : 'DOWN',
          },
        ]
      : [],
    activeInterface: conn?.type ?? conn?.effectiveType ?? null,
    bootTimeAt: null,
    appVersion: '1.0.0',
    source: 'browser-preview',
  };
}

export async function sampleHardwareTelemetry(): Promise<HardwareTelemetrySample> {
  if (isTauriRuntime()) {
    return invoke<HardwareTelemetrySample>('sample_hardware_telemetry');
  }
  const agentTel = await agentFetch<HardwareTelemetrySample>('/telemetry');
  if (agentTel && agentTel.collectedAt) {
    return agentTel;
  }
  const bat = await readBrowserBattery();
  const screenExt =
    typeof window !== 'undefined' &&
    Boolean((window.screen as unknown as { isExtended?: boolean })?.isExtended);
  const res =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : null;
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { effectiveType?: string; type?: string } })
          .connection
      : undefined;
  const drift = computeBrowserClockDriftMs();
  const title =
    typeof document !== 'undefined' && document.title
      ? document.title
      : 'Tekzow Employee Portal';
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  return {
    cpuUsagePct: null,
    ramTotalMb: null,
    ramAvailableMb: null,
    ramUsedMb: null,
    ramUsagePct: null,
    systemUptimeSeconds: null,
    batteryPresent: bat.batteryPresent,
    batteryPercent: bat.batteryPercent,
    batteryHealthPct: null,
    isCharging: bat.isCharging,
    acConnected: bat.acConnected,
    powerStatus: bat.powerStatus,
    remainingBatteryMin: bat.remainingBatteryMin,
    displayCount: screenExt ? 2 : 1,
    primaryResolution: res,
    refreshRateHz: null,
    isDisplaySleeping: browserVisibilityHidden,
    isScreenLocked: false,
    networkConnected: online,
    internetReachable: online,
    activeInterface: conn?.type ?? conn?.effectiveType ?? null,
    connectionType: conn?.type ?? conn?.effectiveType ?? (online ? 'online' : 'offline'),
    clockDriftMs: drift || browserLastClockDriftMs,
    timezoneName:
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : 'Asia/Kolkata',
    activeAppName: title,
    status: browserCollecting ? 'collecting' : 'available',
    source: 'browser-preview',
    collectedAt: new Date().toISOString(),
  };
}

export async function getSystemTelemetry(): Promise<HardwareTelemetrySample> {
  return sampleHardwareTelemetry();
}

export async function getMonitoringCapabilities(): Promise<MonitoringCapabilityReport[]> {
  if (isTauriRuntime()) {
    return invoke<MonitoringCapabilityReport[]>('get_monitoring_capabilities');
  }
  const agentCaps = await agentFetch<MonitoringCapabilityReport[]>('/capabilities');
  if (Array.isArray(agentCaps) && agentCaps.length > 0) {
    return agentCaps;
  }
  const now = new Date().toISOString();
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const bat = await readBrowserBattery();
  return [
    {
      capability: 'keyboard',
      status: browserCollecting ? 'collecting' : 'available',
      detail: 'Window keyboard interaction counter (OS-wide requires Tauri native binary)',
      checkedAt: now,
    },
    {
      capability: 'mouse',
      status: browserCollecting ? 'collecting' : 'available',
      detail: 'Window mouse click, move, and scroll counter (OS-wide requires Tauri native binary)',
      checkedAt: now,
    },
    {
      capability: 'battery',
      status: bat.batteryPresent ? 'available' : 'unavailable',
      detail: bat.batteryPresent ? 'Browser Battery Status API' : 'Not exposed in browser runtime',
      checkedAt: now,
    },
    {
      capability: 'power_events',
      status: 'unavailable',
      detail: 'Windows WM_POWERBROADCAST requires compiled Tauri native binary',
      checkedAt: now,
    },
    {
      capability: 'display_events',
      status: 'available',
      detail: 'Screen resolution & extended display detection',
      checkedAt: now,
    },
    {
      capability: 'system_performance',
      status: 'unavailable',
      detail: 'OS-wide CPU & RAM counters require compiled Tauri native binary',
      checkedAt: now,
    },
    {
      capability: 'windows_session',
      status: 'unavailable',
      detail: 'Win32 lock/unlock notifications require compiled Tauri native binary',
      checkedAt: now,
    },
    {
      capability: 'network',
      status: online ? 'available' : 'error',
      detail: online ? 'Network online' : 'Offline',
      checkedAt: now,
    },
  ];
}

export async function drainSystemEvents(): Promise<SystemEventRecord[]> {
  if (isTauriRuntime()) {
    return invoke<SystemEventRecord[]>('drain_system_events');
  }
  const agentEvents = await agentFetch<SystemEventRecord[]>('/events');
  const merged = [...(Array.isArray(agentEvents) ? agentEvents : []), ...browserSystemEvents.splice(0, browserSystemEvents.length)];
  return merged;
}

export async function getMonitoringDiagnostics(): Promise<MonitoringDiagnosticsSnapshot | null> {
  if (isTauriRuntime()) {
    return invoke<MonitoringDiagnosticsSnapshot>('get_monitoring_diagnostics').catch(() => null);
  }
  return agentFetch<MonitoringDiagnosticsSnapshot>('/diagnostics');
}

export async function saveSecureSession(vault: SecureAuthVault): Promise<void> {
  if (isTauriRuntime()) {
    return invoke('save_secure_session', { vault });
  }
  memoryVault = vault;
}

export async function loadSecureSession(): Promise<SecureAuthVault | null> {
  if (isTauriRuntime()) {
    return invoke<SecureAuthVault | null>('load_secure_session');
  }
  return memoryVault;
}

export async function clearSecureSession(): Promise<void> {
  if (isTauriRuntime()) {
    return invoke('clear_secure_session');
  }
  memoryVault = null;
}

export async function startActivityCollector(
  sessionId?: string,
  backendHealthUrl?: string,
): Promise<void> {
  if (isTauriRuntime()) {
    return invoke('start_activity_collector');
  }
  const shouldReset = !browserCollecting;
  void agentFetch('/collector/start', {
    method: 'POST',
    body: JSON.stringify({
      ...(sessionId ? { sessionId } : {}),
      ...(backendHealthUrl ? { backendHealthUrl } : {}),
    }),
  });
  attachBrowserListeners();
  browserCollecting = true;
  browserOnBreak = false;
  if (shouldReset) {
    browserSuspended = false;
    browserLastClockDriftMs = 0;
    browserSessionStartMs = typeof performance !== 'undefined' ? performance.now() : 0;
    browserLastSampleWallMs = Date.now();
    browserLastSampleMonoMs = browserSessionStartMs;
    browserLastInputAt = Date.now();
    browserKb = 0;
    browserClicks = 0;
    browserMoves = 0;
    browserScrolls = 0;
  }
}

export async function stopActivityCollector(): Promise<void> {
  if (isTauriRuntime()) {
    return invoke('stop_activity_collector');
  }
  void agentFetch('/collector/stop', { method: 'POST' });
  browserCollecting = false;
  browserOnBreak = false;
  browserKb = 0;
  browserClicks = 0;
  browserMoves = 0;
  browserScrolls = 0;
}

export async function setCollectorBreakState(onBreak: boolean): Promise<void> {
  if (isTauriRuntime()) {
    return invoke('set_collector_break_state', { onBreak });
  }
  void agentFetch('/collector/break', {
    method: 'POST',
    body: JSON.stringify({ onBreak }),
  });
  browserOnBreak = onBreak;
}

export async function sampleActivitySnapshot(bucketSeconds = 60): Promise<ActivitySnapshot> {
  if (isTauriRuntime()) {
    return invoke<ActivitySnapshot>('sample_activity_snapshot');
  }
  const agentSample = await agentFetch<
    HardwareTelemetrySample & {
      rawInputActive?: boolean;
      keyboardCount?: number;
      mouseClickCount?: number;
      mouseScrollCount?: number;
      mouseMovementCount?: number;
      lastKeyboardAtMs?: number;
      lastMouseAtMs?: number;
      osInputEvents?: number;
      secondsSinceLastInput?: number;
      monotonicElapsedMs?: number;
      permissionLost?: boolean;
      isDeviceLocked?: boolean;
      isSystemSuspended?: boolean;
      appUsages?: AppUsageEntry[];
    }
  >('/collector/sample', { method: 'POST' });
  const sys = agentSample ?? (await sampleHardwareTelemetry());
  const monoNow = typeof performance !== 'undefined' ? performance.now() : 0;
  const activeTitle = sys.activeAppName || 'Tekzow Employee Portal';
  const hasNativeRaw = Boolean(agentSample?.rawInputActive);
  const osActiveEvents = agentSample?.osInputEvents ?? 0;
  const fallbackAppUsages: AppUsageEntry[] =
    browserCollecting && !browserOnBreak
      ? [
          {
            appName: 'Tekzow Desktop Web',
            windowTitle: activeTitle,
            seconds: Math.min(3600, Math.max(0, bucketSeconds)),
          },
        ]
      : [];
  const mergedApps =
    agentSample?.appUsages && agentSample.appUsages.length > 0
      ? agentSample.appUsages
      : fallbackAppUsages;

  const snap: ActivitySnapshot = {
    keyboardCount: hasNativeRaw
      ? Math.max(agentSample?.keyboardCount ?? 0, browserKb)
      : browserKb,
    mouseClickCount: hasNativeRaw
      ? Math.max(agentSample?.mouseClickCount ?? 0, browserClicks)
      : browserClicks,
    mouseMovementCount: hasNativeRaw
      ? Math.max(agentSample?.mouseMovementCount ?? 0, browserMoves)
      : browserMoves,
    mouseScrollCount: hasNativeRaw
      ? Math.max(agentSample?.mouseScrollCount ?? 0, browserScrolls)
      : browserScrolls,
    lastKeyboardAtMs: hasNativeRaw
      ? Math.max(agentSample?.lastKeyboardAtMs ?? 0, browserLastKeyboardAt)
      : browserLastKeyboardAt,
    lastMouseAtMs: hasNativeRaw
      ? Math.max(agentSample?.lastMouseAtMs ?? 0, browserLastMouseAt)
      : browserLastMouseAt,
    secondsSinceLastInput:
      typeof agentSample?.secondsSinceLastInput === 'number'
        ? agentSample.secondsSinceLastInput
        : Math.floor((Date.now() - browserLastInputAt) / 1000),
    monotonicElapsedMs:
      agentSample?.monotonicElapsedMs ??
      (browserCollecting ? Math.floor(monoNow - browserSessionStartMs) : 0),
    isCollecting: browserCollecting,
    isOnBreak: browserOnBreak,
    permissionLost: Boolean(agentSample?.permissionLost),
    isDeviceLocked: sys.isScreenLocked,
    batteryPercent: sys.batteryPercent,
    isCharging: sys.isCharging,
    powerStatus: sys.powerStatus,
    monitorCount: sys.displayCount,
    systemUptimeSeconds: sys.systemUptimeSeconds,
    isDisplaySleeping: sys.isDisplaySleeping,
    isSystemSuspended: agentSample?.isSystemSuspended ?? browserSuspended,
    clockDriftMs: sys.clockDriftMs,
    activeAppName: activeTitle,
    appUsages: mergedApps,
  };
  if (osActiveEvents > 0) {
    browserLastInputAt = Date.now();
  }
  browserKb = 0;
  browserClicks = 0;
  browserMoves = 0;
  browserScrolls = 0;
  browserSuspended = false;
  browserLastClockDriftMs = 0;
  return snap;
}

export async function enqueueOfflineBatch(batch: QueuedActivityBatch): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>('enqueue_offline_batch', { batch });
  }
  if (!memoryQueue.some((b) => b.batchId === batch.batchId)) {
    memoryQueue.push(batch);
  }
  return memoryQueue.length;
}

export async function getOfflineQueue(): Promise<QueuedActivityBatch[]> {
  if (isTauriRuntime()) {
    return invoke<QueuedActivityBatch[]>('get_offline_queue');
  }
  return [...memoryQueue];
}

export async function acknowledgeOfflineBatches(batchIds: string[]): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>('acknowledge_offline_batches', { batchIds });
  }
  for (let i = memoryQueue.length - 1; i >= 0; i--) {
    if (batchIds.includes(memoryQueue[i].batchId)) {
      memoryQueue.splice(i, 1);
    }
  }
  return memoryQueue.length;
}

export interface AgentRuntimeStatePayload {
  authenticated: boolean;
  employeeId: string | null;
  deviceId: string | null;
  backendConnected: boolean;
  lastHeartbeatAt: string | null;
  lastError: string | null;
}

export async function syncAgentRuntimeState(state: AgentRuntimeStatePayload): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>('sync_agent_runtime_state', { state });
  } catch {
    // Ignore when running outside Tauri
  }
}
