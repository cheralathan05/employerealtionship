import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CorrectionStatus,
  EmployeeStatus,
  Prisma,
  SessionStatus,
  UserRole,
} from '@prisma/client';
import {
  calculateBreakSeconds,
  calculateElapsedSeconds,
  calculateNetWorkingSeconds,
  calculateSessionMetrics,
  calculateTargetCompletionPct,
  classifyLiveEmployeeState,
  getLocalDayBoundsUtc,
  toLocalDateKey,
} from '@tekzow/shared';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';

export interface AttendanceShift {
  id: string;
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  graceMinutes: number;
  earlyDepartureGraceMinutes: number;
}

export interface AttendanceHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface AttendanceConfig {
  shifts: AttendanceShift[];
  defaultShiftId: string;
  graceMinutes: number;
  earlyDepartureGraceMinutes: number;
  weeklyOffDays: number[]; // 0 = Sun .. 6 = Sat
  holidays: AttendanceHoliday[];
  employeeShiftMap: Record<string, string>;
}

const DEFAULT_ATTENDANCE_CONFIG: AttendanceConfig = {
  shifts: [
    {
      id: 'shift-standard',
      name: 'Standard Day Shift',
      startTime: '09:00',
      endTime: '18:00',
      graceMinutes: 15,
      earlyDepartureGraceMinutes: 15,
    },
  ],
  defaultShiftId: 'shift-standard',
  graceMinutes: 15,
  earlyDepartureGraceMinutes: 15,
  weeklyOffDays: [0, 6],
  holidays: [],
  employeeShiftMap: {},
};

function parseHmToMinutes(hm: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hm ?? '').trim());
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return h * 60 + min;
}

function getLocalMinutesOfDay(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return h * 60 + m;
}

function getLocalWeekday(dateKey: string): number {
  const d = new Date(`${dateKey}T12:00:00.000Z`);
  return d.getUTCDay();
}

function normalizeConfig(raw: unknown): AttendanceConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<AttendanceConfig>) : {};
  const shifts =
    Array.isArray(obj.shifts) && obj.shifts.length > 0
      ? obj.shifts.map((s, idx) => ({
          id: String(s.id || `shift-${idx + 1}`),
          name: String(s.name || 'Shift'),
          startTime: /^\d{1,2}:\d{2}$/.test(String(s.startTime || '')) ? String(s.startTime) : '09:00',
          endTime: /^\d{1,2}:\d{2}$/.test(String(s.endTime || '')) ? String(s.endTime) : '18:00',
          graceMinutes: Math.max(0, Math.min(180, Number(s.graceMinutes ?? obj.graceMinutes ?? 15))),
          earlyDepartureGraceMinutes: Math.max(
            0,
            Math.min(180, Number(s.earlyDepartureGraceMinutes ?? obj.earlyDepartureGraceMinutes ?? 15)),
          ),
        }))
      : DEFAULT_ATTENDANCE_CONFIG.shifts;

  const defaultShiftId = shifts.some((s) => s.id === obj.defaultShiftId)
    ? String(obj.defaultShiftId)
    : shifts[0].id;

  const weeklyOffDays = Array.isArray(obj.weeklyOffDays)
    ? obj.weeklyOffDays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    : DEFAULT_ATTENDANCE_CONFIG.weeklyOffDays;

  const holidays = Array.isArray(obj.holidays)
    ? obj.holidays
        .filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(String(h.date)))
        .map((h) => ({ date: String(h.date), name: String(h.name || 'Holiday') }))
    : [];

  const employeeShiftMap =
    obj.employeeShiftMap && typeof obj.employeeShiftMap === 'object'
      ? Object.fromEntries(
          Object.entries(obj.employeeShiftMap).map(([k, v]) => [k, String(v)]),
        )
      : {};

  return {
    shifts,
    defaultShiftId,
    graceMinutes: Math.max(0, Math.min(180, Number(obj.graceMinutes ?? 15))),
    earlyDepartureGraceMinutes: Math.max(
      0,
      Math.min(180, Number(obj.earlyDepartureGraceMinutes ?? 15)),
    ),
    weeklyOffDays,
    holidays,
    employeeShiftMap,
  };
}

