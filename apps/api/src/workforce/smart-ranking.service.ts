import { BadRequestException, Injectable } from '@nestjs/common';
import { EmployeeStatus, Prisma, UserRole } from '@prisma/client';
import {
  buildCombinedTeamLeaderboard,
  buildSmartLeaderboard,
  calculateSessionMetrics,
  classifyLiveEmployeeState,
  DEFAULT_SMART_RANKING_WEIGHTS,
  getLocalDayBoundsUtc,
  SmartRankingEmployeeInput,
  SmartRankingEntryDto,
  SmartRankingPeriodType,
  SmartRankingWeights,
  TeamRankingEntryDto,
  toLocalDateKey,
  validateSmartRankingWeights,
  WS_EVENTS,
} from '@tekzow/shared';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function getMondayDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  return shiftDateKey(dateKey, diff);
}

function countWeekdaysInclusive(startKey: string, endKey: string): number {
  if (startKey > endKey) return 1;
  let cur = startKey;
  let count = 0;
  let guard = 0;
  while (cur <= endKey && guard < 400) {
    const [y, m, d] = cur.split('-').map(Number);
    const day = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
    if (day >= 1 && day <= 5) count += 1;
    cur = shiftDateKey(cur, 1);
    guard += 1;
  }
  return Math.max(1, count);
}

function enumerateDateKeys(startKey: string, endKey: string): string[] {
  const keys: string[] = [];
  let cur = startKey;
  let guard = 0;
  while (cur <= endKey && guard < 120) {
    keys.push(cur);
    cur = shiftDateKey(cur, 1);
    guard += 1;
  }
  return keys;
}

@Injectable()
export class SmartRankingService {
  private readonly recalcInFlight = new Map<string, Promise<unknown>>();
  private readonly lastBatchRecalcAt = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async getOrCreateConfig(organizationId: string) {
    return this.prisma.smartRankingConfig.upsert({
      where: { organizationId },
      create: {
        organizationId,
        ...DEFAULT_SMART_RANKING_WEIGHTS,
        leaderboardVisibility: 'FULL',
      },
      update: {},
    });
  }

  async updateConfig(
    actor: AuthenticatedUserContext,
    input: SmartRankingWeights & { leaderboardVisibility?: 'FULL' | 'ANONYMIZED_PEERS' | 'SELF_ONLY' },
  ) {
    const check = validateSmartRankingWeights(input);
    if (!check.valid) {
      throw new BadRequestException(check.error ?? 'Invalid ranking weights');
    }

    const updated = await this.prisma.smartRankingConfig.upsert({
      where: { organizationId: actor.organizationId },
      update: {
        activeWorkWeight: Math.round(input.activeWorkWeight),
        taskCompletionWeight: Math.round(input.taskCompletionWeight),
        taskPerformanceWeight: Math.round(input.taskPerformanceWeight),
        attendanceConsistencyWeight: Math.round(input.attendanceConsistencyWeight),
        deadlineAdherenceWeight: Math.round(input.deadlineAdherenceWeight),
        scheduleComplianceWeight: Math.round(input.scheduleComplianceWeight),
        leaderboardVisibility: input.leaderboardVisibility ?? 'FULL',
        updatedByUserId: actor.userId,
      },
      create: {
        organizationId: actor.organizationId,
        activeWorkWeight: Math.round(input.activeWorkWeight),
        taskCompletionWeight: Math.round(input.taskCompletionWeight),
        taskPerformanceWeight: Math.round(input.taskPerformanceWeight),
        attendanceConsistencyWeight: Math.round(input.attendanceConsistencyWeight),
        deadlineAdherenceWeight: Math.round(input.deadlineAdherenceWeight),
        scheduleComplianceWeight: Math.round(input.scheduleComplianceWeight),
        leaderboardVisibility: input.leaderboardVisibility ?? 'FULL',
        updatedByUserId: actor.userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'RANKING_CONFIG_UPDATED',
        entityType: 'SmartRankingConfig',
        entityId: updated.id,
        details: {
          activeWorkWeight: updated.activeWorkWeight,
          taskCompletionWeight: updated.taskCompletionWeight,
          taskPerformanceWeight: updated.taskPerformanceWeight,
          attendanceConsistencyWeight: updated.attendanceConsistencyWeight,
          deadlineAdherenceWeight: updated.deadlineAdherenceWeight,
          scheduleComplianceWeight: updated.scheduleComplianceWeight,
          leaderboardVisibility: updated.leaderboardVisibility,
        } as Prisma.InputJsonValue,
      },
    });

    this.realtimeGateway.emitToOrg(actor.organizationId, WS_EVENTS.RANKING_CONFIG_UPDATED, {
      organizationId: actor.organizationId,
      config: updated,
      updatedAt: new Date().toISOString(),
    });

    await this.recalculateAndBroadcast(actor.organizationId, 'CONFIG_UPDATED', true);

    return updated;
  }

