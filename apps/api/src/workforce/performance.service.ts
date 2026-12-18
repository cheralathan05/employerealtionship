import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkforceScopeService } from './workforce-scope.service';
import { SmartRankingService } from './smart-ranking.service';

@Injectable()
export class PerformanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly scope: WorkforceScopeService,
    private readonly smartRanking: SmartRankingService,
  ) {}

  // -------------------------------------------------------------------------
  // Performance Frameworks (Role-Specific Weighted Criteria)
  // -------------------------------------------------------------------------

  async listFrameworks(organizationId: string) {
    return this.prisma.performanceFramework.findMany({
      where: { organizationId },
      include: { dimensions: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createFramework(
    user: AuthenticatedUserContext,
    input: {
      name: string;
      targetRole: string;
      description?: string | null;
      scoringScaleMax: number;
      dimensions: Array<{
        name: string;
        description?: string | null;
        weightPct: number;
        minEvidenceRequired: number;
      }>;
    },
  ) {
    const totalWeight = input.dimensions.reduce((sum, d) => sum + d.weightPct, 0);
    if (totalWeight !== 100) {
      throw new BadRequestException(
        `Dimension weights must total 100% (currently ${totalWeight}%)`,
      );
    }

    const framework = await this.prisma.performanceFramework.create({
      data: {
        organizationId: user.organizationId,
        name: input.name,
        targetRole: input.targetRole,
        description: input.description ?? null,
        scoringScaleMax: input.scoringScaleMax,
        dimensions: {
          create: input.dimensions.map((d, idx) => ({
            name: d.name,
            description: d.description ?? null,
            weightPct: d.weightPct,
            minEvidenceRequired: d.minEvidenceRequired,
            sortOrder: idx,
          })),
        },
      },
      include: { dimensions: { orderBy: { sortOrder: 'asc' } } },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'PERFORMANCE_FRAMEWORK_CREATED',
      entityType: 'PerformanceFramework',
      entityId: framework.id,
      details: { name: framework.name, targetRole: framework.targetRole },
    });

    return framework;
  }

  // -------------------------------------------------------------------------
  // Performance Evaluations (Explainable Scoring — Zero Telemetry Penalty)
  // -------------------------------------------------------------------------

  async listEvaluations(user: AuthenticatedUserContext, employeeId?: string) {
    const where = await this.scope.getEmployeeWhereFilter(user, employeeId);
    return this.prisma.performanceEvaluation.findMany({
      where: {
        ...where,
        ...(user.role === UserRole.EMPLOYEE ? { status: { in: ['PUBLISHED', 'DISPUTED'] } } : {}),
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
        framework: { select: { id: true, name: true, targetRole: true, scoringScaleMax: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createEvaluation(
    user: AuthenticatedUserContext,
    input: {
      employeeId: string;
      frameworkId: string;
      cycleId?: string | null;
      periodLabel: string;
      isInsufficientData: boolean;
      dimensionScores: Array<{
        dimensionId: string;
        name: string;
        weightPct: number;
        score: number;
        notes?: string | null;
      }>;
      strengths?: string | null;
      improvementAreas?: string | null;
      evidenceSummary: string;
      publishNow: boolean;
    },
  ) {
    await this.scope.assertCanManageEmployee(user, input.employeeId);

    const framework = await this.prisma.performanceFramework.findFirst({
      where: { id: input.frameworkId, organizationId: user.organizationId },
      include: { dimensions: true },
    });
    if (!framework) {
      throw new NotFoundException('Performance framework not found');
    }

    const employee = await this.prisma.employee.findFirst({
      where: { id: input.employeeId, organizationId: user.organizationId },
      include: { user: { select: { id: true } } },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    let overallScore: number | null = null;
    if (!input.isInsufficientData && input.dimensionScores.length > 0) {
      const weightSum = input.dimensionScores.reduce((acc, s) => acc + s.weightPct, 0);
      if (weightSum <= 0) {
        throw new BadRequestException('Dimension score weights must be greater than zero');
      }
      const weighted = input.dimensionScores.reduce(
        (acc, s) => acc + Math.min(framework.scoringScaleMax, Math.max(0, s.score)) * (s.weightPct / weightSum),
        0,
      );
      overallScore = Math.round(weighted * 100) / 100;
    }

    const status = input.publishNow ? 'PUBLISHED' : 'DRAFT';
    const evaluation = await this.prisma.performanceEvaluation.create({
      data: {
        organizationId: user.organizationId,
        employeeId: input.employeeId,
        frameworkId: input.frameworkId,
        cycleId: input.cycleId ?? null,
        reviewerUserId: user.userId,
        reviewerName: user.fullName,
        periodLabel: input.periodLabel,
        dimensionScores: input.dimensionScores as unknown as Prisma.InputJsonValue,
        overallScore,
        isInsufficientData: input.isInsufficientData || overallScore === null,
        strengths: input.strengths ?? null,
        improvementAreas: input.improvementAreas ?? null,
        evidenceSummary: input.evidenceSummary,
        status,
        publishedAt: input.publishNow ? new Date() : null,
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
        framework: { select: { id: true, name: true, scoringScaleMax: true } },
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'PERFORMANCE_EVALUATION_CREATED',
      entityType: 'PerformanceEvaluation',
      entityId: evaluation.id,
      details: {
        employeeId: input.employeeId,
        overallScore,
        isInsufficientData: evaluation.isInsufficientData,
        status,
      },
    });

    if (input.publishNow && employee.user?.id) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: employee.user.id,
        type: 'PERFORMANCE_PUBLISHED',
        title: `Performance evaluation published (${input.periodLabel})`,
        message: evaluation.isInsufficientData
          ? `Evaluation marked Insufficient Data / Not Yet Rated for ${input.periodLabel}.`
          : `Overall score: ${overallScore} / ${framework.scoringScaleMax}. Full evidence breakdown available.`,
        entityType: 'PerformanceEvaluation',
        entityId: evaluation.id,
      });
    }

    if (input.publishNow) {
      void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'EVALUATION_PUBLISHED');
    }

    return evaluation;
  }

  async disputeEvaluation(user: AuthenticatedUserContext, evaluationId: string, reason: string) {
    const existing = await this.prisma.performanceEvaluation.findFirst({
      where: { id: evaluationId, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new NotFoundException('Evaluation not found');
    }
    if (user.role === UserRole.EMPLOYEE && existing.employeeId !== user.employeeId) {
      throw new ForbiddenException('You can only request a review on your own evaluation');
    }

    const updated = await this.prisma.performanceEvaluation.update({
      where: { id: evaluationId },
      data: {
        status: 'DISPUTED',
        reviewDisputeReason: reason,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'PERFORMANCE_EVALUATION_DISPUTED',
      entityType: 'PerformanceEvaluation',
      entityId: evaluationId,
      details: { reason },
    });

    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId: null,
      type: 'PERFORMANCE_PUBLISHED',
      title: `Evaluation review requested (${existing.periodLabel})`,
      message: `${user.fullName} requested clarification: ${reason.slice(0, 140)}`,
      entityType: 'PerformanceEvaluation',
      entityId: evaluationId,
    });

    return updated;
  }

  // -------------------------------------------------------------------------
  // Performance Reviews (Self-Assessment -> Manager Review -> Acknowledge)
  // -------------------------------------------------------------------------

  async listReviews(user: AuthenticatedUserContext, employeeId?: string) {
    const where = await this.scope.getEmployeeWhereFilter(user, employeeId);
    return this.prisma.performanceReview.findMany({
      where,
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createReview(
    user: AuthenticatedUserContext,
    input: { employeeId: string; cycleId?: string | null; reviewType: string },
  ) {
    await this.scope.assertCanManageEmployee(user, input.employeeId);
    const emp = await this.prisma.employee.findFirst({
      where: { id: input.employeeId, organizationId: user.organizationId },
      include: { user: { select: { id: true } } },
    });
    if (!emp) {
      throw new NotFoundException('Employee not found');
    }

    const review = await this.prisma.performanceReview.create({
      data: {
        organizationId: user.organizationId,
        employeeId: input.employeeId,
        cycleId: input.cycleId ?? null,
        reviewerUserId: user.userId,
        reviewerName: user.fullName,
        reviewType: input.reviewType,
        status: 'EMPLOYEE_SELF_REVIEW',
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
      },
    });

    if (emp.user?.id) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: emp.user.id,
        type: 'PERFORMANCE_PUBLISHED',
        title: `${input.reviewType} review cycle opened`,
        message: 'Complete your self-assessment and submit any development goals.',
        entityType: 'PerformanceReview',
        entityId: review.id,
      });
    }

    return review;
  }

  async submitSelfAssessment(
    user: AuthenticatedUserContext,
    reviewId: string,
    input: {
      achievements: string;
      challenges: string;
      developmentGoals: string;
      supportRequested: string;
    },
  ) {
    const review = await this.prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: user.organizationId },
    });
    if (!review) {
      throw new NotFoundException('Review not found');
    }
    if (review.employeeId !== user.employeeId && !this.scope.isManagement(user.role)) {
      throw new ForbiddenException('You can only submit your own self-assessment');
    }

    const updated = await this.prisma.performanceReview.update({
      where: { id: reviewId },
      data: {
        selfAssessment: {
          ...input,
          submittedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
        status: 'MANAGER_REVIEW',
      },
    });

    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId: null,
      type: 'PERFORMANCE_PUBLISHED',
      title: `Self-review submitted by ${user.fullName}`,
      message: `${review.reviewType} review is ready for manager evaluation.`,
      entityType: 'PerformanceReview',
      entityId: reviewId,
    });

    return updated;
  }

  async submitManagerReview(
    user: AuthenticatedUserContext,
    reviewId: string,
    input: {
      feedback: string;
      strengths: string;
      improvements: string;
      learningRecommendation: string;
      bonusOrRecognitionNote: string;
      publishNow: boolean;
    },
  ) {
    const review = await this.prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: user.organizationId },
      include: { employee: { select: { user: { select: { id: true } } } } },
    });
    if (!review) {
      throw new NotFoundException('Review not found');
    }
    await this.scope.assertCanManageEmployee(user, review.employeeId);

    const status = input.publishNow ? 'PUBLISHED' : 'FINAL_REVIEW';
    const updated = await this.prisma.performanceReview.update({
      where: { id: reviewId },
      data: {
        reviewerUserId: user.userId,
        reviewerName: user.fullName,
        managerEvaluation: {
          feedback: input.feedback,
          strengths: input.strengths,
          improvements: input.improvements,
          learningRecommendation: input.learningRecommendation,
          bonusOrRecognitionNote: input.bonusOrRecognitionNote,
          reviewedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
        status,
        publishedAt: input.publishNow ? new Date() : review.publishedAt,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'PERFORMANCE_REVIEW_UPDATED',
      entityType: 'PerformanceReview',
      entityId: reviewId,
      details: { status },
    });

    if (input.publishNow && review.employee.user?.id) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: review.employee.user.id,
        type: 'PERFORMANCE_PUBLISHED',
        title: `Your ${review.reviewType} review is published`,
        message: 'Review manager feedback and acknowledge receipt.',
        entityType: 'PerformanceReview',
        entityId: reviewId,
      });
    }

    return updated;
  }

  async acknowledgeReview(
    user: AuthenticatedUserContext,
    reviewId: string,
    disagreementNote?: string | null,
  ) {
    const review = await this.prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: user.organizationId },
    });
    if (!review) {
      throw new NotFoundException('Review not found');
    }
    if (review.employeeId !== user.employeeId) {
      throw new ForbiddenException('Only the reviewed employee can acknowledge this review');
    }

    return this.prisma.performanceReview.update({
      where: { id: reviewId },
      data: {
        employeeAcknowledgedAt: new Date(),
        employeeDisagreementNote: disagreementNote?.trim() ? disagreementNote.trim() : null,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Transparent Ranking Engine (Never Uses Keyboard/Mouse/Idle/Hours!)
  // -------------------------------------------------------------------------

  async listRankings(user: AuthenticatedUserContext) {
    const isEmployee = user.role === UserRole.EMPLOYEE;
    const periods = await this.prisma.rankingPeriod.findMany({
      where: {
        organizationId: user.organizationId,
        ...(isEmployee ? { status: 'PUBLISHED' } : {}),
      },
      include: {
        team: { select: { id: true, name: true } },
        entries: {
          include: {
            employee: {
              select: { id: true, fullName: true, employeeCode: true, department: true, designation: true },
            },
          },
          orderBy: [{ isNotYetRated: 'asc' }, { rankPosition: 'asc' }],
        },
        reviewRequests: {
          where: isEmployee ? { employeeId: user.employeeId ?? '' } : undefined,
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!isEmployee) {
      return periods;
    }

    // Apply strict privacy visibility policy for employees
    return periods.map((p) => ({
      ...p,
      entries:
        p.visibility === 'PRIVATE_INDIVIDUAL'
          ? p.entries.filter((e) => e.employeeId === user.employeeId)
          : p.entries,
    }));
  }

  async createRankingPreview(
    user: AuthenticatedUserContext,
    input: {
      name: string;
      category: string;
      teamId?: string | null;
      roleFilter?: string | null;
      periodStart: string;
      periodEnd: string;
      visibility: string;
      minEvaluationsRequired: number;
    },
  ) {
    if (!this.scope.isAdminOrHr(user.role)) {
      throw new ForbiddenException('Only ADMIN or HR_MANAGER can generate ranking snapshots');
    }

    const employees = await this.prisma.employee.findMany({
      where: {
        organizationId: user.organizationId,
        status: 'ACTIVE',
        ...(input.teamId ? { teamId: input.teamId } : {}),
        ...(input.roleFilter
          ? { designation: { contains: input.roleFilter, mode: 'insensitive' } }
          : {}),
      },
      include: {
        performanceEvaluations: {
          where: { status: 'PUBLISHED', isInsufficientData: false },
          orderBy: { createdAt: 'desc' },
        },
        goals: true,
        recognitionsReceived: { where: { status: 'PUBLISHED' } },
        learningPlans: { where: { status: 'VERIFIED' } },
      },
    });

    const previousPublished = await this.prisma.rankingPeriod.findFirst({
      where: {
        organizationId: user.organizationId,
        category: input.category,
        status: 'PUBLISHED',
      },
      orderBy: { publishedAt: 'desc' },
      include: { entries: true },
    });
    const prevRankMap = new Map<string, number>();
    previousPublished?.entries.forEach((entry) => {
      if (entry.rankPosition) prevRankMap.set(entry.employeeId, entry.rankPosition);
    });

    // Compute reproducible domain-based scores per category (NEVER keyboard/mouse/idle)
    const computed = employees.map((emp) => {
      const validEvals = emp.performanceEvaluations.filter((e) => e.overallScore !== null);
      const completedGoals = emp.goals.filter((g) => g.status === 'COMPLETED').length;
      const totalGoals = emp.goals.length;
      const goalPct = totalGoals > 0 ? (completedGoals / totalGoals) * 100 : null;
      const evalAvg =
        validEvals.length > 0
          ? validEvals.reduce((s, e) => s + (e.overallScore ?? 0), 0) / validEvals.length
          : null;
      const recBonus = Math.min(20, emp.recognitionsReceived.length * 10);
      const learningScore = emp.learningPlans.length > 0 ? Math.min(100, emp.learningPlans.length * 35) : null;

      let score: number | null = null;
      let explanation = '';
      let isNotYetRated = false;

      if (input.category === 'GOAL_ACHIEVEMENT') {
        if (totalGoals === 0) {
          isNotYetRated = true;
          explanation = 'Not Yet Rated: No assigned goals in period.';
        } else {
          score = Math.round((goalPct ?? 0) * 100) / 100;
          explanation = `Goal completion: ${completedGoals}/${totalGoals} goals approved complete (${score}%). Attendance/input telemetry excluded.`;
        }
      } else if (input.category === 'LEARNING_DEVELOPMENT') {
        if (learningScore === null) {
          isNotYetRated = true;
          explanation = 'Not Yet Rated: No verified courses or certifications completed yet.';
        } else {
          score = learningScore;
          explanation = `Verified learning achievements: ${emp.learningPlans.length} verified records (${score} pts).`;
        }
      } else if (input.category === 'COLLABORATION') {
        if (emp.recognitionsReceived.length === 0 && validEvals.length < input.minEvaluationsRequired) {
          isNotYetRated = true;
          explanation = 'Not Yet Rated: Insufficient collaboration evaluations or peer awards.';
        } else {
          score = Math.round(Math.min(100, (evalAvg ?? 70) * 0.8 + recBonus) * 100) / 100;
          explanation = `Derived from published evaluation feedback + ${emp.recognitionsReceived.length} approved recognition(s).`;
        }
      } else {
        if (validEvals.length < input.minEvaluationsRequired) {
          isNotYetRated = true;
          explanation = `Not Yet Rated: Requires at least ${input.minEvaluationsRequired} published evaluation(s); currently ${validEvals.length}.`;
        } else {
          score = Math.round((evalAvg ?? 0) * 100) / 100;
          explanation = `Calculated from ${validEvals.length} approved role-criteria evaluation(s). Zero keystroke/mouse/idle input used.`;
        }
      }

      return {
        employeeId: emp.id,
        score,
        isNotYetRated,
        eligibilityState: isNotYetRated ? 'NOT_YET_RATED' : 'ELIGIBLE',
        highlights:
          completedGoals > 0 || emp.recognitionsReceived.length > 0
            ? `${completedGoals} goals completed · ${emp.recognitionsReceived.length} recognitions`
            : 'Active evaluation record',
        explanation,
      };
    });

    const eligibleSorted = computed
      .filter((c) => !c.isNotYetRated && c.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    const rankByEmp = new Map<string, number>();
    eligibleSorted.forEach((item, index) => rankByEmp.set(item.employeeId, index + 1));

    const period = await this.prisma.rankingPeriod.create({
      data: {
        organizationId: user.organizationId,
        name: input.name,
        category: input.category,
        teamId: input.teamId ?? null,
        roleFilter: input.roleFilter ?? null,
        periodStart: new Date(input.periodStart),
        periodEnd: new Date(input.periodEnd),
        visibility: input.visibility,
        criteriaConfig: {
          minEvaluationsRequired: input.minEvaluationsRequired,
          excludesTelemetry: true,
        } as Prisma.InputJsonValue,
        status: 'PREVIEW',
        entries: {
          create: computed.map((item) => {
            const rankPosition = rankByEmp.get(item.employeeId) ?? null;
            const previousRank = prevRankMap.get(item.employeeId) ?? null;
            const rankMovement =
              rankPosition && previousRank ? previousRank - rankPosition : null;
            return {
              employeeId: item.employeeId,
              rankPosition,
              previousRank,
              rankMovement,
              score: item.score,
              isNotYetRated: item.isNotYetRated,
              eligibilityState: item.eligibilityState,
              highlights: item.highlights,
              explanation: item.explanation,
            };
          }),
        },
      },
      include: {
        entries: {
          include: { employee: { select: { id: true, fullName: true, employeeCode: true } } },
          orderBy: [{ isNotYetRated: 'asc' }, { rankPosition: 'asc' }],
        },
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'RANKING_PREVIEW_CREATED',
      entityType: 'RankingPeriod',
      entityId: period.id,
      details: { name: period.name, category: period.category, entries: period.entries.length },
    });

    return period;
  }

  async actOnRankingPeriod(
    user: AuthenticatedUserContext,
    rankingPeriodId: string,
    action: 'APPROVE' | 'PUBLISH' | 'REOPEN',
    reason?: string,
  ) {
    if (!this.scope.isAdminOrHr(user.role)) {
      throw new ForbiddenException('Only ADMIN or HR_MANAGER can approve or publish rankings');
    }
    const existing = await this.prisma.rankingPeriod.findFirst({
      where: { id: rankingPeriodId, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new NotFoundException('Ranking period not found');
    }
    if (action === 'REOPEN' && (!reason || reason.trim().length < 5)) {
      throw new BadRequestException('Reopening a ranking requires a written reason');
    }

    const status =
      action === 'APPROVE' ? 'APPROVED' : action === 'PUBLISH' ? 'PUBLISHED' : 'REOPENED';

    const updated = await this.prisma.rankingPeriod.update({
      where: { id: rankingPeriodId },
      data: {
        status,
        approvedByUserId: action !== 'REOPEN' ? user.userId : existing.approvedByUserId,
        publishedAt: action === 'PUBLISH' ? new Date() : existing.publishedAt,
        reopenReason: action === 'REOPEN' ? reason : existing.reopenReason,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: `RANKING_${action}`,
      entityType: 'RankingPeriod',
      entityId: rankingPeriodId,
      details: { status, reason: reason ?? null },
    });

    if (action === 'PUBLISH') {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: null,
        type: 'RANKING_PUBLISHED',
        title: `Ranking published: ${existing.name}`,
        message: `Category ${existing.category} ranking is now published according to visibility settings.`,
        entityType: 'RankingPeriod',
        entityId: rankingPeriodId,
      });
    }

    return updated;
  }

  async requestRankingReview(
    user: AuthenticatedUserContext,
    rankingPeriodId: string,
    reason: string,
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile required');
    }
    const period = await this.prisma.rankingPeriod.findFirst({
      where: { id: rankingPeriodId, organizationId: user.organizationId, status: 'PUBLISHED' },
    });
    if (!period) {
      throw new NotFoundException('Published ranking period not found');
    }

    const req = await this.prisma.rankingReviewRequest.create({
      data: {
        rankingPeriodId,
        employeeId: user.employeeId,
        reason,
      },
    });

    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId: null,
      type: 'RANKING_PUBLISHED',
      title: `Ranking review requested (${period.name})`,
      message: `${user.fullName}: ${reason.slice(0, 140)}`,
      entityType: 'RankingReviewRequest',
      entityId: req.id,
    });

    return req;
  }
}