@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService) {}

  private async getAttendanceConfigRaw(organizationId: string): Promise<AttendanceConfig> {
    try {
      const rows = await this.prisma.$queryRaw<Array<{ attendance_config: unknown }>>`
        SELECT attendance_config FROM organization_settings WHERE organization_id = ${organizationId}::uuid LIMIT 1
      `;
      return normalizeConfig(rows[0]?.attendance_config);
    } catch {
      return DEFAULT_ATTENDANCE_CONFIG;
    }
  }

  private resolveShiftForEmployee(config: AttendanceConfig, employeeId: string): AttendanceShift {
    const mappedId = config.employeeShiftMap[employeeId] || config.defaultShiftId;
    return config.shifts.find((s) => s.id === mappedId) ?? config.shifts[0];
  }

  private hasOverlappingSessions(
    sessions: Array<{ clockInAt: Date; clockOutAt: Date | null }>,
    now: Date,
  ): boolean {
    if (sessions.length < 2) return false;
    const sorted = [...sessions].sort((a, b) => a.clockInAt.getTime() - b.clockInAt.getTime());
    for (let i = 1; i < sorted.length; i++) {
      const prevEnd = (sorted[i - 1].clockOutAt ?? now).getTime();
      if (sorted[i].clockInAt.getTime() < prevEnd) return true;
    }
    return false;
  }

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
      const lastClockOut = daySessions[daySessions.length - 1]?.clockOutAt ?? null;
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
        unclassifiedMinutes: s.unclassifiedMinutes,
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

  async getLiveAttendance(
    organizationId: string,
    query: { date?: string; department?: string; shiftId?: string; status?: string; search?: string },
  ) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const config = await this.getAttendanceConfigRaw(organizationId);
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const hbInterval = settings?.heartbeatIntervalSeconds ?? 30;
    const idleThreshold = settings?.idleThresholdSeconds ?? 300;
    const now = new Date();
    const todayKey = toLocalDateKey(now, tz);
    const dateKey =
      query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : todayKey;
    const bounds = getLocalDayBoundsUtc(dateKey, tz);
    const nowMinutesOfDay = getLocalMinutesOfDay(now, tz);
    const isToday = dateKey === todayKey;
    const isPastDate = dateKey < todayKey;
    const holiday = config.holidays.find((h) => h.date === dateKey) ?? null;
    const isWeeklyOff = config.weeklyOffDays.includes(getLocalWeekday(dateKey));

    const [employees, sessions, approvedLeaves, openIssues, pendingCorrections] =
      await this.prisma.$transaction([
        this.prisma.employee.findMany({
          where: {
            organizationId,
            status: EmployeeStatus.ACTIVE,
            ...(query.department ? { department: query.department } : {}),
          },
          include: {
            devices: {
              where: { isActive: true, revokedAt: null },
              orderBy: { lastSeenAt: 'desc' },
              take: 1,
            },
          },
          orderBy: { fullName: 'asc' },
        }),
        this.prisma.workSession.findMany({
          where: {
            organizationId,
            clockInAt: { lte: bounds.endUtc },
            OR: [{ clockOutAt: null }, { clockOutAt: { gte: bounds.startUtc } }],
          },
          include: {
            breaks: { orderBy: { startedAt: 'asc' } },
            activityEvents: { orderBy: { recordedAt: 'desc' } },
            device: true,
            corrections: { where: { status: CorrectionStatus.PENDING } },
          },
          orderBy: { clockInAt: 'asc' },
        }),
        this.prisma.employeeRequest.findMany({
          where: {
            organizationId,
            category: 'LEAVE',
            status: { in: ['RESOLVED', 'CLOSED'] },
            createdAt: {
              gte: new Date(bounds.startUtc.getTime() - 14 * 86400000),
              lte: bounds.endUtc,
            },
          },
        }),
        this.prisma.dataQualityIssue.findMany({
          where: { organizationId, status: { not: 'RESOLVED' } },
        }),
        this.prisma.sessionCorrection.findMany({
          where: { session: { organizationId }, status: CorrectionStatus.PENDING },
          include: { session: { select: { employeeId: true, clockInAt: true } } },
        }),
      ]);

    const leaveEmpIds = new Set(approvedLeaves.map((l) => l.employeeId));
    const sessionsByEmp = new Map<string, typeof sessions>();
    for (const s of sessions) {
      if (toLocalDateKey(s.clockInAt, tz) !== dateKey && s.clockOutAt !== null) continue;
      const arr = sessionsByEmp.get(s.employeeId) ?? [];
      arr.push(s);
      sessionsByEmp.set(s.employeeId, arr);
    }

    const rows = employees.map((emp) => {
      const shift = this.resolveShiftForEmployee(config, emp.id);
      const shiftStartMin = parseHmToMinutes(shift.startTime, 540);
      const shiftEndMin = parseHmToMinutes(shift.endTime, 1080);
      const empSessions = sessionsByEmp.get(emp.id) ?? [];
      const openSession = empSessions.find((s) => s.clockOutAt === null) ?? null;
      const firstSession = empSessions[0] ?? null;
      const lastSession = empSessions[empSessions.length - 1] ?? null;
      const firstClockIn = firstSession?.clockInAt ?? null;
      const lastClockOut = openSession ? null : (lastSession?.clockOutAt ?? null);

      let netWorkSeconds = 0;
      let activeSeconds = 0;
      let idleSeconds = 0;
      let breakSeconds = 0;
      let unverifiedSeconds = 0;

      for (const s of empSessions) {
        const ref = s.clockOutAt ?? (isToday ? now : bounds.endUtc);
        const metrics = calculateSessionMetrics({
          clockInAt: s.clockInAt,
          clockOutAt: s.clockOutAt,
          breaks: s.breaks.map((b) => ({ startedAt: b.startedAt, endedAt: b.endedAt })),
          buckets: s.activityEvents.map((e) => ({
            activeSeconds: e.activeSeconds,
            idleSeconds: e.idleSeconds,
            unclassifiedSeconds: e.unclassifiedSeconds,
            keyboardCount: e.keyboardCount,
            mouseClickCount: e.mouseClickCount,
            mouseMovementCount: e.mouseMovementCount,
          })),
          dailyTargetMinutes: emp.dailyTargetMinutes,
          referenceNow: ref,
        });
        netWorkSeconds += metrics.netWorkSeconds;
        activeSeconds += metrics.activeSeconds;
        idleSeconds += metrics.idleSeconds;
        breakSeconds += metrics.breakSeconds;
        unverifiedSeconds += metrics.unclassifiedSeconds;
      }

      const lateByMinutes =
        firstClockIn !== null
          ? Math.max(
              0,
              getLocalMinutesOfDay(firstClockIn, tz) - (shiftStartMin + shift.graceMinutes),
            )
          : 0;
      const earlyByMinutes =
        lastClockOut !== null && !openSession
          ? Math.max(
              0,
              shiftEndMin - shift.earlyDepartureGraceMinutes - getLocalMinutesOfDay(lastClockOut, tz),
            )
          : 0;

      const empIssues = openIssues.filter((i) => i.employeeId === emp.id);
      const empPendingCorr = pendingCorrections.filter((c) => c.session.employeeId === emp.id);
      const overlap = this.hasOverlappingSessions(empSessions, now);
      const missedClockOut = empSessions.some(
        (s) =>
          (s.clockOutAt === null && isPastDate) ||
          s.status === SessionStatus.INTERRUPTED,
      );
      const hasWarning = empSessions.some((s) => s.hasDataQualityWarning);
      const reviewReasons: string[] = [];
      if (missedClockOut) reviewReasons.push('Missed clock-out');
      if (overlap) reviewReasons.push('Overlapping sessions');
      if (empPendingCorr.length > 0) reviewReasons.push('Pending correction request');
      if (hasWarning || empIssues.length > 0) reviewReasons.push('Tracker / quality warning');
      const needsReview = reviewReasons.length > 0;

      // Activity status (strictly separate from attendance status)
      const latestDevice = openSession?.device ?? emp.devices[0] ?? null;
      const latestHb = openSession?.lastHeartbeatAt ?? latestDevice?.lastSeenAt ?? null;
      const hbAgeSec = latestHb ? (now.getTime() - latestHb.getTime()) / 1000 : Infinity;

      let activityStatus:
        | 'ACTIVE'
        | 'IDLE'
        | 'ON_BREAK'
        | 'UNVERIFIED'
        | 'DISCONNECTED'
        | 'NOT_CLOCKED_IN' = 'NOT_CLOCKED_IN';

      if (openSession) {
        const onBreak =
          openSession.status === SessionStatus.ON_BREAK ||
          openSession.breaks.some((b) => b.endedAt === null);
        if (onBreak) {
          activityStatus = 'ON_BREAK';
        } else if (hbAgeSec > hbInterval * 3) {
          activityStatus = 'DISCONNECTED';
        } else {
          const latestEvt = openSession.activityEvents[0] ?? null;
          const live = classifyLiveEmployeeState({
            hasOpenSession: true,
            sessionStatus: openSession.status,
            onBreak: false,
            clockInAt: openSession.clockInAt,
            lastInputAt: openSession.lastInputAt,
            lastHeartbeatAt: openSession.lastHeartbeatAt,
            latestBucketRecordedAt: latestEvt?.recordedAt ?? null,
            latestBucketActiveSeconds: latestEvt?.activeSeconds ?? 0,
            latestBucketIdleSeconds: latestEvt?.idleSeconds ?? 0,
            latestBucketUnclassifiedSeconds: latestEvt?.unclassifiedSeconds ?? 0,
            idleThresholdSeconds: idleThreshold,
            referenceNow: now,
          });
          activityStatus =
            live.status === 'UNCLASSIFIED'
              ? 'UNVERIFIED'
              : live.status === 'IDLE'
                ? 'IDLE'
                : 'ACTIVE';
        }
      }

      // Attendance status (an employee with a session is PRESENT even if idle or disconnected)
      const onApprovedLeave = leaveEmpIds.has(emp.id);
      let attendanceStatus:
        | 'PRESENT'
        | 'LATE'
        | 'ON_BREAK'
        | 'CLOCKED_OUT'
        | 'NOT_CLOCKED_IN'
        | 'ON_LEAVE'
        | 'ABSENT'
        | 'HOLIDAY'
        | 'WEEKLY_OFF'
        | 'NEEDS_REVIEW' = 'NOT_CLOCKED_IN';

      if (empSessions.length > 0) {
        if (openSession) {
          attendanceStatus =
            openSession.status === SessionStatus.ON_BREAK ||
            openSession.breaks.some((b) => b.endedAt === null)
              ? 'ON_BREAK'
              : lateByMinutes > 0
                ? 'LATE'
                : 'PRESENT';
        } else {
          attendanceStatus = 'CLOCKED_OUT';
        }
      } else if (onApprovedLeave) {
        attendanceStatus = 'ON_LEAVE';
      } else if (holiday) {
        attendanceStatus = 'HOLIDAY';
      } else if (isWeeklyOff) {
        attendanceStatus = 'WEEKLY_OFF';
      } else if (isPastDate || (isToday && nowMinutesOfDay > shiftEndMin)) {
        attendanceStatus = 'ABSENT';
      } else {
        attendanceStatus = 'NOT_CLOCKED_IN';
      }

      const shiftStarted = !isToday || nowMinutesOfDay >= shiftStartMin;

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        department: emp.department,
        designation: emp.designation,
        assignedShift: shift,
        clockInAt: firstClockIn?.toISOString() ?? null,
        clockOutAt: lastClockOut?.toISOString() ?? null,
        hasOpenSession: Boolean(openSession),
        sessionsCount: empSessions.length,
        attendanceStatus,
        activityStatus,
        netWorkSeconds,
        activeSeconds,
        idleSeconds,
        breakSeconds,
        unverifiedSeconds,
        lateByMinutes,
        earlyByMinutes,
        needsReview,
        reviewReasons,
        shiftStarted,
        onApprovedLeave,
        deviceName: latestDevice?.deviceName ?? null,
        lastHeartbeatAt: latestHb?.toISOString() ?? null,
      };
    });

    const summary = {
      totalEmployees: rows.length,
      presentToday: rows.filter((r) => r.sessionsCount > 0).length,
      notYetClockedIn: rows.filter(
        (r) =>
          r.sessionsCount === 0 &&
          !r.onApprovedLeave &&
          !holiday &&
          !isWeeklyOff &&
          r.shiftStarted,
      ).length,
      onBreak: rows.filter((r) => r.attendanceStatus === 'ON_BREAK').length,
      clockedOut: rows.filter((r) => r.attendanceStatus === 'CLOCKED_OUT').length,
      onApprovedLeave: rows.filter((r) => r.onApprovedLeave).length,
      needsReview: rows.filter((r) => r.needsReview).length,
    };

    const filtered = rows.filter((r) => {
      if (query.shiftId && r.assignedShift.id !== query.shiftId) return false;
      if (query.search) {
        const q = query.search.trim().toLowerCase();
        if (
          !r.fullName.toLowerCase().includes(q) &&
          !r.employeeCode.toLowerCase().includes(q) &&
          !r.department.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (query.status) {
        const s = query.status.toUpperCase();
        if (s === 'PRESENT_TODAY') return r.sessionsCount > 0;
        if (s === 'NOT_CLOCKED_IN')
          return r.sessionsCount === 0 && !r.onApprovedLeave && !holiday && !isWeeklyOff && r.shiftStarted;
        if (s === 'ON_BREAK') return r.attendanceStatus === 'ON_BREAK';
        if (s === 'CLOCKED_OUT') return r.attendanceStatus === 'CLOCKED_OUT';
        if (s === 'ON_LEAVE') return r.onApprovedLeave;
        if (s === 'NEEDS_REVIEW') return r.needsReview;
        if (s === 'LATE') return r.lateByMinutes > 0;
        return r.attendanceStatus === s || r.activityStatus === s;
      }
      return true;
    });

    const departments = Array.from(new Set(employees.map((e) => e.department))).sort();

    return {
      date: dateKey,
      timezone: tz,
      holiday,
      isWeeklyOff,
      summary,
      rows: filtered,
      departments,
      shifts: config.shifts,
      lastUpdatedAt: now.toISOString(),
    };
  }

  async getMonthlyCalendar(
    organizationId: string,
    query: { month?: string; department?: string; shiftId?: string; search?: string },
  ) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const config = await this.getAttendanceConfigRaw(organizationId);
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const now = new Date();
    const todayKey = toLocalDateKey(now, tz);
    const monthStr =
      query.month && /^\d{4}-\d{2}$/.test(query.month) ? query.month : todayKey.slice(0, 7);

    const [year, month] = monthStr.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dates: string[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      dates.push(`${monthStr}-${String(d).padStart(2, '0')}`);
    }

    const fromKey = dates[0];
    const toKey = dates[dates.length - 1];
    const fromBounds = getLocalDayBoundsUtc(fromKey, tz);
    const toBounds = getLocalDayBoundsUtc(toKey, tz);

    const [employees, summaries, sessions, approvedLeaves, corrections] =
      await this.prisma.$transaction([
        this.prisma.employee.findMany({
          where: {
            organizationId,
            status: EmployeeStatus.ACTIVE,
            ...(query.department ? { department: query.department } : {}),
          },
          orderBy: { fullName: 'asc' },
        }),
        this.prisma.dailySummary.findMany({
          where: {
            organizationId,
            summaryDate: {
              gte: new Date(`${fromKey}T00:00:00.000Z`),
              lte: new Date(`${toKey}T23:59:59.999Z`),
            },
          },
        }),
        this.prisma.workSession.findMany({
          where: {
            organizationId,
            clockInAt: { gte: fromBounds.startUtc, lte: toBounds.endUtc },
          },
          include: { corrections: true },
          orderBy: { clockInAt: 'asc' },
        }),
        this.prisma.employeeRequest.findMany({
          where: {
            organizationId,
            category: 'LEAVE',
            status: { in: ['RESOLVED', 'CLOSED'] },
            createdAt: { gte: fromBounds.startUtc, lte: toBounds.endUtc },
          },
        }),
        this.prisma.sessionCorrection.findMany({
          where: { session: { organizationId }, createdAt: { gte: fromBounds.startUtc, lte: toBounds.endUtc } },
          select: { id: true, status: true, session: { select: { employeeId: true, clockInAt: true } } },
        }),
      ]);

    const holidayMap = new Map(config.holidays.map((h) => [h.date, h.name]));
    const leaveEmpIds = new Set(approvedLeaves.map((l) => l.employeeId));

    const employeeRows = employees
      .filter((emp) => {
        const shift = this.resolveShiftForEmployee(config, emp.id);
        if (query.shiftId && shift.id !== query.shiftId) return false;
        if (query.search) {
          const q = query.search.trim().toLowerCase();
          if (
            !emp.fullName.toLowerCase().includes(q) &&
            !emp.employeeCode.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .map((emp) => {
        const shift = this.resolveShiftForEmployee(config, emp.id);
        const shiftStartMin = parseHmToMinutes(shift.startTime, 540);
        const empSummaries = summaries.filter((s) => s.employeeId === emp.id);
        const empSessions = sessions.filter((s) => s.employeeId === emp.id);

        const days: Record<
          string,
          {
            status:
              | 'PRESENT'
              | 'LATE'
              | 'ABSENT'
              | 'APPROVED_LEAVE'
              | 'HOLIDAY'
              | 'WEEKLY_OFF'
              | 'PENDING_REVIEW'
              | 'UPCOMING';
            netWorkMinutes: number;
            activeMinutes: number;
            idleMinutes: number;
            breakMinutes: number;
            unverifiedMinutes: number;
            clockInAt: string | null;
            clockOutAt: string | null;
            hasCorrections: boolean;
          }
        > = {};

        for (const dKey of dates) {
          const sum = empSummaries.find((s) => s.summaryDate.toISOString().slice(0, 10) === dKey);
          const daySess = empSessions.filter((s) => toLocalDateKey(s.clockInAt, tz) === dKey);
          const firstIn = daySess[0]?.clockInAt ?? null;
          const lastOut = daySess[daySess.length - 1]?.clockOutAt ?? null;
          const hasPendingCorr = corrections.some(
            (c) =>
              c.session.employeeId === emp.id &&
              toLocalDateKey(c.session.clockInAt, tz) === dKey &&
              c.status === CorrectionStatus.PENDING,
          );
          const hasCorrections = daySess.some((s) => s.corrections.length > 0);
          const hasWarning =
            hasPendingCorr ||
            daySess.some(
              (s) =>
                s.hasDataQualityWarning ||
                s.status === SessionStatus.INTERRUPTED ||
                (s.clockOutAt === null && dKey < todayKey),
            );
          const isLate =
            firstIn !== null &&
            getLocalMinutesOfDay(firstIn, tz) > shiftStartMin + shift.graceMinutes;

          let status:
            | 'PRESENT'
            | 'LATE'
            | 'ABSENT'
            | 'APPROVED_LEAVE'
            | 'HOLIDAY'
            | 'WEEKLY_OFF'
            | 'PENDING_REVIEW'
            | 'UPCOMING' = 'UPCOMING';

          if (daySess.length > 0 || (sum && sum.totalMinutes > 0)) {
            if (hasPendingCorr) status = 'PENDING_REVIEW';
            else if (isLate) status = 'LATE';
            else status = 'PRESENT';
          } else if (holidayMap.has(dKey)) {
            status = 'HOLIDAY';
          } else if (config.weeklyOffDays.includes(getLocalWeekday(dKey))) {
            status = 'WEEKLY_OFF';
          } else if (leaveEmpIds.has(emp.id) && dKey <= todayKey) {
            status = 'APPROVED_LEAVE';
          } else if (dKey < todayKey) {
            status = 'ABSENT';
          } else {
            status = 'UPCOMING';
          }

          days[dKey] = {
            status,
            netWorkMinutes: sum?.netWorkMinutes ?? 0,
            activeMinutes: sum?.activeMinutes ?? 0,
            idleMinutes: sum?.idleMinutes ?? 0,
            breakMinutes: sum?.breakMinutes ?? 0,
            unverifiedMinutes: sum?.unclassifiedMinutes ?? 0,
            clockInAt: firstIn?.toISOString() ?? null,
            clockOutAt: lastOut?.toISOString() ?? null,
            hasCorrections,
          };
        }

        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          department: emp.department,
          assignedShift: shift,
          days,
        };
      });

    return {
      month: monthStr,
      timezone: tz,
      dates,
      holidays: config.holidays,
      weeklyOffDays: config.weeklyOffDays,
      employees: employeeRows,
    };
  }

  async getEmployeeDailyTimeline(
    organizationId: string,
    employeeId: string,
    dateKey: string,
  ) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new BadRequestException('Date must be YYYY-MM-DD');
    }
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        department: true,
        designation: true,
        dailyTargetMinutes: true,
      },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const config = await this.getAttendanceConfigRaw(organizationId);
    const tz = settings?.timezone ?? 'Asia/Kolkata';
    const bounds = getLocalDayBoundsUtc(dateKey, tz);

    const [sessions, issues] = await this.prisma.$transaction([
      this.prisma.workSession.findMany({
        where: {
          employeeId,
          clockInAt: { lte: bounds.endUtc },
          OR: [{ clockOutAt: null }, { clockOutAt: { gte: bounds.startUtc } }],
        },
        include: {
          device: { select: { id: true, deviceName: true, platform: true } },
          breaks: { orderBy: { startedAt: 'asc' } },
          activityEvents: { orderBy: { recordedAt: 'asc' } },
          corrections: {
            include: {
              requestedBy: { select: { fullName: true, email: true } },
              approvedBy: { select: { fullName: true, email: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { clockInAt: 'asc' },
      }),
      this.prisma.dataQualityIssue.findMany({
        where: {
          organizationId,
          employeeId,
          detectedAt: { gte: bounds.startUtc, lte: bounds.endUtc },
        },
        orderBy: { detectedAt: 'desc' },
      }),
    ]);

    const daySessions = sessions.filter((s) => toLocalDateKey(s.clockInAt, tz) === dateKey);

    return {
      date: dateKey,
      timezone: tz,
      employee,
      assignedShift: this.resolveShiftForEmployee(config, employeeId),
      sessions: daySessions,
      issues,
    };
  }

  async getReviewQueue(organizationId: string) {
    const [corrections, issues] = await this.prisma.$transaction([
      this.prisma.sessionCorrection.findMany({
        where: { session: { organizationId } },
        include: {
          requestedBy: { select: { id: true, fullName: true, email: true } },
          approvedBy: { select: { id: true, fullName: true, email: true } },
          session: {
            include: {
              employee: {
                select: {
                  id: true,
                  employeeCode: true,
                  fullName: true,
                  department: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.dataQualityIssue.findMany({
        where: { organizationId, status: { not: 'RESOLVED' } },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              department: true,
            },
          },
          session: {
            select: {
              id: true,
              clockInAt: true,
              clockOutAt: true,
              status: true,
              unclassifiedSeconds: true,
            },
          },
        },
        orderBy: { detectedAt: 'desc' },
        take: 100,
      }),
    ]);

    return {
      corrections,
      issues,
      pendingCount:
        corrections.filter((c) => c.status === CorrectionStatus.PENDING).length + issues.length,
    };
  }

  async decideCorrection(
    actor: AuthenticatedUserContext,
    correctionId: string,
    input: { decision: 'APPROVE' | 'REJECT'; reviewReason: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    if (!input.reviewReason || input.reviewReason.trim().length < 3) {
      throw new BadRequestException('A review reason of at least 3 characters is required');
    }
    const existing = await this.prisma.sessionCorrection.findFirst({
      where: { id: correctionId, session: { organizationId: actor.organizationId } },
      include: { session: { include: { breaks: true, activityEvents: true, employee: true } } },
    });
    if (!existing) throw new NotFoundException('Correction request not found');
    if (existing.status !== CorrectionStatus.PENDING) {
      throw new BadRequestException('Correction request has already been reviewed');
    }

    const now = new Date();
    const nextStatus =
      input.decision === 'APPROVE' ? CorrectionStatus.APPLIED : CorrectionStatus.REJECTED;

    const updated = await this.prisma.$transaction(async (tx) => {
      const corr = await tx.sessionCorrection.update({
        where: { id: correctionId },
        data: {
          status: nextStatus,
          approvedByUserId: actor.userId,
          reviewedAt: now,
        },
      });

      if (input.decision === 'APPROVE') {
        const nextIn = existing.correctedClockInAt ?? existing.session.clockInAt;
        const nextOut = existing.correctedClockOutAt ?? existing.session.clockOutAt;
        const metrics = calculateSessionMetrics({
          clockInAt: nextIn,
          clockOutAt: nextOut,
          breaks: existing.session.breaks.map((b) => ({
            startedAt: b.startedAt,
            endedAt: b.endedAt,
          })),
          buckets: existing.session.activityEvents.map((e) => ({
            activeSeconds: e.activeSeconds,
            idleSeconds: e.idleSeconds,
            unclassifiedSeconds: e.unclassifiedSeconds,
            keyboardCount: e.keyboardCount,
            mouseClickCount: e.mouseClickCount,
            mouseMovementCount: e.mouseMovementCount,
          })),
          dailyTargetMinutes: existing.session.employee.dailyTargetMinutes,
          referenceNow: nextOut ?? now,
        });

        await tx.workSession.update({
          where: { id: existing.sessionId },
          data: {
            clockInAt: nextIn,
            clockOutAt: nextOut,
            totalSeconds: metrics.elapsedSeconds,
            breakSeconds: existing.correctedBreakSeconds ?? metrics.breakSeconds,
            netWorkSeconds: metrics.netWorkSeconds,
            activeSeconds: metrics.activeSeconds,
            idleSeconds: metrics.idleSeconds,
            unclassifiedSeconds: metrics.unclassifiedSeconds,
            status: nextOut ? SessionStatus.COMPLETED : existing.session.status,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action:
            input.decision === 'APPROVE'
              ? 'ATTENDANCE_CORRECTION_APPROVED'
              : 'ATTENDANCE_CORRECTION_REJECTED',
          entityType: 'session_correction',
          entityId: correctionId,
          details: {
            sessionId: existing.sessionId,
            reviewReason: input.reviewReason.trim(),
            originalClockInAt: existing.originalClockInAt.toISOString(),
            originalClockOutAt: existing.originalClockOutAt?.toISOString() ?? null,
            correctedClockInAt: existing.correctedClockInAt?.toISOString() ?? null,
            correctedClockOutAt: existing.correctedClockOutAt?.toISOString() ?? null,
          } as Prisma.InputJsonValue,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return corr;
    });

    return updated;
  }

  async resolveAttendanceIssue(
    actor: AuthenticatedUserContext,
    issueId: string,
    input: { resolutionNote: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const issue = await this.prisma.dataQualityIssue.findFirst({
      where: { id: issueId, organizationId: actor.organizationId },
    });
    if (!issue) throw new NotFoundException('Attendance issue not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.dataQualityIssue.update({
        where: { id: issueId },
        data: {
          status: 'RESOLVED',
          resolvedAt: new Date(),
          resolvedByUserId: actor.userId,
          resolutionNote: input.resolutionNote?.trim() || 'Reviewed and resolved by administrator',
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: 'ATTENDANCE_ISSUE_RESOLVED',
          entityType: 'data_quality_issue',
          entityId: issueId,
          details: { resolutionNote: res.resolutionNote } as Prisma.InputJsonValue,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      return res;
    });
    return updated;
  }

  async getSettings(organizationId: string) {
    const config = await this.getAttendanceConfigRaw(organizationId);
    const employees = await this.prisma.employee.findMany({
      where: { organizationId, status: EmployeeStatus.ACTIVE },
      select: { id: true, employeeCode: true, fullName: true, department: true },
      orderBy: { fullName: 'asc' },
    });
    return { config, employees };
  }

  async updateSettings(
    actor: AuthenticatedUserContext,
    input: Partial<AttendanceConfig>,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const current = await this.getAttendanceConfigRaw(actor.organizationId);
    const merged = normalizeConfig({ ...current, ...input });
    const jsonStr = JSON.stringify(merged);

    await this.prisma.$executeRaw`
      UPDATE organization_settings
      SET attendance_config = ${jsonStr}::jsonb, updated_at = NOW()
      WHERE organization_id = ${actor.organizationId}::uuid
    `;

    await this.prisma.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'ATTENDANCE_SETTINGS_UPDATED',
        entityType: 'organization_settings',
        entityId: actor.organizationId,
        details: merged as unknown as Prisma.InputJsonValue,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    return { config: merged };
  }

  async exportAttendance(
    actor: AuthenticatedUserContext,
    query: { format?: 'csv' | 'excel'; from?: string; to?: string; department?: string; employeeId?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const data = await this.getOrganizationAttendance(actor.organizationId, query);
    const format = query.format === 'excel' ? 'excel' : 'csv';

    const headers = [
      'Date',
      'Employee Code',
      'Employee Name',
      'Department',
      'First Clock In',
      'Last Clock Out',
      'Net Work (min)',
      'Active (min)',
      'Idle (min)',
      'Unverified (min)',
      'Break (min)',
      'Target (min)',
      'Completion %',
      'State',
    ];
    const rows = data.records.map((r) => [
      r.date,
      r.employeeCode,
      r.fullName,
      r.department,
      r.firstClockInAt ?? '',
      r.lastClockOutAt ?? '',
      r.netWorkMinutes,
      r.activeMinutes,
      r.idleMinutes,
      r.unclassifiedMinutes,
      r.breakMinutes,
      r.targetMinutes,
      r.targetCompletionPct,
      r.attendanceState,
    ]);

    await this.prisma.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: `ATTENDANCE_EXPORTED_${format.toUpperCase()}`,
        entityType: 'attendance',
        details: { range: data.range, count: rows.length } as Prisma.InputJsonValue,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    if (format === 'excel') {
      const esc = (v: unknown) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      const headerXml = `<Row>${headers.map((h) => `<Cell><Data ss:Type="String">${esc(h)}</Data></Cell>`).join('')}</Row>`;
      const bodyXml = rows
        .map(
          (r) =>
            `<Row>${r
              .map((c) => `<Cell><Data ss:Type="${typeof c === 'number' ? 'Number' : 'String'}">${esc(c)}</Data></Cell>`)
              .join('')}</Row>`,
        )
        .join('');
      const content = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Attendance"><Table>${headerXml}${bodyXml}</Table></Worksheet></Workbook>`;
      return {
        filename: `tekzow-attendance-${data.range.from}-to-${data.range.to}.xls`,
        contentType: 'application/vnd.ms-excel; charset=utf-8',
        content,
      };
    }

    const csvEsc = (v: unknown) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const content = [headers.map(csvEsc).join(','), ...rows.map((r) => r.map(csvEsc).join(','))].join('\r\n');
    return {
      filename: `tekzow-attendance-${data.range.from}-to-${data.range.to}.csv`,
      contentType: 'text/csv; charset=utf-8',
      content,
    };
  }
}
