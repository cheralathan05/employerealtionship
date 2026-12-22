import { Injectable } from '@nestjs/common';
import { NotificationType, UserRole } from '@prisma/client';
import {
  calculateTargetCompletionPct,
  formatMinutesAsHoursMinutes,
  toLocalDateKey,
} from '@tekzow/shared';
import * as crypto from 'crypto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildCorporateReportPdf,
  ComprehensiveReportPayload,
} from './corporate-report-pdf.builder';
import { buildZipArchive } from './zip-archive.util';

export type ReportType =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'activity'
  | 'attendance'
  | 'data-quality'
  | 'employee';

const REPORT_CATEGORY_LABELS: Record<ReportType, string> = {
  daily: 'Daily Workforce Performance Report',
  weekly: 'Weekly Productivity & Attendance Report',
  monthly: 'Monthly Executive Workforce Report',
  activity: 'Detailed Activity & Telemetry Report',
  attendance: 'Attendance, Sessions & Break Log Report',
  'data-quality': 'Data Quality & Telemetry Anomaly Report',
  employee: 'Employee Workforce Report',
};

function getIsoWeekLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - day + 1);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return `${monday.toISOString().slice(0, 10)} to ${sunday.toISOString().slice(0, 10)}`;
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async generateComprehensiveReport(
    organizationId: string,
    type: ReportType,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
    actorMeta?: { name: string; email: string; scope?: 'ADMIN' | 'EMPLOYEE' },
  ): Promise<ComprehensiveReportPayload> {
    const [org, settings] = await Promise.all([
      this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { name: true },
      }),
      this.prisma.organizationSettings.findUnique({
        where: { organizationId },
      }),
    ]);

    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const todayKey = toLocalDateKey(new Date(), tz);
    const defaultDays = type === 'daily' ? 0 : type === 'weekly' ? 6 : 29;
    const toKey = filters.to || todayKey;
    const fromKey =
      filters.from || toLocalDateKey(new Date(Date.now() - defaultDays * 24 * 3600 * 1000), tz);

    const fromDate = new Date(`${fromKey}T00:00:00.000Z`);
    const toDate = new Date(`${toKey}T23:59:59.999Z`);
    const rangeStartTs = new Date(`${fromKey}T00:00:00+05:30`);
    const rangeEndTs = new Date(`${toKey}T23:59:59.999+05:30`);

    const employeeWhere = {
      organizationId,
      status: 'ACTIVE' as const,
      ...(filters.employeeId ? { id: filters.employeeId } : {}),
      ...(filters.department ? { department: filters.department } : {}),
    };

    const [
      employees,
      summaries,
      sessions,
      goals,
      teams,
      snapshots,
      bonuses,
      dqIssues,
    ] = await Promise.all([
      this.prisma.employee.findMany({
        where: employeeWhere,
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          email: true,
          department: true,
          designation: true,
          dailyTargetMinutes: true,
          weeklyTargetMinutes: true,
          teamId: true,
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.dailySummary.findMany({
        where: {
          organizationId,
          summaryDate: { gte: fromDate, lte: toDate },
          ...(type === 'data-quality' ? { hasDataQualityWarning: true } : {}),
          ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
          ...(filters.department ? { employee: { department: filters.department } } : {}),
        },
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
              weeklyTargetMinutes: true,
            },
          },
        },
        orderBy: [{ summaryDate: 'desc' }, { employee: { fullName: 'asc' } }],
        take: 5000,
      }),
      this.prisma.workSession.findMany({
        where: {
          organizationId,
          clockInAt: { gte: rangeStartTs, lte: rangeEndTs },
          ...(type === 'data-quality' ? { hasDataQualityWarning: true } : {}),
          ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
          ...(filters.department ? { employee: { department: filters.department } } : {}),
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              department: true,
            },
          },
          breaks: { orderBy: { startedAt: 'asc' } },
        },
        orderBy: { clockInAt: 'desc' },
        take: 5000,
      }),
      this.prisma.employeeGoal.findMany({
        where: {
          organizationId,
          ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
          ...(filters.department ? { employee: { department: filters.department } } : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
      this.prisma.team.findMany({
        where: {
          organizationId,
          ...(filters.employeeId ? { members: { some: { id: filters.employeeId } } } : {}),
        },
        include: {
          members: {
            where: { status: 'ACTIVE' },
            select: { id: true, fullName: true },
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.smartRankingSnapshot.findMany({
        where: {
          organizationId,
          ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
          ...(filters.department ? { employee: { department: filters.department } } : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true } },
        },
        orderBy: [{ snapshotDate: 'desc' }, { rankPosition: 'asc' }],
        take: 300,
      }),
      this.prisma.bonusTransaction.findMany({
        where: {
          organizationId,
          createdAt: { gte: rangeStartTs, lte: rangeEndTs },
          ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
          ...(filters.department ? { employee: { department: filters.department } } : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
      this.prisma.dataQualityIssue.findMany({
        where: {
          organizationId,
          detectedAt: { gte: rangeStartTs, lte: rangeEndTs },
          ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
          ...(filters.department ? { employee: { department: filters.department } } : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true } },
        },
        orderBy: { detectedAt: 'desc' },
      }),
    ]);

    const rows = summaries.map((s) => ({
      date: s.summaryDate.toISOString().slice(0, 10),
      employeeId: s.employeeId,
      employeeCode: s.employee.employeeCode,
      fullName: s.employee.fullName,
      department: s.employee.department,
      designation: s.employee.designation,
      totalMinutes: s.totalMinutes,
      breakMinutes: s.breakMinutes,
      netWorkMinutes: s.netWorkMinutes,
      activeMinutes: s.activeMinutes,
      idleMinutes: s.idleMinutes,
      unclassifiedMinutes: s.unclassifiedMinutes,
      keyboardCount: s.keyboardCount,
      mouseClickCount: s.mouseClickCount,
      mouseMovementCount: s.mouseMovementCount,
      targetMinutes: s.targetMinutes,
      completionPct: calculateTargetCompletionPct(s.netWorkMinutes, s.targetMinutes),
      hasDataQualityWarning: s.hasDataQualityWarning,
    }));

    const totals = rows.reduce(
      (acc, r) => ({
        totalMinutes: acc.totalMinutes + r.totalMinutes,
        breakMinutes: acc.breakMinutes + r.breakMinutes,
        netWorkMinutes: acc.netWorkMinutes + r.netWorkMinutes,
        activeMinutes: acc.activeMinutes + r.activeMinutes,
        idleMinutes: acc.idleMinutes + r.idleMinutes,
        unclassifiedMinutes: acc.unclassifiedMinutes + r.unclassifiedMinutes,
        keyboardCount: acc.keyboardCount + r.keyboardCount,
        mouseClickCount: acc.mouseClickCount + r.mouseClickCount,
        mouseMovementCount: acc.mouseMovementCount + r.mouseMovementCount,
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

    const periodDaysCount = Math.max(
      1,
      Math.round((toDate.getTime() - fromDate.getTime()) / (24 * 3600 * 1000)) + 1,
    );

    // Map latest overall/daily/weekly snapshot scores per employee
    const latestScoreByEmp = new Map<string, { rank: number; score: number; reasons: string }>();
    const snapBuckets = { daily: new Map<string, any>(), weekly: new Map<string, any>(), overall: new Map<string, any>() };
    for (const snap of snapshots) {
      const pKey = snap.periodType.toLowerCase();
      if (pKey === 'daily' && !snapBuckets.daily.has(snap.employeeId)) snapBuckets.daily.set(snap.employeeId, snap);
      if (pKey === 'weekly' && !snapBuckets.weekly.has(snap.employeeId)) snapBuckets.weekly.set(snap.employeeId, snap);
      if (pKey === 'overall' && !snapBuckets.overall.has(snap.employeeId)) snapBuckets.overall.set(snap.employeeId, snap);
      if (!latestScoreByEmp.has(snap.employeeId)) {
        latestScoreByEmp.set(snap.employeeId, {
          rank: snap.rankPosition,
          score: Number(snap.score),
          reasons: (snap.reasons ?? []).slice(0, 2).join('; '),
        });
      }
    }

    // Build Employee Detailed Records
    const employeeDetailsRaw = employees.map((emp) => {
      const empSummaries = rows.filter((r) => r.employeeId === emp.id);
      const empSessions = sessions.filter((s) => s.employeeId === emp.id);
      const empGoals = goals.filter((g) => g.employeeId === emp.id);
      const empBonuses = bonuses.filter((b) => b.employeeId === emp.id && b.paymentStatus === 'PAID');

      const netWorkMinutes = empSummaries.reduce((s, r) => s + r.netWorkMinutes, 0);
      const activeMinutes = empSummaries.reduce((s, r) => s + r.activeMinutes, 0);
      const idleMinutes = empSummaries.reduce((s, r) => s + r.idleMinutes, 0);
      const breakMinutes = empSummaries.reduce((s, r) => s + r.breakMinutes, 0);
      const targetSum = empSummaries.reduce((s, r) => s + r.targetMinutes, 0) || emp.dailyTargetMinutes;
      const keyboardCount = empSummaries.reduce((s, r) => s + r.keyboardCount, 0);
      const mouseClickCount = empSummaries.reduce((s, r) => s + r.mouseClickCount, 0);

      const distinctDays = new Set([
        ...empSummaries.filter((r) => r.netWorkMinutes > 0 || r.totalMinutes > 0).map((r) => r.date),
        ...empSessions.map((s) => toLocalDateKey(s.clockInAt, tz)),
      ]).size;

      const sortedSessions = [...empSessions].sort(
        (a, b) => a.clockInAt.getTime() - b.clockInAt.getTime(),
      );
      const firstLoginAt = sortedSessions[0]?.clockInAt.toISOString() ?? null;
      const lastLogoutDate = sortedSessions
        .map((s) => s.clockOutAt)
        .filter((d): d is Date => Boolean(d))
        .sort((a, b) => b.getTime() - a.getTime())[0];
      const lastLogoutAt = lastLogoutDate?.toISOString() ?? null;

      const completedGoals = empGoals.filter((g) => g.status === 'COMPLETED').length;
      const pendingGoals = empGoals.filter((g) => g.status !== 'COMPLETED' && g.status !== 'CANCELLED').length;

      const targetCompletionPct = calculateTargetCompletionPct(netWorkMinutes, targetSum);
      const attendancePct = Math.min(100, Math.round((distinctDays / periodDaysCount) * 100));
      const snapInfo = latestScoreByEmp.get(emp.id);
      const computedScore =
        snapInfo?.score ??
        Math.round(
          (targetCompletionPct * 0.4 + attendancePct * 0.3 + (empGoals.length > 0 ? (completedGoals / empGoals.length) * 100 * 0.3 : 20)) *
            10,
        ) / 10;

      const breakCount = empSessions.reduce((s, sess) => s + sess.breaks.length, 0);
      const bonusesPaidCents = empBonuses.reduce((s, b) => s + b.amountCents, 0);

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        email: emp.email,
        department: emp.department,
        designation: emp.designation,
        daysAttended: distinctDays,
        firstLoginAt,
        lastLogoutAt,
        netWorkMinutes,
        activeMinutes,
        idleMinutes,
        breakMinutes,
        breakCount,
        keyboardCount,
        mouseClickCount,
        targetCompletionPct,
        attendancePct,
        completedGoals,
        pendingGoals,
        rankingPosition: snapInfo?.rank ?? null,
        productivityScore: computedScore,
        bonusesPaidCents,
        bonusCount: empBonuses.length,
        warningDays: empSummaries.filter((r) => r.hasDataQualityWarning).length,
      };
    });

    // Assign fallback deterministic rank position if no snapshot recorded yet
    const sortedForRank = [...employeeDetailsRaw].sort(
      (a, b) => b.productivityScore - a.productivityScore || b.activeMinutes - a.activeMinutes,
    );
    sortedForRank.forEach((e, idx) => {
      if (e.rankingPosition === null) e.rankingPosition = idx + 1;
    });

    // Daily Breakdown
    const dailyMap = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = dailyMap.get(r.date) ?? [];
      list.push(r);
      dailyMap.set(r.date, list);
    }
    const dailyBreakdown = Array.from(dailyMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, list]) => {
        const empsCount = new Set(list.map((r) => r.employeeId)).size;
        const avgComp =
          list.length > 0
            ? Math.round(list.reduce((s, r) => s + r.completionPct, 0) / list.length)
            : 0;
        const attPct =
          employees.length > 0
            ? Math.min(100, Math.round((empsCount / employees.length) * 100))
            : 0;
        return {
          date,
          employeesActive: empsCount,
          netWorkMinutes: list.reduce((s, r) => s + r.netWorkMinutes, 0),
          activeMinutes: list.reduce((s, r) => s + r.activeMinutes, 0),
          idleMinutes: list.reduce((s, r) => s + r.idleMinutes, 0),
          breakMinutes: list.reduce((s, r) => s + r.breakMinutes, 0),
          avgCompletionPct: avgComp,
          attendancePct: attPct,
        };
      });

    // Weekly Breakdown
    const weeklyMap = new Map<string, typeof rows>();
    for (const r of rows) {
      const wk = getIsoWeekLabel(r.date);
      const list = weeklyMap.get(wk) ?? [];
      list.push(r);
      weeklyMap.set(wk, list);
    }
    const weeklyBreakdown = Array.from(weeklyMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([weekLabel, list]) => ({
        weekLabel,
        employeesActive: new Set(list.map((r) => r.employeeId)).size,
        netWorkMinutes: list.reduce((s, r) => s + r.netWorkMinutes, 0),
        activeMinutes: list.reduce((s, r) => s + r.activeMinutes, 0),
        idleMinutes: list.reduce((s, r) => s + r.idleMinutes, 0),
        breakMinutes: list.reduce((s, r) => s + r.breakMinutes, 0),
        avgCompletionPct:
          list.length > 0
            ? Math.round(list.reduce((s, r) => s + r.completionPct, 0) / list.length)
            : 0,
      }));

    // Monthly Breakdown
    const monthlyMap = new Map<string, typeof rows>();
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      const list = monthlyMap.get(m) ?? [];
      list.push(r);
      monthlyMap.set(m, list);
    }
    const monthlyBreakdown = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([month, list]) => ({
        month,
        employeesActive: new Set(list.map((r) => r.employeeId)).size,
        netWorkMinutes: list.reduce((s, r) => s + r.netWorkMinutes, 0),
        activeMinutes: list.reduce((s, r) => s + r.activeMinutes, 0),
        idleMinutes: list.reduce((s, r) => s + r.idleMinutes, 0),
        breakMinutes: list.reduce((s, r) => s + r.breakMinutes, 0),
        avgCompletionPct:
          list.length > 0
            ? Math.round(list.reduce((s, r) => s + r.completionPct, 0) / list.length)
            : 0,
      }));

    // Department Comparison
    const deptMap = new Map<string, typeof employeeDetailsRaw>();
    for (const e of employeeDetailsRaw) {
      const list = deptMap.get(e.department) ?? [];
      list.push(e);
      deptMap.set(e.department, list);
    }
    const departmentComparison = Array.from(deptMap.entries())
      .map(([department, list]) => ({
        department,
        employeeCount: list.length,
        netWorkMinutes: list.reduce((s, e) => s + e.netWorkMinutes, 0),
        activeMinutes: list.reduce((s, e) => s + e.activeMinutes, 0),
        idleMinutes: list.reduce((s, e) => s + e.idleMinutes, 0),
        avgCompletionPct:
          list.length > 0
            ? Math.round(list.reduce((s, e) => s + e.targetCompletionPct, 0) / list.length)
            : 0,
        completedGoals: list.reduce((s, e) => s + e.completedGoals, 0),
      }))
      .sort((a, b) => b.netWorkMinutes - a.netWorkMinutes);

    // Team Performance (Combined active hours & scores)
    const empById = new Map(employeeDetailsRaw.map((e) => [e.employeeId, e]));
    const teamPerformanceRaw = teams.map((t) => {
      const memberDetails = t.members
        .map((m) => empById.get(m.id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const combinedActiveMinutes = memberDetails.reduce((s, m) => s + m.activeMinutes, 0);
      const combinedIdleMinutes = memberDetails.reduce((s, m) => s + m.idleMinutes, 0);
      const completedGoals = memberDetails.reduce((s, m) => s + m.completedGoals, 0);
      const avgScore =
        memberDetails.length > 0
          ? Math.round((memberDetails.reduce((s, m) => s + m.productivityScore, 0) / memberDetails.length) * 10) / 10
          : 0;
      return {
        teamName: t.name,
        memberCount: t.members.length,
        memberNames: t.members.map((m) => m.fullName).join(', '),
        combinedActiveMinutes,
        combinedIdleMinutes,
        completedGoals,
        productivityScore: avgScore,
        rank: 1,
      };
    });
    teamPerformanceRaw.sort((a, b) => b.productivityScore - a.productivityScore || b.combinedActiveMinutes - a.combinedActiveMinutes);
    teamPerformanceRaw.forEach((t, i) => {
      t.rank = i + 1;
    });

    const overallTop = sortedForRank.map((e, i) => ({
      rank: e.rankingPosition ?? i + 1,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      score: e.productivityScore,
      activeMinutes: e.activeMinutes,
      reasons:
        latestScoreByEmp.get(e.employeeId)?.reasons ||
        `${formatMinutesAsHoursMinutes(e.activeMinutes)} active · ${e.attendancePct}% attendance`,
    }));

    const dailyTop = Array.from(snapBuckets.daily.values())
      .sort((a, b) => a.rankPosition - b.rankPosition)
      .map((s) => ({
        rank: s.rankPosition,
        employeeCode: s.employee.employeeCode,
        fullName: s.employee.fullName,
        score: Number(s.score),
        activeMinutes: Math.round(s.activeSeconds / 60),
      }));

    const weeklyTop = Array.from(snapBuckets.weekly.values())
      .sort((a, b) => a.rankPosition - b.rankPosition)
      .map((s) => ({
        rank: s.rankPosition,
        employeeCode: s.employee.employeeCode,
        fullName: s.employee.fullName,
        score: Number(s.score),
        activeMinutes: Math.round(s.activeSeconds / 60),
      }));

    const sessionsAndBreaks = sessions.map((s) => ({
      sessionId: s.id,
      date: toLocalDateKey(s.clockInAt, tz),
      employeeCode: s.employee.employeeCode,
      employeeName: s.employee.fullName,
      department: s.employee.department,
      status: s.status,
      clockInAt: s.clockInAt.toISOString(),
      clockOutAt: s.clockOutAt?.toISOString() ?? null,
      netWorkSeconds: s.netWorkSeconds,
      breakSeconds: s.breakSeconds,
      activeSeconds: s.activeSeconds,
      idleSeconds: s.idleSeconds,
      breakDetails:
        s.breaks.length === 0
          ? 'No breaks'
          : s.breaks
              .map((b, idx) => `#${idx + 1} (${Math.round(b.durationSeconds / 60)}m${b.note ? ` ${b.note}` : ''})`)
              .join('; '),
    }));

    const completedTasks = goals.filter((g) => g.status === 'COMPLETED').length;
    const pendingTasks = goals.filter((g) => g.status !== 'COMPLETED' && g.status !== 'CANCELLED').length;
    const paidBonuses = bonuses.filter((b) => b.paymentStatus === 'PAID');
    const totalBonusesPaidCents = paidBonuses.reduce((s, b) => s + b.amountCents, 0);
    const avgProductivityPct =
      employeeDetailsRaw.length > 0
        ? Math.round(
            employeeDetailsRaw.reduce((s, e) => s + e.targetCompletionPct, 0) /
              employeeDetailsRaw.length,
          )
        : 0;
    const avgAttendancePct =
      employeeDetailsRaw.length > 0
        ? Math.round(
            employeeDetailsRaw.reduce((s, e) => s + e.attendancePct, 0) / employeeDetailsRaw.length,
          )
        : 0;

    const selectedEmpObj = filters.employeeId
      ? employees.find((e) => e.id === filters.employeeId)
      : null;

    const reportId = `RPT-${toKey.replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const narrativeSummary = `${employees.length} active employee(s) recorded ${formatMinutesAsHoursMinutes(totals.netWorkMinutes)} net working time (${formatMinutesAsHoursMinutes(totals.activeMinutes)} active, ${formatMinutesAsHoursMinutes(totals.idleMinutes)} idle, ${formatMinutesAsHoursMinutes(totals.breakMinutes)} approved break) from ${fromKey} to ${toKey}. Average target productivity is ${avgProductivityPct}% with ${avgAttendancePct}% attendance compliance and ${completedTasks} completed goal(s).`;

    return {
      reportId,
      type,
      scope: actorMeta?.scope ?? 'ADMIN',
      reportTitle:
        actorMeta?.scope === 'EMPLOYEE'
          ? `Personal ${REPORT_CATEGORY_LABELS[type] ?? 'Workforce Report'}`
          : `${REPORT_CATEGORY_LABELS[type] ?? 'Workforce Report'}`,
      categoryLabel: REPORT_CATEGORY_LABELS[type] ?? type.toUpperCase(),
      organizationName: org?.name ?? 'Tekzow Organization',
      generatedAt: new Date().toISOString(),
      generatedByAdmin: {
        name: actorMeta?.name ?? 'Administrator',
        email: actorMeta?.email ?? '',
      },
      timezone: tz,
      range: { from: fromKey, to: toKey },
      filters: {
        department: filters.department || null,
        employeeId: filters.employeeId || null,
        employeeLabel: selectedEmpObj
          ? `${selectedEmpObj.fullName} (${selectedEmpObj.employeeCode})`
          : null,
      },
      executiveSummary: {
        totalEmployees: employees.length,
        totalWorkingMinutes: totals.netWorkMinutes,
        totalActiveMinutes: totals.activeMinutes,
        totalIdleMinutes: totals.idleMinutes,
        totalBreakMinutes: totals.breakMinutes,
        totalElapsedMinutes: totals.totalMinutes,
        avgProductivityPct,
        attendancePct: avgAttendancePct,
        completedTasks,
        pendingTasks,
        totalKeyboardCount: totals.keyboardCount,
        totalMouseClickCount: totals.mouseClickCount,
        totalBonusesPaidCents,
        bonusCurrency: paidBonuses[0]?.currency ?? 'INR',
        dataQualityFlagCount: dqIssues.length + rows.filter((r) => r.hasDataQualityWarning).length,
        narrativeSummary,
      },
      rows,
      employeeDetails: employeeDetailsRaw,
      sessionsAndBreaks,
      dailyBreakdown,
      weeklyBreakdown,
      monthlyBreakdown,
      departmentComparison,
      teamPerformance: teamPerformanceRaw,
      rankings: {
        dailyTop: dailyTop.length > 0 ? dailyTop : overallTop,
        weeklyTop: weeklyTop.length > 0 ? weeklyTop : overallTop,
        overallTop,
      },
      goalsRecords: goals.map((g) => ({
        title: g.title,
        employeeCode: g.employee.employeeCode,
        employeeName: g.employee.fullName,
        status: g.status,
        progressPct: g.progressPct,
        deadlineAt: g.deadlineAt?.toISOString() ?? null,
        completedAt: g.completedAt?.toISOString() ?? null,
      })),
      bonusRecords: bonuses.map((b) => ({
        transactionCode: b.transactionCode,
        employeeCode: b.employee.employeeCode,
        employeeName: b.employee.fullName,
        category: b.category,
        amountCents: b.amountCents,
        currency: b.currency,
        paymentStatus: b.paymentStatus,
        reason: b.reason,
        paidAt: b.paidAt?.toISOString() ?? null,
        createdAt: b.createdAt.toISOString(),
      })),
      dataQualityIssues: dqIssues.map((dq) => ({
        detectedAt: dq.detectedAt.toISOString(),
        employeeCode: dq.employee?.employeeCode ?? 'SYS',
        employeeName: dq.employee?.fullName ?? 'System',
        issueType: dq.issueType,
        severity: dq.severity,
        status: dq.status,
        title: dq.title,
        description: dq.explanation,
      })),
      totals,
    };
  }

  async generateReportData(
    organizationId: string,
    type: ReportType,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
  ) {
    return this.generateComprehensiveReport(organizationId, type, filters);
  }

  private buildPrimaryCsv(report: ComprehensiveReportPayload): string {
    const empMap = new Map(report.employeeDetails.map((e) => [e.employeeId, e]));
    const headers = [
      'Report ID',
      'Date',
      'Employee Code',
      'Full Name',
      'Department',
      'Designation',
      'First Login',
      'Last Logout',
      'Elapsed (min)',
      'Break (min)',
      'Net Work (min)',
      'Active (min)',
      'Idle (min)',
      'Unclassified (min)',
      'Keyboard Count',
      'Mouse Clicks',
      'Mouse Movements',
      'Target (min)',
      'Target Completion (%)',
      'Goals Completed',
      'Goals Pending',
      'Rank',
      'Productivity Score',
      'Bonuses Paid',
      'Data Quality Warning',
    ];

    const dataRows =
      report.rows.length > 0
        ? report.rows.map((r) => {
            const ed = empMap.get(r.employeeId);
            return [
              report.reportId,
              r.date,
              r.employeeCode,
              r.fullName,
              r.department,
              r.designation,
              ed?.firstLoginAt ?? '',
              ed?.lastLogoutAt ?? '',
              r.totalMinutes,
              r.breakMinutes,
              r.netWorkMinutes,
              r.activeMinutes,
              r.idleMinutes,
              r.unclassifiedMinutes,
              r.keyboardCount,
              r.mouseClickCount,
              r.mouseMovementCount,
              r.targetMinutes,
              r.completionPct,
              ed?.completedGoals ?? 0,
              ed?.pendingGoals ?? 0,
              ed?.rankingPosition ?? '',
              ed?.productivityScore ?? '',
              ed ? (ed.bonusesPaidCents / 100).toFixed(2) : '0.00',
              r.hasDataQualityWarning ? 'YES' : 'NO',
            ];
          })
        : report.employeeDetails.map((ed) => [
            report.reportId,
            report.range.from,
            ed.employeeCode,
            ed.fullName,
            ed.department,
            ed.designation,
            ed.firstLoginAt ?? '',
            ed.lastLogoutAt ?? '',
            ed.netWorkMinutes + ed.breakMinutes,
            ed.breakMinutes,
            ed.netWorkMinutes,
            ed.activeMinutes,
            ed.idleMinutes,
            0,
            ed.keyboardCount,
            ed.mouseClickCount,
            0,
            0,
            ed.targetCompletionPct,
            ed.completedGoals,
            ed.pendingGoals,
            ed.rankingPosition ?? '',
            ed.productivityScore,
            (ed.bonusesPaidCents / 100).toFixed(2),
            ed.warningDays > 0 ? 'YES' : 'NO',
          ]);

    return toCsv(headers, dataRows);
  }

  async exportCsv(
    actor: AuthenticatedUserContext,
    type: ReportType,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ): Promise<{ filename: string; content: string; recordCount: number; reportId: string }> {
    const scope = actor.role === UserRole.EMPLOYEE ? 'EMPLOYEE' : 'ADMIN';
    const report = await this.generateComprehensiveReport(actor.organizationId, type, filters, {
      name: actor.fullName,
      email: actor.email,
      scope,
    });
    const content = this.buildPrimaryCsv(report);
    const recordCount = report.rows.length || report.employeeDetails.length;

    await this.recordExportAudit(actor, type, 'CSV', report.reportId, report.range, recordCount, meta);

    return {
      filename: `tekzow-${type}-report-${report.range.from}-to-${report.range.to}.csv`,
      content,
      recordCount,
      reportId: report.reportId,
    };
  }

  async exportExcel(
    actor: AuthenticatedUserContext,
    type: ReportType,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ): Promise<{ filename: string; content: string; recordCount: number; reportId: string }> {
    const scope = actor.role === UserRole.EMPLOYEE ? 'EMPLOYEE' : 'ADMIN';
    const report = await this.generateComprehensiveReport(actor.organizationId, type, filters, {
      name: actor.fullName,
      email: actor.email,
      scope,
    });

    const xmlEscape = (v: string | number | boolean | null | undefined) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const buildSheet = (
      name: string,
      headers: string[],
      rows: Array<Array<string | number | boolean | null | undefined>>,
    ) => {
      const headerXml = `<Row>${headers
        .map((h) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
        .join('')}</Row>`;
      const rowsXml = rows
        .map(
          (r) =>
            `<Row>${r
              .map((cell) => {
                const isNum = typeof cell === 'number' && Number.isFinite(cell);
                return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${xmlEscape(cell)}</Data></Cell>`;
              })
              .join('')}</Row>`,
        )
        .join('');
      return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${headerXml}${rowsXml}</Table></Worksheet>`;
    };

    const es = report.executiveSummary;
    const summarySheet = buildSheet(
      'Summary',
      ['Metric', 'Value'],
      [
        ['Report ID', report.reportId],
        ['Organization', report.organizationName],
        ['Category', report.categoryLabel],
        ['Date Range', `${report.range.from} to ${report.range.to} (${report.timezone})`],
        ['Total Employees', es.totalEmployees],
        ['Total Working (min)', es.totalWorkingMinutes],
        ['Total Active (min)', es.totalActiveMinutes],
        ['Total Idle (min)', es.totalIdleMinutes],
        ['Total Break (min)', es.totalBreakMinutes],
        ['Avg Productivity (%)', es.avgProductivityPct],
        ['Attendance (%)', es.attendancePct],
      ],
    );

    const dailySheet = buildSheet(
      'Daily Records',
      [
        'Date',
        'Employee Code',
        'Employee Name',
        'Department',
        'Total (min)',
        'Break (min)',
        'Net Work (min)',
        'Active (min)',
        'Idle (min)',
        'Target (min)',
        'Completion %',
      ],
      report.rows.map((r) => [
        r.date,
        r.employeeCode,
        r.fullName,
        r.department,
        r.totalMinutes,
        r.breakMinutes,
        r.netWorkMinutes,
        r.activeMinutes,
        r.idleMinutes,
        r.targetMinutes,
        r.completionPct,
      ]),
    );

    const empSheet = buildSheet(
      'Employees',
      [
        'Employee Code',
        'Full Name',
        'Department',
        'Days Attended',
        'Net Work (min)',
        'Active (min)',
        'Idle (min)',
        'Break (min)',
        'Target Completion %',
        'Attendance %',
      ],
      report.employeeDetails.map((e) => [
        e.employeeCode,
        e.fullName,
        e.department,
        e.daysAttended,
        e.netWorkMinutes,
        e.activeMinutes,
        e.idleMinutes,
        e.breakMinutes,
        e.targetCompletionPct,
        e.attendancePct,
      ]),
    );

    const workbook = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="hdr"><Font ss:Bold="1"/></Style>
 </Styles>
 ${summarySheet}
 ${dailySheet}
 ${empSheet}
</Workbook>`;

    const recordCount = report.rows.length || report.employeeDetails.length;
    await this.recordExportAudit(actor, type, 'EXCEL', report.reportId, report.range, recordCount, meta);

    return {
      filename: `tekzow-${type}-report-${report.range.from}-to-${report.range.to}.xls`,
      content: workbook,
      recordCount,
      reportId: report.reportId,
    };
  }

  async exportCsvZipBundle(
    actor: AuthenticatedUserContext,
    type: ReportType,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ): Promise<{ filename: string; buffer: Buffer; recordCount: number; reportId: string }> {
    const scope = actor.role === UserRole.EMPLOYEE ? 'EMPLOYEE' : 'ADMIN';
    const report = await this.generateComprehensiveReport(actor.organizationId, type, filters, {
      name: actor.fullName,
      email: actor.email,
      scope,
    });

    const es = report.executiveSummary;
    const summaryCsv = toCsv(
      ['Metric', 'Value'],
      [
        ['Report ID', report.reportId],
        ['Organization', report.organizationName],
        ['Category', report.categoryLabel],
        ['Date Range', `${report.range.from} to ${report.range.to} (${report.timezone})`],
        ['Generated At', report.generatedAt],
        ['Generated By', `${report.generatedByAdmin.name} (${report.generatedByAdmin.email})`],
        ['Department Filter', report.filters.department ?? 'All Departments'],
        ['Employee Filter', report.filters.employeeLabel ?? 'All Employees'],
        ['Total Employees', es.totalEmployees],
        ['Total Working (min)', es.totalWorkingMinutes],
        ['Total Active (min)', es.totalActiveMinutes],
        ['Total Idle (min)', es.totalIdleMinutes],
        ['Total Break (min)', es.totalBreakMinutes],
        ['Avg Productivity (%)', es.avgProductivityPct],
        ['Attendance (%)', es.attendancePct],
        ['Completed Tasks/Goals', es.completedTasks],
        ['Pending Tasks/Goals', es.pendingTasks],
        ['Bonuses Paid', `${es.bonusCurrency} ${(es.totalBonusesPaidCents / 100).toFixed(2)}`],
        ['Data Quality Flags', es.dataQualityFlagCount],
      ],
    );

    const employeesCsv = toCsv(
      [
        'Employee Code', 'Full Name', 'Email', 'Department', 'Designation',
        'Days Attended', 'Attendance %', 'First Login', 'Last Logout',
        'Net Work (min)', 'Active (min)', 'Idle (min)', 'Break (min)', 'Break Count',
        'Keyboard Count', 'Mouse Clicks', 'Target Completion %',
        'Completed Goals', 'Pending Goals', 'Rank', 'Productivity Score', 'Bonuses Paid',
      ],
      report.employeeDetails.map((e) => [
        e.employeeCode, e.fullName, e.email, e.department, e.designation,
        e.daysAttended, e.attendancePct, e.firstLoginAt ?? '', e.lastLogoutAt ?? '',
        e.netWorkMinutes, e.activeMinutes, e.idleMinutes, e.breakMinutes, e.breakCount,
        e.keyboardCount, e.mouseClickCount, e.targetCompletionPct,
        e.completedGoals, e.pendingGoals, e.rankingPosition ?? '', e.productivityScore,
        (e.bonusesPaidCents / 100).toFixed(2),
      ]),
    );

    const dailyCsv = this.buildPrimaryCsv(report);

    const sessionsCsv = toCsv(
      [
        'Session ID', 'Date', 'Employee Code', 'Employee Name', 'Department', 'Status',
        'Clock In', 'Clock Out', 'Net Work (sec)', 'Break (sec)', 'Active (sec)', 'Idle (sec)', 'Break History',
      ],
      report.sessionsAndBreaks.map((s) => [
        s.sessionId, s.date, s.employeeCode, s.employeeName, s.department, s.status,
        s.clockInAt, s.clockOutAt ?? '', s.netWorkSeconds, s.breakSeconds,
        s.activeSeconds, s.idleSeconds, s.breakDetails,
      ]),
    );

    const goalsCsv = toCsv(
      ['Goal Title', 'Employee Code', 'Employee Name', 'Status', 'Progress %', 'Deadline', 'Completed At'],
      report.goalsRecords.map((g) => [
        g.title, g.employeeCode, g.employeeName, g.status, g.progressPct, g.deadlineAt ?? '', g.completedAt ?? '',
      ]),
    );

    const teamsRankingsCsv = toCsv(
      ['Rank', 'Type', 'Name', 'Code / Members', 'Active (min)', 'Score', 'Reasons'],
      [
        ...report.teamPerformance.map((t) => [
          t.rank, 'TEAM', t.teamName, t.memberNames, t.combinedActiveMinutes, t.productivityScore, `${t.completedGoals} goals completed`,
        ]),
        ...report.rankings.overallTop.map((r) => [
          r.rank, 'EMPLOYEE', r.fullName, r.employeeCode, r.activeMinutes, r.score, r.reasons,
        ]),
      ],
    );

    const bonusesCsv = toCsv(
      ['Transaction Code', 'Employee Code', 'Employee Name', 'Category', 'Currency', 'Amount', 'Status', 'Reason', 'Paid At'],
      report.bonusRecords.map((b) => [
        b.transactionCode, b.employeeCode, b.employeeName, b.category, b.currency,
        (b.amountCents / 100).toFixed(2), b.paymentStatus, b.reason ?? '', b.paidAt ?? b.createdAt,
      ]),
    );

    const dqCsv = toCsv(
      ['Detected At', 'Employee Code', 'Employee Name', 'Issue Type', 'Severity', 'Status', 'Title', 'Explanation'],
      report.dataQualityIssues.map((dq) => [
        dq.detectedAt, dq.employeeCode, dq.employeeName, dq.issueType, dq.severity, dq.status, dq.title, dq.description,
      ]),
    );

    const zipBuffer = buildZipArchive([
      { name: '01-executive-summary.csv', content: summaryCsv },
      { name: '02-employee-summary.csv', content: employeesCsv },
      { name: '03-datewise-activity-records.csv', content: dailyCsv },
      { name: '04-attendance-sessions-breaks.csv', content: sessionsCsv },
      { name: '05-goals-tasks.csv', content: goalsCsv },
      { name: '06-teams-and-rankings.csv', content: teamsRankingsCsv },
      { name: '07-bonus-transactions.csv', content: bonusesCsv },
      { name: '08-data-quality-anomalies.csv', content: dqCsv },
    ]);

    const recordCount =
      report.rows.length + report.sessionsAndBreaks.length + report.employeeDetails.length;
    await this.recordExportAudit(actor, type, 'CSV_ZIP', report.reportId, report.range, recordCount, meta);

    return {
      filename: `tekzow-${type}-complete-datasets-${report.range.from}-to-${report.range.to}.zip`,
      buffer: zipBuffer,
      recordCount,
      reportId: report.reportId,
    };
  }

  async exportPdf(
    actor: AuthenticatedUserContext,
    type: ReportType,
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ): Promise<{ filename: string; buffer: Buffer; recordCount: number; reportId: string }> {
    const scope = actor.role === UserRole.EMPLOYEE ? 'EMPLOYEE' : 'ADMIN';
    const report = await this.generateComprehensiveReport(actor.organizationId, type, filters, {
      name: actor.fullName,
      email: actor.email,
      scope,
    });
    const buffer = await buildCorporateReportPdf(report);
    const recordCount = report.rows.length || report.employeeDetails.length;

    await this.recordExportAudit(actor, type, 'PDF', report.reportId, report.range, recordCount, meta);

    return {
      filename: `tekzow-${type}-corporate-report-${report.range.from}-to-${report.range.to}.pdf`,
      buffer,
      recordCount,
      reportId: report.reportId,
    };
  }

  private async recordExportAudit(
    actor: AuthenticatedUserContext,
    type: ReportType,
    format: 'CSV' | 'CSV_ZIP' | 'PDF' | 'EXCEL',
    reportId: string,
    range: { from: string; to: string },
    rowCount: number,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: `REPORT_EXPORTED_${format}`,
      entityType: 'report',
      details: { reportId, type, format, range, rowCount },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.notificationsService.create({
      organizationId: actor.organizationId,
      recipientUserId: actor.userId,
      type: NotificationType.REPORT_GENERATED,
      title: `${type.toUpperCase()} ${format} report generated (${reportId})`,
      message: `Exported ${rowCount} records for ${range.from} to ${range.to}.`,
      entityType: 'report',
    });
  }
}
