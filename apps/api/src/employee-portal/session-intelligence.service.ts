import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType, ReportGenerationStatus, UserRole } from '@prisma/client';
import {
  calculateBreakSeconds,
  calculateSessionMetrics,
  calculateTargetCompletionPct,
  formatSecondsAsClock,
  toLocalDateKey,
} from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildSevenPageSessionPdf, SessionPdfInput } from './session-pdf.builder';

export type TimelineCategory =
  | 'ATTENDANCE'
  | 'BREAK'
  | 'ACTIVITY'
  | 'SYSTEM'
  | 'SYNC'
  | 'AUDIT';

@Injectable()
export class SessionIntelligenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private requireEmployeeId(user: AuthenticatedUserContext): string {
    if (user.role !== UserRole.EMPLOYEE || !user.employeeId) {
      throw new ForbiddenException('Employee authentication is required');
    }
    return user.employeeId;
  }

  private async loadOwnedSession(user: AuthenticatedUserContext, sessionId: string) {
    const employeeId = this.requireEmployeeId(user);
    const session = await this.prisma.workSession.findFirst({
      where: {
        id: sessionId,
        employeeId,
        organizationId: user.organizationId,
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            email: true,
            department: true,
            designation: true,
            dailyTargetMinutes: true,
            weeklyTargetMinutes: true,
            monitoringAcknowledgedAt: true,
          },
        },
        device: {
          include: {
            hardwareInventory: true,
            capabilities: { orderBy: { capability: 'asc' } },
            errorLogs: { orderBy: { occurredAt: 'desc' }, take: 25 },
          },
        },
        breaks: { orderBy: { startedAt: 'asc' } },
        activityEvents: { orderBy: { recordedAt: 'asc' } },
        synchronizationBatches: { orderBy: { receivedAt: 'asc' } },
        corrections: {
          include: {
            requestedBy: { select: { id: true, fullName: true, role: true } },
            approvedBy: { select: { id: true, fullName: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        dataQualityIssues: { orderBy: { detectedAt: 'desc' } },
        generatedReports: {
          select: {
            id: true,
            reportRef: true,
            reportType: true,
            status: true,
            filename: true,
            pageCount: true,
            byteLength: true,
            timezone: true,
            isSnapshot: true,
            generatedAt: true,
          },
          orderBy: { generatedAt: 'desc' },
          take: 15,
        },
      },
    });
    if (!session) {
      throw new NotFoundException('Work session not found or unauthorized');
    }

    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId: user.organizationId },
    });

    const refNow = new Date();
    const metrics = calculateSessionMetrics({
      clockInAt: session.clockInAt,
      clockOutAt: session.clockOutAt,
      breaks: session.breaks.map((b) => ({ startedAt: b.startedAt, endedAt: b.endedAt })),
      buckets: session.activityEvents.map((e) => ({
        activeSeconds: e.activeSeconds,
        idleSeconds: e.idleSeconds,
        unclassifiedSeconds: e.unclassifiedSeconds,
        keyboardCount: e.keyboardCount,
        mouseClickCount: e.mouseClickCount,
        mouseMovementCount: e.mouseMovementCount,
      })),
      dailyTargetMinutes: session.employee.dailyTargetMinutes,
      referenceNow: refNow,
    });

    const tz = settings?.timezone ?? 'Asia/Kolkata';
    return { session, settings, metrics, tz, refNow };
  }

  async getSessionOverview(user: AuthenticatedUserContext, sessionId: string) {
    const { session, settings, metrics, tz, refNow } = await this.loadOwnedSession(user, sessionId);
    const { deviceCredentialHash: _omit, ...safeDevice } = session.device ?? ({} as any);

    const isOngoing = !session.clockOutAt;
    const derivedLabel =
      session.hasDataQualityWarning
        ? 'REQUIRES_REVIEW'
        : session.status === 'INTERRUPTED'
          ? 'INTERRUPTED'
          : isOngoing
            ? 'IN_PROGRESS'
            : 'COMPLETED';

    return {
      sessionId: session.id,
      readableRef: `SES-${session.id.slice(0, 8).toUpperCase()}`,
      sessionDate: toLocalDateKey(session.clockInAt, tz),
      timezone: tz,
      status: session.status,
      derivedStatusLabel: derivedLabel,
      isOngoing,
      snapshotAt: isOngoing ? refNow.toISOString() : null,
      clockInAt: session.clockInAt.toISOString(),
      clockOutAt: session.clockOutAt?.toISOString() ?? null,
      lastHeartbeatAt: session.lastHeartbeatAt?.toISOString() ?? null,
      employee: session.employee,
      device: session.device ? safeDevice : null,
      calculations: {
        elapsedSeconds: metrics.elapsedSeconds,
        breakSeconds: metrics.breakSeconds,
        netWorkSeconds: metrics.netWorkSeconds,
        activeSeconds: metrics.activeSeconds,
        idleSeconds: metrics.idleSeconds,
        unclassifiedSeconds: metrics.unclassifiedSeconds,
        dailyTargetMinutes: session.employee.dailyTargetMinutes,
        targetCompletionPct: calculateTargetCompletionPct(
          Math.floor(metrics.netWorkSeconds / 60),
          session.employee.dailyTargetMinutes,
        ),
      },
      aggregates: {
        keyboardCount: session.keyboardCount,
        mouseClickCount: session.mouseClickCount,
        mouseMovementCount: session.mouseMovementCount,
        mouseScrollCount: session.mouseScrollCount,
        breaksCount: session.breaks.length,
        activityBucketsCount: session.activityEvents.length,
      },
      policy: {
        idleThresholdSeconds: settings?.idleThresholdSeconds ?? 300,
        activityBucketSeconds: settings?.activityBucketSeconds ?? 60,
        heartbeatIntervalSeconds: settings?.heartbeatIntervalSeconds ?? 30,
      },
      dataQualityFlags: session.dataQualityFlags,
      hasDataQualityWarning: session.hasDataQualityWarning,
      generatedReports: session.generatedReports,
    };
  }

  async getSessionTimeline(
    user: AuthenticatedUserContext,
    sessionId: string,
    query: { category?: string; from?: string; to?: string },
  ) {
    const { session, refNow } = await this.loadOwnedSession(user, sessionId);
    const windowEnd = session.clockOutAt ?? refNow;

    const systemEvents = session.deviceId
      ? await this.prisma.deviceSystemEvent.findMany({
          where: {
            deviceId: session.deviceId,
            OR: [
              { sessionId: session.id },
              {
                occurredAt: {
                  gte: new Date(session.clockInAt.getTime() - 60_000),
                  lte: new Date(windowEnd.getTime() + 60_000),
                },
              },
            ],
          },
          orderBy: { occurredAt: 'asc' },
          take: 300,
        })
      : [];

    const events: Array<{
      id: string;
      timestamp: string;
      endTimestamp: string | null;
      durationSeconds: number | null;
      category: TimelineCategory;
      eventType: string;
      title: string;
      status: string;
      source: string;
      explanation: string;
      details?: Record<string, unknown>;
    }> = [];

    events.push({
      id: `ci-${session.id}`,
      timestamp: session.clockInAt.toISOString(),
      endTimestamp: null,
      durationSeconds: null,
      category: 'ATTENDANCE',
      eventType: 'CLOCK_IN',
      title: 'Clocked in to work session',
      status: 'CONFIRMED',
      source: session.device?.deviceName ?? 'Tekzow Backend',
      explanation: 'Authoritative server clock-in timestamp recorded.',
    });

    for (const b of session.breaks) {
      const bDur = calculateBreakSeconds(
        [{ startedAt: b.startedAt, endedAt: b.endedAt }],
        session.clockInAt,
        session.clockOutAt,
        refNow,
      );
      events.push({
        id: `bs-${b.id}`,
        timestamp: b.startedAt.toISOString(),
        endTimestamp: b.endedAt?.toISOString() ?? null,
        durationSeconds: bDur,
        category: 'BREAK',
        eventType: 'BREAK_STARTED',
        title: b.note ? `Break started (${b.note})` : 'Break started',
        status: b.endedAt ? 'COMPLETED' : 'OPEN',
        source: 'employee-action',
        explanation: b.endedAt
          ? `Break lasted ${formatSecondsAsClock(bDur)} and is excluded from net work time.`
          : 'Break is currently active.',
        details: { breakId: b.id, recoveryClosed: b.recoveryClosed, note: b.note },
      });
      if (b.endedAt) {
        events.push({
          id: `be-${b.id}`,
          timestamp: b.endedAt.toISOString(),
          endTimestamp: null,
          durationSeconds: bDur,
          category: 'BREAK',
          eventType: 'BREAK_ENDED',
          title: b.recoveryClosed ? 'Open break auto-recovered' : 'Break ended',
          status: b.recoveryClosed ? 'RECOVERED' : 'CONFIRMED',
          source: b.recoveryClosed ? 'recovery-policy' : 'employee-action',
          explanation: b.recoveryClosed
            ? 'Open break closed automatically on clock-out per recovery policy.'
            : 'Employee resumed working.',
        });
      }
    }

    for (const ev of session.activityEvents) {
      const cls =
        ev.unclassifiedSeconds > 0
          ? 'UNCLASSIFIED_INTERVAL'
          : ev.idleSeconds > ev.activeSeconds
            ? 'IDLE_INTERVAL'
            : 'ACTIVE_INTERVAL';
      const startIso = new Date(ev.recordedAt.getTime() - ev.bucketSeconds * 1000).toISOString();
      events.push({
        id: `act-${ev.id}`,
        timestamp: startIso,
        endTimestamp: ev.recordedAt.toISOString(),
        durationSeconds: ev.bucketSeconds,
        category: 'ACTIVITY',
        eventType: cls,
        title:
          cls === 'UNCLASSIFIED_INTERVAL'
            ? 'Unclassified activity interval'
            : cls === 'IDLE_INTERVAL'
              ? 'Idle interval recorded'
              : 'Active work interval recorded',
        status: ev.isDeviceLocked || ev.permissionLost ? 'UNAVAILABLE' : 'VERIFIED',
        source: session.device?.deviceName ?? 'telemetry-collector',
        explanation:
          cls === 'UNCLASSIFIED_INTERVAL'
            ? 'Screen locked, display asleep, system suspended, or OS hook unavailable.'
            : `Aggregate counts: ${ev.keyboardCount} keys, ${ev.mouseClickCount} clicks, ${ev.mouseScrollCount} scrolls.`,
        details: {
          batchId: ev.batchId,
          keyboardCount: ev.keyboardCount,
          mouseClickCount: ev.mouseClickCount,
          mouseScrollCount: ev.mouseScrollCount,
          activeSeconds: ev.activeSeconds,
          idleSeconds: ev.idleSeconds,
          unclassifiedSeconds: ev.unclassifiedSeconds,
        },
      });
    }

    for (const sys of systemEvents) {
      events.push({
        id: `sys-${sys.id}`,
        timestamp: sys.occurredAt.toISOString(),
        endTimestamp: null,
        durationSeconds: null,
        category: 'SYSTEM',
        eventType: sys.eventType,
        title: sys.eventType.replace(/_/g, ' '),
        status: 'DETECTED',
        source: sys.source,
        explanation: `Operating-system event reported by ${sys.source}.`,
      });
    }

    for (const sync of session.synchronizationBatches) {
      events.push({
        id: `sync-${sync.id}`,
        timestamp: sync.receivedAt.toISOString(),
        endTimestamp: null,
        durationSeconds: null,
        category: 'SYNC',
        eventType: sync.status === 'FAILED' ? 'SYNC_FAILED' : 'SYNC_COMPLETED',
        title:
          sync.status === 'FAILED'
            ? 'Telemetry synchronization failed'
            : `Telemetry batch acknowledged (${sync.recordsCount} bucket)`,
        status: sync.status,
        source: 'sync-engine',
        explanation: sync.errorMessage ?? `Batch ${sync.batchId.slice(0, 8)} persisted cleanly.`,
      });
    }

    for (const corr of session.corrections) {
      events.push({
        id: `corr-${corr.id}`,
        timestamp: corr.createdAt.toISOString(),
        endTimestamp: corr.reviewedAt?.toISOString() ?? null,
        durationSeconds: null,
        category: 'AUDIT',
        eventType: `CORRECTION_${corr.status}`,
        title: `Attendance correction (${corr.status})`,
        status: corr.status,
        source: corr.requestedBy.fullName,
        explanation: corr.reason,
      });
    }

    if (session.clockOutAt) {
      events.push({
        id: `co-${session.id}`,
        timestamp: session.clockOutAt.toISOString(),
        endTimestamp: null,
        durationSeconds: null,
        category: 'ATTENDANCE',
        eventType: 'CLOCK_OUT',
        title: 'Clocked out of work session',
        status: 'CONFIRMED',
        source: session.device?.deviceName ?? 'Tekzow Backend',
        explanation: 'Authoritative server clock-out completed and daily summary reconciled.',
      });
    }

    events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    const fromMs = query.from ? new Date(query.from).getTime() : null;
    const toMs = query.to ? new Date(query.to).getTime() : null;
    const filtered = events.filter((ev) => {
      if (query.category && ev.category !== query.category) return false;
      const ms = new Date(ev.timestamp).getTime();
      if (fromMs !== null && Number.isFinite(fromMs) && ms < fromMs) return false;
      if (toMs !== null && Number.isFinite(toMs) && ms > toMs) return false;
      return true;
    });

    return {
      sessionId: session.id,
      totalCount: events.length,
      filteredCount: filtered.length,
      events: filtered,
    };
  }

  async getSessionActivity(
    user: AuthenticatedUserContext,
    sessionId: string,
    query: { from?: string; to?: string },
  ) {
    const { session, metrics, tz } = await this.loadOwnedSession(user, sessionId);
    const fromMs = query.from ? new Date(query.from).getTime() : null;
    const toMs = query.to ? new Date(query.to).getTime() : null;

    const buckets = session.activityEvents.filter((ev) => {
      const ms = ev.recordedAt.getTime();
      if (fromMs !== null && Number.isFinite(fromMs) && ms < fromMs) return false;
      if (toMs !== null && Number.isFinite(toMs) && ms > toMs) return false;
      return true;
    });

    const qualifying = buckets.filter(
      (b) => b.keyboardCount + b.mouseClickCount + b.mouseMovementCount + b.mouseScrollCount > 0,
    );

    const minuteSeries = buckets.map((b) => ({
      id: b.id,
      recordedAt: b.recordedAt.toISOString(),
      minuteLabel: new Intl.DateTimeFormat('en-IN', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(b.recordedAt),
      bucketSeconds: b.bucketSeconds,
      keyboardCount: b.keyboardCount,
      mouseClickCount: b.mouseClickCount,
      mouseScrollCount: b.mouseScrollCount,
      mouseMovementCount: b.mouseMovementCount,
      activeSeconds: b.activeSeconds,
      idleSeconds: b.idleSeconds,
      unclassifiedSeconds: b.unclassifiedSeconds,
      isDeviceLocked: b.isDeviceLocked,
      permissionLost: b.permissionLost,
    }));

    const appTotals = new Map<string, { appName: string; windowTitle: string | null; seconds: number }>();
    for (const ev of buckets) {
      if (Array.isArray(ev.appUsages)) {
        for (const u of ev.appUsages as Array<{ appName?: string; windowTitle?: string | null; seconds?: number }>) {
          if (!u?.appName || !u.seconds) continue;
          const prev = appTotals.get(u.appName) ?? {
            appName: u.appName,
            windowTitle: u.windowTitle ?? null,
            seconds: 0,
          };
          prev.seconds += Number(u.seconds) || 0;
          if (u.windowTitle) prev.windowTitle = u.windowTitle;
          appTotals.set(u.appName, prev);
        }
      }
    }

    // Hour-by-hour aggregation in configured timezone
    const hourMap = new Map<string, { hour: string; activeSeconds: number; idleSeconds: number; unclassifiedSeconds: number; interactions: number }>();
    for (const ev of buckets) {
      const hLabel =
        new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: '2-digit', hour12: false }).format(ev.recordedAt) + ':00';
      const curr = hourMap.get(hLabel) ?? {
        hour: hLabel,
        activeSeconds: 0,
        idleSeconds: 0,
        unclassifiedSeconds: 0,
        interactions: 0,
      };
      curr.activeSeconds += ev.activeSeconds;
      curr.idleSeconds += ev.idleSeconds;
      curr.unclassifiedSeconds += ev.unclassifiedSeconds;
      curr.interactions += ev.keyboardCount + ev.mouseClickCount + ev.mouseScrollCount;
      hourMap.set(hLabel, curr);
    }

    const totalKb = buckets.reduce((s, b) => s + b.keyboardCount, 0);
    const totalClicks = buckets.reduce((s, b) => s + b.mouseClickCount, 0);
    const totalScrolls = buckets.reduce((s, b) => s + b.mouseScrollCount, 0);
    const totalMoves = buckets.reduce((s, b) => s + b.mouseMovementCount, 0);

    return {
      sessionId: session.id,
      deviceName: session.device?.deviceName ?? 'Unavailable',
      collectionAvailable: !buckets.some((b) => b.permissionLost),
      monitoringGapsCount: buckets.filter((b) => b.permissionLost || b.isDeviceLocked || b.unclassifiedSeconds > 0).length,
      keyboard: {
        totalCount: totalKb || session.keyboardCount,
        firstInteractionAt: qualifying[0]?.recordedAt.toISOString() ?? null,
        lastInteractionAt: qualifying[qualifying.length - 1]?.recordedAt.toISOString() ?? null,
      },
      mouse: {
        clickCount: totalClicks || session.mouseClickCount,
        scrollCount: totalScrolls || session.mouseScrollCount,
        movementCount: totalMoves || session.mouseMovementCount,
      },
      durations: {
        elapsedSeconds: metrics.elapsedSeconds,
        breakSeconds: metrics.breakSeconds,
        netWorkSeconds: metrics.netWorkSeconds,
        activeSeconds: metrics.activeSeconds,
        idleSeconds: metrics.idleSeconds,
        unclassifiedSeconds: metrics.unclassifiedSeconds,
      },
      minuteSeries,
      hourlyBreakdown: Array.from(hourMap.values()),
      topApps: Array.from(appTotals.values()).sort((a, b) => b.seconds - a.seconds),
    };
  }

  async getSessionBreaks(user: AuthenticatedUserContext, sessionId: string) {
    const { session, refNow } = await this.loadOwnedSession(user, sessionId);
    const items = session.breaks.map((b, idx) => {
      const durationSeconds = calculateBreakSeconds(
        [{ startedAt: b.startedAt, endedAt: b.endedAt }],
        session.clockInAt,
        session.clockOutAt,
        refNow,
      );
      return {
        id: b.id,
        reference: `BRK-${idx + 1}`,
        index: idx + 1,
        startedAt: b.startedAt.toISOString(),
        endedAt: b.endedAt?.toISOString() ?? null,
        durationSeconds,
        status: b.endedAt ? 'COMPLETED' : 'OPEN',
        recoveryClosed: b.recoveryClosed,
        note: b.note,
      };
    });

    const completed = items.filter((b) => b.status === 'COMPLETED');
    const totalBreakSeconds = items.reduce((s, b) => s + b.durationSeconds, 0);
    const averageCompletedBreakSeconds =
      completed.length > 0
        ? Math.round(completed.reduce((s, b) => s + b.durationSeconds, 0) / completed.length)
        : 0;

    return {
      sessionId: session.id,
      totalBreaks: items.length,
      totalBreakSeconds,
      averageCompletedBreakSeconds,
      items,
    };
  }

  async getSessionDevice(user: AuthenticatedUserContext, sessionId: string) {
    const { session } = await this.loadOwnedSession(user, sessionId);
    if (!session.device) {
      return { sessionId: session.id, device: null, latestTelemetry: null };
    }
    const { deviceCredentialHash: _omit, ...safeDevice } = session.device;
    const latestTelemetry = await this.prisma.deviceTelemetry.findFirst({
      where: { deviceId: session.device.id },
      orderBy: { collectedAt: 'desc' },
    });

    return {
      sessionId: session.id,
      device: safeDevice,
      latestTelemetry,
    };
  }

  async getSessionTelemetry(
    user: AuthenticatedUserContext,
    sessionId: string,
    query: { interval?: string; from?: string; to?: string },
  ) {
    const { session, refNow } = await this.loadOwnedSession(user, sessionId);
    if (!session.deviceId) {
      return { sessionId: session.id, interval: query.interval ?? '1m', samples: [], gapsCount: 0 };
    }

    const fromDate = query.from
      ? new Date(query.from)
      : new Date(session.clockInAt.getTime() - 60_000);
    const toDate = query.to
      ? new Date(query.to)
      : new Date((session.clockOutAt ?? refNow).getTime() + 60_000);

    const raw = await this.prisma.deviceTelemetry.findMany({
      where: {
        deviceId: session.deviceId,
        collectedAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { collectedAt: 'asc' },
      take: 500,
    });

    const bucketMinutes = query.interval === '15m' ? 15 : query.interval === '5m' ? 5 : 1;
    const bucketMs = bucketMinutes * 60_000;

    // Group strictly real measured samples into interval buckets (never fabricate missing windows)
    const grouped = new Map<number, typeof raw>();
    for (const r of raw) {
      const key = Math.floor(r.collectedAt.getTime() / bucketMs) * bucketMs;
      const arr = grouped.get(key) ?? [];
      arr.push(r);
      grouped.set(key, arr);
    }

    const samples = Array.from(grouped.entries()).map(([, items]) => {
      const last = items[items.length - 1];
      const cpus = items.map((i) => i.cpuUsagePct).filter((v): v is number => v !== null);
      const rams = items.map((i) => i.ramUsagePct).filter((v): v is number => v !== null);
      return {
        collectedAt: last.collectedAt.toISOString(),
        cpuUsagePct: cpus.length > 0 ? Math.round((cpus.reduce((a, b) => a + b, 0) / cpus.length) * 10) / 10 : null,
        ramUsagePct: rams.length > 0 ? Math.round((rams.reduce((a, b) => a + b, 0) / rams.length) * 10) / 10 : null,
        batteryPercent: last.batteryPercent,
        isCharging: last.isCharging,
        powerStatus: last.powerStatus,
        displayCount: last.displayCount,
        isScreenLocked: last.isScreenLocked,
        isDisplaySleeping: last.isDisplaySleeping,
        networkConnected: last.networkConnected,
        activeAppName: last.activeAppName,
        samplesCount: items.length,
      };
    });

    let gapsCount = 0;
    for (let i = 1; i < samples.length; i++) {
      const gap = new Date(samples[i].collectedAt).getTime() - new Date(samples[i - 1].collectedAt).getTime();
      if (gap > Math.max(90_000, bucketMs * 2)) {
        gapsCount += 1;
      }
    }

    return {
      sessionId: session.id,
      interval: `${bucketMinutes}m`,
      totalRawSamples: raw.length,
      samples,
      gapsCount,
    };
  }

  async getSessionDataQuality(user: AuthenticatedUserContext, sessionId: string) {
    const { session, metrics } = await this.loadOwnedSession(user, sessionId);
    const classifiedSeconds = metrics.activeSeconds + metrics.idleSeconds;
    const totalMonitored = classifiedSeconds + metrics.unclassifiedSeconds;
    const monitoringAvailabilityPct =
      totalMonitored > 0
        ? Math.round((classifiedSeconds / totalMonitored) * 1000) / 10
        : metrics.elapsedSeconds > 0
          ? 0
          : 100;

    const failedSyncs = session.synchronizationBatches.filter((b) => b.status === 'FAILED').length;
    const missingTelemetryIntervals = Math.max(
      0,
      Math.floor(Math.max(0, metrics.netWorkSeconds - totalMonitored) / 60),
    );

    let reliabilityState: 'VERIFIED' | 'DELAYED' | 'INCOMPLETE' | 'UNAVAILABLE' | 'CORRECTED' | 'REQUIRES_REVIEW' = 'VERIFIED';
    if (session.corrections.some((c) => c.status === 'APPLIED')) {
      reliabilityState = 'CORRECTED';
    } else if (session.hasDataQualityWarning || session.dataQualityIssues.length > 0) {
      reliabilityState = 'REQUIRES_REVIEW';
    } else if (failedSyncs > 0) {
      reliabilityState = 'DELAYED';
    } else if (!session.clockOutAt || session.status === 'INTERRUPTED') {
      reliabilityState = 'INCOMPLETE';
    } else if (session.activityEvents.length === 0 && metrics.netWorkSeconds >= 120) {
      reliabilityState = 'UNAVAILABLE';
    }

    return {
      sessionId: session.id,
      reliabilityState,
      elapsedSeconds: metrics.elapsedSeconds,
      classifiedSeconds,
      unclassifiedSeconds: metrics.unclassifiedSeconds,
      monitoringAvailabilityPct,
      missingTelemetryIntervals,
      failedSyncCount: failedSyncs,
      lastCollectionAt:
        session.activityEvents[session.activityEvents.length - 1]?.recordedAt.toISOString() ?? null,
      lastServerAckAt:
        session.synchronizationBatches[session.synchronizationBatches.length - 1]?.receivedAt.toISOString() ?? null,
      flags: session.dataQualityFlags,
      issues: session.dataQualityIssues,
      correctionStatus: session.corrections[0]?.status ?? 'NONE',
    };
  }

  async getSessionAudit(user: AuthenticatedUserContext, sessionId: string) {
    const { session } = await this.loadOwnedSession(user, sessionId);
    const logs = await this.prisma.auditLog.findMany({
      where: {
        organizationId: user.organizationId,
        entityId: session.id,
      },
      include: {
        actorUser: { select: { fullName: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return {
      sessionId: session.id,
      corrections: session.corrections,
      auditLogs: logs.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entityType,
        actor: l.actorUser?.fullName ?? 'System',
        actorRole: l.actorUser?.role ?? 'SYSTEM',
        details: l.details,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  async exportSessionCsv(
    user: AuthenticatedUserContext,
    sessionId: string,
    kind: 'activity' | 'attendance',
  ) {
    const overview = await this.getSessionOverview(user, sessionId);
    const activity = await this.getSessionActivity(user, sessionId, {});
    const breaks = await this.getSessionBreaks(user, sessionId);

    const esc = (v: unknown) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    if (kind === 'activity') {
      const hdr = ['Recorded At', 'Bucket (s)', 'Keys', 'Clicks', 'Scrolls', 'Active (s)', 'Idle (s)', 'Unclassified (s)', 'Locked', 'Permission Lost'];
      const rows = activity.minuteSeries.map((m) =>
        [
          m.recordedAt,
          m.bucketSeconds,
          m.keyboardCount,
          m.mouseClickCount,
          m.mouseScrollCount,
          m.activeSeconds,
          m.idleSeconds,
          m.unclassifiedSeconds,
          m.isDeviceLocked,
          m.permissionLost,
        ]
          .map(esc)
          .join(','),
      );
      return {
        filename: `tekzow-session-${overview.readableRef}-activity.csv`,
        content: [hdr.map(esc).join(','), ...rows].join('\r\n'),
      };
    }

    const hdr = ['Session Ref', 'Date', 'Clock In', 'Clock Out', 'Elapsed (s)', 'Break (s)', 'Net (s)', 'Active (s)', 'Idle (s)', 'Unclassified (s)', 'Breaks Count', 'Status'];
    const row = [
      overview.readableRef,
      overview.sessionDate,
      overview.clockInAt,
      overview.clockOutAt ?? 'Ongoing',
      overview.calculations.elapsedSeconds,
      overview.calculations.breakSeconds,
      overview.calculations.netWorkSeconds,
      overview.calculations.activeSeconds,
      overview.calculations.idleSeconds,
      overview.calculations.unclassifiedSeconds,
      breaks.totalBreaks,
      overview.status,
    ]
      .map(esc)
      .join(',');

    return {
      filename: `tekzow-session-${overview.readableRef}-attendance.csv`,
      content: [hdr.map(esc).join(','), row].join('\r\n'),
    };
  }

  async generateSessionPdfReport(
    user: AuthenticatedUserContext,
    sessionId: string,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const overview = await this.getSessionOverview(user, sessionId);
    const breaks = await this.getSessionBreaks(user, sessionId);
    const activity = await this.getSessionActivity(user, sessionId, {});
    const deviceRes = await this.getSessionDevice(user, sessionId);
    const telRes = await this.getSessionTelemetry(user, sessionId, { interval: '1m' });
    const timelineRes = await this.getSessionTimeline(user, sessionId, {});
    const dqRes = await this.getSessionDataQuality(user, sessionId);
    const auditRes = await this.getSessionAudit(user, sessionId);

    const now = new Date();
    const reportRef = `RPT-${sessionId.slice(0, 8).toUpperCase()}-${now.getTime().toString().slice(-5)}`;
    const filename = `tekzow-session-${overview.readableRef}-${overview.sessionDate}.pdf`;

    const reportRow = await this.prisma.generatedReport.create({
      data: {
        organizationId: user.organizationId,
        employeeId: overview.employee.id,
        sessionId: overview.sessionId,
        requestedByUserId: user.userId,
        reportRef,
        reportType: 'SESSION_PDF',
        status: ReportGenerationStatus.GENERATING,
        filename,
        timezone: overview.timezone,
        isSnapshot: overview.isOngoing,
      },
    });

    try {
      const pdfInput: SessionPdfInput = {
        reportRef,
        generatedAtIso: now.toISOString(),
        timezone: overview.timezone,
        isSnapshot: overview.isOngoing,
        overview: {
          sessionId: overview.sessionId,
          sessionDate: overview.sessionDate,
          status: overview.derivedStatusLabel,
          employeeName: overview.employee.fullName,
          employeeCode: overview.employee.employeeCode,
          department: overview.employee.department,
          designation: overview.employee.designation,
          deviceName: overview.device?.deviceName ?? 'Unassigned Device',
          clockInAt: overview.clockInAt,
          clockOutAt: overview.clockOutAt,
          elapsedSeconds: overview.calculations.elapsedSeconds,
          breakSeconds: overview.calculations.breakSeconds,
          netWorkSeconds: overview.calculations.netWorkSeconds,
          activeSeconds: overview.calculations.activeSeconds,
          idleSeconds: overview.calculations.idleSeconds,
          unclassifiedSeconds: overview.calculations.unclassifiedSeconds,
          dailyTargetMinutes: overview.calculations.dailyTargetMinutes,
          targetCompletionPct: overview.calculations.targetCompletionPct,
        },
        breaks: {
          totalBreaks: breaks.totalBreaks,
          totalBreakSeconds: breaks.totalBreakSeconds,
          averageCompletedBreakSeconds: breaks.averageCompletedBreakSeconds,
          items: breaks.items,
        },
        activity: {
          keyboardCount: activity.keyboard.totalCount,
          mouseClickCount: activity.mouse.clickCount,
          mouseScrollCount: activity.mouse.scrollCount,
          mouseMovementCount: activity.mouse.movementCount,
          firstInteractionAt: activity.keyboard.firstInteractionAt,
          lastInteractionAt: activity.keyboard.lastInteractionAt,
          minuteSeries: activity.minuteSeries,
          topApps: activity.topApps,
        },
        device: deviceRes.device
          ? {
              deviceName: deviceRes.device.deviceName,
              platform: deviceRes.device.platform,
              osVersion: deviceRes.device.osVersion,
              appVersion: deviceRes.device.appVersion,
              registeredAt: deviceRes.device.createdAt.toISOString(),
              lastSeenAt: deviceRes.device.lastSeenAt?.toISOString() ?? null,
              isActive: deviceRes.device.isActive,
              inventory: deviceRes.device.hardwareInventory,
              capabilities: deviceRes.device.capabilities.map((c) => ({
                capability: c.capability,
                status: c.status,
                detail: c.detail,
              })),
            }
          : null,
        telemetrySamples: telRes.samples.map((s) => ({
          collectedAt: s.collectedAt,
          cpuUsagePct: s.cpuUsagePct,
          ramUsagePct: s.ramUsagePct,
          batteryPercent: s.batteryPercent,
          powerStatus: s.powerStatus,
          isScreenLocked: s.isScreenLocked,
          networkConnected: s.networkConnected,
          displayCount: s.displayCount,
        })),
        timelineEvents: timelineRes.events,
        dataQuality: {
          reliabilityState: dqRes.reliabilityState,
          monitoringAvailabilityPct: dqRes.monitoringAvailabilityPct,
          missingTelemetryIntervals: dqRes.missingTelemetryIntervals,
          issues: dqRes.issues.map((i) => ({
            issueType: i.issueType,
            severity: i.severity,
            title: i.title,
            status: i.status,
          })),
          corrections: auditRes.corrections.map((c) => ({
            status: c.status,
            reason: c.reason,
            originalClockInAt: c.originalClockInAt.toISOString(),
            correctedClockInAt: c.correctedClockInAt?.toISOString() ?? null,
            createdAt: c.createdAt.toISOString(),
          })),
        },
      };

      const pdfBuffer = await buildSevenPageSessionPdf(pdfInput);

      const updated = await this.prisma.generatedReport.update({
        where: { id: reportRow.id },
        data: {
          status: ReportGenerationStatus.READY,
          byteLength: pdfBuffer.length,
          pageCount: 7,
          pdfBytes: Uint8Array.from(pdfBuffer),
        },
        select: {
          id: true,
          reportRef: true,
          reportType: true,
          status: true,
          filename: true,
          pageCount: true,
          byteLength: true,
          timezone: true,
          isSnapshot: true,
          generatedAt: true,
        },
      });

      await this.auditService.record({
        organizationId: user.organizationId,
        actorUserId: user.userId,
        action: 'SESSION_PDF_GENERATED',
        entityType: 'work_session',
        entityId: overview.sessionId,
        details: { reportId: updated.id, reportRef, byteLength: updated.byteLength },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await this.notificationsService.create({
        organizationId: user.organizationId,
        recipientUserId: user.userId,
        type: NotificationType.REPORT_GENERATED,
        title: 'Session PDF report ready',
        message: `Generated ${filename} (${updated.byteLength} bytes).`,
        entityType: 'work_session',
        entityId: overview.sessionId,
      });

      return updated;
    } catch (err) {
      await this.prisma.generatedReport.update({
        where: { id: reportRow.id },
        data: {
          status: ReportGenerationStatus.FAILED,
          errorMessage: err instanceof Error ? err.message : 'PDF generation failed',
        },
      });
      throw err;
    }
  }

  async getReportStatus(user: AuthenticatedUserContext, reportId: string) {
    const employeeId = this.requireEmployeeId(user);
    const report = await this.prisma.generatedReport.findFirst({
      where: {
        id: reportId,
        employeeId,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        reportRef: true,
        sessionId: true,
        reportType: true,
        status: true,
        filename: true,
        pageCount: true,
        byteLength: true,
        timezone: true,
        isSnapshot: true,
        errorMessage: true,
        generatedAt: true,
      },
    });
    if (!report) {
      throw new NotFoundException('Report not found or unauthorized');
    }
    return report;
  }

  async downloadReport(user: AuthenticatedUserContext, reportId: string) {
    const employeeId = this.requireEmployeeId(user);
    const report = await this.prisma.generatedReport.findFirst({
      where: {
        id: reportId,
        employeeId,
        organizationId: user.organizationId,
      },
    });
    if (!report || report.status !== ReportGenerationStatus.READY || !report.pdfBytes) {
      throw new NotFoundException('Downloadable PDF report not found or not ready');
    }
    return {
      filename: report.filename,
      buffer: Buffer.from(report.pdfBytes),
    };
  }
}