  async getLiveRankings(
    user: AuthenticatedUserContext,
    options?: {
      period?: string;
      from?: string;
      to?: string;
      department?: string;
    },
  ) {
    const periodRaw = (options?.period ?? 'daily').toUpperCase();
    const periodType: SmartRankingPeriodType =
      periodRaw === 'WEEKLY' ? 'WEEKLY' : periodRaw === 'OVERALL' ? 'OVERALL' : 'DAILY';

    const result = await this.computeBoardForOrg(user.organizationId, periodType, {
      from: options?.from,
      to: options?.to,
    });

    const deptFilter = options?.department?.trim();
    const isAdminOrHr = user.role === UserRole.ADMIN || user.role === UserRole.HR_MANAGER;
    const visibility = result.config.leaderboardVisibility;

    const myEntry = user.employeeId
      ? result.leaderboard.find((e) => e.employeeId === user.employeeId) ?? null
      : null;

    let visibleLeaderboard = result.leaderboard.filter(
      (entry) => !deptFilter || entry.department.toLowerCase() === deptFilter.toLowerCase(),
    );

    if (!isAdminOrHr) {
      if (visibility === 'SELF_ONLY') {
        visibleLeaderboard = myEntry ? [myEntry] : [];
      } else if (visibility === 'ANONYMIZED_PEERS') {
        visibleLeaderboard = visibleLeaderboard.map((entry) =>
          entry.employeeId === user.employeeId
            ? entry
            : {
                ...entry,
                fullName: `Team Member #${entry.rank}`,
                employeeCode: `PEER-${String(entry.rank).padStart(2, '0')}`,
                lastLoginAt: null,
                clockInAt: null,
                clockOutAt: null,
              },
        );
      }
    }

    const historyWhere: Prisma.SmartRankingSnapshotWhereInput = {
      organizationId: user.organizationId,
      periodType,
      ...(isAdminOrHr && !user.employeeId
        ? {}
        : user.employeeId
          ? { employeeId: user.employeeId }
          : {}),
    };

    const historyRows = await this.prisma.smartRankingSnapshot.findMany({
      where: historyWhere,
      orderBy: [{ snapshotDate: 'asc' }, { rankPosition: 'asc' }],
      take: isAdminOrHr ? 100 : 30,
      include: {
        employee: { select: { fullName: true, employeeCode: true } },
      },
    });

    const myTeamEntry = user.employeeId
      ? result.teamLeaderboard.find((team) =>
          team.members.some((m) => m.employeeId === user.employeeId),
        ) ?? null
      : null;

    const assignedSet = new Set(result.assignedEmployeeIds);
    const unassignedLeaderboard = visibleLeaderboard.filter(
      (entry) => !assignedSet.has(entry.employeeId),
    );

    const departments = Array.from(
      new Set(result.leaderboard.map((e) => e.department).filter(Boolean)),
    ).sort();

    return {
      periodType,
      range: result.range,
      timezone: result.timezone,
      serverNow: result.serverNow,
      config: {
        activeWorkWeight: result.config.activeWorkWeight,
        taskCompletionWeight: result.config.taskCompletionWeight,
        taskPerformanceWeight: result.config.taskPerformanceWeight,
        attendanceConsistencyWeight: result.config.attendanceConsistencyWeight,
        deadlineAdherenceWeight: result.config.deadlineAdherenceWeight,
        scheduleComplianceWeight: result.config.scheduleComplianceWeight,
        leaderboardVisibility: result.config.leaderboardVisibility,
      },
      departments,
      totalParticipants: result.leaderboard.length,
      leaderboard: visibleLeaderboard,
      unassignedLeaderboard,
      teamLeaderboard: result.teamLeaderboard,
      myEntry,
      myTeamEntry,
      history: historyRows.map((row) => ({
        id: row.id,
        employeeId: row.employeeId,
        employeeName: row.employee.fullName,
        employeeCode: row.employee.employeeCode,
        periodType: row.periodType,
        snapshotDate: row.snapshotDate,
        rank: row.rankPosition,
        score: Number(row.score),
        activeSeconds: row.activeSeconds,
        idleSeconds: row.idleSeconds,
        breakSeconds: row.breakSeconds,
        completedTasks: row.completedTasks,
        attendancePct: Number(row.attendancePct),
        reasons: row.reasons,
        improvements: row.improvements,
      })),
    };
  }

