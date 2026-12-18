import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acknowledgeOfflineBatches,
  enqueueOfflineBatch,
  getHardwareInventory,
  getMonitoringCapabilities,
  getMonitoringDiagnostics,
  getOfflineQueue,
  getSystemTelemetry,
  QueuedActivityBatch,
  sampleActivitySnapshot,
  startActivityCollector,
  stopActivityCollector,
} from './tauri-bridge';

describe('Desktop Offline Queue, Hardware Telemetry & Deduplication Bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads hardware inventory, capability diagnostics, and deduplicates queued batches', async () => {
    await startActivityCollector();
    const inv = await getHardwareInventory();
    expect(inv.logicalProcessors).toBeGreaterThanOrEqual(1);
    const caps = await getMonitoringCapabilities();
    expect(caps.length).toBeGreaterThanOrEqual(8);

    const sys = await getSystemTelemetry();
    expect(sys.displayCount).toBeGreaterThanOrEqual(1);

    const snap = await sampleActivitySnapshot(60);
    expect(snap.isCollecting).toBe(true);
    expect(snap.appUsages.length).toBeGreaterThanOrEqual(1);

    const batch: QueuedActivityBatch = {
      batchId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sessionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      recordedAt: new Date().toISOString(),
      bucketSeconds: 60,
      keyboardCount: 88,
      mouseClickCount: 19,
      mouseMovementCount: 250,
      mouseScrollCount: 14,
      activeSeconds: 60,
      idleSeconds: 0,
      unclassifiedSeconds: 0,
      isDeviceLocked: false,
      permissionLost: false,
      batteryPercent: sys.batteryPercent,
      isCharging: sys.isCharging,
      monitorCount: sys.displayCount,
      systemUptimeSeconds: sys.systemUptimeSeconds,
      isDisplaySleeping: sys.isDisplaySleeping,
      isSystemSuspended: false,
      clockDriftMs: sys.clockDriftMs,
      appUsages: snap.appUsages,
    };

    expect(await enqueueOfflineBatch(batch)).toBe(1);
    expect(await enqueueOfflineBatch(batch)).toBe(1);
    expect(await getOfflineQueue()).toHaveLength(1);

    expect(await acknowledgeOfflineBatches([batch.batchId])).toBe(0);
    expect(await getOfflineQueue()).toHaveLength(0);
    await stopActivityCollector();
  });

  it('captures OS-wide RawInput counts, battery, display & separated Wi-Fi/internet states when browser tab has 0 events', async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/collector/start')) {
        return new Response(JSON.stringify({ ok: true, collecting: true, lifecycleState: 'RUNNING' }), { status: 200 });
      }
      if (url.endsWith('/collector/sample')) {
        return new Response(
          JSON.stringify({
            rawInputActive: true,
            keyboardCount: 42,
            mouseClickCount: 11,
            mouseScrollCount: 7,
            mouseMovementCount: 190,
            lastKeyboardAtMs: 1797444000000,
            lastMouseAtMs: 1797444001000,
            secondsSinceLastInput: 1,
            batteryPercent: 94,
            isCharging: false,
            powerStatus: 'DISCHARGING',
            displayCount: 2,
            systemUptimeSeconds: 3600,
            isDisplaySleeping: true,
            isScreenLocked: false,
            isSystemSuspended: false,
            networkConnected: true,
            wifiConnected: true,
            ethernetConnected: false,
            internetReachable: false,
            backendReachable: true,
            activeInterface: 'Wi-Fi',
            connectionType: 'wifi',
            clockDriftMs: 0,
            status: 'collecting',
            source: 'tekzow-windows-agent',
            collectedAt: '2026-12-16T18:20:00.000Z',
            appUsages: [{ appName: 'Code.exe', windowTitle: 'Workspace', seconds: 60 }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/diagnostics')) {
        return new Response(
          JSON.stringify({
            lifecycleState: 'RUNNING',
            rawInputRegistered: true,
            wtsRegistered: true,
            powerSettingRegistered: true,
            lastError: null,
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }));

    await startActivityCollector('sess-1', 'http://127.0.0.1:4000/api/organization/health');
    const snap = await sampleActivitySnapshot(60);
    expect(snap.keyboardCount).toBe(42);
    expect(snap.mouseClickCount).toBe(11);
    expect(snap.mouseScrollCount).toBe(7);
    expect(snap.mouseMovementCount).toBe(190);
    expect(snap.batteryPercent).toBe(94);
    expect(snap.isDisplaySleeping).toBe(true);
    expect(snap.monitorCount).toBe(2);
    expect(snap.appUsages[0].appName).toBe('Code.exe');

    const diag = await getMonitoringDiagnostics();
    expect(diag?.lifecycleState).toBe('RUNNING');
    expect(diag?.rawInputRegistered).toBe(true);

    await stopActivityCollector();
  });
});
