import { Injectable } from '@nestjs/common';
import { calculateTargetCompletionPct, toLocalDateKey } from '@tekzow/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPeriodAnalytics(
    organizationId: string,
    period: 'daily' | 'weekly' | 'monthly',
    filters: { from?: string; to?: string; department?: string; employeeId?: string },
  ) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const todayKey = toLocalDateKey(new Date(), tz);

    const defaultLookbackDays = period === 'daily' ? 6 : period === 'weekly' ? 27 : 89;
    const toKey = filters.to || todayKey;
    const fromKey =
      filters.from ||
      toLocalDateKey(new Date(Date.now() - defaultLookbackDays * 24 * 3600 * 1000), tz);

    const fromDate = new Date(`${fromKey}T00:00:00.000Z`);
    const toDate = new Date(`${toKey}T23:59:59.999Z`);

    const summaries = await this.prisma.dailySummary.findMany({
      where: {
        organizationId,
        summaryDate: { gte: fromDate, lte: toDate },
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
            dailyTargetMinutes: true,
            weeklyTargetMinutes: true,
          },
        },
      },
      orderBy: { summaryDate: 'asc' },
    });

    const bucketMap = new Map<
      string,
      {
        label: string;
        totalMinutes: number;
        breakMinutes: number;
        netWorkMinutes: number;
        activeMinutes: number;
        idleMinutes: number;
        unclassifiedMinutes: number;
        targetMinutes: number;
        keyboardCount: number;
        mouseClickCount: number;
        mouseMovementCount: number;
      }
    >();

    const deptMap = new Map<
      string,
      {
        department: string;
        employeeIds: Set<string>;
        netWorkMinutes: number;
        activeMinutes: number;
        idleMinutes: number;
        targetMinutes: number;
      }
    >();

    const empMap = new Map<
      string,
      {
        employeeId: string;
        employeeCode: string;
        fullName: string;
        department: string;
        daysPresent: number;
        netWorkMinutes: number;
        targetMinutes: number;
      }
    >();

    for (const s of summaries) {
      const dateStr = s.summaryDate.toISOString().slice(0, 10);
      let label = dateStr;
      if (period === 'weekly') {
        const d = new Date(`${dateStr}T00:00:00.000Z`);
        const day = d.getUTCDay();
        const mondayOffset = day === 0 ? -6 : 1 - day;
        const monday = new Date(d.getTime() + mondayOffset * 86400000);
        label = `Wk ${monday.toISOString().slice(0, 10)}`;
      } else if (period === 'monthly') {
        label = dateStr.slice(0, 7);
      }

      const bucket = bucketMap.get(label) ?? {
        label,
        totalMinutes: 0,
        breakMinutes: 0,
        netWorkMinutes: 0,
        activeMinutes: 0,
        idleMinutes: 0,
        unclassifiedMinutes: 0,
        targetMinutes: 0,
        keyboardCount: 0,
        mouseClickCount: 0,
        mouseMovementCount: 0,
      };
      bucket.totalMinutes += s.totalMinutes;
      bucket.breakMinutes += s.breakMinutes;
      bucket.netWorkMinutes += s.netWorkMinutes;
      bucket.activeMinutes += s.activeMinutes;
      bucket.idleMinutes += s.idleMinutes;
      bucket.unclassifiedMinutes += s.unclassifiedMinutes;
      bucket.targetMinutes += s.targetMinutes;
      bucket.keyboardCount += s.keyboardCount;
      bucket.mouseClickCount += s.mouseClickCount;
      bucket.mouseMovementCount += s.mouseMovementCount;
      bucketMap.set(label, bucket);

      const dept = s.employee.department;
      const dEntry = deptMap.get(dept) ?? {
        department: dept,
        employeeIds: new Set<string>(),
        netWorkMinutes: 0,
        activeMinutes: 0,
        idleMinutes: 0,
        targetMinutes: 0,
      };
      dEntry.employeeIds.add(s.employeeId);
      dEntry.netWorkMinutes += s.netWorkMinutes;
      dEntry.activeMinutes += s.activeMinutes;
      dEntry.idleMinutes += s.idleMinutes;
      dEntry.targetMinutes += s.targetMinutes;
      deptMap.set(dept, dEntry);

      const eEntry = empMap.get(s.employeeId) ?? {
        employeeId: s.employeeId,
        employeeCode: s.employee.employeeCode,
        fullName: s.employee.fullName,
        department: s.employee.department,
        daysPresent: 0,
        netWorkMinutes: 0,
        targetMinutes: 0,
      };
      if (s.totalMinutes > 0) eEntry.daysPresent += 1;
      eEntry.netWorkMinutes += s.netWorkMinutes;
      eEntry.targetMinutes += s.targetMinutes;
      empMap.set(s.employeeId, eEntry);
    }

    const series = Array.from(bucketMap.values()).map((b) => ({
      ...b,
      netWorkHours: Math.round((b.netWorkMinutes / 60) * 100) / 100,
      activeHours: Math.round((b.activeMinutes / 60) * 100) / 100,
      idleHours: Math.round((b.idleMinutes / 60) * 100) / 100,
      targetHours: Math.round((b.targetMinutes / 60) * 100) / 100,
      completionPct: calculateTargetCompletionPct(b.netWorkMinutes, b.targetMinutes),
    }));

    const departmentComparison = Array.from(deptMap.values()).map((d) => ({
      department: d.department,
      employeesCount: d.employeeIds.size,
      netWorkHours: Math.round((d.netWorkMinutes / 60) * 100) / 100,
      activeHours: Math.round((d.activeMinutes / 60) * 100) / 100,
      idleHours: Math.round((d.idleMinutes / 60) * 100) / 100,
      completionPct: calculateTargetCompletionPct(d.netWorkMinutes, d.targetMinutes),
    }));

    const targetDistribution = {
      above100: 0,
      from80To99: 0,
      from50To79: 0,
      below50: 0,
    };
    const employeeConsistency = Array.from(empMap.values()).map((e) => {
      const completionPct = calculateTargetCompletionPct(e.netWorkMinutes, e.targetMinutes);
      if (completionPct >= 100) targetDistribution.above100 += 1;
      else if (completionPct >= 80) targetDistribution.from80To99 += 1;
      else if (completionPct >= 50) targetDistribution.from50To79 += 1;
      else targetDistribution.below50 += 1;
      return {
        ...e,
        netWorkHours: Math.round((e.netWorkMinutes / 60) * 100) / 100,
        completionPct,
      };
    });

    return {
      period,
      range: { from: fromKey, to: toKey },
      timezone: tz,
      series,
      departmentComparison,
      targetDistribution,
      employeeConsistency,
    };
  }
}