  async recalculateAndBroadcast(
    organizationId: string,
    reason = 'ACTIVITY_UPDATED',
    persistSnapshots = true,
  ) {
    // Coalesce concurrent recalculations per organization and throttle frequent ACTIVITY_BATCH triggers
    const existing = this.recalcInFlight.get(organizationId);
    if (existing) {
      return existing as Promise<Record<string, { topEmployeeId: string | null; count: number }> | null>;
    }
    if (reason === 'ACTIVITY_BATCH') {
      const lastAt = this.lastBatchRecalcAt.get(organizationId) ?? 0;
      if (Date.now() - lastAt < 10_000) {
        return null;
      }
      this.lastBatchRecalcAt.set(organizationId, Date.now());
    }

    const task = (async () => {
    try {
      const periods: SmartRankingPeriodType[] = ['DAILY', 'WEEKLY', 'OVERALL'];
      const summaries: Record<string, { topEmployeeId: string | null; count: number }> = {};

      for (const periodType of periods) {
        const board = await this.computeBoardForOrg(organizationId, periodType);
        summaries[periodType] = {
          topEmployeeId: board.leaderboard[0]?.employeeId ?? null,
          count: board.leaderboard.length,
        };

        if (persistSnapshots && board.leaderboard.length > 0) {
          await Promise.all(
            board.leaderboard.map((entry) =>
              this.prisma.smartRankingSnapshot.upsert({
                where: {
                  organizationId_employeeId_periodType_snapshotDate: {
                    organizationId,
                    employeeId: entry.employeeId,
                    periodType,
                    snapshotDate: board.range.toDate,
                  },
                },
                update: {
                  rankPosition: entry.rank,
                  score: new Prisma.Decimal(entry.productivityScore.toFixed(2)),
                  activeSeconds: entry.activeSeconds,
                  idleSeconds: entry.idleSeconds,
                  breakSeconds: entry.breakSeconds,
                  completedTasks: entry.completedTasks,
                  attendancePct: new Prisma.Decimal(entry.attendancePct.toFixed(2)),
                  factorsJson: entry.factors as unknown as Prisma.InputJsonValue,
                  reasons: entry.reasons,
                  improvements: entry.improvements,
                },
                create: {
                  organizationId,
                  employeeId: entry.employeeId,
                  periodType,
                  snapshotDate: board.range.toDate,
                  rankPosition: entry.rank,
                  score: new Prisma.Decimal(entry.productivityScore.toFixed(2)),
                  activeSeconds: entry.activeSeconds,
                  idleSeconds: entry.idleSeconds,
                  breakSeconds: entry.breakSeconds,
                  completedTasks: entry.completedTasks,
                  attendancePct: new Prisma.Decimal(entry.attendancePct.toFixed(2)),
                  factorsJson: entry.factors as unknown as Prisma.InputJsonValue,
                  reasons: entry.reasons,
                  improvements: entry.improvements,
                },
              }),
            ),
          );
        }
      }

      this.realtimeGateway.emitToOrg(organizationId, WS_EVENTS.RANKING_UPDATED, {
        organizationId,
        reason,
        summaries,
        updatedAt: new Date().toISOString(),
      });

      return summaries;
    } catch {
      // Never allow ranking broadcast failures to block clock-in/activity ingestion
      return null;
    } finally {
      this.recalcInFlight.delete(organizationId);
    }
    })();

    this.recalcInFlight.set(organizationId, task);
    return task;
  }

