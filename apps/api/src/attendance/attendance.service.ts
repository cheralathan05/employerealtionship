import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EmployeeStatus, UserRole } from '@prisma/client';
import { calculateTargetCompletionPct, toLocalDateKey } from '@tekzow/shared';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrganizationAttendance(
    organizationId: string,
    query: { from?: string; to?: string; department?: string; employeeId?: string },
  ) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const todayKey = toLocalDateKey(new Date(), tz);
    const toKey = query.to || todayKey;
    const fromKey =
      query.from || toLocalDateKey(new Date(Date.now() - 6 * 24 * 3600 * 1000), tz);

    const fromDate = new Date(`${fromKey}T00:00:00.000Z`);
    const toDate = new Date(`${toKey}T23:59:59.999Z`);

    const [employees, summaries, sessions] = await this.prisma.$transaction([
      this.prisma.employee.findMany({
        where: {
          organizationId,
          status: EmployeeStatus.ACTIVE,
          ...(query.department ? { department: query.department } : {}),
          ...(query.employeeId ? { id: query.employeeId } : {}),
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.dailySummary.findMany({
        where: {
          organizationId,
          summaryDate: { gte: fromDate, lte: toDate },
          ...(query.employeeId ? { employeeId: query.employeeId } : {}),
          ...(query.department ? { employee: { department: query.department } } : {}),
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              department: true,
              designation: true,
              dailyTargetMinutes: true,
            },
          },
        },
        orderBy: [{ summaryDate: 'desc' }, { employee: { fullName: 'asc' } }],
      }),
      this.prisma.workSession.findMany({
        where: {
          organizationId,
          clockInAt: {
            gte: new Date(fromDate.getTime() - 24 * 3600 * 1000),
            lte: new Date(toDate.getTime() + 24 * 3600 * 1000),
          },
          ...(query.employeeId ? { employeeId: query.employeeId } : {}),
          ...(query.department ? { employee: { department: query.department } } : {}),
        },
        include: {
          breaks: { orderBy: { startedAt: 'asc' } },
        },
        orderBy: { clockInAt: 'asc' },
      }),
    ]);

    const records = summaries.map((s) => {
      const dateStr = s.summaryDate.toISOString().slice(0, 10);
      const daySessions = sessions.filter(
        (sess) =>
          sess.employeeId === s.employeeId && toLocalDateKey(sess.clockInAt, tz) === dateStr,
      );
      const firstClockIn = daySessions[0]?.clockInAt ?? null;
      const lastClockOut =
        daySessions[daySessions.length - 1]?.clockOutAt ?? null;
      const hasOpenOrIncomplete = daySessions.some(
        (sess) => !sess.clockOutAt || sess.status === 'INTERRUPTED' || sess.hasDataQualityWarning,
      );

      let attendanceState: 'PRESENT' | 'PARTIAL' | 'INCOMPLETE' = 'PRESENT';
      if (hasOpenOrIncomplete) {
        attendanceState = 'INCOMPLETE';
      } else if (s.netWorkMinutes < Math.round(s.targetMinutes * 0.75)) {
        attendanceState = 'PARTIAL';
      }

      return {
        id: s.id,
        date: dateStr,
        employeeId: s.employeeId,
        employeeCode: s.employee.employeeCode,
        fullName: s.employee.fullName,
        department: s.employee.department,
        designation: s.employee.designation,
        firstClockInAt: firstClockIn?.toISOString() ?? null,
        lastClockOutAt: lastClockOut?.toISOString() ?? null,
        sessionsCount: daySessions.length,
        breaksCount: daySessions.reduce((acc, sess) => acc + sess.breaks.length, 0),
        totalMinutes: s.totalMinutes,
        breakMinutes: s.breakMinutes,
        netWorkMinutes: s.netWorkMinutes,
        activeMinutes: s.activeMinutes,
        idleMinutes: s.idleMinutes,
        targetMinutes: s.targetMinutes,
        targetCompletionPct: calculateTargetCompletionPct(s.netWorkMinutes, s.targetMinutes),
        attendanceState,
        hasDataQualityWarning: s.hasDataQualityWarning,
      };
    });

    return {
      records,
      employees: employees.map((e) => ({
        id: e.id,
        fullName: e.fullName,
        employeeCode: e.employeeCode,
        department: e.department,
      })),
      range: { from: fromKey, to: toKey },
      timezone: tz,
    };
  }

  async getEmployeeAttendance(
    employeeId: string,
    actor: AuthenticatedUserContext,
    query: { from?: string; to?: string },
  ) {
    if (actor.role === UserRole.EMPLOYEE && actor.employeeId !== employeeId) {
      throw new ForbiddenException('You can only view your own attendance history');
    }
    const exists = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId: actor.organizationId },
    });
    if (!exists) {
      throw new NotFoundException('Employee not found');
    }
    return this.getOrganizationAttendance(actor.organizationId, {
      ...query,
      employeeId,
    });
  }
}
