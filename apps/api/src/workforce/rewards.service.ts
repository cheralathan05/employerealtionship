import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BonusCategory,
  BonusDecisionStatus,
  BonusEmailStatus,
  BonusPaymentStatus,
  UserRole,
} from '@prisma/client';
import {
  BONUS_CATEGORY_LABELS,
  BonusCategoryCode,
  toLocalDateKey,
  WS_EVENTS,
} from '@tekzow/shared';
import * as crypto from 'crypto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { renderBonusPaidEmail } from './bonus-email.template';
import { BonusPaymentProviderService } from './bonus-payment-provider.service';
import { WorkforceScopeService } from './workforce-scope.service';

@Injectable()
export class RewardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly scope: WorkforceScopeService,
    private readonly emailService: EmailService,
    private readonly paymentProvider: BonusPaymentProviderService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // -------------------------------------------------------------------------
  // Bonus Programmes & Financial Governance
  // -------------------------------------------------------------------------

  async listProgrammes(user: AuthenticatedUserContext) {
    const programmes = await this.prisma.bonusProgramme.findMany({
      where: { organizationId: user.organizationId },
      include: {
        decisions: {
          where: { status: { notIn: [BonusDecisionStatus.REJECTED, BonusDecisionStatus.CANCELLED] } },
          select: { amountCents: true, status: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return programmes.map((p) => {
      const committedCents = p.decisions.reduce((sum, d) => sum + d.amountCents, 0);
      return {
        ...p,
        committedCents,
        remainingCents: Math.max(0, p.budgetLimitCents - committedCents),
      };
    });
  }

  async createProgramme(
    user: AuthenticatedUserContext,
    input: {
      name: string;
      category: string;
      currency: string;
      budgetLimitCents: number;
      evaluationPeriod: string;
      eligibilityCriteria: string;
    },
  ) {
    const prog = await this.prisma.bonusProgramme.create({
      data: {
        organizationId: user.organizationId,
        name: input.name,
        category: input.category,
        currency: input.currency.toUpperCase(),
        budgetLimitCents: input.budgetLimitCents,
        evaluationPeriod: input.evaluationPeriod,
        eligibilityCriteria: input.eligibilityCriteria,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'BONUS_PROGRAMME_CREATED',
      entityType: 'BonusProgramme',
      entityId: prog.id,
      details: { name: prog.name, budgetLimitCents: prog.budgetLimitCents, currency: prog.currency },
    });

    return prog;
  }

  async listBonusDecisions(user: AuthenticatedUserContext) {
    const isEmployee = user.role === UserRole.EMPLOYEE;
    const where = await this.scope.getEmployeeWhereFilter(user);

    return this.prisma.bonusDecision.findMany({
      where: {
        ...where,
        ...(isEmployee
          ? {
              status: {
                in: [BonusDecisionStatus.PUBLISHED, BonusDecisionStatus.PAID],
              },
            }
          : {}),
      },
      include: {
        programme: { select: { id: true, name: true, category: true, evaluationPeriod: true, eligibilityCriteria: true } },
        employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createBonusProposal(
    user: AuthenticatedUserContext,
    input: {
      programmeId: string;
      employeeId: string;
      amountCents: number;
      justification: string;
      evidenceRef?: string | null;
    },
  ) {
    await this.scope.assertCanManageEmployee(user, input.employeeId);

    const programme = await this.prisma.bonusProgramme.findFirst({
      where: { id: input.programmeId, organizationId: user.organizationId },
      include: {
        decisions: {
          where: { status: { notIn: [BonusDecisionStatus.REJECTED, BonusDecisionStatus.CANCELLED] } },
          select: { amountCents: true, employeeId: true },
        },
      },
    });
    if (!programme) {
      throw new NotFoundException('Bonus programme not found');
    }

    if (programme.decisions.some((d) => d.employeeId === input.employeeId)) {
      throw new ConflictException('Employee already has a bonus decision in this programme');
    }

    const usedCents = programme.decisions.reduce((s, d) => s + d.amountCents, 0);
    if (usedCents + input.amountCents > programme.budgetLimitCents) {
      throw new BadRequestException(
        `Proposal exceeds remaining programme budget (${programme.currency} ${(programme.budgetLimitCents - usedCents) / 100})`,
      );
    }

    const decision = await this.prisma.bonusDecision.create({
      data: {
        organizationId: user.organizationId,
        programmeId: input.programmeId,
        employeeId: input.employeeId,
        nominatedByUserId: user.userId,
        amountCents: input.amountCents,
        currency: programme.currency,
        status: BonusDecisionStatus.PROPOSED,
        justification: input.justification,
        evidenceRef: input.evidenceRef ?? null,
      },
      include: {
        programme: { select: { id: true, name: true, category: true } },
        employee: { select: { id: true, fullName: true, employeeCode: true } },
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'BONUS_PROPOSAL_CREATED',
      entityType: 'BonusDecision',
      entityId: decision.id,
      details: {
        programmeId: input.programmeId,
        employeeId: input.employeeId,
        amountCents: input.amountCents,
      },
    });

    return decision;
  }

  async actOnBonusDecision(
    user: AuthenticatedUserContext,
    decisionId: string,
    input: {
      action: 'SUBMIT_REVIEW' | 'APPROVE' | 'REJECT' | 'PUBLISH' | 'CANCEL' | 'MARK_PAID';
      rejectionReason?: string;
      paymentReference?: string;
    },
  ) {
    const decision = await this.prisma.bonusDecision.findFirst({
      where: { id: decisionId, organizationId: user.organizationId },
      include: {
        programme: { select: { name: true } },
        employee: { select: { user: { select: { id: true } }, fullName: true } },
      },
    });
    if (!decision) {
      throw new NotFoundException('Bonus decision not found');
    }

    if (
      (input.action === 'APPROVE' || input.action === 'MARK_PAID' || input.action === 'REJECT') &&
      user.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException('Financial approval, rejection, and payment confirmation require ADMIN role');
    }

    if (input.action === 'REJECT' && (!input.rejectionReason || input.rejectionReason.trim().length < 5)) {
      throw new BadRequestException('A rejection reason must be provided and preserved');
    }

    if (input.action === 'MARK_PAID') {
      if (
        decision.status !== BonusDecisionStatus.APPROVED &&
        decision.status !== BonusDecisionStatus.PUBLISHED
      ) {
        throw new BadRequestException('Only approved or published bonuses can be marked paid');
      }
      if (!input.paymentReference || input.paymentReference.trim().length < 3) {
        throw new BadRequestException('Verified paymentReference is required to mark bonus as PAID');
      }
    }

    const nextStatusMap: Record<typeof input.action, BonusDecisionStatus> = {
      SUBMIT_REVIEW: BonusDecisionStatus.UNDER_REVIEW,
      APPROVE: BonusDecisionStatus.APPROVED,
      REJECT: BonusDecisionStatus.REJECTED,
      PUBLISH: BonusDecisionStatus.PUBLISHED,
      CANCEL: BonusDecisionStatus.CANCELLED,
      MARK_PAID: BonusDecisionStatus.PAID,
    };
    const nextStatus = nextStatusMap[input.action];

    const updated = await this.prisma.bonusDecision.update({
      where: { id: decisionId },
      data: {
        status: nextStatus,
        approverUserId:
          input.action === 'APPROVE' || input.action === 'REJECT'
            ? user.userId
            : decision.approverUserId,
        decidedAt:
          input.action === 'APPROVE' || input.action === 'REJECT'
            ? new Date()
            : decision.decidedAt,
        publishedAt: input.action === 'PUBLISH' ? new Date() : decision.publishedAt,
        paidAt: input.action === 'MARK_PAID' ? new Date() : decision.paidAt,
        rejectionReason: input.action === 'REJECT' ? input.rejectionReason : decision.rejectionReason,
        paymentReference:
          input.action === 'MARK_PAID' ? input.paymentReference : decision.paymentReference,
      },
      include: {
        programme: { select: { id: true, name: true, category: true } },
        employee: { select: { id: true, fullName: true, employeeCode: true } },
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: `BONUS_${input.action}`,
      entityType: 'BonusDecision',
      entityId: decisionId,
      details: {
        previousStatus: decision.status,
        newStatus: nextStatus,
        rejectionReason: input.rejectionReason ?? null,
        paymentReference: input.paymentReference ?? null,
      },
    });

    if (
      (input.action === 'PUBLISH' || input.action === 'MARK_PAID') &&
      decision.employee.user?.id
    ) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: decision.employee.user.id,
        type: 'BONUS_DECISION',
        title: `Bonus ${input.action === 'MARK_PAID' ? 'payment verified' : 'decision published'}`,
        message: `${decision.programme.name}: ${decision.currency} ${(decision.amountCents / 100).toFixed(2)}.`,
        entityType: 'BonusDecision',
        entityId: decisionId,
      });
    }

    return updated;
  }

  async clarifyBonusDecision(
    user: AuthenticatedUserContext,
    decisionId: string,
    question: string,
  ) {
    const decision = await this.prisma.bonusDecision.findFirst({
      where: { id: decisionId, organizationId: user.organizationId },
    });
    if (!decision) {
      throw new NotFoundException('Bonus decision not found');
    }
    if (decision.employeeId !== user.employeeId) {
      throw new ForbiddenException('You can only request clarification on your own bonus decision');
    }

    const updated = await this.prisma.bonusDecision.update({
      where: { id: decisionId },
      data: { clarificationRequest: question },
    });

    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId: null,
      type: 'BONUS_DECISION',
      title: `Bonus clarification requested by ${user.fullName}`,
      message: question.slice(0, 140),
      entityType: 'BonusDecision',
      entityId: decisionId,
    });

    return updated;
  }

  // -------------------------------------------------------------------------
  // Recognition & Achievement Badges
  // -------------------------------------------------------------------------

  async listRecognitionsAndBadges(user: AuthenticatedUserContext) {
    const isEmployee = user.role === UserRole.EMPLOYEE;

    const [recognitions, badges] = await Promise.all([
      this.prisma.recognition.findMany({
        where: {
          organizationId: user.organizationId,
          ...(isEmployee
            ? {
                OR: [
                  { recipientEmployeeId: user.employeeId ?? '', status: 'PUBLISHED' },
                  { isPublic: true, status: 'PUBLISHED' },
                  { nominatedByUserId: user.userId },
                ],
              }
            : {}),
        },
        include: {
          recipient: {
            select: { id: true, fullName: true, employeeCode: true, department: true, designation: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      this.prisma.achievementBadge.findMany({
        where: {
          organizationId: user.organizationId,
          ...(isEmployee ? { employeeId: user.employeeId ?? '' } : {}),
        },
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true } },
        },
        orderBy: { awardedAt: 'desc' },
      }),
    ]);

    return { recognitions, badges };
  }

  async createRecognition(
    user: AuthenticatedUserContext,
    input: {
      recipientEmployeeId: string;
      category: string;
      title: string;
      message: string;
      evidence?: string | null;
      isPublic: boolean;
      publishImmediately: boolean;
    },
  ) {
    const recipient = await this.prisma.employee.findFirst({
      where: { id: input.recipientEmployeeId, organizationId: user.organizationId },
      include: { user: { select: { id: true } } },
    });
    if (!recipient) {
      throw new NotFoundException('Recipient employee not found');
    }
    if (recipient.id === user.employeeId) {
      throw new BadRequestException('Cannot nominate yourself for recognition');
    }

    const canDirectPublish = this.scope.isManagement(user.role) && input.publishImmediately;
    const status = canDirectPublish ? 'PUBLISHED' : 'NOMINATED';

    const recognition = await this.prisma.recognition.create({
      data: {
        organizationId: user.organizationId,
        recipientEmployeeId: input.recipientEmployeeId,
        nominatedByUserId: user.userId,
        nominatedByName: user.fullName,
        approvedByUserId: canDirectPublish ? user.userId : null,
        category: input.category,
        title: input.title,
        message: input.message,
        evidence: input.evidence ?? null,
        isPublic: input.isPublic,
        status,
        publishedAt: canDirectPublish ? new Date() : null,
      },
      include: {
        recipient: { select: { id: true, fullName: true, employeeCode: true } },
      },
    });

    if (canDirectPublish) {
      await this.awardMilestoneBadgeIfMatched(
        user.organizationId,
        input.recipientEmployeeId,
        input.category,
        recognition.id,
      );
      if (recipient.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: recipient.user.id,
          type: 'RECOGNITION_AWARDED',
          title: `Recognition awarded: ${input.title}`,
          message: `Recognised by ${user.fullName} under ${input.category}.`,
          entityType: 'Recognition',
          entityId: recognition.id,
        });
      }
    } else {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: null,
        type: 'RECOGNITION_AWARDED',
        title: `New recognition nomination for ${recipient.fullName}`,
        message: `${user.fullName} nominated ${recipient.fullName}: ${input.title}`,
        entityType: 'Recognition',
        entityId: recognition.id,
      });
    }

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'RECOGNITION_CREATED',
      entityType: 'Recognition',
      entityId: recognition.id,
      details: { recipientEmployeeId: input.recipientEmployeeId, status },
    });

    return recognition;
  }

  async publishRecognition(
    user: AuthenticatedUserContext,
    recognitionId: string,
    approve: boolean,
  ) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Management permission required to approve recognitions');
    }
    const rec = await this.prisma.recognition.findFirst({
      where: { id: recognitionId, organizationId: user.organizationId },
      include: { recipient: { select: { user: { select: { id: true } } } } },
    });
    if (!rec) {
      throw new NotFoundException('Recognition not found');
    }

    const status = approve ? 'PUBLISHED' : 'REJECTED';
    const updated = await this.prisma.recognition.update({
      where: { id: recognitionId },
      data: {
        status,
        approvedByUserId: user.userId,
        publishedAt: approve ? new Date() : null,
      },
    });

    if (approve) {
      await this.awardMilestoneBadgeIfMatched(
        user.organizationId,
        rec.recipientEmployeeId,
        rec.category,
        rec.id,
      );
      if (rec.recipient.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: rec.recipient.user.id,
          type: 'RECOGNITION_AWARDED',
          title: `Recognition published: ${rec.title}`,
          message: `Approved and published under ${rec.category}.`,
          entityType: 'Recognition',
          entityId: rec.id,
        });
      }
    }

    return updated;
  }

  private async awardMilestoneBadgeIfMatched(
    organizationId: string,
    employeeId: string,
    category: string,
    sourceRecordId: string,
  ) {
    const badgeMap: Record<string, { code: string; title: string; description: string }> = {
      QUALITY_CONTRIBUTION: {
        code: 'QUALITY_CHAMPION',
        title: 'Quality Champion',
        description: 'Recognised for verified high-quality delivery.',
      },
      TEAM_SUPPORT: {
        code: 'TEAM_CONTRIBUTOR',
        title: 'Team Contributor',
        description: 'Recognised for cross-team collaboration and support.',
      },
      KNOWLEDGE_SHARING: {
        code: 'KNOWLEDGE_SHARER',
        title: 'Knowledge Sharer',
        description: 'Recognised for documentation and peer enablement.',
      },
      INNOVATION: {
        code: 'INNOVATION_CONTRIBUTOR',
        title: 'Innovation Contributor',
        description: 'Recognised for impactful workflow or technical innovation.',
      },
    };
    const badge = badgeMap[category];
    if (!badge) return;

    await this.prisma.achievementBadge.upsert({
      where: {
        employeeId_badgeCode: { employeeId, badgeCode: badge.code },
      },
      update: {},
      create: {
        organizationId,
        employeeId,
        badgeCode: badge.code,
        title: badge.title,
        description: badge.description,
        sourceRecordType: 'Recognition',
        sourceRecordId,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Direct Bonus Payouts, Real Payment Provider Confirmation & Email Logs
  // -------------------------------------------------------------------------

  private formatBonusCurrency(amountCents: number, currency: string): string {
    const major = amountCents / 100;
    const upper = currency.toUpperCase();
    try {
      return new Intl.NumberFormat(upper === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency: upper,
        minimumFractionDigits: 2,
      }).format(major);
    } catch {
      return `${upper} ${major.toFixed(2)}`;
    }
  }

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

  private generateTransactionCode(): string {
    const datePart = toLocalDateKey(new Date(), 'Asia/Kolkata').replace(/-/g, '');
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `TXN-${datePart}-${rand}`;
  }

  async getBonusProviderStatus() {
    return {
      payment: this.paymentProvider.getStatus(),
      email: this.emailService.getStatus(),
    };
  }

  async getAdminBonusOverview(user: AuthenticatedUserContext) {
    const [settings, employees, transactions, emailLogs] = await Promise.all([
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: user.organizationId },
      }),
      this.prisma.employee.findMany({
        where: { organizationId: user.organizationId, status: 'ACTIVE' },
        select: {
          id: true,
          fullName: true,
          employeeCode: true,
          email: true,
          department: true,
          designation: true,
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.bonusTransaction.findMany({
        where: { organizationId: user.organizationId },
        include: {
          employee: {
            select: { id: true, fullName: true, employeeCode: true, email: true, department: true },
          },
          batch: {
            select: { id: true, providerSessionId: true, checkoutUrl: true, status: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.bonusEmailLog.findMany({
        where: { organizationId: user.organizationId },
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true } },
          transaction: { select: { id: true, transactionCode: true, category: true, amountCents: true, currency: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const currentMonthPrefix = toLocalDateKey(new Date(), tz).slice(0, 7);

    const paidTxs = transactions.filter((t) => t.paymentStatus === BonusPaymentStatus.PAID);
    const lifetimeByEmp = new Map<string, { lifetimeCents: number; monthlyCents: number; paidCount: number }>();

    let totalPaidCents = 0;
    let monthlyPaidCents = 0;
    for (const tx of paidTxs) {
      totalPaidCents += tx.amountCents;
      const txMonth = toLocalDateKey(tx.paidAt ?? tx.createdAt, tz).slice(0, 7);
      const isThisMonth = txMonth === currentMonthPrefix;
      if (isThisMonth) monthlyPaidCents += tx.amountCents;

      const cur = lifetimeByEmp.get(tx.employeeId) ?? {
        lifetimeCents: 0,
        monthlyCents: 0,
        paidCount: 0,
      };
      cur.lifetimeCents += tx.amountCents;
      if (isThisMonth) cur.monthlyCents += tx.amountCents;
      cur.paidCount += 1;
      lifetimeByEmp.set(tx.employeeId, cur);
    }

    const employeeBalances = employees.map((emp) => {
      const totals = lifetimeByEmp.get(emp.id) ?? {
        lifetimeCents: 0,
        monthlyCents: 0,
        paidCount: 0,
      };
      return {
        ...emp,
        lifetimeBonusCents: totals.lifetimeCents,
        monthlyBonusCents: totals.monthlyCents,
        paidBonusesCount: totals.paidCount,
      };
    });

    return {
      providerStatus: await this.getBonusProviderStatus(),
      timezone: tz,
      currentMonth: currentMonthPrefix,
      summary: {
        totalPaidCents,
        monthlyPaidCents,
        paidCount: paidTxs.length,
        processingCount: transactions.filter((t) => t.paymentStatus === BonusPaymentStatus.PROCESSING).length,
        failedCount: transactions.filter((t) => t.paymentStatus === BonusPaymentStatus.FAILED).length,
        failedEmailsCount: transactions.filter(
          (t) => t.paymentStatus === BonusPaymentStatus.PAID && t.emailStatus === BonusEmailStatus.FAILED,
        ).length,
      },
      employees: employeeBalances,
      transactions,
      emailLogs,
    };
  }

  async getEmployeeBonusSummary(user: AuthenticatedUserContext) {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile required to view personal bonuses');
    }

    const [settings, transactions] = await Promise.all([
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: user.organizationId },
      }),
      this.prisma.bonusTransaction.findMany({
        where: {
          organizationId: user.organizationId,
          employeeId: user.employeeId,
        },
        select: {
          id: true,
          transactionCode: true,
          category: true,
          reason: true,
          amountCents: true,
          currency: true,
          paymentStatus: true,
          paymentProvider: true,
          providerTransactionId: true,
          emailStatus: true,
          paidAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const currentMonthPrefix = toLocalDateKey(new Date(), tz).slice(0, 7);

    const paidTxs = transactions
      .filter((t) => t.paymentStatus === BonusPaymentStatus.PAID)
      .sort((a, b) => (b.paidAt ?? b.createdAt).getTime() - (a.paidAt ?? a.createdAt).getTime());

    const lifetimeBonusCents = paidTxs.reduce((s, t) => s + t.amountCents, 0);
    const monthlyBonusCents = paidTxs
      .filter((t) => toLocalDateKey(t.paidAt ?? t.createdAt, tz).slice(0, 7) === currentMonthPrefix)
      .reduce((s, t) => s + t.amountCents, 0);

    return {
      timezone: tz,
      currentMonth: currentMonthPrefix,
      totalBonusesCount: paidTxs.length,
      lifetimeBonusCents,
      monthlyBonusCents,
      latestBonus: paidTxs[0] ?? null,
      currency: paidTxs[0]?.currency ?? transactions[0]?.currency ?? 'INR',
      transactions,
    };
  }

  async initiateBonusPayoutBatch(
    user: AuthenticatedUserContext,
    input: {
      category: BonusCategoryCode;
      reason?: string | null;
      currency: 'INR' | 'USD';
      idempotencyKey?: string;
      recipients: Array<{ employeeId: string; amountCents: number }>;
    },
    meta: { ipAddress?: string | null; userAgent?: string | null } = {},
  ) {
    if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only Administrators can authorize bonus payouts');
    }

    const batchIdempotencyKey =
      input.idempotencyKey?.trim() || `batch-${crypto.randomUUID()}`;

    // Deduplicate employee selection cleanly while preventing double submissions
    const dedupMap = new Map<string, number>();
    for (const r of input.recipients) {
      dedupMap.set(r.employeeId, r.amountCents);
    }
    const recipients = Array.from(dedupMap.entries()).map(([employeeId, amountCents]) => ({
      employeeId,
      amountCents,
    }));

    const existingBatch = await this.prisma.bonusPaymentBatch.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: user.organizationId,
          idempotencyKey: batchIdempotencyKey,
        },
      },
      include: { transactions: true },
    });
    if (existingBatch) {
      return {
        idempotentReplay: true,
        batch: existingBatch,
        transactions: existingBatch.transactions,
        checkoutUrl: existingBatch.checkoutUrl,
      };
    }

    const employees = await this.prisma.employee.findMany({
      where: {
        organizationId: user.organizationId,
        id: { in: recipients.map((r) => r.employeeId) },
        status: 'ACTIVE',
      },
      select: { id: true, fullName: true, email: true, employeeCode: true },
    });
    if (employees.length !== recipients.length) {
      throw new BadRequestException('One or more selected employees are invalid or inactive');
    }

    const empMap = new Map(employees.map((e) => [e.id, e]));
    const totalAmountCents = recipients.reduce((s, r) => s + r.amountCents, 0);
    // Direct bonus mode: always record & send immediately with no external payment gateway.
    const isDirectConfirm = true;
    const providerName = 'direct';

    // 1. Create PENDING batch and transactions atomically BEFORE confirmation
    const created = await this.prisma.$transaction(async (tx) => {
      const batch = await tx.bonusPaymentBatch.create({
        data: {
          organizationId: user.organizationId,
          initiatedByUserId: user.userId,
          category: input.category as BonusCategory,
          reason: input.reason?.trim() || null,
          currency: input.currency,
          totalAmountCents,
          recipientCount: recipients.length,
          provider: providerName,
          status: BonusPaymentStatus.PENDING,
          idempotencyKey: batchIdempotencyKey,
        },
      });

      const createdTxs = [];
      for (const r of recipients) {
        const txRow = await tx.bonusTransaction.create({
          data: {
            organizationId: user.organizationId,
            batchId: batch.id,
            employeeId: r.employeeId,
            initiatedByUserId: user.userId,
            transactionCode: this.generateTransactionCode(),
            idempotencyKey: `${batchIdempotencyKey}:${r.employeeId}`,
            category: input.category as BonusCategory,
            reason: input.reason?.trim() || null,
            amountCents: r.amountCents,
            currency: input.currency,
            paymentStatus: BonusPaymentStatus.PENDING,
            paymentProvider: providerName,
            emailStatus: BonusEmailStatus.PENDING,
          },
          include: {
            employee: { select: { id: true, fullName: true, employeeCode: true, email: true } },
          },
        });
        createdTxs.push(txRow);
      }
      return { batch, transactions: createdTxs };
    });

    if (isDirectConfirm) {
      const paidResult = await this.confirmBatchAsPaid({
        batchId: created.batch.id,
        providerTransactionId: `DIRECT-${created.batch.id.slice(0, 8).toUpperCase()}`,
        providerStatus: 'confirmed_direct',
        rawEvent: {
          mode: 'direct_admin_confirmation',
          confirmedByUserId: user.userId,
          totalAmountCents,
          currency: input.currency,
        },
        actorUserId: user.userId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return {
        idempotentReplay: false,
        confirmed: true,
        batch: paidResult.batch,
        transactions: paidResult.transactions,
        checkoutUrl: null,
      };
    }

    const webBase = (
      process.env.ADMIN_WEB_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
    const categoryLabel = BONUS_CATEGORY_LABELS[input.category];

    try {
      const checkout = await this.paymentProvider.createBatchCheckout({
        batchId: created.batch.id,
        organizationId: user.organizationId,
        currency: input.currency,
        categoryLabel,
        reason: input.reason,
        idempotencyKey: batchIdempotencyKey,
        successUrl: `${webBase}/admin/bonuses?verifyBatch=${created.batch.id}&status=success`,
        cancelUrl: `${webBase}/admin/bonuses?verifyBatch=${created.batch.id}&status=cancelled`,
        items: created.transactions.map((t) => ({
          transactionId: t.id,
          transactionCode: t.transactionCode,
          employeeName: empMap.get(t.employeeId)!.fullName,
          employeeEmail: empMap.get(t.employeeId)!.email,
          amountCents: t.amountCents,
        })),
      });

      const updatedBatch = await this.prisma.$transaction(async (tx) => {
        const b = await tx.bonusPaymentBatch.update({
          where: { id: created.batch.id },
          data: {
            provider: checkout.provider,
            providerSessionId: checkout.providerSessionId,
            providerPaymentIntentId: checkout.providerPaymentIntentId,
            checkoutUrl: checkout.checkoutUrl,
            status: BonusPaymentStatus.PROCESSING,
            providerMetadata: checkout.raw as any,
          },
        });
        await tx.bonusTransaction.updateMany({
          where: { batchId: created.batch.id },
          data: {
            paymentStatus: BonusPaymentStatus.PROCESSING,
            paymentProvider: checkout.provider,
            providerTransactionId: checkout.providerPaymentIntentId ?? checkout.providerSessionId,
            providerStatus: checkout.providerStatus,
            checkoutUrl: checkout.checkoutUrl,
          },
        });
        const txs = await tx.bonusTransaction.findMany({
          where: { batchId: created.batch.id },
          include: {
            employee: { select: { id: true, fullName: true, employeeCode: true, email: true } },
          },
        });
        return { batch: b, transactions: txs };
      });

      await this.audit.record({
        organizationId: user.organizationId,
        actorUserId: user.userId,
        action: 'BONUS_PAYOUT_INITIATED',
        entityType: 'BonusPaymentBatch',
        entityId: created.batch.id,
        details: {
          provider: checkout.provider,
          providerSessionId: checkout.providerSessionId,
          totalAmountCents,
          currency: input.currency,
          recipientCount: recipients.length,
          category: input.category,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      for (const r of recipients) {
        this.realtime.emitEmployeeAndAdmins(
          user.organizationId,
          r.employeeId,
          WS_EVENTS.BONUS_UPDATED,
          { batchId: created.batch.id, status: 'PROCESSING', employeeId: r.employeeId },
        );
      }

      return {
        idempotentReplay: false,
        batch: updatedBatch.batch,
        transactions: updatedBatch.transactions,
        checkoutUrl: checkout.checkoutUrl,
      };
    } catch (err) {
      const failureReason =
        err instanceof Error ? err.message : 'Payment provider failed to create payout session';
      await this.prisma.$transaction(async (tx) => {
        await tx.bonusPaymentBatch.update({
          where: { id: created.batch.id },
          data: {
            status: BonusPaymentStatus.FAILED,
            failureReason,
          },
        });
        await tx.bonusTransaction.updateMany({
          where: { batchId: created.batch.id },
          data: {
            paymentStatus: BonusPaymentStatus.FAILED,
            providerStatus: 'failed',
            failureReason,
          },
        });
      });

      await this.audit.record({
        organizationId: user.organizationId,
        actorUserId: user.userId,
        action: 'BONUS_PAYOUT_FAILED',
        entityType: 'BonusPaymentBatch',
        entityId: created.batch.id,
        details: {
          provider: providerName,
          failureReason,
          totalAmountCents,
          currency: input.currency,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      for (const r of recipients) {
        this.realtime.emitEmployeeAndAdmins(
          user.organizationId,
          r.employeeId,
          WS_EVENTS.BONUS_UPDATED,
          { batchId: created.batch.id, status: 'FAILED', employeeId: r.employeeId },
        );
      }

      throw new ServiceUnavailableException(failureReason);
    }
  }

  async verifyBatchPaymentWithProvider(
    user: AuthenticatedUserContext,
    batchId: string,
    meta: { ipAddress?: string | null; userAgent?: string | null } = {},
  ) {
    if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only Administrators can verify bonus payments');
    }

    const batch = await this.prisma.bonusPaymentBatch.findFirst({
      where: { id: batchId, organizationId: user.organizationId },
      include: { transactions: true },
    });
    if (!batch) {
      throw new NotFoundException('Bonus payment batch not found');
    }

    if (batch.status === BonusPaymentStatus.PAID) {
      return {
        confirmed: true,
        alreadyPaid: true,
        batch,
        transactions: batch.transactions,
      };
    }

    if (
      !batch.providerSessionId ||
      (batch.provider !== 'stripe' && batch.provider !== 'razorpay')
    ) {
      throw new BadRequestException(
        'Cannot confirm payment: no valid provider checkout session exists for this batch',
      );
    }

    const verified = await this.paymentProvider.verifyBatchCheckout(
      batch.provider,
      batch.providerSessionId,
    );

    if (verified.paid) {
      return this.confirmBatchAsPaid({
        batchId: batch.id,
        providerTransactionId: verified.providerTransactionId,
        providerStatus: verified.providerStatus,
        rawEvent: verified.raw,
        actorUserId: user.userId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    if (verified.failed) {
      await this.markBatchAsFailed(
        batch.id,
        verified.failureReason ?? 'Provider reported payment failure',
        verified.providerStatus,
        user.userId,
      );
      return {
        confirmed: false,
        status: BonusPaymentStatus.FAILED,
        failureReason: verified.failureReason,
      };
    }

    return {
      confirmed: false,
      status: batch.status,
      providerStatus: verified.providerStatus,
      checkoutUrl: batch.checkoutUrl,
      message: 'Payment not yet completed at provider',
    };
  }

  async handleStripeWebhook(rawBody: Buffer | string, signatureHeader: string | undefined) {
    let event: Record<string, any>;
    try {
      event = this.paymentProvider.verifyStripeWebhookSignature(rawBody, signatureHeader);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid Stripe webhook signature',
      );
    }

    const eventType = String(event.type ?? '');
    const obj = (event.data?.object ?? {}) as Record<string, any>;
    const batchId = obj.metadata?.batchId || obj.client_reference_id;

    const batch = batchId
      ? await this.prisma.bonusPaymentBatch.findUnique({ where: { id: String(batchId) } })
      : obj.id
        ? await this.prisma.bonusPaymentBatch.findFirst({
            where: { providerSessionId: String(obj.id) },
          })
        : null;

    if (!batch) {
      return { received: true, ignored: true };
    }

    if (
      eventType === 'checkout.session.completed' &&
      String(obj.payment_status ?? '') === 'paid'
    ) {
      return this.confirmBatchAsPaid({
        batchId: batch.id,
        providerTransactionId: obj.payment_intent ? String(obj.payment_intent) : String(obj.id),
        providerStatus: 'paid',
        rawEvent: event,
        actorUserId: batch.initiatedByUserId,
      });
    }

    if (eventType === 'checkout.session.async_payment_succeeded') {
      return this.confirmBatchAsPaid({
        batchId: batch.id,
        providerTransactionId: obj.payment_intent ? String(obj.payment_intent) : String(obj.id),
        providerStatus: 'paid',
        rawEvent: event,
        actorUserId: batch.initiatedByUserId,
      });
    }

    if (
      eventType === 'checkout.session.expired' ||
      eventType === 'checkout.session.async_payment_failed' ||
      eventType === 'payment_intent.payment_failed'
    ) {
      const reason =
        obj.last_payment_error?.message || `Stripe webhook event: ${eventType}`;
      await this.markBatchAsFailed(batch.id, reason, eventType, batch.initiatedByUserId);
      return { received: true, status: 'FAILED' };
    }

    return { received: true, eventType };
  }

  async handleRazorpayWebhook(rawBody: Buffer | string, signatureHeader: string | undefined) {
    let event: Record<string, any>;
    try {
      event = this.paymentProvider.verifyRazorpayWebhookSignature(rawBody, signatureHeader);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid Razorpay webhook signature',
      );
    }

    const eventType = String(event.event ?? '');
    const plink = event.payload?.payment_link?.entity ?? {};
    const payment = event.payload?.payment?.entity ?? {};
    const sessionId = plink.id ? String(plink.id) : null;
    const batchId = plink.reference_id || plink.notes?.batchId || payment.notes?.batchId;

    const batch = batchId
      ? await this.prisma.bonusPaymentBatch.findUnique({ where: { id: String(batchId) } })
      : sessionId
        ? await this.prisma.bonusPaymentBatch.findFirst({
            where: { providerSessionId: sessionId },
          })
        : null;

    if (!batch) {
      return { received: true, ignored: true };
    }

    if (eventType === 'payment_link.paid') {
      return this.confirmBatchAsPaid({
        batchId: batch.id,
        providerTransactionId: payment.id ? String(payment.id) : String(plink.id),
        providerStatus: 'paid',
        rawEvent: event,
        actorUserId: batch.initiatedByUserId,
      });
    }

    if (
      eventType === 'payment_link.expired' ||
      eventType === 'payment_link.cancelled' ||
      eventType === 'payment.failed'
    ) {
      const reason = payment.error_description || `Razorpay webhook event: ${eventType}`;
      await this.markBatchAsFailed(batch.id, reason, eventType, batch.initiatedByUserId);
      return { received: true, status: 'FAILED' };
    }

    return { received: true, eventType };
  }

  private async confirmBatchAsPaid(params: {
    batchId: string;
    providerTransactionId: string | null;
    providerStatus: string;
    rawEvent: Record<string, unknown>;
    actorUserId: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }) {
    const paidAt = new Date();

    const transitionResult = await this.prisma.$transaction(async (tx) => {
      // Atomic guard: claim transition only once so concurrent webhooks/verifications cannot duplicate payouts or emails
      const claim = await tx.bonusPaymentBatch.updateMany({
        where: {
          id: params.batchId,
          status: { not: BonusPaymentStatus.PAID },
        },
        data: {
          status: BonusPaymentStatus.PAID,
          confirmedAt: paidAt,
          providerPaymentIntentId: params.providerTransactionId ?? undefined,
          failureReason: null,
        },
      });

      if (claim.count === 0) {
        const existing = await tx.bonusPaymentBatch.findUnique({
          where: { id: params.batchId },
          include: { transactions: true },
        });
        return { alreadyPaid: true as const, batch: existing! };
      }

      await tx.bonusTransaction.updateMany({
        where: {
          batchId: params.batchId,
          paymentStatus: { not: BonusPaymentStatus.PAID },
        },
        data: {
          paymentStatus: BonusPaymentStatus.PAID,
          providerTransactionId: params.providerTransactionId ?? undefined,
          providerStatus: params.providerStatus,
          paidAt,
          failureReason: null,
        },
      });

      const batch = await tx.bonusPaymentBatch.findUniqueOrThrow({
        where: { id: params.batchId },
        include: {
          transactions: {
            include: {
              employee: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  employeeCode: true,
                  user: { select: { id: true } },
                },
              },
            },
          },
          organization: { select: { name: true } },
        },
      });

      return { alreadyPaid: false as const, batch };
    });

    if (transitionResult.alreadyPaid) {
      return {
        confirmed: true,
        alreadyPaid: true,
        batch: transitionResult.batch,
        transactions: transitionResult.batch.transactions,
      };
    }

    const batch = transitionResult.batch;
    const categoryLabel =
      BONUS_CATEGORY_LABELS[batch.category as BonusCategoryCode] ?? batch.category;

    await this.audit.record({
      organizationId: batch.organizationId,
      actorUserId: params.actorUserId,
      action: 'BONUS_PAYOUT_CONFIRMED',
      entityType: 'BonusPaymentBatch',
      entityId: batch.id,
      details: {
        provider: batch.provider,
        providerTransactionId: params.providerTransactionId,
        totalAmountCents: batch.totalAmountCents,
        currency: batch.currency,
        recipientCount: batch.recipientCount,
      },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    for (const txRow of batch.transactions) {
      const amountText = this.formatBonusCurrency(txRow.amountCents, txRow.currency);

      if (txRow.employee.user?.id) {
        await this.notifications.create({
          organizationId: batch.organizationId,
          recipientUserId: txRow.employee.user.id,
          type: 'BONUS_DECISION',
          title: `Bonus Paid: ${amountText}`,
          message: `${categoryLabel} (${txRow.transactionCode})${txRow.reason ? ` — ${txRow.reason}` : ''}`,
          entityType: 'BonusTransaction',
          entityId: txRow.id,
        });
      }

      // Dispatch email ONLY after confirmed PAID, with duplicate protection
      await this.dispatchBonusPaidEmail(txRow.id, false);

      this.realtime.emitEmployeeAndAdmins(
        batch.organizationId,
        txRow.employeeId,
        WS_EVENTS.BONUS_UPDATED,
        {
          batchId: batch.id,
          transactionId: txRow.id,
          transactionCode: txRow.transactionCode,
          status: 'PAID',
          amountCents: txRow.amountCents,
          currency: txRow.currency,
          employeeId: txRow.employeeId,
        },
      );
    }

    const refreshedTxs = await this.prisma.bonusTransaction.findMany({
      where: { batchId: batch.id },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, email: true } },
      },
    });

    return {
      confirmed: true,
      alreadyPaid: false,
      batch,
      transactions: refreshedTxs,
    };
  }

  private async markBatchAsFailed(
    batchId: string,
    failureReason: string,
    providerStatus: string,
    actorUserId: string,
  ) {
    const batch = await this.prisma.bonusPaymentBatch.findUnique({
      where: { id: batchId },
      include: { transactions: true },
    });
    if (!batch || batch.status === BonusPaymentStatus.PAID) return;

    await this.prisma.$transaction(async (tx) => {
      await tx.bonusPaymentBatch.update({
        where: { id: batchId },
        data: { status: BonusPaymentStatus.FAILED, failureReason },
      });
      await tx.bonusTransaction.updateMany({
        where: { batchId, paymentStatus: { not: BonusPaymentStatus.PAID } },
        data: {
          paymentStatus: BonusPaymentStatus.FAILED,
          providerStatus,
          failureReason,
        },
      });
    });

    await this.audit.record({
      organizationId: batch.organizationId,
      actorUserId,
      action: 'BONUS_PAYOUT_FAILED',
      entityType: 'BonusPaymentBatch',
      entityId: batchId,
      details: { failureReason, providerStatus },
    });

    for (const t of batch.transactions) {
      this.realtime.emitEmployeeAndAdmins(
        batch.organizationId,
        t.employeeId,
        WS_EVENTS.BONUS_UPDATED,
        { batchId, transactionId: t.id, status: 'FAILED', employeeId: t.employeeId },
      );
    }
  }

  async dispatchBonusPaidEmail(transactionId: string, isResend: boolean) {
    const tx = await this.prisma.bonusTransaction.findUnique({
      where: { id: transactionId },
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
    if (!tx) {
      throw new NotFoundException('Bonus transaction not found');
    }
    if (tx.paymentStatus !== BonusPaymentStatus.PAID) {
      throw new BadRequestException(
        'Bonus notification email can only be sent after payment provider confirms PAID status',
      );
    }

    // Prevent duplicate email notifications once sent or delivered
    if (
      tx.emailSentAt !== null ||
      tx.emailStatus === BonusEmailStatus.SENT ||
      tx.emailStatus === BonusEmailStatus.DELIVERED
    ) {
      if (isResend) {
        throw new ConflictException(
          'Notification email was already sent for this bonus transaction; duplicate email prevented',
        );
      }
      return { skippedDuplicate: true };
    }

    const webBase = (
      process.env.ADMIN_WEB_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
    const categoryLabel = BONUS_CATEGORY_LABELS[tx.category as BonusCategoryCode] ?? tx.category;
    const tz = tx.organization.settings?.timezone ?? 'Asia/Kolkata';

    const rendered = renderBonusPaidEmail({
      organizationName: tx.organization.name,
      employeeName: tx.employee.fullName,
      amountFormatted: this.formatBonusCurrency(tx.amountCents, tx.currency),
      categoryLabel,
      reason: tx.reason,
      paymentDateFormatted: this.formatIstDateTime(tx.paidAt ?? new Date(), tz),
      transactionCode: tx.transactionCode,
      providerTransactionId: tx.providerTransactionId,
      paymentStatusLabel: 'PAID',
      portalUrl: `${webBase}/employee/rewards`,
    });

    try {
      const sent = await this.emailService.sendEmail({
        to: tx.employee.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });

      const sentAt = new Date();
      await this.prisma.$transaction(async (db) => {
        await db.bonusTransaction.update({
          where: { id: tx.id },
          data: {
            emailStatus: BonusEmailStatus.SENT,
            emailMessageId: sent.messageId,
            emailSentAt: sentAt,
            emailError: null,
          },
        });
        await db.bonusEmailLog.create({
          data: {
            organizationId: tx.organizationId,
            transactionId: tx.id,
            employeeId: tx.employeeId,
            recipientEmail: tx.employee.email,
            subject: rendered.subject,
            status: BonusEmailStatus.SENT,
            provider: sent.provider,
            providerMessageId: sent.messageId,
            sentAt,
          },
        });
      });

      return { sent: true, messageId: sent.messageId, status: BonusEmailStatus.SENT };
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Email provider rejected bonus notification';
      await this.prisma.$transaction(async (db) => {
        await db.bonusTransaction.update({
          where: { id: tx.id },
          data: {
            emailStatus: BonusEmailStatus.FAILED,
            emailError: errorMessage,
          },
        });
        await db.bonusEmailLog.create({
          data: {
            organizationId: tx.organizationId,
            transactionId: tx.id,
            employeeId: tx.employeeId,
            recipientEmail: tx.employee.email,
            subject: rendered.subject,
            status: BonusEmailStatus.FAILED,
            provider: this.emailService.getStatus().provider,
            errorMessage,
          },
        });
      });

      return { sent: false, status: BonusEmailStatus.FAILED, errorMessage };
    }
  }

  async resendFailedBonusEmail(
    user: AuthenticatedUserContext,
    transactionId: string,
    meta: { ipAddress?: string | null; userAgent?: string | null } = {},
  ) {
    if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only Administrators can resend bonus notifications');
    }

    const tx = await this.prisma.bonusTransaction.findFirst({
      where: { id: transactionId, organizationId: user.organizationId },
    });
    if (!tx) {
      throw new NotFoundException('Bonus transaction not found');
    }

    const result = await this.dispatchBonusPaidEmail(tx.id, true);

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'BONUS_EMAIL_RESEND',
      entityType: 'BonusTransaction',
      entityId: tx.id,
      details: result as Record<string, unknown>,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    this.realtime.emitToAdmins(user.organizationId, WS_EVENTS.BONUS_UPDATED, {
      transactionId: tx.id,
      emailStatus: (result as any).status,
    });

    return result;
  }
}
