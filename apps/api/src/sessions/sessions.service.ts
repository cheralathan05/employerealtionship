import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CorrectionStatus, NotificationType, Prisma, SessionStatus, UserRole } from '@prisma/client';
import { calculateSessionMetrics, getLocalDayBoundsUtc } from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingService } from '../tracking/tracking.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly trackingService: TrackingService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async list(
    user: AuthenticatedUserContext,
    query: {
      employeeId?: string;
      department?: string;
      status?: SessionStatus;
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));

    const where: Prisma.WorkSessionWhereInput = {
      organizationId: user.organizationId,
      ...(user.role === UserRole.EMPLOYEE
        ? { employeeId: user.employeeId ?? '__none__' }
        : query.employeeId
          ? { employeeId: query.employeeId }
          : {}),
      ...(query.department && user.role === UserRole.ADMIN
        ? { employee: { department: query.department } }
        : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to
        ? {
            clockInAt: {
              ...(query.from ? { gte: getLocalDayBoundsUtc(query.from, 'Asia/Kolkata').startUtc } : {}),
              ...(query.to ? { lte: getLocalDayBoundsUtc(query.to, 'Asia/Kolkata').endUtc } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.workSession.findMany({
        where,
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              department: true,
              designation: true,
            },
          },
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

  async getById(id: string, user: AuthenticatedUserContext) {
    const session = await this.prisma.workSession.findFirst({
      where: { id, organizationId: user.organizationId },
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
          },
        },
        device: { select: { id: true, deviceName: true, platform: true, osVersion: true } },
        breaks: { orderBy: { startedAt: 'asc' } },
        activityEvents: { orderBy: { recordedAt: 'asc' } },
        corrections: {
          include: {
            requestedBy: { select: { id: true, fullName: true, email: true, role: true } },
            approvedBy: { select: { id: true, fullName: true, email: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!session) {
      throw new NotFoundException('Work session not found');
    }

    if (user.role === UserRole.EMPLOYEE && session.employeeId !== user.employeeId) {
      throw new ForbiddenException('You can only view your own work sessions');
    }

    return session;
  }

  async applyCorrection(
    id: string,
    actor: AuthenticatedUserContext,
    input: {
      clockInAt?: string;
      clockOutAt?: string | null;
      breakMinutes?: number;
      reason: string;
    },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const session = await this.prisma.workSession.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: {
        breaks: true,
        activityEvents: true,
        employee: true,
        organization: { include: { settings: true } },
      },
    });
    if (!session) {
      throw new NotFoundException('Work session not found');
    }

    const newClockIn = input.clockInAt ? new Date(input.clockInAt) : session.clockInAt;
    const newClockOut =
      input.clockOutAt !== undefined
        ? input.clockOutAt
          ? new Date(input.clockOutAt)
          : null
        : session.clockOutAt;

    if (newClockOut && newClockOut <= newClockIn) {
      throw new BadRequestException('Corrected clock-out timestamp must be after clock-in');
    }

    const newBreakSeconds =
      input.breakMinutes !== undefined ? input.breakMinutes * 60 : session.breakSeconds;
    const now = new Date();
    const elapsedSeconds = newClockOut
      ? Math.max(0, Math.floor((newClockOut.getTime() - newClockIn.getTime()) / 1000))
      : Math.max(0, Math.floor((now.getTime() - newClockIn.getTime()) / 1000));

    if (newBreakSeconds > elapsedSeconds) {
      throw new BadRequestException('Break duration cannot exceed total elapsed session duration');
    }

    const metrics = calculateSessionMetrics({
      clockInAt: newClockIn,
      clockOutAt: newClockOut,
      breaks:
        input.breakMinutes !== undefined
          ? [
              {
                startedAt: newClockIn,
                endedAt: new Date(newClockIn.getTime() + newBreakSeconds * 1000),
              },
            ]
          : session.breaks,
      buckets: session.activityEvents,
      dailyTargetMinutes: session.employee.dailyTargetMinutes,
      referenceNow: now,
    });

    const tz = session.organization.settings?.timezone ?? 'Asia/Kolkata';

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.sessionCorrection.create({
        data: {
          sessionId: session.id,
          requestedByUserId: actor.userId,
          approvedByUserId: actor.userId,
          status: CorrectionStatus.APPLIED,
          reason: input.reason,
          originalClockInAt: session.clockInAt,
          originalClockOutAt: session.clockOutAt,
          originalBreakSeconds: session.breakSeconds,
          correctedClockInAt: newClockIn,
          correctedClockOutAt: newClockOut,
          correctedBreakSeconds: newBreakSeconds,
          reviewedAt: now,
        },
      });

      const saved = await tx.workSession.update({
        where: { id: session.id },
        data: {
          clockInAt: newClockIn,
          clockOutAt: newClockOut,
          totalSeconds: metrics.elapsedSeconds,
          breakSeconds: newBreakSeconds,
          netWorkSeconds: Math.max(0, metrics.elapsedSeconds - newBreakSeconds),
          activeSeconds: metrics.activeSeconds,
          idleSeconds: metrics.idleSeconds,
          unclassifiedSeconds: metrics.unclassifiedSeconds,
          status: newClockOut ? SessionStatus.COMPLETED : session.status,
        },
      });

      const rangeStart = newClockIn < session.clockInAt ? newClockIn : session.clockInAt;
      const rangeEnd = newClockOut && session.clockOutAt
        ? (newClockOut > session.clockOutAt ? newClockOut : session.clockOutAt)
        : now;

      await this.trackingService.recomputeDailySummariesForSessionRange(
        tx,
        session.organizationId,
        session.employeeId,
        session.employee.dailyTargetMinutes,
        rangeStart,
        rangeEnd,
        tz,
      );

      return saved;
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: 'SESSION_CORRECTED',
      entityType: 'work_session',
      entityId: session.id,
      details: {
        reason: input.reason,
        original: {
          clockInAt: session.clockInAt,
          clockOutAt: session.clockOutAt,
          breakSeconds: session.breakSeconds,
        },
        corrected: {
          clockInAt: newClockIn,
          clockOutAt: newClockOut,
          breakSeconds: newBreakSeconds,
        },
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return updated;
  }

  async requestCorrection(
    actor: AuthenticatedUserContext,
    input: {
      sessionId: string;
      requestedClockInAt?: string;
      requestedClockOutAt?: string;
      requestedBreakMinutes?: number;
      reason: string;
    },
  ) {
    if (!actor.employeeId) {
      throw new ForbiddenException('Only employees can submit correction requests');
    }
    const session = await this.prisma.workSession.findFirst({
      where: {
        id: input.sessionId,
        employeeId: actor.employeeId,
        organizationId: actor.organizationId,
      },
    });
    if (!session) {
      throw new NotFoundException('Work session not found');
    }

    const request = await this.prisma.sessionCorrection.create({
      data: {
        sessionId: session.id,
        requestedByUserId: actor.userId,
        status: CorrectionStatus.PENDING,
        reason: input.reason,
        originalClockInAt: session.clockInAt,
        originalClockOutAt: session.clockOutAt,
        originalBreakSeconds: session.breakSeconds,
        correctedClockInAt: input.requestedClockInAt ? new Date(input.requestedClockInAt) : null,
        correctedClockOutAt: input.requestedClockOutAt ? new Date(input.requestedClockOutAt) : null,
        correctedBreakSeconds:
          input.requestedBreakMinutes !== undefined ? input.requestedBreakMinutes * 60 : null,
      },
    });

    await this.notificationsService.create({
      organizationId: actor.organizationId,
      type: NotificationType.TIME_CORRECTION_REQUEST,
      title: 'Time correction requested',
      message: `${actor.fullName} requested a correction for session on ${session.clockInAt.toISOString().slice(0, 10)}.`,
      entityType: 'work_session',
      entityId: session.id,
    });

    return request;
  }

  async listPendingCorrections(actor: AuthenticatedUserContext) {
    return this.prisma.sessionCorrection.findMany({
      where: {
        session: { organizationId: actor.organizationId },
        ...(actor.role === UserRole.EMPLOYEE ? { requestedByUserId: actor.userId } : {}),
      },
      include: {
        session: {
          include: {
            employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
          },
        },
        requestedBy: { select: { id: true, fullName: true, email: true } },
        approvedBy: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async reviewCorrectionRequest(
    correctionId: string,
    actor: AuthenticatedUserContext,
    decision: 'APPROVE' | 'REJECT',
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const correction = await this.prisma.sessionCorrection.findFirst({
      where: { id: correctionId, session: { organizationId: actor.organizationId } },
      include: { session: { select: { employeeId: true } } },
    });
    if (!correction) {
      throw new NotFoundException('Correction request not found');
    }
    if (correction.status !== CorrectionStatus.PENDING) {
      throw new BadRequestException('Correction request has already been reviewed');
    }

    if (decision === 'REJECT') {
      const rejected = await this.prisma.sessionCorrection.update({
        where: { id: correctionId },
        data: {
          status: CorrectionStatus.REJECTED,
          approvedByUserId: actor.userId,
          reviewedAt: new Date(),
        },
      });
      await this.auditService.record({
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'CORRECTION_REQUEST_REJECTED',
        entityType: 'session_correction',
        entityId: correctionId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      await this.notificationsService.create({
        organizationId: actor.organizationId,
        recipientUserId: correction.requestedByUserId,
        type: NotificationType.TIME_CORRECTION_DECISION,
        title: 'Time correction request rejected',
        message: 'An administrator reviewed and rejected your session correction request.',
        entityType: 'work_session',
        entityId: correction.sessionId,
      });
      this.realtimeGateway.emitToEmployee(correction.session.employeeId, 'correction.updated', {
        correctionId,
        status: 'REJECTED',
      });
      return rejected;
    }

    await this.applyCorrection(
      correction.sessionId,
      actor,
      {
        clockInAt: correction.correctedClockInAt?.toISOString(),
        clockOutAt: correction.correctedClockOutAt?.toISOString(),
        breakMinutes:
          correction.correctedBreakSeconds !== null
            ? Math.floor(correction.correctedBreakSeconds / 60)
            : undefined,
        reason: `Approved employee request: ${correction.reason}`,
      },
      meta,
    );

    const applied = await this.prisma.sessionCorrection.update({
      where: { id: correctionId },
      data: {
        status: CorrectionStatus.APPLIED,
        approvedByUserId: actor.userId,
        reviewedAt: new Date(),
      },
    });

    await this.notificationsService.create({
      organizationId: actor.organizationId,
      recipientUserId: correction.requestedByUserId,
      type: NotificationType.TIME_CORRECTION_DECISION,
      title: 'Time correction request approved',
      message: 'An administrator approved your session correction request and recalculated totals.',
      entityType: 'work_session',
      entityId: correction.sessionId,
    });
    this.realtimeGateway.emitToEmployee(correction.session.employeeId, 'correction.updated', {
      correctionId,
      status: 'APPLIED',
    });

    return applied;
  }
}
