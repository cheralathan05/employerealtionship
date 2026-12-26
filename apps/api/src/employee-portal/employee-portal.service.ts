import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import {
  calculateTargetCompletionPct,
  computeLiveOpenIntervalMetrics,
  getLocalDayBoundsUtc,
  toLocalDateKey,
} from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EmployeePortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private requireEmployeeId(user: AuthenticatedUserContext): string {
    if (user.role !== UserRole.EMPLOYEE || !user.employeeId) {
      throw new ForbiddenException('Employee profile is required');
    }
    return user.employeeId;
  }

  async getOnboarding(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const [employee, devicesCount, ackCount, orgSettings] = await this.prisma.$transaction([
      this.prisma.employee.findUnique({
        where: { id: employeeId },
        include: { organization: { select: { name: true } } },
      }),
      this.prisma.device.count({ where: { employeeId, isActive: true } }),
      this.prisma.monitoringAcknowledgement.count({ where: { employeeId } }),
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: user.organizationId },
      }),
    ]);

    if (!employee) throw new NotFoundException('Employee not found');

    return {
      completed: Boolean(employee.onboardingCompletedAt),
      onboardingCompletedAt: employee.onboardingCompletedAt,
      steps: {
        accountActive: employee.status === 'ACTIVE',
        deviceRegistered: devicesCount > 0,
        privacyAcknowledged: Boolean(employee.monitoringAcknowledgedAt) || ackCount > 0,
      },
      employee: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        email: employee.email,
        phone: employee.phone,
        department: employee.department,
        designation: employee.designation,
        joiningDate: employee.joiningDate.toISOString().slice(0, 10),
        dailyTargetMinutes: employee.dailyTargetMinutes,
        weeklyTargetMinutes: employee.weeklyTargetMinutes,
        organizationName: employee.organization.name,
      },
      policy: {
        timezone: orgSettings?.timezone ?? 'Asia/Kolkata',
        idleThresholdSeconds: orgSettings?.idleThresholdSeconds ?? 300,
        activityBucketSeconds: orgSettings?.activityBucketSeconds ?? 60,
        heartbeatIntervalSeconds: orgSettings?.heartbeatIntervalSeconds ?? 30,
        dataRetentionDays: orgSettings?.dataRetentionDays ?? 365,
      },
    };
  }

  async completeOnboarding(
    user: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employeeId = this.requireEmployeeId(user);
    const state = await this.getOnboarding(user);

    if (!state.steps.deviceRegistered) {
      throw new BadRequestException('Please register your workstation device first');
    }
    if (!state.steps.privacyAcknowledged) {
      throw new BadRequestException('Please acknowledge the privacy and monitoring notice first');
    }

    const updated = await this.prisma.employee.update({
      where: { id: employeeId },
      data: { onboardingCompletedAt: new Date() },
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'EMPLOYEE_ONBOARDING_COMPLETED',
      entityType: 'employee',
      entityId: employeeId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      completed: true,
      onboardingCompletedAt: updated.onboardingCompletedAt,
    };
  }

  async getProfile(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        organization: { select: { name: true } },
        user: { select: { lastLoginAt: true } },
      },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    return {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      email: employee.email,
      phone: employee.phone,
      department: employee.department,
      designation: employee.designation,
      joiningDate: employee.joiningDate.toISOString().slice(0, 10),
      status: employee.status,
      dailyTargetMinutes: employee.dailyTargetMinutes,
      weeklyTargetMinutes: employee.weeklyTargetMinutes,
      organizationName: employee.organization.name,
      lastLoginAt: employee.user?.lastLoginAt ?? null,
      monitoringAcknowledgedAt: employee.monitoringAcknowledgedAt,
      onboardingCompletedAt: employee.onboardingCompletedAt,
    };
  }

  async updateProfile(
    user: AuthenticatedUserContext,
    input: { phone?: string | null },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employeeId = this.requireEmployeeId(user);
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: {
        ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
      },
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'EMPLOYEE_PROFILE_UPDATED',
      entityType: 'employee',
      entityId: employeeId,
      details: { phoneUpdated: input.phone !== undefined },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getProfile(user);
  }

  async getDashboard(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId: user.organizationId },
    });
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const todayKey = toLocalDateKey(new Date(), tz);
    const todayBounds = getLocalDayBoundsUtc(todayKey, tz);
    const weekStartKey = toLocalDateKey(new Date(Date.now() - 6 * 24 * 3600 * 1000), tz);

    const [
      employee,
      openSession,
      weeklySummaries,
      recentSessions,
      recentBatches,
      recentCorrections,
      devices,
      unreadNotificationsCount,
      todayScrollAgg,
    ] = await this.prisma.$transaction([
      this.prisma.employee.findUnique({ where: { id: employeeId } }),
      this.prisma.workSession.findFirst({
        where: { employeeId, clockOutAt: null },
        include: {
          breaks: { orderBy: { startedAt: 'asc' } },
          device: { select: { id: true, deviceName: true, platform: true, isActive: true } },
        },
      }),
      this.prisma.dailySummary.findMany({
        where: {
          employeeId,
          summaryDate: {
            gte: new Date(`${weekStartKey}T00:00:00.000Z`),
            lte: new Date(`${todayKey}T23:59:59.999Z`),
          },
        },
        orderBy: { summaryDate: 'asc' },
      }),
      this.prisma.workSession.findMany({
        where: { employeeId },
        include: { breaks: { orderBy: { startedAt: 'asc' } } },
        orderBy: { clockInAt: 'desc' },
        take: 10,
      }),
      this.prisma.synchronizationBatch.findMany({
        where: { employeeId, status: 'ACKNOWLEDGED' },
        orderBy: { receivedAt: 'desc' },
        take: 5,
      }),
      this.prisma.sessionCorrection.findMany({
        where: { requestedByUserId: user.userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      this.prisma.device.findMany({
        where: { employeeId },
        select: {
          id: true,
          deviceName: true,
          platform: true,
          osVersion: true,
          appVersion: true,
          lastSeenAt: true,
          lastSyncAt: true,
          syncPendingCount: true,
          batteryPercent: true,
          isCharging: true,
          powerStatus: true,
          monitorCount: true,
          systemUptimeSeconds: true,
          isDisplaySleeping: true,
          isScreenLocked: true,
          lastClockDriftMs: true,
          lastActiveApp: true,
          isActive: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.notification.count({
        where: {
          organizationId: user.organizationId,
          recipientUserId: user.userId,
          isRead: false,
        },
      }),
      this.prisma.activityEvent.aggregate({
        where: {
          session: { employeeId },
          recordedAt: { gte: todayBounds.startUtc, lte: todayBounds.endUtc },
        },
        _sum: { mouseScrollCount: true },
      }),
    ]);

    if (!employee) throw new NotFoundException('Employee not found');

    const rawTodaySummary =
      weeklySummaries.find((s) => s.summaryDate.toISOString().slice(0, 10) === todayKey) ?? null;
    const todaySummary = rawTodaySummary
      ? {
          ...rawTodaySummary,
          mouseScrollCount: todayScrollAgg._sum.mouseScrollCount ?? 0,
        }
      : null;

    const weeklyNetMinutes = weeklySummaries.reduce((s, d) => s + d.netWorkMinutes, 0);
    const weeklyActiveMinutes = weeklySummaries.reduce((s, d) => s + d.activeMinutes, 0);
    const weeklyIdleMinutes = weeklySummaries.reduce((s, d) => s + d.idleMinutes, 0);
    const weeklyBreakMinutes = weeklySummaries.reduce((s, d) => s + d.breakMinutes, 0);

    // Build chronological recent activity timeline strictly from real DB records
    const timeline: Array<{ id: string; type: string; label: string; timestamp: string }> = [];
    for (const sess of recentSessions.slice(0, 5)) {
      timeline.push({
        id: `in-${sess.id}`,
        type: 'CLOCK_IN',
        label: 'Clocked in to work session',
        timestamp: sess.clockInAt.toISOString(),
      });
      for (const b of sess.breaks) {
        timeline.push({
          id: `bs-${b.id}`,
          type: 'BREAK_START',
          label: b.note ? `Started break (${b.note})` : 'Started break',
          timestamp: b.startedAt.toISOString(),
        });
        if (b.endedAt) {
          timeline.push({
            id: `be-${b.id}`,
            type: 'BREAK_END',
            label: 'Ended break',
            timestamp: b.endedAt.toISOString(),
          });
        }
      }
      if (sess.clockOutAt) {
        timeline.push({
          id: `out-${sess.id}`,
          type: 'CLOCK_OUT',
          label: 'Clocked out of work session',
          timestamp: sess.clockOutAt.toISOString(),
        });
      }
    }
    for (const batch of recentBatches) {
      timeline.push({
        id: `sync-${batch.id}`,
        type: 'SYNC',
        label: 'Activity batch synchronized',
        timestamp: batch.receivedAt.toISOString(),
      });
    }
    for (const corr of recentCorrections) {
      timeline.push({
        id: `corr-${corr.id}`,
        type: 'CORRECTION',
        label: `Correction request (${corr.status})`,
        timestamp: corr.createdAt.toISOString(),
      });
    }

    timeline.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    const now = new Date();
    const idleThreshold = settings?.idleThresholdSeconds ?? 300;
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
      weekly: {
        netWorkMinutes: weeklyNetMinutes,
        activeMinutes: weeklyActiveMinutes,
        idleMinutes: weeklyIdleMinutes,
        breakMinutes: weeklyBreakMinutes,
        targetMinutes: employee.weeklyTargetMinutes,
        remainingMinutes: Math.max(0, employee.weeklyTargetMinutes - weeklyNetMinutes),
        completionPct: calculateTargetCompletionPct(
          weeklyNetMinutes,
          employee.weeklyTargetMinutes,
        ),
        dailyBreakdown: weeklySummaries,
      },
      recentActivity: timeline.slice(0, 15),
      recentSessions: recentSessions.slice(0, 5),
      devices,
      unreadNotificationsCount,
      settings,
      serverNow: now.toISOString(),
    };
  }

  async getAttendance(user: AuthenticatedUserContext, query: { from?: string; to?: string }) {
    const employeeId = this.requireEmployeeId(user);
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId: user.organizationId },
    });
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const todayKey = toLocalDateKey(new Date(), tz);
    const toKey = query.to || todayKey;
    const fromKey =
      query.from || toLocalDateKey(new Date(Date.now() - 29 * 24 * 3600 * 1000), tz);

    const fromDate = new Date(`${fromKey}T00:00:00.000Z`);
    const toDate = new Date(`${toKey}T23:59:59.999Z`);

    const [summaries, sessions] = await this.prisma.$transaction([
      this.prisma.dailySummary.findMany({
        where: { employeeId, summaryDate: { gte: fromDate, lte: toDate } },
        orderBy: { summaryDate: 'desc' },
      }),
      this.prisma.workSession.findMany({
        where: {
          employeeId,
          clockInAt: {
            gte: new Date(fromDate.getTime() - 24 * 3600 * 1000),
            lte: new Date(toDate.getTime() + 24 * 3600 * 1000),
          },
        },
        include: { breaks: true },
        orderBy: { clockInAt: 'asc' },
      }),
    ]);

    const days = summaries.map((s) => {
      const dateStr = s.summaryDate.toISOString().slice(0, 10);
      const daySessions = sessions.filter((sess) => toLocalDateKey(sess.clockInAt, tz) === dateStr);
      const hasOpen = daySessions.some((sess) => !sess.clockOutAt);
      const hasIncomplete = daySessions.some(
        (sess) => sess.status === 'INTERRUPTED' || sess.hasDataQualityWarning,
      );

      let status: 'RECORDED' | 'IN_PROGRESS' | 'INCOMPLETE' | 'REQUIRES_REVIEW' = 'RECORDED';
      if (hasOpen) status = 'IN_PROGRESS';
      else if (hasIncomplete) status = 'REQUIRES_REVIEW';
      else if (daySessions.length === 0) status = 'INCOMPLETE';

      return {
        date: dateStr,
        firstClockInAt: daySessions[0]?.clockInAt.toISOString() ?? null,
        lastClockOutAt: daySessions[daySessions.length - 1]?.clockOutAt?.toISOString() ?? null,
        sessionsCount: daySessions.length,
        breaksCount: daySessions.reduce((acc, sess) => acc + sess.breaks.length, 0),
        totalMinutes: s.totalMinutes,
        breakMinutes: s.breakMinutes,
        netWorkMinutes: s.netWorkMinutes,
        activeMinutes: s.activeMinutes,
        idleMinutes: s.idleMinutes,
        unclassifiedMinutes: s.unclassifiedMinutes,
        targetMinutes: s.targetMinutes,
        completionPct: calculateTargetCompletionPct(s.netWorkMinutes, s.targetMinutes),
        status,
        hasDataQualityWarning: s.hasDataQualityWarning,
      };
    });

    const totalNetWorkMinutes = days.reduce((acc, d) => acc + d.netWorkMinutes, 0);
    return {
      range: { from: fromKey, to: toKey },
      timezone: tz,
      summary: {
        recordedDays: days.length,
        totalNetWorkMinutes,
        averageMinutesPerDay: days.length > 0 ? Math.round(totalNetWorkMinutes / days.length) : 0,
        warningsCount: days.filter((d) => d.hasDataQualityWarning).length,
      },
      days,
    };
  }

  async getAttendanceByDate(user: AuthenticatedUserContext, dateKey: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new BadRequestException('Date must be in YYYY-MM-DD format');
    }
    const res = await this.getAttendance(user, { from: dateKey, to: dateKey });
    return res.days[0] ?? null;
  }

  async listSessions(
    user: AuthenticatedUserContext,
    query: { from?: string; to?: string; status?: string; search?: string; page?: number; limit?: number },
  ) {
    const employeeId = this.requireEmployeeId(user);
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(50, Math.max(1, query.limit ?? 15));

    const where: Prisma.WorkSessionWhereInput = {
      employeeId,
      ...(query.status ? { status: query.status as Prisma.EnumSessionStatusFilter } : {}),
      ...(query.from || query.to
        ? {
            clockInAt: {
              ...(query.from ? { gte: getLocalDayBoundsUtc(query.from, 'Asia/Kolkata').startUtc } : {}),
              ...(query.to ? { lte: getLocalDayBoundsUtc(query.to, 'Asia/Kolkata').endUtc } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { device: { deviceName: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.workSession.findMany({
        where,
        include: {
          device: { select: { id: true, deviceName: true, platform: true } },
          breaks: { orderBy: { startedAt: 'asc' } },
          corrections: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { clockInAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.workSession.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getSessionDetail(user: AuthenticatedUserContext, id: string) {
    const employeeId = this.requireEmployeeId(user);
    const session = await this.prisma.workSession.findFirst({
      where: { id, employeeId },
      include: {
        device: { select: { id: true, deviceName: true, platform: true, osVersion: true } },
        breaks: { orderBy: { startedAt: 'asc' } },
        activityEvents: { orderBy: { recordedAt: 'asc' } },
        corrections: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  async getAnalytics(
    user: AuthenticatedUserContext,
    period: 'daily' | 'weekly' | 'monthly',
    query: { from?: string; to?: string },
  ) {
    const employeeId = this.requireEmployeeId(user);
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId: user.organizationId },
    });
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const todayKey = toLocalDateKey(new Date(), tz);
    const defaultDays = period === 'daily' ? 6 : period === 'weekly' ? 27 : 89;
    const toKey = query.to || todayKey;
    const fromKey =
      query.from || toLocalDateKey(new Date(Date.now() - defaultDays * 24 * 3600 * 1000), tz);

    const [employee, summaries, activityEvents, eventAgg] = await this.prisma.$transaction([
      this.prisma.employee.findUnique({ where: { id: employeeId } }),
      this.prisma.dailySummary.findMany({
        where: {
          employeeId,
          summaryDate: {
            gte: new Date(`${fromKey}T00:00:00.000Z`),
            lte: new Date(`${toKey}T23:59:59.999Z`),
          },
        },
        orderBy: { summaryDate: 'asc' },
      }),
      this.prisma.activityEvent.findMany({
        where: {
          session: { employeeId },
          recordedAt: {
            gte: getLocalDayBoundsUtc(fromKey, tz).startUtc,
            lte: getLocalDayBoundsUtc(toKey, tz).endUtc,
          },
        },
        select: { appUsages: true },
        take: 2000,
      }),
      this.prisma.activityEvent.aggregate({
        where: {
          session: { employeeId },
          recordedAt: {
            gte: getLocalDayBoundsUtc(fromKey, tz).startUtc,
            lte: getLocalDayBoundsUtc(toKey, tz).endUtc,
          },
        },
        _sum: {
          keyboardCount: true,
          mouseClickCount: true,
          mouseScrollCount: true,
        },
      }),
    ]);

    const appTotals = new Map<string, { appName: string; windowTitle: string | null; seconds: number }>();
    for (const ev of activityEvents) {
      if (Array.isArray(ev.appUsages)) {
        for (const item of ev.appUsages as Array<{
          appName?: string;
          windowTitle?: string | null;
          seconds?: number;
        }>) {
          if (!item?.appName || !item.seconds) continue;
          const prev = appTotals.get(item.appName) ?? {
            appName: item.appName,
            windowTitle: item.windowTitle ?? null,
            seconds: 0,
          };
          prev.seconds += Number(item.seconds) || 0;
          if (item.windowTitle) prev.windowTitle = item.windowTitle;
          appTotals.set(item.appName, prev);
        }
      }
    }
    const topApps = Array.from(appTotals.values())
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 12);

    if (!employee) throw new NotFoundException('Employee not found');

    const bucketMap = new Map<
      string,
      {
        label: string;
        netWorkMinutes: number;
        activeMinutes: number;
        idleMinutes: number;
        unclassifiedMinutes: number;
        breakMinutes: number;
        targetMinutes: number;
        keyboardCount: number;
        mouseClickCount: number;
      }
    >();

    for (const s of summaries) {
      const dateStr = s.summaryDate.toISOString().slice(0, 10);
      let label = dateStr;
      if (period === 'weekly') {
        const d = new Date(`${dateStr}T00:00:00.000Z`);
        const day = d.getUTCDay();
        const monday = new Date(d.getTime() + (day === 0 ? -6 : 1 - day) * 86400000);
        label = `Wk ${monday.toISOString().slice(0, 10)}`;
      } else if (period === 'monthly') {
        label = dateStr.slice(0, 7);
      }
      const b = bucketMap.get(label) ?? {
        label,
        netWorkMinutes: 0,
        activeMinutes: 0,
        idleMinutes: 0,
        unclassifiedMinutes: 0,
        breakMinutes: 0,
        targetMinutes: 0,
        keyboardCount: 0,
        mouseClickCount: 0,
      };
      b.netWorkMinutes += s.netWorkMinutes;
      b.activeMinutes += s.activeMinutes;
      b.idleMinutes += s.idleMinutes;
      b.unclassifiedMinutes += s.unclassifiedMinutes;
      b.breakMinutes += s.breakMinutes;
      b.targetMinutes += s.targetMinutes;
      b.keyboardCount += s.keyboardCount;
      b.mouseClickCount += s.mouseClickCount;
      bucketMap.set(label, b);
    }

    const totals = summaries.reduce(
      (acc, s) => ({
        netWorkMinutes: acc.netWorkMinutes + s.netWorkMinutes,
        activeMinutes: acc.activeMinutes + s.activeMinutes,
        idleMinutes: acc.idleMinutes + s.idleMinutes,
        unclassifiedMinutes: acc.unclassifiedMinutes + s.unclassifiedMinutes,
        breakMinutes: acc.breakMinutes + s.breakMinutes,
        targetMinutes: acc.targetMinutes + s.targetMinutes,
        keyboardCount: acc.keyboardCount + s.keyboardCount,
        mouseClickCount: acc.mouseClickCount + s.mouseClickCount,
      }),
      {
        netWorkMinutes: 0,
        activeMinutes: 0,
        idleMinutes: 0,
        unclassifiedMinutes: 0,
        breakMinutes: 0,
        targetMinutes: 0,
        keyboardCount: 0,
        mouseClickCount: 0,
      },
    );

    const scrollCount = eventAgg._sum.mouseScrollCount ?? 0;
    const totalKeyboardCount = Math.max(totals.keyboardCount, eventAgg._sum.keyboardCount ?? 0);
    const totalMouseClickCount = Math.max(
      totals.mouseClickCount,
      eventAgg._sum.mouseClickCount ?? 0,
    );

    const series = Array.from(bucketMap.values()).map((b) => ({
      ...b,
      netWorkHours: Math.round((b.netWorkMinutes / 60) * 100) / 100,
      activeHours: Math.round((b.activeMinutes / 60) * 100) / 100,
      idleHours: Math.round((b.idleMinutes / 60) * 100) / 100,
      unclassifiedHours: Math.round((b.unclassifiedMinutes / 60) * 100) / 100,
      breakHours: Math.round((b.breakMinutes / 60) * 100) / 100,
      targetHours: Math.round((b.targetMinutes / 60) * 100) / 100,
    }));

    return {
      period,
      range: { from: fromKey, to: toKey },
      totals: {
        ...totals,
        keyboardCount: totalKeyboardCount,
        mouseClickCount: totalMouseClickCount,
        scrollCount,
        averageMinutesPerDay:
          summaries.length > 0 ? Math.round(totals.netWorkMinutes / summaries.length) : 0,
        completionPct: calculateTargetCompletionPct(totals.netWorkMinutes, totals.targetMinutes),
      },
      series,
      topApps,
    };
  }

  async listDevices(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    return this.prisma.device.findMany({
      where: { employeeId },
      select: {
        id: true,
        deviceName: true,
        platform: true,
        osVersion: true,
        appVersion: true,
        lastSeenAt: true,
        lastSyncAt: true,
        syncPendingCount: true,
        batteryPercent: true,
        isCharging: true,
        powerStatus: true,
        monitorCount: true,
        systemUptimeSeconds: true,
        isDisplaySleeping: true,
        isScreenLocked: true,
        lastClockDriftMs: true,
        lastActiveApp: true,
        isActive: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPrivacyInfo(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const [employee, settings, acks] = await this.prisma.$transaction([
      this.prisma.employee.findUnique({ where: { id: employeeId } }),
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: user.organizationId },
      }),
      this.prisma.monitoringAcknowledgement.findMany({
        where: { employeeId },
        orderBy: { acknowledgedAt: 'desc' },
        take: 10,
      }),
    ]);

    return {
      monitoringAcknowledgedAt: employee?.monitoringAcknowledgedAt ?? null,
      acknowledgements: acks,
      policy: {
        timezone: settings?.timezone ?? 'Asia/Kolkata',
        idleThresholdSeconds: settings?.idleThresholdSeconds ?? 300,
        activityBucketSeconds: settings?.activityBucketSeconds ?? 60,
        heartbeatIntervalSeconds: settings?.heartbeatIntervalSeconds ?? 30,
        dataRetentionDays: settings?.dataRetentionDays ?? 365,
      },
      collected: [
        'Work session Clock In and Clock Out timestamps',
        'Explicit Break Start and Break End timestamps',
        'Aggregate keyboard interaction count per 60s bucket',
        'Aggregate mouse click and mouse movement counts per 60s bucket',
        'Active, idle, and unclassified duration seconds',
        'Hardware & system health telemetry (screen lock/unlock, display sleep, laptop suspend/resume, battery % & AC charging, monitor count, OS uptime, network sync & clock drift)',
        'Disclosed active application usage (foreground process name & top-level window title duration per 60s bucket)',
      ],
      neverCollected: [
        'Typed text, individual key identities, or passwords',
        'Screenshots or screen recordings',
        'Clipboard contents, browser content, or private messages',
        'Webcam or microphone audio/video',
        'Mouse coordinates or movement paths',
      ],
    };
  }

  async acknowledgeMonitoring(
    user: AuthenticatedUserContext,
    input: { deviceId?: string | null; version: string },
    ipAddress?: string | null,
  ) {
    const employeeId = this.requireEmployeeId(user);
    const now = new Date();
    const [ack] = await this.prisma.$transaction([
      this.prisma.monitoringAcknowledgement.create({
        data: {
          employeeId,
          deviceId: input.deviceId ?? null,
          version: input.version,
          acknowledgedAt: now,
          ipAddress: ipAddress ?? null,
        },
      }),
      this.prisma.employee.update({
        where: { id: employeeId },
        data: { monitoringAcknowledgedAt: now },
      }),
    ]);

    return ack;
  }

  async getSettings(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        preferredTheme: true,
        notifyOnCorrectionDecision: true,
      },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }

  async updateSettings(
    user: AuthenticatedUserContext,
    input: { preferredTheme?: 'dark' | 'light'; notifyOnCorrectionDecision?: boolean },
  ) {
    const employeeId = this.requireEmployeeId(user);
    return this.prisma.employee.update({
      where: { id: employeeId },
      data: {
        ...(input.preferredTheme !== undefined ? { preferredTheme: input.preferredTheme } : {}),
        ...(input.notifyOnCorrectionDecision !== undefined
          ? { notifyOnCorrectionDecision: input.notifyOnCorrectionDecision }
          : {}),
      },
      select: {
        preferredTheme: true,
        notifyOnCorrectionDecision: true,
      },
    });
  }

  async listNotifications(user: AuthenticatedUserContext, unreadOnly: boolean) {
    this.requireEmployeeId(user);
    return this.notificationsService.listForUser({
      organizationId: user.organizationId,
      userId: user.userId,
      isAdmin: false,
      unreadOnly,
      limit: 50,
    });
  }

  async listSupportRequests(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const [requests, org] = await this.prisma.$transaction([
      this.prisma.supportRequest.findMany({
        where: { employeeId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.organization.findUnique({
        where: { id: user.organizationId },
        select: { name: true },
      }),
    ]);
    return {
      organizationName: org?.name ?? 'Tekzow',
      requests,
    };
  }

  async createSupportRequest(
    user: AuthenticatedUserContext,
    input: { category: string; subject: string; description: string; sessionId?: string | null },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employeeId = this.requireEmployeeId(user);
    if (input.sessionId) {
      const owns = await this.prisma.workSession.findFirst({
        where: { id: input.sessionId, employeeId },
      });
      if (!owns) throw new ForbiddenException('Session does not belong to you');
    }

    const created = await this.prisma.supportRequest.create({
      data: {
        organizationId: user.organizationId,
        employeeId,
        category: input.category,
        subject: input.subject,
        description: input.description,
        sessionId: input.sessionId ?? null,
      },
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SUPPORT_REQUEST_CREATED',
      entityType: 'support_request',
      entityId: created.id,
      details: { category: input.category, subject: input.subject },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return created;
  }

  async getReport(
    user: AuthenticatedUserContext,
    query: { period?: string; from?: string; to?: string },
  ) {
    const safePeriod =
      query.period === 'weekly' || query.period === 'monthly' ? query.period : 'daily';
    const [attendance, analytics] = await Promise.all([
      this.getAttendance(user, { from: query.from, to: query.to }),
      this.getAnalytics(user, safePeriod, { from: query.from, to: query.to }),
    ]);

    const escapeCsv = (val: string | number | boolean | null | undefined) => {
      const str = String(val ?? '');
      // Guard CSV cells against spreadsheet formula injection
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Date',
      'Status',
      'Clock In',
      'Clock Out',
      'Sessions',
      'Elapsed Minutes',
      'Break Minutes',
      'Net Working Minutes',
      'Active Minutes',
      'Idle Minutes',
      'Unclassified Minutes',
      'Target Minutes',
      'Completion %',
    ];
    const rows = attendance.days.map((d) =>
      [
        d.date,
        d.status,
        d.firstClockInAt ?? '',
        d.lastClockOutAt ?? '',
        d.sessionsCount,
        d.totalMinutes,
        d.breakMinutes,
        d.netWorkMinutes,
        d.activeMinutes,
        d.idleMinutes,
        d.unclassifiedMinutes,
        d.targetMinutes,
        d.completionPct,
      ]
        .map(escapeCsv)
        .join(','),
    );
    const csv = [headers.map(escapeCsv).join(','), ...rows].join('\n');

    const daysCount = attendance.days.length;
    const presentDays = attendance.days.filter(
      (d) => d.sessionsCount > 0 || d.netWorkMinutes > 0 || d.status !== 'INCOMPLETE',
    ).length;
    const totalNetMinutes = attendance.days.reduce((acc, d) => acc + d.netWorkMinutes, 0);
    const totalBreakMinutes = attendance.days.reduce((acc, d) => acc + d.breakMinutes, 0);
    const totalActiveMinutes = attendance.days.reduce((acc, d) => acc + d.activeMinutes, 0);
    const totalIdleMinutes = attendance.days.reduce((acc, d) => acc + d.idleMinutes, 0);
    const totalUnclassifiedMinutes = attendance.days.reduce(
      (acc, d) => acc + d.unclassifiedMinutes,
      0,
    );
    const totalTargetMinutes = attendance.days.reduce((acc, d) => acc + d.targetMinutes, 0);
    const avgCompletionPct = calculateTargetCompletionPct(totalNetMinutes, totalTargetMinutes);

    return {
      ...attendance,
      summary: {
        ...attendance.summary,
        daysCount,
        presentDays,
        totalNetMinutes,
        totalBreakMinutes,
        totalActiveMinutes,
        totalIdleMinutes,
        totalUnclassifiedMinutes,
        avgCompletionPct,
      },
      analyticsTotals: analytics.totals,
      csv,
    };
  }
}
