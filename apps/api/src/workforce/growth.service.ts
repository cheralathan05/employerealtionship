import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BonusEmailStatus, Prisma, UserRole } from '@prisma/client';
import { WS_EVENTS } from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { GoalEmailEventType, renderGoalEmail } from './goal-email.template';
import { SmartRankingService } from './smart-ranking.service';
import { WorkforceScopeService } from './workforce-scope.service';

@Injectable()
export class GrowthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly scope: WorkforceScopeService,
    private readonly smartRanking: SmartRankingService,
    private readonly emailService: EmailService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // -------------------------------------------------------------------------
  // Versioned SOP & Policy Management
  // -------------------------------------------------------------------------

  async listSops(user: AuthenticatedUserContext) {
    const isEmployee = user.role === UserRole.EMPLOYEE;
    const sops = await this.prisma.sopDocument.findMany({
      where: {
        organizationId: user.organizationId,
        ...(isEmployee
          ? {
              status: 'PUBLISHED',
              OR: [
                { assignments: { some: { employeeId: user.employeeId ?? '' } } },
                { assignments: { none: {} } },
              ],
            }
          : {}),
      },
      include: {
        versions: { orderBy: { versionNum: 'desc' } },
        assignments: {
          include: {
            employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
          },
        },
        acknowledgements: {
          where: isEmployee ? { employeeId: user.employeeId ?? '' } : undefined,
          orderBy: { acknowledgedAt: 'desc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return sops;
  }

  async createSop(
    user: AuthenticatedUserContext,
    input: {
      code: string;
      title: string;
      description?: string | null;
      category: string;
      departmentName?: string | null;
      targetRoles: string[];
      requiresAcknowledgement: boolean;
      reviewDueAt?: string | null;
      instructions: string;
      steps: string[];
      assignToEmployeeIds: string[];
    },
  ) {
    const sop = await this.prisma.sopDocument.create({
      data: {
        organizationId: user.organizationId,
        code: input.code.toUpperCase(),
        title: input.title,
        description: input.description ?? null,
        category: input.category,
        ownerUserId: user.userId,
        departmentName: input.departmentName ?? null,
        targetRoles: input.targetRoles,
        requiresAcknowledgement: input.requiresAcknowledgement,
        currentVersionNum: 1,
        status: 'PUBLISHED',
        reviewDueAt: input.reviewDueAt ? new Date(input.reviewDueAt) : null,
        versions: {
          create: {
            versionNum: 1,
            instructions: input.instructions,
            steps: input.steps as unknown as Prisma.InputJsonValue,
            changeSummary: 'Initial published version',
            status: 'PUBLISHED',
            publishedAt: new Date(),
          },
        },
        ...(input.assignToEmployeeIds.length > 0
          ? {
              assignments: {
                create: input.assignToEmployeeIds.map((employeeId) => ({
                  employeeId,
                  assignedByUserId: user.userId,
                })),
              },
            }
          : {}),
      },
      include: {
        versions: true,
        assignments: true,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SOP_CREATED',
      entityType: 'SopDocument',
      entityId: sop.id,
      details: { code: sop.code, versionNum: 1, assignedCount: input.assignToEmployeeIds.length },
    });

    for (const empId of input.assignToEmployeeIds) {
      const emp = await this.prisma.employee.findUnique({
        where: { id: empId },
        select: { user: { select: { id: true } } },
      });
      if (emp?.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: emp.user.id,
          type: 'SOP_ASSIGNED',
          title: `SOP assigned: ${sop.code} — ${sop.title}`,
          message: 'Please review the instructions and complete acknowledgement.',
          entityType: 'SopDocument',
          entityId: sop.id,
        });
      }
    }

    return sop;
  }

  async publishSopNewVersion(
    user: AuthenticatedUserContext,
    sopId: string,
    input: { instructions: string; steps: string[]; changeSummary: string },
  ) {
    const existing = await this.prisma.sopDocument.findFirst({
      where: { id: sopId, organizationId: user.organizationId },
      include: { assignments: { include: { employee: { select: { user: { select: { id: true } } } } } } },
    });
    if (!existing) {
      throw new NotFoundException('SOP document not found');
    }

    const nextVersion = existing.currentVersionNum + 1;

    // Preserves ALL prior SopVersion & SopAcknowledgement rows untouched!
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.sopVersion.create({
        data: {
          sopId,
          versionNum: nextVersion,
          instructions: input.instructions,
          steps: input.steps as unknown as Prisma.InputJsonValue,
          changeSummary: input.changeSummary,
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });
      return tx.sopDocument.update({
        where: { id: sopId },
        data: { currentVersionNum: nextVersion, status: 'PUBLISHED' },
        include: { versions: { orderBy: { versionNum: 'desc' } }, acknowledgements: true },
      });
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SOP_VERSION_PUBLISHED',
      entityType: 'SopDocument',
      entityId: sopId,
      details: { versionNum: nextVersion, changeSummary: input.changeSummary },
    });

    for (const assign of existing.assignments) {
      if (assign.employee.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: assign.employee.user.id,
          type: 'SOP_ASSIGNED',
          title: `SOP updated (${existing.code} v${nextVersion})`,
          message: `Change summary: ${input.changeSummary}. New acknowledgement required.`,
          entityType: 'SopDocument',
          entityId: sopId,
        });
      }
    }

    return updated;
  }

  async acknowledgeSop(
    user: AuthenticatedUserContext,
    sopId: string,
    completedSteps: string[],
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile required to acknowledge SOPs');
    }

    const sop = await this.prisma.sopDocument.findFirst({
      where: { id: sopId, organizationId: user.organizationId },
      include: {
        versions: { orderBy: { versionNum: 'desc' }, take: 1 },
      },
    });
    if (!sop || sop.versions.length === 0) {
      throw new NotFoundException('SOP document or published version not found');
    }
    const latestVersion = sop.versions[0];

    const ack = await this.prisma.sopAcknowledgement.upsert({
      where: {
        sopVersionId_employeeId: {
          sopVersionId: latestVersion.id,
          employeeId: user.employeeId,
        },
      },
      update: {
        completedSteps: completedSteps as unknown as Prisma.InputJsonValue,
        acknowledgedAt: new Date(),
      },
      create: {
        sopId,
        sopVersionId: latestVersion.id,
        versionNum: latestVersion.versionNum,
        employeeId: user.employeeId,
        completedSteps: completedSteps as unknown as Prisma.InputJsonValue,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SOP_ACKNOWLEDGED',
      entityType: 'SopAcknowledgement',
      entityId: ack.id,
      details: { sopId, versionNum: latestVersion.versionNum, employeeId: user.employeeId },
    });

    return ack;
  }

  // -------------------------------------------------------------------------
  // Employee Goals, Countdowns, Real-Time Sync & HTML Email Notifications
  // -------------------------------------------------------------------------

  private formatIstDateTime(date: Date, timeZone = 'Asia/Kolkata'): string {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  }

  private async syncGoalStatusesForOrg(organizationId: string) {
    const now = new Date();
    const [activated, overdue] = await Promise.all([
      this.prisma.employeeGoal.updateMany({
        where: {
          organizationId,
          status: 'UPCOMING',
          activatedAt: { lte: now },
        },
        data: { status: 'ACTIVE' },
      }),
      this.prisma.employeeGoal.updateMany({
        where: {
          organizationId,
          status: 'ACTIVE',
          deadlineAt: { lt: now },
        },
        data: { status: 'OVERDUE' },
      }),
    ]);
    if (activated.count > 0 || overdue.count > 0) {
      this.realtime.emitToOrg(organizationId, WS_EVENTS.GOAL_UPDATED, {
        organizationId,
        syncedAt: now.toISOString(),
      });
    }
  }

  private async sendGoalNotificationEmail(params: {
    goalId: string;
    eventType: GoalEmailEventType;
    recipientEmail: string;
    portalPath: string;
    approvalStatusLabel: string;
    submissionDate?: Date | null;
    evidenceNote?: string | null;
    managerComment?: string | null;
    existingFailedLogId?: string;
  }) {
    const goal = await this.prisma.employeeGoal.findUnique({
      where: { id: params.goalId },
      include: {
        employee: { select: { id: true, fullName: true, email: true } },
        organization: {
          select: {
            id: true,
            name: true,
            settings: { select: { timezone: true } },
          },
        },
      },
    });
    if (!goal) return null;

    if (params.existingFailedLogId) {
      const existing = await this.prisma.goalEmailLog.findUnique({
        where: { id: params.existingFailedLogId },
      });
      if (
        existing &&
        (existing.status === BonusEmailStatus.SENT ||
          existing.status === BonusEmailStatus.DELIVERED)
      ) {
        throw new ConflictException(
          'Goal notification email was already sent; duplicate prevented',
        );
      }
    }

    const tz = goal.organization.settings?.timezone ?? 'Asia/Kolkata';
    const webBase = (
      process.env.ADMIN_WEB_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
    const deadline = goal.deadlineAt ?? goal.targetDate;

    const rendered = renderGoalEmail({
      eventType: params.eventType,
      organizationName: goal.organization.name,
      employeeName: goal.employee.fullName,
      goalTitle: goal.title,
      goalDescription: goal.description,
      successCriteria: goal.successCriteria,
      deadlineFormatted: this.formatIstDateTime(deadline, tz),
      activeDurationMinutes: goal.activeDurationMinutes,
      approvalStatusLabel: params.approvalStatusLabel,
      submissionDateFormatted: params.submissionDate
        ? this.formatIstDateTime(params.submissionDate, tz)
        : null,
      evidenceNote: params.evidenceNote ?? goal.evidenceNote,
      managerComment: params.managerComment ?? goal.managerComment,
      portalUrl: `${webBase}${params.portalPath}`,
    });

    try {
      const sent = await this.emailService.sendEmail({
        to: params.recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      const sentAt = new Date();
      if (params.existingFailedLogId) {
        return this.prisma.goalEmailLog.update({
          where: { id: params.existingFailedLogId },
          data: {
            status: BonusEmailStatus.SENT,
            provider: sent.provider,
            providerMessageId: sent.messageId,
            errorMessage: null,
            sentAt,
          },
        });
      }
      return this.prisma.goalEmailLog.create({
        data: {
          organizationId: goal.organizationId,
          goalId: goal.id,
          employeeId: goal.employeeId,
          recipientEmail: params.recipientEmail,
          eventType: params.eventType,
          subject: rendered.subject,
          status: BonusEmailStatus.SENT,
          provider: sent.provider,
          providerMessageId: sent.messageId,
          sentAt,
        },
      });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Email provider rejected goal notification';
      if (params.existingFailedLogId) {
        return this.prisma.goalEmailLog.update({
          where: { id: params.existingFailedLogId },
          data: {
            status: BonusEmailStatus.FAILED,
            provider: this.emailService.getStatus().provider,
            errorMessage,
          },
        });
      }
      return this.prisma.goalEmailLog.create({
        data: {
          organizationId: goal.organizationId,
          goalId: goal.id,
          employeeId: goal.employeeId,
          recipientEmail: params.recipientEmail,
          eventType: params.eventType,
          subject: rendered.subject,
          status: BonusEmailStatus.FAILED,
          provider: this.emailService.getStatus().provider,
          errorMessage,
        },
      });
    }
  }

  async listGoals(user: AuthenticatedUserContext, employeeId?: string) {
    await this.syncGoalStatusesForOrg(user.organizationId);
    const where = await this.scope.getEmployeeWhereFilter(user, employeeId);
    return this.prisma.employeeGoal.findMany({
      where,
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, email: true, department: true } },
        milestones: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async listGoalEmailLogs(user: AuthenticatedUserContext) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Management permission required to view goal email history');
    }
    return this.prisma.goalEmailLog.findMany({
      where: { organizationId: user.organizationId },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
        goal: { select: { id: true, title: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async resendGoalEmail(user: AuthenticatedUserContext, logId: string) {
    if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only Administrators can resend goal notification emails');
    }
    const log = await this.prisma.goalEmailLog.findFirst({
      where: { id: logId, organizationId: user.organizationId },
      include: { goal: true },
    });
    if (!log) {
      throw new NotFoundException('Goal email log entry not found');
    }
    if (log.status === BonusEmailStatus.SENT || log.status === BonusEmailStatus.DELIVERED) {
      throw new ConflictException('Email notification already sent; duplicate prevented');
    }

    const portalPath = log.eventType === 'GOAL_SUBMITTED' ? '/admin/goals' : '/employee/goals';
    const updated = await this.sendGoalNotificationEmail({
      goalId: log.goalId,
      eventType: log.eventType as GoalEmailEventType,
      recipientEmail: log.recipientEmail,
      portalPath,
      approvalStatusLabel: log.goal.status,
      submissionDate: log.goal.submittedAt,
      evidenceNote: log.goal.evidenceNote,
      managerComment: log.goal.managerComment,
      existingFailedLogId: log.id,
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'GOAL_EMAIL_RESEND',
      entityType: 'GoalEmailLog',
      entityId: log.id,
      details: { goalId: log.goalId, status: updated?.status },
    });

    this.realtime.emitToAdmins(user.organizationId, WS_EVENTS.GOAL_UPDATED, {
      goalId: log.goalId,
      emailLogId: log.id,
    });

    return updated;
  }

  async createGoal(
    user: AuthenticatedUserContext,
    input: {
      employeeId?: string;
      title: string;
      description: string;
      priority: string;
      successCriteria: string;
      requiresApproval: boolean;
      activeDurationMinutes?: number;
      startAt?: string | null;
      deadlineAt?: string | null;
      startDate?: string;
      targetDate?: string;
      milestones: string[];
    },
  ) {
    const targetEmployeeId =
      user.role === UserRole.EMPLOYEE ? user.employeeId : (input.employeeId ?? user.employeeId);
    if (!targetEmployeeId) {
      throw new BadRequestException('Employee ID is required for goal creation');
    }

    await this.scope.assertCanAccessEmployee(user, targetEmployeeId);

    const emp = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, organizationId: user.organizationId },
      select: {
        id: true,
        fullName: true,
        email: true,
        reportingManagerId: true,
        user: { select: { id: true } },
      },
    });
    if (!emp) {
      throw new NotFoundException('Employee not found');
    }

    const now = new Date();
    const activeDurationMinutes = Math.max(1, input.activeDurationMinutes ?? 5);
    const activatedAt = input.startAt ? new Date(input.startAt) : now;

    let deadlineAt: Date;
    if (input.deadlineAt) {
      deadlineAt = new Date(input.deadlineAt);
    } else if (input.targetDate && !input.activeDurationMinutes) {
      deadlineAt = new Date(`${input.targetDate}T23:59:59.999Z`);
    } else {
      deadlineAt = new Date(activatedAt.getTime() + activeDurationMinutes * 60_000);
    }

    if (deadlineAt.getTime() <= activatedAt.getTime()) {
      throw new BadRequestException('Goal deadline must be after the activation time');
    }

    const initialStatus = activatedAt.getTime() > now.getTime() + 1000 ? 'UPCOMING' : 'ACTIVE';
    const startDate = input.startDate ? new Date(input.startDate) : activatedAt;
    const targetDate = input.targetDate ? new Date(input.targetDate) : deadlineAt;

    const goal = await this.prisma.employeeGoal.create({
      data: {
        organizationId: user.organizationId,
        employeeId: targetEmployeeId,
        createdByUserId: user.userId,
        reviewerUserId: user.role === UserRole.EMPLOYEE ? null : user.userId,
        title: input.title,
        description: input.description,
        priority: input.priority,
        successCriteria: input.successCriteria,
        requiresApproval: input.requiresApproval,
        activeDurationMinutes,
        activatedAt,
        deadlineAt,
        status: initialStatus,
        startDate,
        targetDate,
        milestones: {
          create: (input.milestones ?? []).map((title, idx) => ({ title, sortOrder: idx })),
        },
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, email: true } },
        milestones: { orderBy: { sortOrder: 'asc' } },
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'GOAL_CREATED',
      entityType: 'EmployeeGoal',
      entityId: goal.id,
      details: {
        employeeId: targetEmployeeId,
        title: goal.title,
        activeDurationMinutes,
        deadlineAt: deadlineAt.toISOString(),
        status: initialStatus,
      },
    });

    if (user.role !== UserRole.EMPLOYEE) {
      if (emp.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: emp.user.id,
          type: 'GOAL_REVIEW',
          title: `New goal assigned: ${goal.title}`,
          message: `Active duration: ${activeDurationMinutes}m · Deadline: ${this.formatIstDateTime(deadlineAt)}.`,
          entityType: 'EmployeeGoal',
          entityId: goal.id,
        });
      }

      await this.sendGoalNotificationEmail({
        goalId: goal.id,
        eventType: 'GOAL_ASSIGNED',
        recipientEmail: emp.email,
        portalPath: '/employee/goals',
        approvalStatusLabel: initialStatus,
      });
    }

    this.realtime.emitEmployeeAndAdmins(user.organizationId, targetEmployeeId, WS_EVENTS.GOAL_UPDATED, {
      goalId: goal.id,
      employeeId: targetEmployeeId,
      status: initialStatus,
    });

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'GOAL_CREATED');

    return goal;
  }

  async updateGoalProgress(
    user: AuthenticatedUserContext,
    goalId: string,
    input: { progressPct: number; evidenceNote?: string | null; status?: string },
  ) {
    const goal = await this.prisma.employeeGoal.findFirst({
      where: { id: goalId, organizationId: user.organizationId },
      include: { employee: { select: { id: true, fullName: true, email: true } } },
    });
    if (!goal) {
      throw new NotFoundException('Goal not found');
    }
    await this.scope.assertCanAccessEmployee(user, goal.employeeId);

    if (
      user.role === UserRole.EMPLOYEE &&
      (input.status as string) === 'COMPLETED' &&
      goal.requiresApproval
    ) {
      throw new BadRequestException(
        'Goals requiring approval must be submitted as SUBMITTED first',
      );
    }

    const isSubmitting =
      input.status === 'SUBMITTED' ||
      input.status === 'UNDER_REVIEW' ||
      (input.progressPct >= 100 && goal.requiresApproval && user.role === UserRole.EMPLOYEE);

    const nextStatus = isSubmitting ? 'SUBMITTED' : (input.status ?? goal.status);
    const submittedAt = isSubmitting ? new Date() : goal.submittedAt;

    const updated = await this.prisma.employeeGoal.update({
      where: { id: goalId },
      data: {
        progressPct: isSubmitting ? 100 : input.progressPct,
        evidenceNote: input.evidenceNote !== undefined ? input.evidenceNote : goal.evidenceNote,
        status: nextStatus,
        submittedAt,
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, email: true } },
        milestones: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (isSubmitting && goal.status !== 'SUBMITTED') {
      await this.audit.record({
        organizationId: user.organizationId,
        actorUserId: user.userId,
        action: 'GOAL_SUBMITTED',
        entityType: 'EmployeeGoal',
        entityId: goal.id,
        details: { employeeId: goal.employeeId, evidenceNote: updated.evidenceNote },
      });

      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: null,
        type: 'GOAL_REVIEW',
        title: `Goal completion submitted: ${goal.title}`,
        message: `${goal.employee.fullName} submitted completion evidence for approval.`,
        entityType: 'EmployeeGoal',
        entityId: goal.id,
      });

      const admins = await this.prisma.user.findMany({
        where: { organizationId: user.organizationId, role: UserRole.ADMIN, isActive: true },
        select: { email: true },
      });
      for (const admin of admins) {
        await this.sendGoalNotificationEmail({
          goalId: goal.id,
          eventType: 'GOAL_SUBMITTED',
          recipientEmail: admin.email,
          portalPath: '/admin/goals',
          approvalStatusLabel: 'SUBMITTED (Awaiting Admin Review)',
          submissionDate: submittedAt,
          evidenceNote: updated.evidenceNote,
        });
      }
    }

    this.realtime.emitEmployeeAndAdmins(user.organizationId, goal.employeeId, WS_EVENTS.GOAL_UPDATED, {
      goalId: goal.id,
      employeeId: goal.employeeId,
      status: nextStatus,
    });

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'GOAL_PROGRESS_UPDATED');

    return updated;
  }

  async submitGoalCompletion(
    user: AuthenticatedUserContext,
    goalId: string,
    evidenceNote?: string | null,
  ) {
    return this.updateGoalProgress(user, goalId, {
      progressPct: 100,
      evidenceNote: evidenceNote ?? undefined,
      status: 'SUBMITTED',
    });
  }

  async toggleMilestone(
    user: AuthenticatedUserContext,
    milestoneId: string,
    isCompleted: boolean,
  ) {
    const milestone = await this.prisma.goalMilestone.findUnique({
      where: { id: milestoneId },
      include: { goal: true },
    });
    if (!milestone || milestone.goal.organizationId !== user.organizationId) {
      throw new NotFoundException('Milestone not found');
    }
    await this.scope.assertCanAccessEmployee(user, milestone.goal.employeeId);

    const updated = await this.prisma.goalMilestone.update({
      where: { id: milestoneId },
      data: {
        isCompleted,
        completedAt: isCompleted ? new Date() : null,
      },
    });

    const allMilestones = await this.prisma.goalMilestone.findMany({
      where: { goalId: milestone.goalId },
    });
    if (allMilestones.length > 0) {
      const pct = Math.round(
        (allMilestones.filter((m) => m.isCompleted).length / allMilestones.length) * 100,
      );
      await this.prisma.employeeGoal.update({
        where: { id: milestone.goalId },
        data: { progressPct: pct },
      });
    }

    this.realtime.emitEmployeeAndAdmins(
      user.organizationId,
      milestone.goal.employeeId,
      WS_EVENTS.GOAL_UPDATED,
      { goalId: milestone.goalId, employeeId: milestone.goal.employeeId },
    );

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'MILESTONE_TOGGLED');

    return updated;
  }

  async reviewGoal(
    user: AuthenticatedUserContext,
    goalId: string,
    input: {
      decision:
        | 'APPROVE_COMPLETED'
        | 'REJECT_SUBMISSION'
        | 'REQUEST_CHANGES'
        | 'AT_RISK'
        | 'CANCELLED';
      managerComment: string;
    },
  ) {
    const goal = await this.prisma.employeeGoal.findFirst({
      where: { id: goalId, organizationId: user.organizationId },
      include: {
        employee: { select: { id: true, fullName: true, email: true, user: { select: { id: true } } } },
      },
    });
    if (!goal) {
      throw new NotFoundException('Goal not found');
    }
    await this.scope.assertCanManageEmployee(user, goal.employeeId);

    const statusMap = {
      APPROVE_COMPLETED: 'COMPLETED',
      REJECT_SUBMISSION: 'ACTIVE',
      REQUEST_CHANGES: 'ACTIVE',
      AT_RISK: 'AT_RISK',
      CANCELLED: 'CANCELLED',
    } as const;
    const nextStatus = statusMap[input.decision];
    const isRejected =
      input.decision === 'REJECT_SUBMISSION' || input.decision === 'REQUEST_CHANGES';

    const updated = await this.prisma.employeeGoal.update({
      where: { id: goalId },
      data: {
        status: nextStatus,
        progressPct: nextStatus === 'COMPLETED' ? 100 : isRejected ? Math.min(goal.progressPct, 75) : goal.progressPct,
        managerComment: input.managerComment,
        reviewerUserId: user.userId,
        completedAt: nextStatus === 'COMPLETED' ? new Date() : null,
        rejectedAt: isRejected ? new Date() : goal.rejectedAt,
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, email: true } },
        milestones: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (nextStatus === 'COMPLETED') {
      await this.prisma.achievementBadge.upsert({
        where: {
          employeeId_badgeCode: { employeeId: goal.employeeId, badgeCode: 'FIRST_GOAL' },
        },
        update: {},
        create: {
          organizationId: user.organizationId,
          employeeId: goal.employeeId,
          badgeCode: 'FIRST_GOAL',
          title: 'First Goal Completed',
          description: 'Completed an approved employee goal with manager verification.',
          sourceRecordType: 'EmployeeGoal',
          sourceRecordId: goal.id,
        },
      });

      const completedCount = await this.prisma.employeeGoal.count({
        where: { employeeId: goal.employeeId, status: 'COMPLETED' },
      });
      if (completedCount >= 3) {
        await this.prisma.achievementBadge.upsert({
          where: {
            employeeId_badgeCode: { employeeId: goal.employeeId, badgeCode: 'GOAL_ACHIEVER' },
          },
          update: {},
          create: {
            organizationId: user.organizationId,
            employeeId: goal.employeeId,
            badgeCode: 'GOAL_ACHIEVER',
            title: 'Goal Achiever',
            description: 'Successfully delivered 3+ verified goals on Tekzow.',
            sourceRecordType: 'EmployeeGoal',
            sourceRecordId: goal.id,
          },
        });
      }
    }

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: `GOAL_${input.decision}`,
      entityType: 'EmployeeGoal',
      entityId: goalId,
      details: { managerComment: input.managerComment, nextStatus },
    });

    if (goal.employee.user?.id) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: goal.employee.user.id,
        type: 'GOAL_REVIEW',
        title:
          nextStatus === 'COMPLETED'
            ? `Goal approved & completed: ${goal.title}`
            : `Goal needs revision: ${goal.title}`,
        message: `${nextStatus} — ${input.managerComment}`,
        entityType: 'EmployeeGoal',
        entityId: goalId,
      });
    }

    if (nextStatus === 'COMPLETED' || isRejected) {
      await this.sendGoalNotificationEmail({
        goalId: goal.id,
        eventType: nextStatus === 'COMPLETED' ? 'GOAL_APPROVED' : 'GOAL_REJECTED',
        recipientEmail: goal.employee.email,
        portalPath: '/employee/goals',
        approvalStatusLabel:
          nextStatus === 'COMPLETED' ? 'COMPLETED' : 'REVISION REQUESTED',
        submissionDate: goal.submittedAt,
        evidenceNote: goal.evidenceNote,
        managerComment: input.managerComment,
      });
    }

    this.realtime.emitEmployeeAndAdmins(user.organizationId, goal.employeeId, WS_EVENTS.GOAL_UPDATED, {
      goalId: goal.id,
      employeeId: goal.employeeId,
      status: nextStatus,
    });

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'GOAL_REVIEWED');

    return updated;
  }

  async listEmployeeAchievements(user: AuthenticatedUserContext, employeeId?: string) {
    const targetEmpId =
      user.role === UserRole.EMPLOYEE ? user.employeeId : (employeeId ?? undefined);
    return this.prisma.achievementBadge.findMany({
      where: {
        organizationId: user.organizationId,
        ...(targetEmpId ? { employeeId: targetEmpId } : {}),
      },
      include: { employee: { select: { id: true, fullName: true, employeeCode: true } } },
      orderBy: { awardedAt: 'desc' },
    });
  }

  // -------------------------------------------------------------------------
  // Skills & Learning Centre (Evidence-Verified Certifications)
  // -------------------------------------------------------------------------

  async listSkillsAndLearning(user: AuthenticatedUserContext, employeeId?: string) {
    const where = await this.scope.getEmployeeWhereFilter(user, employeeId);
    const [skills, plans] = await Promise.all([
      this.prisma.skill.findMany({
        where,
        include: { employee: { select: { id: true, fullName: true, employeeCode: true } } },
        orderBy: [{ currentLevel: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.learningPlan.findMany({
        where,
        include: { employee: { select: { id: true, fullName: true, employeeCode: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { skills, plans };
  }

  async upsertSkill(
    user: AuthenticatedUserContext,
    input: {
      employeeId?: string;
      name: string;
      category: string;
      currentLevel: number;
      targetLevel: number;
    },
  ) {
    const targetEmployeeId =
      user.role === UserRole.EMPLOYEE ? user.employeeId : (input.employeeId ?? user.employeeId);
    if (!targetEmployeeId) {
      throw new BadRequestException('Employee ID is required');
    }
    await this.scope.assertCanAccessEmployee(user, targetEmployeeId);

    const isVerified = this.scope.isManagement(user.role);
    return this.prisma.skill.upsert({
      where: {
        employeeId_name: { employeeId: targetEmployeeId, name: input.name },
      },
      update: {
        category: input.category,
        currentLevel: input.currentLevel,
        targetLevel: input.targetLevel,
        ...(isVerified ? { verifiedByUserId: user.userId, verifiedAt: new Date() } : {}),
      },
      create: {
        organizationId: user.organizationId,
        employeeId: targetEmployeeId,
        name: input.name,
        category: input.category,
        currentLevel: input.currentLevel,
        targetLevel: input.targetLevel,
        verifiedByUserId: isVerified ? user.userId : null,
        verifiedAt: isVerified ? new Date() : null,
      },
    });
  }

  async createLearningPlan(
    user: AuthenticatedUserContext,
    input: {
      employeeId?: string;
      title: string;
      provider?: string | null;
      planType: string;
      dueDate?: string | null;
    },
  ) {
    const targetEmployeeId =
      user.role === UserRole.EMPLOYEE ? user.employeeId : (input.employeeId ?? user.employeeId);
    if (!targetEmployeeId) {
      throw new BadRequestException('Employee ID is required');
    }
    await this.scope.assertCanAccessEmployee(user, targetEmployeeId);

    return this.prisma.learningPlan.create({
      data: {
        organizationId: user.organizationId,
        employeeId: targetEmployeeId,
        assignedByUserId: user.userId,
        title: input.title,
        provider: input.provider ?? null,
        planType: input.planType,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        status: 'ASSIGNED',
      },
      include: { employee: { select: { id: true, fullName: true, employeeCode: true } } },
    });
  }

  async submitLearningEvidence(
    user: AuthenticatedUserContext,
    planId: string,
    evidenceNote: string,
  ) {
    const plan = await this.prisma.learningPlan.findFirst({
      where: { id: planId, organizationId: user.organizationId },
    });
    if (!plan) {
      throw new NotFoundException('Learning plan not found');
    }
    await this.scope.assertCanAccessEmployee(user, plan.employeeId);

    return this.prisma.learningPlan.update({
      where: { id: planId },
      data: {
        evidenceNote,
        status: 'PENDING_VERIFICATION',
      },
    });
  }

  async verifyLearningPlan(user: AuthenticatedUserContext, planId: string, approved: boolean) {
    const plan = await this.prisma.learningPlan.findFirst({
      where: { id: planId, organizationId: user.organizationId },
      include: { employee: { select: { user: { select: { id: true } } } } },
    });
    if (!plan) {
      throw new NotFoundException('Learning plan not found');
    }
    await this.scope.assertCanManageEmployee(user, plan.employeeId);

    const updated = await this.prisma.learningPlan.update({
      where: { id: planId },
      data: {
        status: approved ? 'VERIFIED' : 'REJECTED',
        verifiedByUserId: user.userId,
        verifiedAt: approved ? new Date() : null,
      },
    });

    if (approved) {
      await this.prisma.achievementBadge.upsert({
        where: {
          employeeId_badgeCode: { employeeId: plan.employeeId, badgeCode: 'LEARNING_MILESTONE' },
        },
        update: {},
        create: {
          organizationId: user.organizationId,
          employeeId: plan.employeeId,
          badgeCode: 'LEARNING_MILESTONE',
          title: 'Learning Milestone',
          description: 'Verified completion of assigned training or certification.',
          sourceRecordType: 'LearningPlan',
          sourceRecordId: plan.id,
        },
      });
      if (plan.employee.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: plan.employee.user.id,
          type: 'LEARNING_VERIFIED',
          title: `Learning verified: ${plan.title}`,
          message: 'Your completion evidence has been reviewed and verified.',
          entityType: 'LearningPlan',
          entityId: plan.id,
        });
      }
    }

    return updated;
  }
}
