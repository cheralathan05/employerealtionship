import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DataQualityIssueType,
  DataQualitySeverity,
  NotificationType,
  OpenBreakRecoveryPolicy,
  Prisma,
  SessionStatus,
} from '@prisma/client';
import {
  calculateBreakSeconds,
  calculateElapsedSeconds,
  calculateNetWorkingSeconds,
  calculateSessionMetrics,
  classifyLiveEmployeeState,
  computeLiveOpenIntervalMetrics,
  splitIntervalByLocalDay,
  toLocalDateKey,
  WS_EVENTS,
} from '@tekzow/shared';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { DataQualityService } from '../data-quality/data-quality.service';
import { DevicesService } from '../devices/devices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { SmartRankingService } from '../workforce/smart-ranking.service';

@Injectable()
export class TrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devicesService: DevicesService,
    private readonly notificationsService: NotificationsService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly dataQualityService: DataQualityService,
    private readonly smartRanking: SmartRankingService,
  ) {}

  async clockIn(
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: { deviceId: string; monitoringAcknowledged: boolean; clientClockInAt?: string },
    ipAddress?: string | null,
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employees can clock in');
    }

    await this.devicesService.verifyActiveDeviceCredential(
      user.employeeId,
      input.deviceId,
      deviceCredential,
    );

    const existingOpen = await this.prisma.workSession.findFirst({
      where: { employeeId: user.employeeId, clockOutAt: null },
    });
    if (existingOpen) {
      throw new ConflictException('An active work session is already open');
    }

    const now = new Date();
    const flags: string[] = [];
    if (input.clientClockInAt) {
      const driftSec = Math.abs((now.getTime() - new Date(input.clientClockInAt).getTime()) / 1000);
      if (driftSec > 120) {
        flags.push('CLIENT_CLOCK_DRIFT');
      }
    }

    const session = await this.prisma.$transaction(async (tx) => {
      await tx.monitoringAcknowledgement.create({
        data: {
          employeeId: user.employeeId!,
          deviceId: input.deviceId,
          version: 'V1.0',
          acknowledgedAt: now,
          ipAddress: ipAddress ?? null,
        },
      });

      await tx.employee.update({
        where: { id: user.employeeId! },
        data: { monitoringAcknowledgedAt: now },
      });

      await tx.device.update({
        where: { id: input.deviceId },
        data: { lastSeenAt: now },
      });

      return tx.workSession.create({
        data: {
          organizationId: user.organizationId,
          employeeId: user.employeeId!,
          deviceId: input.deviceId,
          clockInAt: now,
          status: SessionStatus.WORKING,
          lastHeartbeatAt: now,
          lastInputAt: now,
          dataQualityFlags: flags,
          hasDataQualityWarning: flags.length > 0,
        },
        include: {
          breaks: true,
          device: { select: { id: true, deviceName: true, platform: true } },
        },
      });
    });

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      user.employeeId,
      WS_EVENTS.EMPLOYEE_CLOCKED_IN,
      {
        employeeId: user.employeeId,
        sessionId: session.id,
        clockInAt: session.clockInAt.toISOString(),
        deviceId: input.deviceId,
        status: session.status,
      },
    );

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'CLOCK_IN');

    return session;
  }

  async clockOut(
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: { sessionId?: string },
    deviceIdHeader?: string,
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employees can clock out');
    }

    const session = await this.prisma.workSession.findFirst({
      where: {
        employeeId: user.employeeId,
        clockOutAt: null,
        ...(input.sessionId ? { id: input.sessionId } : {}),
      },
      include: {
        breaks: { orderBy: { startedAt: 'asc' } },
        activityEvents: true,
        organization: { include: { settings: true } },
        employee: true,
      },
    });

    if (!session) {
      throw new NotFoundException('No active open work session found');
    }

    const targetDeviceId = deviceIdHeader || session.deviceId;
    if (targetDeviceId) {
      await this.devicesService.verifyActiveDeviceCredential(
        user.employeeId,
        targetDeviceId,
        deviceCredential,
      );
    }

    const now = new Date();
    const settings = session.organization.settings;
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const recoveryPolicy =
      settings?.openBreakRecoveryPolicy ?? OpenBreakRecoveryPolicy.CLOSE_AT_CLOCK_OUT;

    const flags = [...session.dataQualityFlags];
    const openBreak = session.breaks.find((b) => b.endedAt === null);

    const closed = await this.prisma.$transaction(async (tx) => {
      if (openBreak) {
        const breakEnd =
          recoveryPolicy === OpenBreakRecoveryPolicy.CLOSE_AT_LAST_HEARTBEAT &&
          session.lastHeartbeatAt &&
          session.lastHeartbeatAt > openBreak.startedAt
            ? session.lastHeartbeatAt
            : now;
        const durationSeconds = Math.max(
          0,
          Math.floor((breakEnd.getTime() - openBreak.startedAt.getTime()) / 1000),
        );
        await tx.break.update({
          where: { id: openBreak.id },
          data: {
            endedAt: breakEnd,
            durationSeconds,
            recoveryClosed: true,
          },
        });
        openBreak.endedAt = breakEnd;
        openBreak.durationSeconds = durationSeconds;
        if (!flags.includes('OPEN_BREAK_RECOVERED')) {
          flags.push('OPEN_BREAK_RECOVERED');
        }
      }

      const metrics = calculateSessionMetrics({
        clockInAt: session.clockInAt,
        clockOutAt: now,
        breaks: session.breaks.map((b) => ({
          startedAt: b.startedAt,
          endedAt: b.endedAt,
        })),
        buckets: session.activityEvents.map((e) => ({
          activeSeconds: e.activeSeconds,
          idleSeconds: e.idleSeconds,
          unclassifiedSeconds: e.unclassifiedSeconds,
          keyboardCount: e.keyboardCount,
          mouseClickCount: e.mouseClickCount,
          mouseMovementCount: e.mouseMovementCount,
        })),
        dailyTargetMinutes: session.employee.dailyTargetMinutes,
        referenceNow: now,
      });

      const keyboardCount = session.activityEvents.reduce((s, e) => s + e.keyboardCount, 0);
      const mouseClickCount = session.activityEvents.reduce((s, e) => s + e.mouseClickCount, 0);
      const mouseMovementCount = session.activityEvents.reduce(
        (s, e) => s + e.mouseMovementCount,
        0,
      );

      const updatedSession = await tx.workSession.update({
        where: { id: session.id },
        data: {
          clockOutAt: now,
          totalSeconds: metrics.elapsedSeconds,
          breakSeconds: metrics.breakSeconds,
          netWorkSeconds: metrics.netWorkSeconds,
          activeSeconds: metrics.activeSeconds,
          idleSeconds: metrics.idleSeconds,
          unclassifiedSeconds: metrics.unclassifiedSeconds,
          keyboardCount,
          mouseClickCount,
          mouseMovementCount,
          status: SessionStatus.COMPLETED,
          dataQualityFlags: flags,
          hasDataQualityWarning: flags.length > 0,
        },
        include: {
          breaks: { orderBy: { startedAt: 'asc' } },
          device: { select: { id: true, deviceName: true, platform: true } },
        },
      });

      await this.recomputeDailySummariesForSessionRange(
        tx,
        session.organizationId,
        session.employeeId,
        session.employee.dailyTargetMinutes,
        session.clockInAt,
        now,
        tz,
      );

      return updatedSession;
    });

    if (openBreak) {
      await this.dataQualityService.recordIssueIfMissing({
        organizationId: user.organizationId,
        employeeId: user.employeeId,
        sessionId: session.id,
        deviceId: session.deviceId,
        issueType: DataQualityIssueType.OPEN_BREAK_RECOVERED,
        severity: DataQualitySeverity.MEDIUM,
        title: `Open break recovered on clock-out — ${session.employee.fullName}`,
        explanation: `Employee clocked out while a break was still open; automatically closed using ${recoveryPolicy}.`,
        recommendedAction:
          'Verify break end timestamp with the employee and apply an audited session correction if needed.',
      });
    }

    if (openBreak && settings?.notifyOnIncompleteSession) {
      await this.notificationsService.create({
        organizationId: user.organizationId,
        type: NotificationType.INCOMPLETE_SESSION,
        title: 'Open break automatically recovered',
        message: `${session.employee.fullName} clocked out with an open break; recovered under ${recoveryPolicy}.`,
        entityType: 'work_session',
        entityId: session.id,
      });
    }

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      user.employeeId,
      WS_EVENTS.EMPLOYEE_CLOCKED_OUT,
      {
        employeeId: user.employeeId,
        sessionId: closed.id,
        clockOutAt: closed.clockOutAt?.toISOString(),
        netWorkSeconds: closed.netWorkSeconds,
        breakSeconds: closed.breakSeconds,
      },
    );

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'CLOCK_OUT');

    return closed;
  }

  async startBreak(
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: { sessionId?: string; note?: string },
    deviceIdHeader?: string,
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employees can start a break');
    }

    const session = await this.prisma.workSession.findFirst({
      where: {
        employeeId: user.employeeId,
        clockOutAt: null,
        ...(input.sessionId ? { id: input.sessionId } : {}),
      },
      include: { breaks: true },
    });

    if (!session) {
      throw new NotFoundException('No active work session found');
    }
    const targetDeviceId = deviceIdHeader || session.deviceId;
    if (targetDeviceId) {
      await this.devicesService.verifyActiveDeviceCredential(
        user.employeeId,
        targetDeviceId,
        deviceCredential,
      );
    }

    if (session.status === SessionStatus.ON_BREAK || session.breaks.some((b) => b.endedAt === null)) {
      throw new ConflictException('A break is already in progress for this session');
    }

    const now = new Date();
    const [createdBreak] = await this.prisma.$transaction([
      this.prisma.break.create({
        data: {
          sessionId: session.id,
          startedAt: now,
          note: input.note ?? null,
        },
      }),
      this.prisma.workSession.update({
        where: { id: session.id },
        data: { status: SessionStatus.ON_BREAK, lastHeartbeatAt: now },
      }),
    ]);

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      user.employeeId,
      WS_EVENTS.EMPLOYEE_BREAK_STARTED,
      {
        employeeId: user.employeeId,
        sessionId: session.id,
        breakId: createdBreak.id,
        startedAt: createdBreak.startedAt.toISOString(),
      },
    );

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'BREAK_STARTED');

    return createdBreak;
  }

  async endBreak(
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: { sessionId?: string },
    deviceIdHeader?: string,
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employees can end a break');
    }

    const session = await this.prisma.workSession.findFirst({
      where: {
        employeeId: user.employeeId,
        clockOutAt: null,
        ...(input.sessionId ? { id: input.sessionId } : {}),
      },
      include: { breaks: { orderBy: { startedAt: 'asc' } } },
    });

    if (!session) {
      throw new NotFoundException('No active work session found');
    }
    const targetDeviceId = deviceIdHeader || session.deviceId;
    if (targetDeviceId) {
      await this.devicesService.verifyActiveDeviceCredential(
        user.employeeId,
        targetDeviceId,
        deviceCredential,
      );
    }

    const openBreak = session.breaks.find((b) => b.endedAt === null);
    if (!openBreak) {
      throw new BadRequestException('No active break to end');
    }

    const now = new Date();
    const durationSeconds = Math.max(
      0,
      Math.floor((now.getTime() - openBreak.startedAt.getTime()) / 1000),
    );

    const updatedBreaks = session.breaks.map((b) =>
      b.id === openBreak.id ? { startedAt: b.startedAt, endedAt: now } : { startedAt: b.startedAt, endedAt: b.endedAt },
    );
    const totalBreakSeconds = calculateBreakSeconds(updatedBreaks, session.clockInAt, now, now);

    const [closedBreak] = await this.prisma.$transaction([
      this.prisma.break.update({
        where: { id: openBreak.id },
        data: { endedAt: now, durationSeconds },
      }),
      this.prisma.workSession.update({
        where: { id: session.id },
        data: {
          status: SessionStatus.WORKING,
          breakSeconds: totalBreakSeconds,
          lastHeartbeatAt: now,
        },
      }),
    ]);

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      user.employeeId,
      WS_EVENTS.EMPLOYEE_BREAK_ENDED,
      {
        employeeId: user.employeeId,
        sessionId: session.id,
        breakId: closedBreak.id,
        endedAt: closedBreak.endedAt?.toISOString(),
        durationSeconds,
      },
    );

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'BREAK_ENDED');

    return closedBreak;
  }

  async submitActivityBatches(
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    deviceIdHeader: string | undefined,
    batches: Array<{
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
      lastInputAt?: string | null;
      isDeviceLocked?: boolean;
      permissionLost?: boolean;
      batteryPercent?: number | null;
      isCharging?: boolean | null;
      monitorCount?: number;
      systemUptimeSeconds?: number | null;
      isDisplaySleeping?: boolean;
      isSystemSuspended?: boolean;
      clockDriftMs?: number;
      appUsages?: Array<{ appName: string; windowTitle?: string | null; seconds: number }>;
      intervals?: Array<{
        startAt: string;
        endAt: string | null;
        state: 'ACTIVE' | 'IDLE' | 'BREAK' | 'CLOCKED_OUT';
        verificationStatus?: 'VERIFIED' | 'UNVERIFIED' | 'SUSPENDED';
        durationSeconds?: number;
      }>;
    }>,
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employees can submit activity batches');
    }

    const firstSession = await this.prisma.workSession.findUnique({
      where: { id: batches[0].sessionId },
      include: {
        employee: true,
        organization: { include: { settings: true } },
      },
    });

    const targetDeviceId = deviceIdHeader || firstSession?.deviceId;
    if (!targetDeviceId) {
      throw new BadRequestException('Device ID is required for activity submission');
    }

    await this.devicesService.verifyActiveDeviceCredential(
      user.employeeId,
      targetDeviceId,
      deviceCredential,
    );

    const tz = firstSession?.organization.settings?.timezone ?? 'Asia/Kolkata';
    const now = new Date();
    const acceptedIds: string[] = [];
    const duplicateIds: string[] = [];
    const touchedSessionIds = new Set<string>();
    const sessionAddedSec = new Map<string, number>();

    for (const item of batches) {
      const existing = await this.prisma.activityEvent.findUnique({
        where: { batchId: item.batchId },
      });
      if (existing) {
        duplicateIds.push(item.batchId);
        continue;
      }

      const session = await this.prisma.workSession.findFirst({
        where: { id: item.sessionId, employeeId: user.employeeId },
        include: { breaks: { orderBy: { startedAt: 'asc' } } },
      });
      if (!session) {
        await this.prisma.synchronizationBatch.upsert({
          where: { batchId: item.batchId },
          update: { status: 'FAILED', errorMessage: 'Session does not belong to employee' },
          create: {
            batchId: item.batchId,
            employeeId: user.employeeId,
            deviceId: targetDeviceId,
            sessionId: null,
            status: 'FAILED',
            recordsCount: 1,
            errorMessage: 'Session does not belong to employee',
          },
        });
        throw new ForbiddenException('Activity batch references an invalid or unauthorized session');
      }

      const recordedAtDate = new Date(item.recordedAt);
      // 1. Prevent post-clockout activity from being counted after a session ends.
      if (session.clockOutAt && recordedAtDate.getTime() > session.clockOutAt.getTime()) {
        duplicateIds.push(item.batchId);
        continue;
      }

      // 2. Prevent break time from being counted as active or idle, and prevent
      //    multiple tabs/devices from double-counting the same elapsed time.
      const effectiveNow = session.clockOutAt ?? now;
      const elapsedSec = calculateElapsedSeconds(session.clockInAt, effectiveNow, effectiveNow);
      const breakSec = calculateBreakSeconds(session.breaks, session.clockInAt, effectiveNow, effectiveNow);
      const maxNetSec = calculateNetWorkingSeconds(elapsedSec, breakSec);
      const alreadyCounted =
        session.activeSeconds +
        session.idleSeconds +
        session.unclassifiedSeconds +
        (sessionAddedSec.get(item.sessionId) ?? 0);
      const roomSec = Math.max(0, maxNetSec - alreadyCounted);

      let effActive = item.activeSeconds;
      let effIdle = item.idleSeconds;
      let effUncl = item.unclassifiedSeconds;

      // If the batch was recorded while on break, do not accumulate active/idle time.
      const recordedMs = recordedAtDate.getTime();
      const insideBreak = session.breaks.some((b) => {
        const bStart = b.startedAt.getTime();
        const bEnd = (b.endedAt ?? effectiveNow).getTime();
        return recordedMs >= bStart && recordedMs <= bEnd && session.status === SessionStatus.ON_BREAK;
      });
      if (insideBreak) {
        effActive = 0;
        effIdle = 0;
        effUncl = 0;
      } else {
        const incomingSum = effActive + effIdle + effUncl;
        if (incomingSum > roomSec) {
          if (roomSec <= 0) {
            effActive = 0;
            effIdle = 0;
            effUncl = 0;
          } else {
            const scale = roomSec / incomingSum;
            effActive = Math.floor(effActive * scale);
            effIdle = Math.floor(effIdle * scale);
            effUncl = Math.max(0, roomSec - effActive - effIdle);
          }
        }
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.activityEvent.create({
          data: {
            sessionId: item.sessionId,
            deviceId: targetDeviceId,
            batchId: item.batchId,
            recordedAt: recordedAtDate,
            bucketSeconds: item.bucketSeconds,
            keyboardCount: item.keyboardCount,
            mouseClickCount: item.mouseClickCount,
            mouseMovementCount: item.mouseMovementCount,
            mouseScrollCount: item.mouseScrollCount ?? 0,
            activeSeconds: effActive,
            idleSeconds: effIdle,
            unclassifiedSeconds: effUncl,
            isDeviceLocked: Boolean(item.isDeviceLocked),
            permissionLost: Boolean(item.permissionLost),
            batteryPercent: item.batteryPercent ?? null,
            isCharging: item.isCharging ?? null,
            monitorCount: item.monitorCount ?? 1,
            systemUptimeSeconds: item.systemUptimeSeconds ?? null,
            isDisplaySleeping: Boolean(item.isDisplaySleeping),
            isSystemSuspended: Boolean(item.isSystemSuspended),
            clockDriftMs: item.clockDriftMs ?? 0,
            appUsages: (item.appUsages ?? []) as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.synchronizationBatch.create({
          data: {
            batchId: item.batchId,
            employeeId: user.employeeId!,
            deviceId: targetDeviceId,
            sessionId: item.sessionId,
            status: 'ACKNOWLEDGED',
            recordsCount: 1,
          },
        });

        const flagUpdate: string[] = [];
        if (item.permissionLost) flagUpdate.push('PERMISSION_LOST');
        if (item.isDeviceLocked) flagUpdate.push('DEVICE_LOCKED');
        if (item.isSystemSuspended) flagUpdate.push('SYSTEM_SUSPENDED');
        if (Math.abs(item.clockDriftMs ?? 0) > 15000) flagUpdate.push('CLIENT_CLOCK_DRIFT');
        if (item.batteryPercent !== null && item.batteryPercent !== undefined && item.batteryPercent <= 15 && item.isCharging === false) {
          flagUpdate.push('LOW_BATTERY');
        }
        if (effUncl > 0) flagUpdate.push('UNCLASSIFIED_INTERVAL');

        const mergedFlags = Array.from(new Set([...session.dataQualityFlags, ...flagUpdate]));

        const totalInputEvents =
          item.keyboardCount +
          item.mouseClickCount +
          item.mouseMovementCount +
          (item.mouseScrollCount ?? 0);
        const existingLastInputMs = (session.lastInputAt ?? session.clockInAt).getTime();
        let nextLastInputAt: Date | undefined;
        if (item.lastInputAt) {
          const parsedMs = new Date(item.lastInputAt).getTime();
          if (Number.isFinite(parsedMs)) {
            const clampedMs = Math.max(
              session.clockInAt.getTime(),
              Math.min(now.getTime(), parsedMs),
            );
            // Advance lastInputAt when an explicit OS timestamp is newer, never resetting on grace-period seconds.
            if (clampedMs > existingLastInputMs || totalInputEvents > 0) {
              nextLastInputAt = new Date(clampedMs);
            }
          }
        } else if (totalInputEvents > 0) {
          const candidateMs = Math.min(now.getTime(), recordedAtDate.getTime());
          if (candidateMs > existingLastInputMs) {
            nextLastInputAt = new Date(candidateMs);
          }
        }

        await tx.workSession.update({
          where: { id: item.sessionId },
          data: {
            lastHeartbeatAt: now,
            ...(nextLastInputAt ? { lastInputAt: nextLastInputAt } : {}),
            activeSeconds: { increment: effActive },
            idleSeconds: { increment: effIdle },
            unclassifiedSeconds: { increment: effUncl },
            keyboardCount: { increment: item.keyboardCount },
            mouseClickCount: { increment: item.mouseClickCount },
            mouseMovementCount: { increment: item.mouseMovementCount },
            mouseScrollCount: { increment: item.mouseScrollCount ?? 0 },
            dataQualityFlags: mergedFlags,
            hasDataQualityWarning: mergedFlags.length > 0,
          },
        });
      });

      acceptedIds.push(item.batchId);
      touchedSessionIds.add(item.sessionId);
      sessionAddedSec.set(
        item.sessionId,
        (sessionAddedSec.get(item.sessionId) ?? 0) + effActive + effIdle + effUncl,
      );
    }

    const lastBatch = batches[batches.length - 1];
    const latestTopApp = lastBatch?.appUsages?.[0]?.appName ?? undefined;
    await this.prisma.device.update({
      where: { id: targetDeviceId },
      data: {
        lastSeenAt: now,
        lastSyncAt: now,
        syncPendingCount: 0,
        ...(lastBatch?.batteryPercent !== undefined ? { batteryPercent: lastBatch.batteryPercent } : {}),
        ...(lastBatch?.isCharging !== undefined ? { isCharging: lastBatch.isCharging } : {}),
        ...(lastBatch?.monitorCount !== undefined ? { monitorCount: lastBatch.monitorCount } : {}),
        ...(lastBatch?.systemUptimeSeconds !== undefined
          ? { systemUptimeSeconds: lastBatch.systemUptimeSeconds }
          : {}),
        ...(lastBatch?.isDisplaySleeping !== undefined
          ? { isDisplaySleeping: lastBatch.isDisplaySleeping }
          : {}),
        ...(lastBatch?.isDeviceLocked !== undefined
          ? { isScreenLocked: lastBatch.isDeviceLocked }
          : {}),
        ...(lastBatch?.clockDriftMs !== undefined ? { lastClockDriftMs: lastBatch.clockDriftMs } : {}),
        ...(latestTopApp ? { lastActiveApp: latestTopApp } : {}),
      },
    });

    // Refresh daily summaries for touched sessions
    for (const sId of touchedSessionIds) {
      const s = await this.prisma.workSession.findUnique({
        where: { id: sId },
        include: { employee: true },
      });
      if (s) {
        await this.prisma.$transaction(async (tx) => {
          await this.recomputeDailySummariesForSessionRange(
            tx,
            s.organizationId,
            s.employeeId,
            s.employee.dailyTargetMinutes,
            s.clockInAt,
            s.clockOutAt ?? now,
            tz,
          );
        });
      }
    }

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      user.employeeId,
      WS_EVENTS.EMPLOYEE_ACTIVITY_UPDATED,
      {
        employeeId: user.employeeId,
        acceptedCount: acceptedIds.length,
        duplicateCount: duplicateIds.length,
      },
    );

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      user.employeeId,
      WS_EVENTS.SYNCHRONIZATION_COMPLETED,
      {
        employeeId: user.employeeId,
        deviceId: targetDeviceId,
        acceptedBatchIds: acceptedIds,
        duplicateBatchIds: duplicateIds,
        syncedAt: now.toISOString(),
      },
    );

    if (acceptedIds.length > 0) {
      void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'ACTIVITY_BATCH');
    }

    return {
      acknowledged: [...acceptedIds, ...duplicateIds],
      acknowledgedBatchIds: [...acceptedIds, ...duplicateIds],
      acceptedCount: acceptedIds.length,
      duplicateCount: duplicateIds.length,
      syncedAt: now.toISOString(),
    };
  }

  async heartbeat(
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: {
      deviceId: string;
      sessionId?: string | null;
      syncPendingCount?: number;
      batteryPercent?: number | null;
      isCharging?: boolean | null;
      powerStatus?: string | null;
      monitorCount?: number;
      systemUptimeSeconds?: number | null;
      isDisplaySleeping?: boolean;
      isScreenLocked?: boolean;
      clockDriftMs?: number;
      activeAppName?: string | null;
      secondsSinceLastInput?: number | null;
      lastInputAt?: string | null;
      isIdle?: boolean | null;
    },
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employees can send tracking heartbeats');
    }

    await this.devicesService.verifyActiveDeviceCredential(
      user.employeeId,
      input.deviceId,
      deviceCredential,
    );

    const now = new Date();
    await this.prisma.device.update({
      where: { id: input.deviceId },
      data: {
        lastSeenAt: now,
        syncPendingCount: input.syncPendingCount ?? 0,
        ...(input.batteryPercent !== undefined ? { batteryPercent: input.batteryPercent } : {}),
        ...(input.isCharging !== undefined ? { isCharging: input.isCharging } : {}),
        ...(input.powerStatus !== undefined ? { powerStatus: input.powerStatus } : {}),
        ...(input.monitorCount !== undefined ? { monitorCount: input.monitorCount } : {}),
        ...(input.systemUptimeSeconds !== undefined
          ? { systemUptimeSeconds: input.systemUptimeSeconds }
          : {}),
        ...(input.isDisplaySleeping !== undefined
          ? { isDisplaySleeping: input.isDisplaySleeping }
          : {}),
        ...(input.isScreenLocked !== undefined ? { isScreenLocked: input.isScreenLocked } : {}),
        ...(input.clockDriftMs !== undefined ? { lastClockDriftMs: input.clockDriftMs } : {}),
        ...(input.activeAppName !== undefined ? { lastActiveApp: input.activeAppName } : {}),
      },
    });

    let activeSessionId = input.sessionId ?? null;
    let statusTransitioned: 'ACTIVE' | 'IDLE' | null = null;
    if (activeSessionId) {
      const session = await this.prisma.workSession.findFirst({
        where: { id: activeSessionId, employeeId: user.employeeId, clockOutAt: null },
        include: {
          organization: { include: { settings: true } },
          breaks: { where: { endedAt: null } },
          activityEvents: { orderBy: { recordedAt: 'desc' }, take: 1 },
        },
      });
      if (session) {
        const hbInterval = session.organization.settings?.heartbeatIntervalSeconds ?? 30;
        const idleThreshold = session.organization.settings?.idleThresholdSeconds ?? 300;
        const gapSeconds = session.lastHeartbeatAt
          ? (now.getTime() - session.lastHeartbeatAt.getTime()) / 1000
          : 0;
        const flags = [...session.dataQualityFlags];
        if (gapSeconds > hbInterval * 3 && !flags.includes('HEARTBEAT_GAP')) {
          flags.push('HEARTBEAT_GAP');
        }
        if (Math.abs(input.clockDriftMs ?? 0) > 15000 && !flags.includes('CLIENT_CLOCK_DRIFT')) {
          flags.push('CLIENT_CLOCK_DRIFT');
        }
        if (input.isScreenLocked && !flags.includes('DEVICE_LOCKED')) {
          flags.push('DEVICE_LOCKED');
        }

        const latestEvt = session.activityEvents[0] ?? null;
        const prevState = classifyLiveEmployeeState({
          hasOpenSession: true,
          sessionStatus: session.status,
          onBreak: session.breaks.length > 0,
          clockInAt: session.clockInAt,
          lastInputAt: session.lastInputAt,
          lastHeartbeatAt: session.lastHeartbeatAt,
          latestBucketRecordedAt: latestEvt?.recordedAt ?? null,
          latestBucketActiveSeconds: latestEvt?.activeSeconds ?? 0,
          latestBucketIdleSeconds: latestEvt?.idleSeconds ?? 0,
          latestBucketUnclassifiedSeconds: latestEvt?.unclassifiedSeconds ?? 0,
          idleThresholdSeconds: idleThreshold,
          referenceNow: now,
        });

        let nextLastInputAt = session.lastInputAt ?? session.clockInAt;
        if (input.lastInputAt) {
          const parsedMs = new Date(input.lastInputAt).getTime();
          if (Number.isFinite(parsedMs)) {
            const clampedMs = Math.max(
              session.clockInAt.getTime(),
              Math.min(now.getTime(), parsedMs),
            );
            nextLastInputAt = new Date(clampedMs);
          }
        } else if (typeof input.secondsSinceLastInput === 'number' && Number.isFinite(input.secondsSinceLastInput)) {
          const clampedSec = Math.max(0, Math.min(86400, input.secondsSinceLastInput));
          nextLastInputAt = new Date(
            Math.max(session.clockInAt.getTime(), now.getTime() - clampedSec * 1000),
          );
        } else if (input.isIdle === false) {
          nextLastInputAt = now;
        } else if (input.isIdle === true && prevState.status !== 'IDLE') {
          nextLastInputAt = new Date(now.getTime() - idleThreshold * 1000);
        }

        const nextState = classifyLiveEmployeeState({
          hasOpenSession: true,
          sessionStatus: session.status,
          onBreak: session.breaks.length > 0,
          clockInAt: session.clockInAt,
          lastInputAt: nextLastInputAt,
          lastHeartbeatAt: now,
          latestBucketRecordedAt: latestEvt?.recordedAt ?? null,
          latestBucketActiveSeconds: latestEvt?.activeSeconds ?? 0,
          latestBucketIdleSeconds: latestEvt?.idleSeconds ?? 0,
          latestBucketUnclassifiedSeconds: latestEvt?.unclassifiedSeconds ?? 0,
          idleThresholdSeconds: idleThreshold,
          referenceNow: now,
        });

        if (
          prevState.status !== nextState.status &&
          (nextState.status === 'ACTIVE' || nextState.status === 'IDLE')
        ) {
          statusTransitioned = nextState.status;
        }

        await this.prisma.workSession.update({
          where: { id: session.id },
          data: {
            lastHeartbeatAt: now,
            lastInputAt: nextLastInputAt,
            dataQualityFlags: flags,
            hasDataQualityWarning: flags.length > 0,
          },
        });
      } else {
        activeSessionId = null;
      }
    }

    this.realtimeGateway.emitToAdmins(user.organizationId, WS_EVENTS.EMPLOYEE_HEARTBEAT, {
      employeeId: user.employeeId,
      deviceId: input.deviceId,
      sessionId: activeSessionId,
      syncPendingCount: input.syncPendingCount ?? 0,
      batteryPercent: input.batteryPercent ?? null,
      isCharging: input.isCharging ?? null,
      powerStatus: input.powerStatus ?? null,
      monitorCount: input.monitorCount ?? 1,
      systemUptimeSeconds: input.systemUptimeSeconds ?? null,
      isDisplaySleeping: Boolean(input.isDisplaySleeping),
      isScreenLocked: Boolean(input.isScreenLocked),
      clockDriftMs: input.clockDriftMs ?? 0,
      activeAppName: input.activeAppName ?? null,
      secondsSinceLastInput: input.secondsSinceLastInput ?? null,
      isIdle: statusTransitioned === 'IDLE' ? true : input.isIdle ?? null,
      heartbeatAt: now.toISOString(),
    });

    if (statusTransitioned) {
      this.realtimeGateway.emitEmployeeAndAdmins(
        user.organizationId,
        user.employeeId,
        WS_EVENTS.EMPLOYEE_STATUS_CHANGED,
        {
          employeeId: user.employeeId,
          sessionId: activeSessionId,
          status: statusTransitioned,
          at: now.toISOString(),
        },
      );
      void this.smartRanking.recalculateAndBroadcast(
        user.organizationId,
        `STATUS_${statusTransitioned}`,
      );
    }

    return { ok: true, serverTimestamp: now.toISOString(), liveStatus: statusTransitioned };
  }

  async getActivitySummary(user: AuthenticatedUserContext) {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile not linked');
    }
    const status = await this.getMyStatus(user);
    const today = status.todaySummary;
    const open = status.openSession;
    return {
      todaySummary: today,
      openSession: open
        ? {
            id: open.id,
            status: open.status,
            keyboardCount: open.keyboardCount,
            mouseClickCount: open.mouseClickCount,
            mouseMovementCount: open.mouseMovementCount,
            mouseScrollCount: open.mouseScrollCount,
            activeSeconds: open.activeSeconds,
            idleSeconds: open.idleSeconds,
            unclassifiedSeconds: open.unclassifiedSeconds,
          }
        : null,
      recentSessions: status.recentSessions.slice(0, 5),
      serverNow: status.serverNow,
    };
  }

  async getMyStatus(user: AuthenticatedUserContext) {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile not linked');
    }

    const [employee, openSession, devices, recentSessions, settings] = await this.prisma.$transaction([
      this.prisma.employee.findUnique({ where: { id: user.employeeId } }),
      this.prisma.workSession.findFirst({
        where: { employeeId: user.employeeId, clockOutAt: null },
        include: {
          breaks: { orderBy: { startedAt: 'asc' } },
          device: { select: { id: true, deviceName: true, platform: true, isActive: true } },
        },
      }),
      this.prisma.device.findMany({
        where: { employeeId: user.employeeId },
        select: {
          id: true,
          deviceName: true,
          platform: true,
          osVersion: true,
          appVersion: true,
          lastSeenAt: true,
          lastSyncAt: true,
          syncPendingCount: true,
          isActive: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.workSession.findMany({
        where: { employeeId: user.employeeId },
        include: {
          breaks: { orderBy: { startedAt: 'asc' } },
          device: { select: { id: true, deviceName: true, platform: true } },
          corrections: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { clockInAt: 'desc' },
        take: 25,
      }),
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: user.organizationId },
      }),
    ]);

    const now = new Date();
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const idleThreshold = settings?.idleThresholdSeconds ?? 300;
    const todayKey = toLocalDateKey(now, tz);
    const todaySummary = await this.prisma.dailySummary.findUnique({
      where: {
        employeeId_summaryDate: {
          employeeId: user.employeeId,
          summaryDate: new Date(`${todayKey}T00:00:00.000Z`),
        },
      },
    });

    const enrichedOpenSession = openSession
      ? (() => {
          const live = computeLiveOpenIntervalMetrics({
            clockInAt: openSession.clockInAt,
            clockOutAt: openSession.clockOutAt,
            breaks: openSession.breaks,
            sessionStatus: openSession.status,
            persistedActiveSeconds: openSession.activeSeconds,
            persistedIdleSeconds: openSession.idleSeconds,
            persistedUnclassifiedSeconds: openSession.unclassifiedSeconds,
            lastInputAt: openSession.lastInputAt,
            lastHeartbeatAt: openSession.lastHeartbeatAt,
            idleThresholdSeconds: idleThreshold,
            referenceNow: now,
          });
          return {
            ...openSession,
            activeSeconds: live.activeSeconds,
            idleSeconds: live.idleSeconds,
            unclassifiedSeconds: live.unclassifiedSeconds,
            persistedActiveSeconds: openSession.activeSeconds,
            persistedIdleSeconds: openSession.idleSeconds,
            persistedUnclassifiedSeconds: openSession.unclassifiedSeconds,
            liveState: live.currentState,
            verificationStatus: live.verificationStatus,
            secondsSinceLastInput: live.secondsSinceLastInput,
          };
        })()
      : null;

    return {
      employee,
      openSession: enrichedOpenSession,
      todaySummary,
      devices,
      recentSessions,
      settings,
      serverNow: now.toISOString(),
    };
  }

  /**
   * Recomputes DailySummary rows for all local dates overlapped by [rangeStart, rangeEnd].
   * Ensures sessions crossing midnight in `timeZone` are accurately split without double-counting.
   */
  async recomputeDailySummariesForSessionRange(
    tx: Prisma.TransactionClient,
    organizationId: string,
    employeeId: string,
    targetMinutes: number,
    rangeStart: Date,
    rangeEnd: Date,
    timeZone: string,
  ) {
    const slices = splitIntervalByLocalDay(rangeStart, rangeEnd, timeZone);
    const dateKeys = Array.from(new Set(slices.map((s) => s.dateKey)));
    if (dateKeys.length === 0) {
      dateKeys.push(toLocalDateKey(rangeStart, timeZone));
    }

    const now = new Date();
    // Fetch sessions in a generous +/- 2-day UTC window around the date range
    const windowStart = new Date(rangeStart.getTime() - 48 * 3600 * 1000);
    const windowEnd = new Date(rangeEnd.getTime() + 48 * 3600 * 1000);

    const sessions = await tx.workSession.findMany({
      where: {
        employeeId,
        clockInAt: { lte: windowEnd },
        OR: [{ clockOutAt: null }, { clockOutAt: { gte: windowStart } }],
      },
      include: {
        breaks: true,
        activityEvents: true,
      },
    });

    for (const dateKey of dateKeys) {
      let totalSeconds = 0;
      let breakSeconds = 0;
      let activeSeconds = 0;
      let idleSeconds = 0;
      let unclassifiedSeconds = 0;
      let keyboardCount = 0;
      let mouseClickCount = 0;
      let mouseMovementCount = 0;
      let hasWarning = false;

      for (const s of sessions) {
        const sEnd = s.clockOutAt ?? now;
        const daySlices = splitIntervalByLocalDay(s.clockInAt, sEnd, timeZone).filter(
          (sl) => sl.dateKey === dateKey,
        );
        if (daySlices.length === 0) continue;

        if (s.hasDataQualityWarning) hasWarning = true;
        for (const sl of daySlices) {
          totalSeconds += sl.seconds;
        }

        // Merge overlapping breaks clamped to [s.clockInAt, sEnd] so breaks never double-count.
        const sStartMs = s.clockInAt.getTime();
        const sEndMs = sEnd.getTime();
        const rawIntervals: Array<[number, number]> = [];
        for (const b of s.breaks) {
          const bStart = Math.max(sStartMs, b.startedAt.getTime());
          const bEnd = Math.min(sEndMs, (b.endedAt ?? sEnd).getTime());
          if (bEnd > bStart) {
            rawIntervals.push([bStart, bEnd]);
          }
        }
        rawIntervals.sort((a, b) => a[0] - b[0]);
        const mergedBreaks: Array<[number, number]> = [];
        for (const iv of rawIntervals) {
          const prev = mergedBreaks[mergedBreaks.length - 1];
          if (prev && iv[0] <= prev[1]) {
            prev[1] = Math.max(prev[1], iv[1]);
          } else {
            mergedBreaks.push([iv[0], iv[1]]);
          }
        }
        for (const [bStartMs, bEndMs] of mergedBreaks) {
          const bSlices = splitIntervalByLocalDay(new Date(bStartMs), new Date(bEndMs), timeZone).filter(
            (sl) => sl.dateKey === dateKey,
          );
          for (const sl of bSlices) {
            breakSeconds += sl.seconds;
          }
        }

        for (const ev of s.activityEvents) {
          if (toLocalDateKey(ev.recordedAt, timeZone) === dateKey) {
            activeSeconds += ev.activeSeconds;
            idleSeconds += ev.idleSeconds;
            unclassifiedSeconds += ev.unclassifiedSeconds;
            keyboardCount += ev.keyboardCount;
            mouseClickCount += ev.mouseClickCount;
            mouseMovementCount += ev.mouseMovementCount;
          }
        }
      }

      const netWorkSeconds = calculateNetWorkingSeconds(totalSeconds, breakSeconds);
      const totalClassified = activeSeconds + idleSeconds + unclassifiedSeconds;
      if (totalClassified > netWorkSeconds && totalClassified > 0) {
        const scale = netWorkSeconds / totalClassified;
        activeSeconds = Math.floor(activeSeconds * scale);
        idleSeconds = Math.floor(idleSeconds * scale);
        unclassifiedSeconds = Math.max(0, netWorkSeconds - activeSeconds - idleSeconds);
      } else if (totalClassified < netWorkSeconds) {
        unclassifiedSeconds += netWorkSeconds - totalClassified;
      }

      const totalMinutes = Math.floor(totalSeconds / 60);
      const breakMinutes = Math.floor(breakSeconds / 60);
      const netWorkMinutes = Math.floor(netWorkSeconds / 60);
      const activeMinutes = Math.floor(activeSeconds / 60);
      const idleMinutes = Math.floor(idleSeconds / 60);
      const unclassifiedMinutes = Math.floor(unclassifiedSeconds / 60);

      await tx.dailySummary.upsert({
        where: {
          employeeId_summaryDate: {
            employeeId,
            summaryDate: new Date(`${dateKey}T00:00:00.000Z`),
          },
        },
        update: {
          totalMinutes,
          breakMinutes,
          netWorkMinutes,
          activeMinutes,
          idleMinutes,
          unclassifiedMinutes,
          keyboardCount,
          mouseClickCount,
          mouseMovementCount,
          targetMinutes,
          hasDataQualityWarning: hasWarning,
        },
        create: {
          organizationId,
          employeeId,
          summaryDate: new Date(`${dateKey}T00:00:00.000Z`),
          totalMinutes,
          breakMinutes,
          netWorkMinutes,
          activeMinutes,
          idleMinutes,
          unclassifiedMinutes,
          keyboardCount,
          mouseClickCount,
          mouseMovementCount,
          targetMinutes,
          hasDataQualityWarning: hasWarning,
        },
      });
    }
  }
}
