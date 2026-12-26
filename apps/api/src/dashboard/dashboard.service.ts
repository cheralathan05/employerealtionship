import { Injectable } from '@nestjs/common';
import { EmployeeStatus, SessionStatus } from '@prisma/client';
import {
  calculateBreakSeconds,
  calculateElapsedSeconds,
  calculateNetWorkingSeconds,
  calculateTargetCompletionPct,
  classifyLiveEmployeeState,
  computeLiveOpenIntervalMetrics,
  ConnectionState,
  LiveEmployeeStatusDto,
  toLocalDateKey,
} from '@tekzow/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(
    organizationId: string,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
  ) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const hbInterval = settings?.heartbeatIntervalSeconds ?? 30;
    const idleThreshold = settings?.idleThresholdSeconds ?? 300;

    const todayKey = toLocalDateKey(new Date(), tz);
    const toKey = filters.to || todayKey;
    const fromKey = filters.from || todayKey;

    const fromDate = new Date(`${fromKey}T00:00:00.000Z`);
    const toDate = new Date(`${toKey}T23:59:59.999Z`);

    const employeeWhere = {
      organizationId,
      ...(filters.department ? { department: filters.department } : {}),
      ...(filters.employeeId ? { id: filters.employeeId } : {}),
    };

    const [
      employees,
      openSessions,
      summaries,
      activityEvents,
      departments,
      devices,
      openIssuesCount,
      anyInvitationCount,
      anySessionCount,
    ] = await this.prisma.$transaction([
        this.prisma.employee.findMany({
          where: employeeWhere,
          select: {
            id: true,
            status: true,
            dailyTargetMinutes: true,
            department: true,
          },
        }),
        this.prisma.workSession.findMany({
          where: {
            organizationId,
            clockOutAt: null,
            employee: employeeWhere,
          },
          include: {
            activityEvents: { orderBy: { recordedAt: 'desc' }, take: 1 },
            breaks: { where: { endedAt: null } },
          },
        }),
        this.prisma.dailySummary.findMany({
          where: {
            organizationId,
            summaryDate: { gte: fromDate, lte: toDate },
            employee: employeeWhere,
          },
          include: {
            employee: { select: { id: true, fullName: true, department: true } },
          },
          orderBy: { summaryDate: 'asc' },
        }),
        this.prisma.activityEvent.findMany({
          where: {
            session: {
              organizationId,
              employee: employeeWhere,
            },
            recordedAt: {
              gte: new Date(fromDate.getTime() - 6 * 3600 * 1000),
              lte: new Date(toDate.getTime() + 6 * 3600 * 1000),
            },
          },
          orderBy: { recordedAt: 'asc' },
          take: 2000,
        }),
        this.prisma.employee.findMany({
          where: { organizationId },
          select: { department: true },
          distinct: ['department'],
          orderBy: { department: 'asc' },
        }),
        this.prisma.device.findMany({
          where: { organizationId, isActive: true },
          select: { id: true, lastSeenAt: true },
        }),
        this.prisma.dataQualityIssue.count({
          where: { organizationId, status: { not: 'RESOLVED' } },
        }),
        this.prisma.invitation.count({ where: { organizationId } }),
        this.prisma.workSession.count({ where: { organizationId } }),
      ]);

    const totalEmployees = employees.length;
    const activeEmployees = employees.filter((e) => e.status === EmployeeStatus.ACTIVE).length;
    const inactiveEmployees = employees.filter((e) => e.status === EmployeeStatus.INACTIVE).length;

    const now = new Date();
    let currentlyWorking = 0;
    let currentlyOnBreak = 0;
    let currentlyIdle = 0;

    for (const s of openSessions) {
      if (s.status === SessionStatus.ON_BREAK || s.breaks.length > 0) {
        currentlyOnBreak += 1;
        continue;
      }
      const hbAgeSec = s.lastHeartbeatAt
        ? (now.getTime() - s.lastHeartbeatAt.getTime()) / 1000
        : Infinity;
      const latestBucket = s.activityEvents[0];
      const liveState = classifyLiveEmployeeState({
        hasOpenSession: true,
        sessionStatus: s.status,
        onBreak: false,
        clockInAt: s.clockInAt,
        lastInputAt: s.lastInputAt,
        lastHeartbeatAt: s.lastHeartbeatAt,
        latestBucketRecordedAt: latestBucket?.recordedAt ?? null,
        latestBucketActiveSeconds: latestBucket?.activeSeconds ?? 0,
        latestBucketIdleSeconds: latestBucket?.idleSeconds ?? 0,
        latestBucketUnclassifiedSeconds: latestBucket?.unclassifiedSeconds ?? 0,
        idleThresholdSeconds: idleThreshold,
        referenceNow: now,
      });
      if (liveState.status === 'IDLE') {
        currentlyIdle += 1;
      } else if (hbAgeSec <= hbInterval * 3) {
        currentlyWorking += 1;
      }
    }

    const clockedInEmployeeIds = new Set(openSessions.map((s) => s.employeeId));
    const notClockedIn = Math.max(0, activeEmployees - clockedInEmployeeIds.size);

    const totalNetWorkMinutes = summaries.reduce((acc, s) => acc + s.netWorkMinutes, 0);
    const totalActiveMinutes = summaries.reduce((acc, s) => acc + s.activeMinutes, 0);
    const totalIdleMinutes = summaries.reduce((acc, s) => acc + s.idleMinutes, 0);
    const totalBreakMinutes = summaries.reduce((acc, s) => acc + s.breakMinutes, 0);
    const totalUnclassifiedMinutes = summaries.reduce((acc, s) => acc + s.unclassifiedMinutes, 0);
    const totalTargetMinutes = summaries.reduce((acc, s) => acc + s.targetMinutes, 0);

    const disconnectedDevices = devices.filter(
      (d) => !d.lastSeenAt || (now.getTime() - d.lastSeenAt.getTime()) / 1000 > hbInterval * 6,
    ).length;

    const employeesRequiringReview = new Set(
      summaries.filter((s) => s.hasDataQualityWarning).map((s) => s.employeeId),
    ).size;

    const participatingEmployees = new Set(summaries.map((s) => s.employeeId)).size;
    const averageWorkingMinutes =
      participatingEmployees > 0 ? Math.round(totalNetWorkMinutes / participatingEmployees) : 0;

    const fallbackDailyTarget = employees.reduce((acc, e) => acc + e.dailyTargetMinutes, 0);
    const targetCompletionPct = calculateTargetCompletionPct(
      totalNetWorkMinutes,
      totalTargetMinutes > 0 ? totalTargetMinutes : fallbackDailyTarget,
    );

    // Build daily aggregated series directly from DailySummary rows
    const dailyMap = new Map<
      string,
      {
        date: string;
        netWorkMinutes: number;
        activeMinutes: number;
        idleMinutes: number;
        breakMinutes: number;
        targetMinutes: number;
        keyboardCount: number;
        mouseClickCount: number;
        mouseMovementCount: number;
        presentEmployees: Set<string>;
      }
    >();

    for (const s of summaries) {
      const key = s.summaryDate.toISOString().slice(0, 10);
      const entry = dailyMap.get(key) ?? {
        date: key,
        netWorkMinutes: 0,
        activeMinutes: 0,
        idleMinutes: 0,
        breakMinutes: 0,
        targetMinutes: 0,
        keyboardCount: 0,
        mouseClickCount: 0,
        mouseMovementCount: 0,
        presentEmployees: new Set<string>(),
      };
      entry.netWorkMinutes += s.netWorkMinutes;
      entry.activeMinutes += s.activeMinutes;
      entry.idleMinutes += s.idleMinutes;
      entry.breakMinutes += s.breakMinutes;
      entry.targetMinutes += s.targetMinutes;
      entry.keyboardCount += s.keyboardCount;
      entry.mouseClickCount += s.mouseClickCount;
      entry.mouseMovementCount += s.mouseMovementCount;
      if (s.totalMinutes > 0) {
        entry.presentEmployees.add(s.employeeId);
      }
      dailyMap.set(key, entry);
    }

    const dailySeries = Array.from(dailyMap.values()).map((d) => ({
      date: d.date,
      netWorkHours: Math.round((d.netWorkMinutes / 60) * 100) / 100,
      activeHours: Math.round((d.activeMinutes / 60) * 100) / 100,
      idleHours: Math.round((d.idleMinutes / 60) * 100) / 100,
      breakHours: Math.round((d.breakMinutes / 60) * 100) / 100,
      targetHours: Math.round((d.targetMinutes / 60) * 100) / 100,
      keyboardCount: d.keyboardCount,
      mouseClickCount: d.mouseClickCount,
      mouseMovementCount: d.mouseMovementCount,
      presentCount: d.presentEmployees.size,
    }));

    // Hourly interaction buckets for Today / selected range
    const hourlyMap = new Map<
      string,
      { hour: string; keyboardCount: number; mouseClickCount: number; mouseMovementCount: number }
    >();
    for (const ev of activityEvents) {
      const localDay = toLocalDateKey(ev.recordedAt, tz);
      if (localDay < fromKey || localDay > toKey) continue;
      const hourLabel = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        hour12: false,
      }).format(ev.recordedAt);
      const key = `${localDay} ${hourLabel}:00`;
      const row = hourlyMap.get(key) ?? {
        hour: key,
        keyboardCount: 0,
        mouseClickCount: 0,
        mouseMovementCount: 0,
      };
      row.keyboardCount += ev.keyboardCount;
      row.mouseClickCount += ev.mouseClickCount;
      row.mouseMovementCount += ev.mouseMovementCount;
      hourlyMap.set(key, row);
    }

    return {
      kpis: {
        totalEmployees,
        activeEmployees,
        inactiveEmployees,
        currentlyWorking,
        currentlyOnBreak,
        currentlyIdle,
        notClockedIn,
        disconnectedDevices,
        employeesRequiringReview,
        openIssuesCount,
        totalNetWorkMinutes,
        totalActiveMinutes,
        totalIdleMinutes,
        totalUnclassifiedMinutes,
        totalBreakMinutes,
        averageWorkingMinutes,
        targetCompletionPct,
      },
      onboarding: {
        organizationConfigured: Boolean(settings),
        hasEmployees: totalEmployees > 0,
        hasInvitations: anyInvitationCount > 0,
        hasRegisteredDevices: devices.length > 0,
        hasRecordedSessions: anySessionCount > 0,
      },
      charts: {
        dailySeries,
        interactionSeries: Array.from(hourlyMap.values()),
      },
      departments: departments.map((d) => d.department),
      timezone: tz,
      range: { from: fromKey, to: toKey },
    };
  }

  async getLiveWorkforce(organizationId: string): Promise<{
    employees: LiveEmployeeStatusDto[];
    heartbeatIntervalSeconds: number;
    serverNow: string;
  }> {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const hbInterval = settings?.heartbeatIntervalSeconds ?? 30;
    const idleThreshold = settings?.idleThresholdSeconds ?? 300;
    const now = new Date();

    const employees = await this.prisma.employee.findMany({
      where: { organizationId, status: EmployeeStatus.ACTIVE },
      include: {
        devices: {
          where: { isActive: true },
          orderBy: { lastSeenAt: 'desc' },
          take: 1,
        },
        workSessions: {
          where: { clockOutAt: null },
          include: {
            device: true,
            breaks: { orderBy: { startedAt: 'asc' } },
            activityEvents: { orderBy: { recordedAt: 'desc' }, take: 1 },
          },
          take: 1,
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const items: LiveEmployeeStatusDto[] = employees.map((emp) => {
      const openSession = emp.workSessions[0] ?? null;
      const activeDevice = openSession?.device ?? emp.devices[0] ?? null;
      const latestHeartbeat = openSession?.lastHeartbeatAt ?? activeDevice?.lastSeenAt ?? null;
      const syncPendingCount = activeDevice?.syncPendingCount ?? 0;

      let connectionState: ConnectionState = 'OFFLINE';
      if (activeDevice) {
        if (syncPendingCount > 0) {
          connectionState = 'SYNC_PENDING';
        } else if (latestHeartbeat) {
          const ageSec = (now.getTime() - latestHeartbeat.getTime()) / 1000;
          if (ageSec <= hbInterval * 2.5) {
            connectionState = 'CONNECTED';
          } else if (ageSec <= hbInterval * 6) {
            connectionState = 'STALE';
          } else {
            connectionState = 'DISCONNECTED';
          }
        }
      }

      if (!openSession) {
        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          department: emp.department,
          designation: emp.designation,
          employeeStatus: emp.status,
          sessionId: null,
          sessionStatus: null,
          clockInAt: null,
          elapsedSeconds: 0,
          breakSeconds: 0,
          netWorkSeconds: 0,
          activeSeconds: 0,
          idleSeconds: 0,
          unclassifiedSeconds: 0,
          breakActive: false,
          activeClassification: 'NOT_CLOCKED_IN',
          latestHeartbeatAt: latestHeartbeat?.toISOString() ?? null,
          deviceId: activeDevice?.id ?? null,
          deviceName: activeDevice?.deviceName ?? null,
          connectionState,
          syncPendingCount,
          batteryPercent: activeDevice?.batteryPercent ?? null,
          isCharging: activeDevice?.isCharging ?? null,
          powerStatus: activeDevice?.powerStatus ?? null,
          monitorCount: activeDevice?.monitorCount ?? 1,
          systemUptimeSeconds: activeDevice?.systemUptimeSeconds ?? null,
          isDisplaySleeping: activeDevice?.isDisplaySleeping ?? false,
          isScreenLocked: activeDevice?.isScreenLocked ?? false,
          lastClockDriftMs: activeDevice?.lastClockDriftMs ?? 0,
          lastActiveApp: activeDevice?.lastActiveApp ?? null,
          idleThresholdSeconds: idleThreshold,
          secondsSinceLastInput: null,
          lastInputAt: null,
        };
      }

      const elapsedSeconds = calculateElapsedSeconds(openSession.clockInAt, null, now);
      const breakSeconds = calculateBreakSeconds(
        openSession.breaks,
        openSession.clockInAt,
        null,
        now,
      );
      const netWorkSeconds = calculateNetWorkingSeconds(elapsedSeconds, breakSeconds);
      const breakActive =
        openSession.status === SessionStatus.ON_BREAK ||
        openSession.breaks.some((b) => b.endedAt === null);

      const latestBucket = openSession.activityEvents[0];
      const liveMetrics = computeLiveOpenIntervalMetrics({
        clockInAt: openSession.clockInAt,
        clockOutAt: openSession.clockOutAt,
        breaks: openSession.breaks,
        sessionStatus: openSession.status,
        persistedActiveSeconds: openSession.activeSeconds,
        persistedIdleSeconds: openSession.idleSeconds,
        persistedUnclassifiedSeconds: openSession.unclassifiedSeconds,
        lastInputAt: openSession.lastInputAt,
        lastHeartbeatAt: openSession.lastHeartbeatAt,
        latestBucketRecordedAt: latestBucket?.recordedAt ?? null,
        idleThresholdSeconds: idleThreshold,
        isScreenLocked: activeDevice?.isScreenLocked ?? false,
        isDisplaySleeping: activeDevice?.isDisplaySleeping ?? false,
        referenceNow: now,
      });
      const liveState = classifyLiveEmployeeState({
        hasOpenSession: true,
        sessionStatus: openSession.status,
        onBreak: breakActive,
        clockInAt: openSession.clockInAt,
        lastInputAt: openSession.lastInputAt,
        lastHeartbeatAt: openSession.lastHeartbeatAt,
        latestBucketRecordedAt: latestBucket?.recordedAt ?? null,
        latestBucketActiveSeconds: latestBucket?.activeSeconds ?? 0,
        latestBucketIdleSeconds: latestBucket?.idleSeconds ?? 0,
        latestBucketUnclassifiedSeconds: latestBucket?.unclassifiedSeconds ?? 0,
        idleThresholdSeconds: idleThreshold,
        referenceNow: now,
      });
      const activeClassification: LiveEmployeeStatusDto['activeClassification'] =
        breakActive
          ? 'BREAK'
          : liveMetrics.currentState === 'IDLE'
            ? 'IDLE'
            : liveState.status;

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        department: emp.department,
        designation: emp.designation,
        employeeStatus: emp.status,
        sessionId: openSession.id,
        sessionStatus: openSession.status,
        clockInAt: openSession.clockInAt.toISOString(),
        elapsedSeconds: liveMetrics.elapsedSeconds,
        breakSeconds: liveMetrics.breakSeconds,
        netWorkSeconds: liveMetrics.netWorkSeconds,
        activeSeconds: liveMetrics.activeSeconds,
        idleSeconds: liveMetrics.idleSeconds,
        unclassifiedSeconds: liveMetrics.unclassifiedSeconds,
        breakActive,
        activeClassification,
        latestHeartbeatAt: latestHeartbeat?.toISOString() ?? null,
        deviceId: activeDevice?.id ?? null,
        deviceName: activeDevice?.deviceName ?? null,
        connectionState,
        syncPendingCount,
        batteryPercent: activeDevice?.batteryPercent ?? null,
        isCharging: activeDevice?.isCharging ?? null,
        powerStatus: activeDevice?.powerStatus ?? null,
        monitorCount: activeDevice?.monitorCount ?? 1,
        systemUptimeSeconds: activeDevice?.systemUptimeSeconds ?? null,
        isDisplaySleeping: activeDevice?.isDisplaySleeping ?? false,
        isScreenLocked: activeDevice?.isScreenLocked ?? false,
        lastClockDriftMs: activeDevice?.lastClockDriftMs ?? 0,
        lastActiveApp: activeDevice?.lastActiveApp ?? null,
        idleThresholdSeconds: idleThreshold,
        secondsSinceLastInput: liveState.secondsSinceLastInput,
        lastInputAt: openSession.lastInputAt?.toISOString() ?? null,
      };
    });

    return {
      employees: items,
      heartbeatIntervalSeconds: hbInterval,
      serverNow: now.toISOString(),
    };
  }

  async globalSearch(organizationId: string, query: string) {
    const q = query.trim();
    if (!q) {
      return { employees: [], devices: [], invitations: [] };
    }

    const [employees, devices, invitations] = await this.prisma.$transaction([
      this.prisma.employee.findMany({
        where: {
          organizationId,
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { employeeCode: { contains: q, mode: 'insensitive' } },
            { department: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, fullName: true, employeeCode: true, department: true, status: true },
        take: 6,
      }),
      this.prisma.device.findMany({
        where: {
          organizationId,
          OR: [
            { deviceName: { contains: q, mode: 'insensitive' } },
            { platform: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          deviceName: true,
          platform: true,
          isActive: true,
          employee: { select: { fullName: true } },
        },
        take: 5,
      }),
      this.prisma.invitation.findMany({
        where: {
          organizationId,
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { employeeCode: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, fullName: true, email: true, status: true },
        take: 5,
      }),
    ]);

    return { employees, devices, invitations };
  }

  async getDataQualityCenter(organizationId: string) {
    const [flaggedSessions, failedBatches, openStaleSessions] = await this.prisma.$transaction([
      this.prisma.workSession.findMany({
        where: {
          organizationId,
          OR: [
            { hasDataQualityWarning: true },
            { status: SessionStatus.INTERRUPTED },
            { unclassifiedSeconds: { gt: 0 } },
          ],
        },
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
          device: { select: { id: true, deviceName: true } },
        },
        orderBy: { clockInAt: 'desc' },
        take: 50,
      }),
      this.prisma.synchronizationBatch.findMany({
        where: {
          employee: { organizationId },
          status: 'FAILED',
        },
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true } },
          device: { select: { id: true, deviceName: true } },
        },
        orderBy: { receivedAt: 'desc' },
        take: 30,
      }),
      this.prisma.workSession.findMany({
        where: {
          organizationId,
          clockOutAt: null,
          lastHeartbeatAt: { lt: new Date(Date.now() - 180 * 1000) },
        },
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
        },
        orderBy: { clockInAt: 'desc' },
      }),
    ]);

    return {
      flaggedSessions,
      failedBatches,
      openStaleSessions,
      summary: {
        flaggedSessionsCount: flaggedSessions.length,
        failedBatchesCount: failedBatches.length,
        staleOpenSessionsCount: openStaleSessions.length,
      },
    };
  }
}