  async computeBoardForOrg(
    organizationId: string,
    periodType: SmartRankingPeriodType,
    customRange?: { from?: string; to?: string },
  ): Promise<{
    timezone: string;
    serverNow: string;
    range: { fromDate: string; toDate: string; expectedWorkDays: number };
    config: Awaited<ReturnType<SmartRankingService['getOrCreateConfig']>>;
    leaderboard: SmartRankingEntryDto[];
    teamLeaderboard: TeamRankingEntryDto[];
    assignedEmployeeIds: string[];
  }> {
    const now = new Date();
    const [settings, config] = await Promise.all([
      this.prisma.organizationSettings.findUnique({ where: { organizationId } }),
      this.getOrCreateConfig(organizationId),
    ]);

    const timezone = settings?.timezone ?? 'Asia/Kolkata';
    const idleThresholdSec = settings?.idleThresholdSeconds ?? 300;
    const heartbeatIntervalSec = settings?.heartbeatIntervalSeconds ?? 30;
    const todayKey = toLocalDateKey(now, timezone);

    let fromKey = todayKey;
    let toKey = customRange?.to && /^\d{4}-\d{2}-\d{2}$/.test(customRange.to) ? customRange.to : todayKey;

    if (periodType === 'DAILY') {
      fromKey = customRange?.from && /^\d{4}-\d{2}-\d{2}$/.test(customRange.from) ? customRange.from : todayKey;
      toKey = customRange?.to && /^\d{4}-\d{2}-\d{2}$/.test(customRange.to) ? customRange.to : fromKey;
    } else if (periodType === 'WEEKLY') {
      fromKey = customRange?.from && /^\d{4}-\d{2}-\d{2}$/.test(customRange.from)
        ? customRange.from
        : getMondayDateKey(todayKey);
      toKey = customRange?.to && /^\d{4}-\d{2}-\d{2}$/.test(customRange.to) ? customRange.to : todayKey;
    } else {
      fromKey = customRange?.from && /^\d{4}-\d{2}-\d{2}$/.test(customRange.from)
        ? customRange.from
        : shiftDateKey(todayKey, -29);
    }

    if (fromKey > toKey) fromKey = toKey;

    const rangeStartUtc = getLocalDayBoundsUtc(fromKey, timezone).startUtc;
    const rangeEndBoundary = getLocalDayBoundsUtc(toKey, timezone).endUtc;
    const rangeEndUtc = rangeEndBoundary.getTime() > now.getTime() ? now : rangeEndBoundary;
    const expectedWorkDays =
      periodType === 'DAILY' ? 1 : countWeekdaysInclusive(fromKey, toKey);

    const employees = await this.prisma.employee.findMany({
      where: {
        organizationId,
        status: EmployeeStatus.ACTIVE,
      },
      orderBy: { employeeCode: 'asc' },
      include: {
        user: { select: { lastLoginAt: true } },
        devices: {
          where: { isActive: true, revokedAt: null },
          orderBy: { lastSeenAt: 'desc' },
          take: 1,
        },
        workSchedules: {
          where: { isEnabled: true },
          include: {
            slots: true,
            events: {
              where: { occurredAt: { gte: rangeStartUtc, lte: rangeEndUtc } },
            },
          },
        },
      },
    });

    const empIds = employees.map((e) => e.id);

    const [sessions, goals, evaluations, approvedLeaves, priorSnapshots] = empIds.length
      ? await Promise.all([
          this.prisma.workSession.findMany({
            where: {
              organizationId,
              employeeId: { in: empIds },
              clockInAt: { lte: rangeEndUtc },
              OR: [{ clockOutAt: null }, { clockOutAt: { gte: rangeStartUtc } }],
            },
            orderBy: { clockInAt: 'asc' },
            include: {
              breaks: { select: { startedAt: true, endedAt: true } },
              activityEvents: {
                select: {
                  recordedAt: true,
                  bucketSeconds: true,
                  activeSeconds: true,
                  idleSeconds: true,
                  unclassifiedSeconds: true,
                  keyboardCount: true,
                  mouseClickCount: true,
                  mouseMovementCount: true,
                },
              },
            },
          }),
          this.prisma.employeeGoal.findMany({
            where: {
              organizationId,
              employeeId: { in: empIds },
              status: { not: 'CANCELLED' },
            },
            include: { milestones: true },
          }),
          this.prisma.performanceEvaluation.findMany({
            where: {
              organizationId,
              employeeId: { in: empIds },
              status: 'PUBLISHED',
              isInsufficientData: false,
            },
            include: { framework: { select: { scoringScaleMax: true } } },
            orderBy: { createdAt: 'desc' },
          }),
          this.prisma.employeeRequest.findMany({
            where: {
              organizationId,
              employeeId: { in: empIds },
              category: 'LEAVE',
              status: { in: ['RESOLVED', 'CLOSED'] },
              createdAt: { gte: rangeStartUtc, lte: rangeEndUtc },
            },
          }),
          this.prisma.smartRankingSnapshot.findMany({
            where: {
              organizationId,
              periodType,
              snapshotDate: { lt: toKey },
              employeeId: { in: empIds },
            },
            orderBy: { snapshotDate: 'desc' },
          }),
        ])
      : [[], [], [], [], []];

    const sessionsByEmp = new Map<string, typeof sessions>();
    for (const s of sessions) {
      const list = sessionsByEmp.get(s.employeeId) ?? [];
      list.push(s);
      sessionsByEmp.set(s.employeeId, list);
    }

    const goalsByEmp = new Map<string, typeof goals>();
    for (const g of goals) {
      const list = goalsByEmp.get(g.employeeId) ?? [];
      list.push(g);
      goalsByEmp.set(g.employeeId, list);
    }

    const latestEvalByEmp = new Map<string, number>();
    for (const ev of evaluations) {
      if (!latestEvalByEmp.has(ev.employeeId) && ev.overallScore !== null) {
        const scaleMax = Number(ev.framework?.scoringScaleMax ?? 100) || 100;
        const scorePct = (Number(ev.overallScore) / scaleMax) * 100;
        latestEvalByEmp.set(ev.employeeId, Math.max(0, Math.min(100, scorePct)));
      }
    }

    const leaveDaysByEmp = new Map<string, number>();
    for (const lr of approvedLeaves) {
      leaveDaysByEmp.set(lr.employeeId, (leaveDaysByEmp.get(lr.employeeId) ?? 0) + 1);
    }

    const prevSnapByEmp = new Map<string, { rankPosition: number; score: number }>();
    for (const snap of priorSnapshots) {
      if (!prevSnapByEmp.has(snap.employeeId)) {
        prevSnapByEmp.set(snap.employeeId, {
          rankPosition: snap.rankPosition,
          score: Number(snap.score),
        });
      }
    }

    const weights: SmartRankingWeights = {
      activeWorkWeight: config.activeWorkWeight,
      taskCompletionWeight: config.taskCompletionWeight,
      taskPerformanceWeight: config.taskPerformanceWeight,
      attendanceConsistencyWeight: config.attendanceConsistencyWeight,
      deadlineAdherenceWeight: config.deadlineAdherenceWeight,
      scheduleComplianceWeight: config.scheduleComplianceWeight,
    };

    const inputs: SmartRankingEmployeeInput[] = employees.map((emp) => {
      const empSessions = sessionsByEmp.get(emp.id) ?? [];
      let activeSeconds = 0;
      let idleSeconds = 0;
      let unclassifiedSeconds = 0;
      let breakSeconds = 0;
      let netWorkSeconds = 0;
      let takenBreaksCount = 0;
      const attendedDayKeys = new Set<string>();

      let latestClockIn: Date | null = null;
      let latestClockOut: Date | null = null;

      for (const s of empSessions) {
        const sStart = s.clockInAt > rangeStartUtc ? s.clockInAt : rangeStartUtc;
        const sRawEnd = s.clockOutAt ?? now;
        const sEnd = sRawEnd < rangeEndUtc ? sRawEnd : rangeEndUtc;
        if (sEnd <= sStart) continue;

        if (!latestClockIn || s.clockInAt > latestClockIn) {
          latestClockIn = s.clockInAt;
          latestClockOut = s.clockOutAt;
        }

        // Collect all covered local days for attendance
        const sStartKey = toLocalDateKey(sStart, timezone);
        const sEndKey = toLocalDateKey(sEnd, timezone);
        for (const k of enumerateDateKeys(sStartKey, sEndKey)) {
          if (k >= fromKey && k <= toKey) attendedDayKeys.add(k);
        }

        const clippedBreaks = s.breaks
          .map((b) => {
            const bs = b.startedAt > sStart ? b.startedAt : sStart;
            const beRaw = b.endedAt ?? now;
            const be = beRaw < sEnd ? beRaw : sEnd;
            return be > bs ? { startedAt: bs, endedAt: be } : null;
          })
          .filter((b): b is { startedAt: Date; endedAt: Date } => b !== null);

        takenBreaksCount += clippedBreaks.length;

        const clippedEvents = s.activityEvents.filter((e) => {
          const evStart = e.recordedAt;
          const evEnd = new Date(evStart.getTime() + e.bucketSeconds * 1000);
          return evEnd >= sStart && evStart <= sEnd;
        });

        const metrics = calculateSessionMetrics({
          clockInAt: sStart,
          clockOutAt: sEnd,
          breaks: clippedBreaks,
          buckets: clippedEvents.map((e) => ({
            activeSeconds: e.activeSeconds,
            idleSeconds: e.idleSeconds,
            unclassifiedSeconds: e.unclassifiedSeconds,
            keyboardCount: e.keyboardCount,
            mouseClickCount: e.mouseClickCount,
            mouseMovementCount: e.mouseMovementCount,
          })),
          dailyTargetMinutes: emp.dailyTargetMinutes ?? settings?.defaultDailyTargetMinutes ?? 480,
          referenceNow: sEnd,
        });

        activeSeconds += metrics.activeSeconds;
        idleSeconds += metrics.idleSeconds;
        unclassifiedSeconds += metrics.unclassifiedSeconds;
        breakSeconds += metrics.breakSeconds;
        netWorkSeconds += metrics.netWorkSeconds;
      }

      // Live classification & connection state
      const openSession = empSessions.find((s) => s.clockOutAt === null);
      const latestDevice = emp.devices[0] ?? null;
      let connectionState = 'OFFLINE';
      let currentStatus: SmartRankingEmployeeInput['currentStatus'] = 'OFFLINE';

      if (latestDevice?.lastSeenAt) {
        const ageSec = (now.getTime() - latestDevice.lastSeenAt.getTime()) / 1000;
        if (ageSec <= heartbeatIntervalSec * 3) connectionState = 'CONNECTED';
        else if (ageSec <= heartbeatIntervalSec * 10) connectionState = 'STALE';
        else connectionState = 'DISCONNECTED';
      }

      if (openSession) {
        const openBreak = openSession.breaks.find((b) => b.endedAt === null);
        const latestEvt = openSession.activityEvents
          .slice()
          .sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime())[0];
        const liveState = classifyLiveEmployeeState({
          hasOpenSession: true,
          sessionStatus: openSession.status,
          onBreak: Boolean(openBreak),
          clockInAt: openSession.clockInAt,
          lastInputAt: openSession.lastInputAt,
          lastHeartbeatAt: openSession.lastHeartbeatAt,
          latestBucketRecordedAt: latestEvt?.recordedAt ?? null,
          latestBucketActiveSeconds: latestEvt?.activeSeconds ?? 0,
          latestBucketIdleSeconds: latestEvt?.idleSeconds ?? 0,
          latestBucketUnclassifiedSeconds: latestEvt?.unclassifiedSeconds ?? 0,
          idleThresholdSeconds: idleThresholdSec,
          referenceNow: now,
        });
        currentStatus =
          liveState.status === 'NOT_CLOCKED_IN'
            ? connectionState === 'CONNECTED'
              ? 'NOT_CLOCKED_IN'
              : 'OFFLINE'
            : liveState.status;
      } else if (connectionState === 'CONNECTED') {
        currentStatus = 'NOT_CLOCKED_IN';
      } else {
        currentStatus = 'OFFLINE';
      }

      // Goal & Milestone performance
      const empGoals = goalsByEmp.get(emp.id) ?? [];
      let completedTasks = 0;
      let completedMilestones = 0;
      let totalMilestones = 0;
      let onTimeCompletedTasks = 0;
      let overdueOrAtRiskTasks = 0;
      let sumProgress = 0;

      for (const g of empGoals) {
        sumProgress += g.progressPct;
        if (g.status === 'COMPLETED') {
          completedTasks += 1;
          if (!g.completedAt || g.completedAt <= g.targetDate) {
            onTimeCompletedTasks += 1;
          } else {
            overdueOrAtRiskTasks += 1;
          }
        } else if (g.status === 'AT_RISK' || g.targetDate < now) {
          overdueOrAtRiskTasks += 1;
        }

        for (const m of g.milestones) {
          totalMilestones += 1;
          if (m.isCompleted) completedMilestones += 1;
        }
      }

      const avgGoalProgressPct =
        empGoals.length > 0 ? sumProgress / empGoals.length : 0;

      // Schedule compliance
      let scheduledBreaksCount = 0;
      let onTimeScheduledStarts = 0;
      let scheduledWorkDaysWithSchedule = 0;
      for (const sch of emp.workSchedules) {
        scheduledBreaksCount += sch.slots.filter((sl) => sl.slotType === 'BREAK').length;
        const autoStarted = sch.events.filter((ev) => ev.eventType === 'TASK_STARTED').length;
        if (sch.slots.some((sl) => sl.slotType === 'TASK')) {
          scheduledWorkDaysWithSchedule += Math.min(expectedWorkDays, Math.max(1, autoStarted || attendedDayKeys.size));
          onTimeScheduledStarts += Math.min(expectedWorkDays, Math.max(autoStarted, attendedDayKeys.size > 0 ? 1 : 0));
        }
      }

      const prevSnap = prevSnapByEmp.get(emp.id);

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        department: emp.department,
        designation: emp.designation,
        dailyTargetMinutes: emp.dailyTargetMinutes ?? settings?.defaultDailyTargetMinutes ?? 480,
        weeklyTargetMinutes: emp.weeklyTargetMinutes ?? settings?.defaultWeeklyTargetMinutes ?? 2400,
        expectedWorkDays,
        attendedDays: attendedDayKeys.size,
        activeSeconds,
        idleSeconds,
        unclassifiedSeconds,
        breakSeconds,
        netWorkSeconds,
        completedTasks,
        totalTasks: empGoals.length,
        completedMilestones,
        totalMilestones,
        avgGoalProgressPct,
        onTimeCompletedTasks,
        overdueOrAtRiskTasks,
        publishedEvaluationPct: latestEvalByEmp.get(emp.id) ?? null,
        scheduledWorkDaysWithSchedule,
        onTimeScheduledStarts,
        scheduledBreaksCount,
        takenBreaksCount,
        approvedLeaveDays: leaveDaysByEmp.get(emp.id) ?? 0,
        currentStatus,
        connectionState,
        lastLoginAt: emp.user?.lastLoginAt?.toISOString() ?? null,
        clockInAt: latestClockIn?.toISOString() ?? null,
        clockOutAt: latestClockOut?.toISOString() ?? null,
        previousRank: prevSnap?.rankPosition ?? null,
        previousScore: prevSnap?.score ?? null,
      };
    });

    const [leaderboard, orgTeams] = await Promise.all([
      Promise.resolve(buildSmartLeaderboard(inputs, weights)),
      this.prisma.team.findMany({
        where: { organizationId },
        include: {
          department: { select: { name: true } },
          members: {
            where: { status: EmployeeStatus.ACTIVE },
            select: { id: true },
          },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    const { teamLeaderboard, assignedEmployeeIds } = buildCombinedTeamLeaderboard(
      orgTeams.map((t) => ({
        teamId: t.id,
        teamName: t.name,
        departmentName: t.department?.name ?? null,
        objectives: t.objectives ?? null,
        memberIds: t.members.map((m) => m.id),
      })),
      inputs,
      weights,
    );

    return {
      timezone,
      serverNow: now.toISOString(),
      range: {
        fromDate: fromKey,
        toDate: toKey,
        expectedWorkDays,
      },
      config,
      leaderboard,
      teamLeaderboard,
      assignedEmployeeIds,
    };
  }

  async getAdminActivityMatrix(
    user: AuthenticatedUserContext,
    options?: { from?: string; to?: string; department?: string },
  ) {
    const [daily, weekly, overall] = await Promise.all([
      this.computeBoardForOrg(user.organizationId, 'DAILY'),
      this.computeBoardForOrg(user.organizationId, 'WEEKLY'),
      this.computeBoardForOrg(user.organizationId, 'OVERALL', {
        from: options?.from,
        to: options?.to,
      }),
    ]);

    const weeklyMap = new Map(weekly.leaderboard.map((e) => [e.employeeId, e]));
    const overallMap = new Map(overall.leaderboard.map((e) => [e.employeeId, e]));

    const rangeStartUtc = getLocalDayBoundsUtc(overall.range.fromDate, overall.timezone).startUtc;
    const rangeEndUtc = getLocalDayBoundsUtc(overall.range.toDate, overall.timezone).endUtc;

    const deptFilter = options?.department?.trim();
    const filteredDaily = daily.leaderboard.filter(
      (e) => !deptFilter || e.department.toLowerCase() === deptFilter.toLowerCase(),
    );
    const empIds = filteredDaily.map((e) => e.employeeId);

    const recentSessions = empIds.length
      ? await this.prisma.workSession.findMany({
          where: {
            organizationId: user.organizationId,
            employeeId: { in: empIds },
            clockInAt: { gte: rangeStartUtc, lte: rangeEndUtc },
          },
          orderBy: { clockInAt: 'desc' },
          take: 250,
          include: {
            breaks: { orderBy: { startedAt: 'desc' } },
          },
        })
      : [];

    const sessionsByEmp = new Map<string, typeof recentSessions>();
    for (const s of recentSessions) {
      const list = sessionsByEmp.get(s.employeeId) ?? [];
      list.push(s);
      sessionsByEmp.set(s.employeeId, list);
    }

    const departments = Array.from(
      new Set(daily.leaderboard.map((e) => e.department).filter(Boolean)),
    ).sort();

    const rows = filteredDaily.map((d) => {
      const w = weeklyMap.get(d.employeeId);
      const o = overallMap.get(d.employeeId);
      const empSessions = sessionsByEmp.get(d.employeeId) ?? [];
      const breakHistory = empSessions.flatMap((s) =>
        s.breaks.map((b) => ({
          id: b.id,
          startedAt: b.startedAt.toISOString(),
          endedAt: b.endedAt?.toISOString() ?? null,
          durationSeconds: b.durationSeconds,
          note: b.note ?? null,
        })),
      );
      const sessionHistory = empSessions.slice(0, 10).map((s) => ({
        id: s.id,
        clockInAt: s.clockInAt.toISOString(),
        clockOutAt: s.clockOutAt?.toISOString() ?? null,
        status: s.status,
        netWorkSeconds: s.netWorkSeconds,
        activeSeconds: s.activeSeconds,
        idleSeconds: s.idleSeconds,
        breakSeconds: s.breakSeconds,
      }));

      return {
        employeeId: d.employeeId,
        employeeCode: d.employeeCode,
        fullName: d.fullName,
        department: d.department,
        designation: d.designation,
        currentStatus: d.currentStatus,
        connectionState: d.connectionState,
        lastLoginAt: d.lastLoginAt,
        clockInAt: d.clockInAt,
        clockOutAt: d.clockOutAt,
        daily: {
          rank: d.rank,
          score: d.productivityScore,
          activeSeconds: d.activeSeconds,
          idleSeconds: d.idleSeconds,
          breakSeconds: d.breakSeconds,
          netWorkSeconds: d.netWorkSeconds,
          activePct: d.activePct,
          idlePct: d.idlePct,
        },
        weekly: {
          rank: w?.rank ?? d.rank,
          score: w?.productivityScore ?? d.productivityScore,
          activeSeconds: w?.activeSeconds ?? 0,
          idleSeconds: w?.idleSeconds ?? 0,
          breakSeconds: w?.breakSeconds ?? 0,
          netWorkSeconds: w?.netWorkSeconds ?? 0,
          activePct: w?.activePct ?? 0,
          idlePct: w?.idlePct ?? 0,
        },
        overall: {
          rank: o?.rank ?? d.rank,
          score: o?.productivityScore ?? d.productivityScore,
          activeSeconds: o?.activeSeconds ?? 0,
          idleSeconds: o?.idleSeconds ?? 0,
          breakSeconds: o?.breakSeconds ?? 0,
          netWorkSeconds: o?.netWorkSeconds ?? 0,
          activePct: o?.activePct ?? 0,
          idlePct: o?.idlePct ?? 0,
          attendancePct: o?.attendancePct ?? 0,
          taskCompletionPct: o?.taskCompletionPct ?? 0,
          completedTasks: o?.completedTasks ?? 0,
          totalTasks: o?.totalTasks ?? 0,
          reasons: o?.reasons ?? d.reasons,
          improvements: o?.improvements ?? d.improvements,
        },
        breakHistory: breakHistory.slice(0, 12),
        sessionHistory,
      };
    });

    const summary = {
      totalEmployees: rows.length,
      activeCount: rows.filter((r) => r.currentStatus === 'ACTIVE').length,
      idleCount: rows.filter((r) => r.currentStatus === 'IDLE').length,
      breakCount: rows.filter((r) => r.currentStatus === 'BREAK').length,
      offlineCount: rows.filter(
        (r) => r.currentStatus === 'OFFLINE' || r.currentStatus === 'NOT_CLOCKED_IN',
      ).length,
      avgProductivityPct:
        rows.length > 0
          ? Math.round(
              (rows.reduce((s, r) => s + r.overall.score, 0) / rows.length) * 10,
            ) / 10
          : 0,
    };

    return {
      timezone: overall.timezone,
      serverNow: overall.serverNow,
      range: overall.range,
      departments,
      summary,
      employees: rows,
    };
  }
}
