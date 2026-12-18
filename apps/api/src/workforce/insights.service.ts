import { ForbiddenException, Injectable } from '@nestjs/common';
import { BonusDecisionStatus, EmployeeRequestStatus, UserRole } from '@prisma/client';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';
import { WorkforceScopeService } from './workforce-scope.service';

export interface AdvisoryInsight {
  id: string;
  category: string;
  severity: 'INFO' | 'WARNING' | 'ATTENTION';
  title: string;
  whatHappened: string;
  whyItMatters: string;
  suggestedNextAction: string;
  affectedCount: number;
  advisoryOnly: true;
  policyNote: string;
}

@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: WorkforceScopeService,
  ) {}

  /**
   * Computes factual operational & relationship insights from live PostgreSQL tables.
   * Strictly advisory only — never triggers automated penalties or productivity labels.
   */
  async getWorkforceInsights(user: AuthenticatedUserContext): Promise<AdvisoryInsight[]> {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Management permission required');
    }

    const allowedIds = await this.scope.getAllowedEmployeeIds(user);
    const empFilter = allowedIds === null ? {} : { employeeId: { in: allowedIds } };
    const now = new Date();
    const next14Days = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    const [
      openRequests,
      escalatedRequests,
      atRiskGoals,
      pendingGoalReviews,
      pendingSelfReviews,
      pendingBonuses,
      nominatedRecognitions,
      upcomingSopReviews,
      openMonitoringIssues,
    ] = await Promise.all([
      this.prisma.employeeRequest.count({
        where: {
          organizationId: user.organizationId,
          ...empFilter,
          status: {
            in: [
              EmployeeRequestStatus.SUBMITTED,
              EmployeeRequestStatus.ACKNOWLEDGED,
              EmployeeRequestStatus.IN_PROGRESS,
            ],
          },
        },
      }),
      this.prisma.employeeRequest.count({
        where: {
          organizationId: user.organizationId,
          ...empFilter,
          status: EmployeeRequestStatus.ESCALATED,
        },
      }),
      this.prisma.employeeGoal.count({
        where: { organizationId: user.organizationId, ...empFilter, status: 'AT_RISK' },
      }),
      this.prisma.employeeGoal.count({
        where: { organizationId: user.organizationId, ...empFilter, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
      }),
      this.prisma.performanceReview.count({
        where: {
          organizationId: user.organizationId,
          ...empFilter,
          status: { in: ['EMPLOYEE_SELF_REVIEW', 'MANAGER_REVIEW'] },
        },
      }),
      this.prisma.bonusDecision.count({
        where: {
          organizationId: user.organizationId,
          ...empFilter,
          status: { in: [BonusDecisionStatus.PROPOSED, BonusDecisionStatus.UNDER_REVIEW] },
        },
      }),
      this.prisma.recognition.count({
        where: { organizationId: user.organizationId, status: 'NOMINATED' },
      }),
      this.prisma.sopDocument.count({
        where: {
          organizationId: user.organizationId,
          status: 'PUBLISHED',
          reviewDueAt: { lte: next14Days, gte: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) },
        },
      }),
      this.prisma.dataQualityIssue.count({
        where: { organizationId: user.organizationId, ...empFilter, status: 'OPEN' },
      }),
    ]);

    const insights: AdvisoryInsight[] = [];

    if (escalatedRequests > 0 || openRequests > 0) {
      insights.push({
        id: 'requests-attention',
        category: 'EMPLOYEE_SUPPORT',
        severity: escalatedRequests > 0 ? 'ATTENTION' : 'WARNING',
        title: 'Employee Requests Awaiting Response',
        whatHappened: `${openRequests} active request(s) and ${escalatedRequests} escalated request(s) currently require management follow-up.`,
        whyItMatters: 'Timely responses strengthen manager–employee trust and resolve attendance or device blockers.',
        suggestedNextAction: 'Assign owners and respond inside the Request Resolution Centre.',
        affectedCount: openRequests + escalatedRequests,
        advisoryOnly: true,
        policyNote: 'Factual support queue count only.',
      });
    }

    if (atRiskGoals > 0 || pendingGoalReviews > 0) {
      insights.push({
        id: 'goals-review',
        category: 'GOALS_ALIGNMENT',
        severity: atRiskGoals > 0 ? 'WARNING' : 'INFO',
        title: 'Goals Needing Manager Alignment',
        whatHappened: `${atRiskGoals} goal(s) are flagged At Risk and ${pendingGoalReviews} completed goal(s) await manager sign-off.`,
        whyItMatters: 'Employees cannot receive verified goal completion badges until manager review concludes.',
        suggestedNextAction: 'Review evidence notes on submitted goals and schedule check-ins for At Risk items.',
        affectedCount: atRiskGoals + pendingGoalReviews,
        advisoryOnly: true,
        policyNote: 'Advisory alignment indicator — no automated scoring penalties applied.',
      });
    }

    if (pendingBonuses > 0) {
      insights.push({
        id: 'bonus-approvals',
        category: 'FINANCIAL_GOVERNANCE',
        severity: 'WARNING',
        title: 'Pending Bonus Decisions in Approval Queue',
        whatHappened: `${pendingBonuses} bonus proposal(s) are awaiting formal administrative approval or review.`,
        whyItMatters: 'Bonuses stay unpublished until financial approvers sign off and stay within programme budget.',
        suggestedNextAction: 'Open Rewards & Bonuses to review supporting evidence and approve or reject with reasons.',
        affectedCount: pendingBonuses,
        advisoryOnly: true,
        policyNote: 'Human financial sign-off required; no automated bonus actions.',
      });
    }

    if (nominatedRecognitions > 0) {
      insights.push({
        id: 'recognition-queue',
        category: 'RECOGNITION',
        severity: 'INFO',
        title: 'Peer Recognition Nominations Awaiting Publication',
        whatHappened: `${nominatedRecognitions} recognition nomination(s) are queued for publication review.`,
        whyItMatters: 'Timely recognition rewards collaboration, mentorship, and quality milestones.',
        suggestedNextAction: 'Approve or review nominations in the Recognition Hub.',
        affectedCount: nominatedRecognitions,
        advisoryOnly: true,
        policyNote: 'Recognises verified contributions independent of keyboard/mouse counts.',
      });
    }

    if (upcomingSopReviews > 0 || pendingSelfReviews > 0) {
      insights.push({
        id: 'governance-reviews',
        category: 'SOP_AND_REVIEWS',
        severity: 'INFO',
        title: 'SOP Policy Reviews & Performance Cycles Active',
        whatHappened: `${upcomingSopReviews} SOP(s) near scheduled review date; ${pendingSelfReviews} structured review(s) in progress.`,
        whyItMatters: 'Keeps operational SOP versions current and review discussions collaborative.',
        suggestedNextAction: 'Inspect SOP & Policies and Performance Reviews modules.',
        affectedCount: upcomingSopReviews + pendingSelfReviews,
        advisoryOnly: true,
        policyNote: 'Operational calendar reminder only.',
      });
    }

    if (openMonitoringIssues > 0) {
      insights.push({
        id: 'telemetry-health',
        category: 'TELEMETRY_QUALITY',
        severity: 'WARNING',
        title: 'Device Telemetry & Sync Exceptions Detected',
        whatHappened: `${openMonitoringIssues} open telemetry/device health flag(s) detected (sleep, disconnect, or sync gaps).`,
        whyItMatters: 'Hardware or network interruptions classify time as Unclassified and must not penalise employees.',
        suggestedNextAction: 'Diagnose workstation agent connectivity in Data Quality & Devices.',
        affectedCount: openMonitoringIssues,
        advisoryOnly: true,
        policyNote: 'Tekzow Safeguard: Monitoring gaps are technical diagnostics, never employee performance failures.',
      });
    }

    return insights;
  }

  /**
   * Single-call Employee Hub overview summary returning real relationship, goal, SOP,
   * review, ranking, recognition, badge, bonus, and messaging counts for the logged-in employee.
   */
  async getEmployeeHomeSummary(user: AuthenticatedUserContext) {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile required');
    }

    const employeeId = user.employeeId;

    const [
      employee,
      activeGoals,
      pendingSops,
      activeReviews,
      openRequests,
      recentRecognitions,
      badges,
      publishedBonuses,
      recentConversations,
      latestRanking,
    ] = await Promise.all([
      this.prisma.employee.findUnique({
        where: { id: employeeId },
        include: {
          reportingManager: {
            select: { id: true, fullName: true, employeeCode: true, designation: true, email: true },
          },
          teamRef: {
            select: {
              id: true,
              name: true,
              objectives: true,
              manager: { select: { id: true, fullName: true, employeeCode: true } },
            },
          },
          departmentRef: { select: { id: true, name: true, code: true } },
        },
      }),
      this.prisma.employeeGoal.findMany({
        where: { employeeId, status: { in: ['ACTIVE', 'UPCOMING', 'OVERDUE', 'AT_RISK', 'SUBMITTED', 'UNDER_REVIEW'] } },
        orderBy: { targetDate: 'asc' },
        take: 5,
      }),
      this.prisma.sopDocument.findMany({
        where: {
          organizationId: user.organizationId,
          status: 'PUBLISHED',
          OR: [
            { assignments: { some: { employeeId } } },
            { assignments: { none: {} } },
          ],
        },
        include: {
          acknowledgements: { where: { employeeId } },
        },
      }),
      this.prisma.performanceReview.findMany({
        where: { employeeId },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      this.prisma.employeeRequest.count({
        where: {
          employeeId,
          status: { notIn: [EmployeeRequestStatus.RESOLVED, EmployeeRequestStatus.CLOSED] },
        },
      }),
      this.prisma.recognition.findMany({
        where: { recipientEmployeeId: employeeId, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      this.prisma.achievementBadge.findMany({
        where: { employeeId },
        orderBy: { awardedAt: 'desc' },
      }),
      this.prisma.bonusDecision.findMany({
        where: {
          employeeId,
          status: { in: [BonusDecisionStatus.PUBLISHED, BonusDecisionStatus.PAID] },
        },
        include: { programme: { select: { name: true, evaluationPeriod: true } } },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      this.prisma.conversation.findMany({
        where: { employeeId },
        orderBy: { lastMessageAt: 'desc' },
        take: 3,
        include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      }),
      this.prisma.rankingEntry.findFirst({
        where: {
          employeeId,
          rankingPeriod: { status: 'PUBLISHED' },
        },
        include: {
          rankingPeriod: { select: { id: true, name: true, category: true, visibility: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const unacknowledgedSops = pendingSops.filter(
      (sop) => !sop.acknowledgements.some((ack) => ack.versionNum === sop.currentVersionNum),
    );

    return {
      relationship: employee,
      activeGoals,
      unacknowledgedSopCount: unacknowledgedSops.length,
      unacknowledgedSops: unacknowledgedSops.map((s) => ({
        id: s.id,
        code: s.code,
        title: s.title,
        currentVersionNum: s.currentVersionNum,
      })),
      activeReviews,
      openRequestCount: openRequests,
      recentRecognitions,
      badges,
      publishedBonuses,
      recentConversations,
      latestRanking,
    };
  }
}
