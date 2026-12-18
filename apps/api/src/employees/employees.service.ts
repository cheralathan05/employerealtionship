import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EmployeeStatus, Prisma, UserRole } from '@prisma/client';
import {
  calculateTargetCompletionPct,
  getLocalDayBoundsUtc,
  toLocalDateKey,
  WS_EVENTS,
} from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { hashPassword } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { SmartRankingService } from '../workforce/smart-ranking.service';

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly smartRanking: SmartRankingService,
  ) {}

  async create(
    actor: AuthenticatedUserContext,
    input: {
      fullName: string;
      email: string;
      employeeCode: string;
      phone?: string | null;
      department?: string;
      designation?: string;
      reportingManagerId?: string | null;
      joiningDate: string;
      dailyTargetMinutes: number;
      weeklyTargetMinutes: number;
      status?: 'ACTIVE' | 'INVITED';
      initialPassword?: string;
    },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.employee.findFirst({
      where: {
        organizationId: actor.organizationId,
        OR: [{ email }, { employeeCode: input.employeeCode }],
      },
    });
    if (existing) {
      throw new ConflictException(
        existing.email === email
          ? 'An employee with this work email already exists'
          : 'An employee with this employee code already exists',
      );
    }

    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ConflictException(
        existingUser.role === UserRole.EMPLOYEE
          ? 'A user account with this email already exists'
          : 'This email is already registered as an Owner/Administrator account',
      );
    }

    if (input.reportingManagerId) {
      const mgr = await this.prisma.employee.findFirst({
        where: { id: input.reportingManagerId, organizationId: actor.organizationId },
      });
      if (!mgr) {
        throw new BadRequestException('Selected reporting manager does not exist in this organization');
      }
    }

    const passwordHash = input.initialPassword
      ? await hashPassword(input.initialPassword)
      : null;

    const initialStatus =
      input.status === 'INVITED' && !passwordHash ? EmployeeStatus.INVITED : EmployeeStatus.ACTIVE;

    const created = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.create({
        data: {
          organizationId: actor.organizationId,
          fullName: input.fullName,
          email,
          employeeCode: input.employeeCode,
          phone: input.phone ?? null,
          department: input.department?.trim() || 'General',
          designation: input.designation?.trim() || 'Team Member',
          reportingManagerId: input.reportingManagerId ?? null,
          joiningDate: new Date(`${input.joiningDate}T00:00:00.000Z`),
          dailyTargetMinutes: input.dailyTargetMinutes,
          weeklyTargetMinutes: input.weeklyTargetMinutes,
          status: initialStatus,
        },
      });

      if (passwordHash) {
        await tx.user.create({
          data: {
            organizationId: actor.organizationId,
            employeeId: emp.id,
            email,
            fullName: input.fullName,
            passwordHash,
            role: UserRole.EMPLOYEE,
            isActive: true,
          },
        });
      }

      return emp;
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: 'EMPLOYEE_CREATED',
      entityType: 'employee',
      entityId: created.id,
      details: {
        employeeCode: created.employeeCode,
        email: created.email,
        department: created.department,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    void this.smartRanking.recalculateAndBroadcast(actor.organizationId, 'EMPLOYEE_CREATED');

    return created;
  }

  async list(
    actor: AuthenticatedUserContext,
    query: {
      search?: string;
      status?: EmployeeStatus;
      department?: string;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
      page?: number;
      limit?: number;
    },
  ) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const allowedSortFields = new Set([
      'fullName',
      'employeeCode',
      'department',
      'joiningDate',
      'createdAt',
      'status',
    ]);
    const sortBy = query.sortBy && allowedSortFields.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const where: Prisma.EmployeeWhereInput = {
      organizationId: actor.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.department ? { department: query.department } : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { employeeCode: { contains: query.search, mode: 'insensitive' } },
              { department: { contains: query.search, mode: 'insensitive' } },
              { designation: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total, departments] = await this.prisma.$transaction([
      this.prisma.employee.findMany({
        where,
        include: {
          user: { select: { id: true, isActive: true, lastLoginAt: true } },
          reportingManager: { select: { id: true, fullName: true, employeeCode: true } },
          invitations: {
            select: {
              id: true,
              status: true,
              deliveryStatus: true,
              sentAt: true,
              lastSentAt: true,
              expiresAt: true,
              deliveryError: true,
            },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          devices: {
            select: { id: true, deviceName: true, platform: true, isActive: true, lastSeenAt: true },
          },
          workSessions: {
            where: { clockOutAt: null },
            select: { id: true, status: true, clockInAt: true, lastHeartbeatAt: true },
            take: 1,
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.employee.count({ where }),
      this.prisma.employee.findMany({
        where: { organizationId: actor.organizationId },
        select: { department: true },
        distinct: ['department'],
        orderBy: { department: 'asc' },
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      departments: departments.map((d) => d.department),
    };
  }

  async getById(id: string, actor: AuthenticatedUserContext) {
    if (actor.role === UserRole.EMPLOYEE && actor.employeeId !== id) {
      throw new ForbiddenException('You can only view your own employee profile');
    }

    const employee = await this.prisma.employee.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: {
        user: { select: { id: true, email: true, isActive: true, lastLoginAt: true } },
        devices: {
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
        },
        organization: { include: { settings: true } },
      },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const tz = employee.organization.settings?.timezone ?? 'Asia/Kolkata';
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);

    const [sessions, summaries, recentActivity, invitations, correctionRequests] =
      await this.prisma.$transaction([
        this.prisma.workSession.findMany({
          where: { employeeId: employee.id },
          include: {
            device: { select: { id: true, deviceName: true, platform: true } },
            breaks: { orderBy: { startedAt: 'asc' } },
            corrections: { orderBy: { createdAt: 'desc' } },
          },
          orderBy: { clockInAt: 'desc' },
          take: 30,
        }),
        this.prisma.dailySummary.findMany({
          where: { employeeId: employee.id, summaryDate: { gte: thirtyDaysAgo } },
          orderBy: { summaryDate: 'desc' },
        }),
        this.prisma.activityEvent.findMany({
          where: { session: { employeeId: employee.id } },
          orderBy: { recordedAt: 'desc' },
          take: 120,
        }),
        this.prisma.invitation.findMany({
          where: {
            organizationId: actor.organizationId,
            OR: [{ employeeId: employee.id }, { email: employee.email }],
          },
          select: {
            id: true,
            status: true,
            expiresAt: true,
            acceptedAt: true,
            lastSentAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        this.prisma.sessionCorrection.findMany({
          where: { session: { employeeId: employee.id } },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
      ]);

    const breaks = sessions.flatMap((s) =>
      s.breaks.map((b) => ({
        ...b,
        sessionClockInAt: s.clockInAt,
      })),
    );

    const todayKey = toLocalDateKey(new Date(), tz);
    const todaySummary = summaries.find(
      (s) => s.summaryDate.toISOString().slice(0, 10) === todayKey,
    );

    const sevenDaysAgoKey = toLocalDateKey(new Date(Date.now() - 6 * 24 * 3600 * 1000), tz);
    const weeklySummaries = summaries.filter(
      (s) => s.summaryDate.toISOString().slice(0, 10) >= sevenDaysAgoKey,
    );

    const weekNetMinutes = weeklySummaries.reduce((acc, s) => acc + s.netWorkMinutes, 0);
    const monthNetMinutes = summaries.reduce((acc, s) => acc + s.netWorkMinutes, 0);
    const monthActiveMinutes = summaries.reduce((acc, s) => acc + s.activeMinutes, 0);
    const monthIdleMinutes = summaries.reduce((acc, s) => acc + s.idleMinutes, 0);
    const monthBreakMinutes = summaries.reduce((acc, s) => acc + s.breakMinutes, 0);

    const dataQualityWarnings = sessions
      .filter((s) => s.hasDataQualityWarning || s.dataQualityFlags.length > 0 || s.status === 'INTERRUPTED')
      .map((s) => ({
        sessionId: s.id,
        clockInAt: s.clockInAt,
        status: s.status,
        flags: s.dataQualityFlags,
      }));

    return {
      personalInfo: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        email: employee.email,
        phone: employee.phone,
        monitoringAcknowledgedAt: employee.monitoringAcknowledgedAt,
      },
      employmentInfo: {
        department: employee.department,
        designation: employee.designation,
        joiningDate: employee.joiningDate,
        status: employee.status,
        dailyTargetMinutes: employee.dailyTargetMinutes,
        weeklyTargetMinutes: employee.weeklyTargetMinutes,
        accountActive: employee.user?.isActive ?? false,
        lastLoginAt: employee.user?.lastLoginAt ?? null,
      },
      attendanceHistory: summaries,
      workSessions: sessions,
      breakHistory: breaks,
      workingHourAnalytics: {
        todayNetMinutes: todaySummary?.netWorkMinutes ?? 0,
        weekNetMinutes,
        monthNetMinutes,
        monthActiveMinutes,
        monthIdleMinutes,
        monthBreakMinutes,
      },
      activeIdleTimeline: recentActivity.reverse(),
      devices: employee.devices,
      targetCompletion: {
        dailyTargetMinutes: employee.dailyTargetMinutes,
        todayNetMinutes: todaySummary?.netWorkMinutes ?? 0,
        dailyCompletionPct: calculateTargetCompletionPct(
          todaySummary?.netWorkMinutes ?? 0,
          employee.dailyTargetMinutes,
        ),
        weeklyTargetMinutes: employee.weeklyTargetMinutes,
        weekNetMinutes,
        weeklyCompletionPct: calculateTargetCompletionPct(
          weekNetMinutes,
          employee.weeklyTargetMinutes,
        ),
      },
      dataQualityWarnings,
      invitations,
      correctionRequests,
    };
  }

  async update(
    id: string,
    actor: AuthenticatedUserContext,
    input: {
      fullName?: string;
      email?: string;
      employeeCode?: string;
      phone?: string | null;
      department?: string;
      designation?: string;
      joiningDate?: string;
      dailyTargetMinutes?: number;
      weeklyTargetMinutes?: number;
    },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const existing = await this.prisma.employee.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: { user: true },
    });
    if (!existing) {
      throw new NotFoundException('Employee not found');
    }

    const normalizedEmail = input.email ? input.email.trim().toLowerCase() : undefined;
    if (normalizedEmail && normalizedEmail !== existing.email) {
      const [dupEmail, dupUser] = await this.prisma.$transaction([
        this.prisma.employee.findFirst({
          where: { organizationId: actor.organizationId, email: normalizedEmail, NOT: { id } },
        }),
        this.prisma.user.findUnique({ where: { email: normalizedEmail } }),
      ]);
      if (dupEmail) throw new ConflictException('Email is already assigned to another employee');
      if (dupUser && dupUser.id !== existing.user?.id) {
        throw new ConflictException('This email is already assigned to an existing user account');
      }
    }

    if (input.employeeCode && input.employeeCode !== existing.employeeCode) {
      const dupCode = await this.prisma.employee.findFirst({
        where: {
          organizationId: actor.organizationId,
          employeeCode: input.employeeCode,
          NOT: { id },
        },
      });
      if (dupCode) throw new ConflictException('Employee code is already assigned');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
          ...(input.employeeCode !== undefined ? { employeeCode: input.employeeCode } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.department !== undefined ? { department: input.department } : {}),
          ...(input.designation !== undefined ? { designation: input.designation } : {}),
          ...(input.joiningDate !== undefined
            ? { joiningDate: new Date(`${input.joiningDate}T00:00:00.000Z`) }
            : {}),
          ...(input.dailyTargetMinutes !== undefined
            ? { dailyTargetMinutes: input.dailyTargetMinutes }
            : {}),
          ...(input.weeklyTargetMinutes !== undefined
            ? { weeklyTargetMinutes: input.weeklyTargetMinutes }
            : {}),
        },
      });

      if (existing.user && (input.fullName || normalizedEmail)) {
        await tx.user.update({
          where: { id: existing.user.id },
          data: {
            ...(input.fullName ? { fullName: input.fullName } : {}),
            ...(normalizedEmail ? { email: normalizedEmail } : {}),
          },
        });
      }
      return emp;
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'employee',
      entityId: id,
      details: { previous: existing, updated: input },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return updated;
  }

  async updateStatus(
    id: string,
    actor: AuthenticatedUserContext,
    input: { status: 'ACTIVE' | 'INACTIVE'; reason?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const existing = await this.prisma.employee.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: { user: true },
    });
    if (!existing) {
      throw new NotFoundException('Employee not found');
    }

    const isActivating = input.status === 'ACTIVE';

    const updated = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id },
        data: { status: input.status as EmployeeStatus },
      });

      if (existing.user) {
        await tx.user.update({
          where: { id: existing.user.id },
          data: { isActive: isActivating },
        });
        if (!isActivating) {
          await tx.refreshSession.updateMany({
            where: { userId: existing.user.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      }
      return emp;
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: isActivating ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED',
      entityType: 'employee',
      entityId: id,
      details: { previousStatus: existing.status, newStatus: input.status, reason: input.reason ?? null },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    this.realtimeGateway.emitEmployeeAndAdmins(
      actor.organizationId,
      id,
      WS_EVENTS.EMPLOYEE_STATUS_CHANGED,
      { employeeId: id, status: input.status },
    );

    void this.smartRanking.recalculateAndBroadcast(actor.organizationId, 'EMPLOYEE_STATUS_CHANGED');

    return updated;
  }

  async getAnalytics(
    id: string,
    actor: AuthenticatedUserContext,
    params: { from?: string; to?: string },
  ) {
    if (actor.role === UserRole.EMPLOYEE && actor.employeeId !== id) {
      throw new ForbiddenException('Access denied to another employee analytics');
    }

    const employee = await this.prisma.employee.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const toDate = params.to ? new Date(`${params.to}T23:59:59.999Z`) : new Date();
    const fromDate = params.from
      ? new Date(`${params.from}T00:00:00.000Z`)
      : new Date(toDate.getTime() - 29 * 24 * 3600 * 1000);

    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      throw new BadRequestException('Invalid date range');
    }

    const sessionFromUtc = params.from
      ? getLocalDayBoundsUtc(params.from, 'Asia/Kolkata').startUtc
      : new Date(toDate.getTime() - 29 * 24 * 3600 * 1000);
    const sessionToUtc = params.to
      ? getLocalDayBoundsUtc(params.to, 'Asia/Kolkata').endUtc
      : new Date();

    const [dailySummaries, sessions] = await this.prisma.$transaction([
      this.prisma.dailySummary.findMany({
        where: {
          employeeId: id,
          summaryDate: { gte: fromDate, lte: toDate },
        },
        orderBy: { summaryDate: 'asc' },
      }),
      this.prisma.workSession.findMany({
        where: {
          employeeId: id,
          clockInAt: { gte: sessionFromUtc, lte: sessionToUtc },
        },
        orderBy: { clockInAt: 'desc' },
      }),
    ]);

    const totals = dailySummaries.reduce(
      (acc, d) => ({
        totalMinutes: acc.totalMinutes + d.totalMinutes,
        breakMinutes: acc.breakMinutes + d.breakMinutes,
        netWorkMinutes: acc.netWorkMinutes + d.netWorkMinutes,
        activeMinutes: acc.activeMinutes + d.activeMinutes,
        idleMinutes: acc.idleMinutes + d.idleMinutes,
        unclassifiedMinutes: acc.unclassifiedMinutes + d.unclassifiedMinutes,
        keyboardCount: acc.keyboardCount + d.keyboardCount,
        mouseClickCount: acc.mouseClickCount + d.mouseClickCount,
        mouseMovementCount: acc.mouseMovementCount + d.mouseMovementCount,
      }),
      {
        totalMinutes: 0,
        breakMinutes: 0,
        netWorkMinutes: 0,
        activeMinutes: 0,
        idleMinutes: 0,
        unclassifiedMinutes: 0,
        keyboardCount: 0,
        mouseClickCount: 0,
        mouseMovementCount: 0,
      },
    );

    return {
      employee: {
        id: employee.id,
        fullName: employee.fullName,
        employeeCode: employee.employeeCode,
        department: employee.department,
        dailyTargetMinutes: employee.dailyTargetMinutes,
        weeklyTargetMinutes: employee.weeklyTargetMinutes,
      },
      totals,
      dailySeries: dailySummaries,
      sessionsCount: sessions.length,
    };
  }
}
