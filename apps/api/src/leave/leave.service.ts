import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType, UserRole } from '@prisma/client';
import { toLocalDateKey } from '@tekzow/shared';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export type LeaveTypeValue =
  | 'PERSONAL'
  | 'SICK'
  | 'CASUAL'
  | 'EARNED'
  | 'EMERGENCY'
  | 'COMPANY_GRANTED'
  | 'UNPAID'
  | 'OTHER';

export type LeaveStatusValue = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeaveSourceValue = 'EMPLOYEE_REQUEST' | 'ADMIN_ASSIGNED';
export type AttendanceOverrideValue = 'PRESENT' | 'ABSENT' | 'LEAVE' | 'HALF_DAY' | 'HOLIDAY';

const VALID_LEAVE_TYPES = new Set<LeaveTypeValue>([
  'PERSONAL',
  'SICK',
  'CASUAL',
  'EARNED',
  'EMERGENCY',
  'COMPANY_GRANTED',
  'UNPAID',
  'OTHER',
]);

const VALID_OVERRIDE_STATUSES = new Set<AttendanceOverrideValue>([
  'PRESENT',
  'ABSENT',
  'LEAVE',
  'HALF_DAY',
  'HOLIDAY',
]);

export const LEAVE_TYPE_LABELS: Record<LeaveTypeValue, string> = {
  PERSONAL: 'Personal Leave',
  SICK: 'Sick Leave',
  CASUAL: 'Casual Leave',
  EARNED: 'Earned Leave',
  EMERGENCY: 'Emergency Leave',
  COMPANY_GRANTED: 'Company Granted Leave',
  UNPAID: 'Unpaid Leave',
  OTHER: 'Other Leave',
};

function parseDateKey(raw: string, label: string): Date {
  const trimmed = (raw ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestException(`${label} must be in YYYY-MM-DD format`);
  }
  const dt = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) {
    throw new BadRequestException(`Invalid ${label}`);
  }
  return dt;
}

function eachDateInclusive(start: Date, end: Date): Date[] {
  const dates: Date[] = [];
  const cursor = new Date(start.getTime());
  let guard = 0;
  while (cursor.getTime() <= end.getTime() && guard < 366) {
    dates.push(new Date(cursor.getTime()));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return dates;
}

function formatDateKey(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

interface LeaveRow {
  id: string;
  organizationId: string;
  employeeId: string;
  leaveType: LeaveTypeValue;
  status: LeaveStatusValue;
  source: LeaveSourceValue;
  startDate: Date;
  endDate: Date;
  daysCount: number;
  reason: string;
  adminRemarks: string | null;
  rejectionReason: string | null;
  attachmentUrl: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  assignedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface OverrideRow {
  id: string;
  organizationId: string;
  employeeId: string;
  date: Date;
  status: AttendanceOverrideValue;
  remarks: string | null;
  leaveRequestId: string | null;
  markedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface HolidayRow {
  id: string;
  organizationId: string;
  name: string;
  date: Date;
  description: string | null;
  scope: string;
  departments: string[];
  isCancelled: boolean;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Strongly typed helper bridge for the newly migrated tables
type DbDelegate = {
  leaveRequest: {
    findMany: (args: Record<string, unknown>) => Promise<LeaveRow[]>;
    findFirst: (args: Record<string, unknown>) => Promise<LeaveRow | null>;
    create: (args: Record<string, unknown>) => Promise<LeaveRow>;
    update: (args: Record<string, unknown>) => Promise<LeaveRow>;
  };
  attendanceOverride: {
    findMany: (args: Record<string, unknown>) => Promise<OverrideRow[]>;
    findFirst: (args: Record<string, unknown>) => Promise<OverrideRow | null>;
    upsert: (args: Record<string, unknown>) => Promise<OverrideRow>;
    deleteMany: (args: Record<string, unknown>) => Promise<{ count: number }>;
  };
  companyHoliday: {
    findMany: (args: Record<string, unknown>) => Promise<HolidayRow[]>;
    findFirst: (args: Record<string, unknown>) => Promise<HolidayRow | null>;
    create: (args: Record<string, unknown>) => Promise<HolidayRow>;
    update: (args: Record<string, unknown>) => Promise<HolidayRow>;
  };
};

@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private db(tx?: unknown): DbDelegate {
    return (tx ?? this.prisma) as unknown as DbDelegate;
  }

  private async getTimezone(organizationId: string): Promise<string> {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
      select: { timezone: true },
    });
    return settings?.timezone ?? 'Asia/Kolkata';
  }

  private serializeLeave(row: LeaveRow) {
    return {
      ...row,
      leaveTypeLabel: LEAVE_TYPE_LABELS[row.leaveType] ?? row.leaveType,
      startDate: formatDateKey(row.startDate),
      endDate: formatDateKey(row.endDate),
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private serializeOverride(row: OverrideRow) {
    return {
      ...row,
      date: formatDateKey(row.date),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private serializeHoliday(row: HolidayRow) {
    return {
      ...row,
      date: formatDateKey(row.date),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private holidayAppliesToEmployee(holiday: HolidayRow, department: string): boolean {
    if (holiday.isCancelled) return false;
    if (holiday.scope !== 'DEPARTMENTS') return true;
    const deptNorm = department.trim().toLowerCase();
    return (holiday.departments ?? []).some((d) => d.trim().toLowerCase() === deptNorm);
  }

  private requireEmployee(user: AuthenticatedUserContext): string {
    if (user.role !== UserRole.EMPLOYEE || !user.employeeId) {
      throw new ForbiddenException('Employee account is required');
    }
    return user.employeeId;
  }

  private async findEmployeeUserId(employeeId: string): Promise<string | null> {
    const usr = await this.prisma.user.findFirst({
      where: { employeeId },
      select: { id: true },
    });
    return usr?.id ?? null;
  }

  // -------------------------------------------------------------------------
  // Employee endpoints
  // -------------------------------------------------------------------------

  async getMyLeaves(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployee(user);
    const tz = await this.getTimezone(user.organizationId);
    const todayKey = toLocalDateKey(new Date(), tz);
    const todayDate = new Date(`${todayKey}T00:00:00.000Z`);
    const yearPrefix = todayKey.slice(0, 4);

    const [requests, todayOverride, employee, todayHolidays, todaySession] = await Promise.all([
      this.db().leaveRequest.findMany({
        where: { organizationId: user.organizationId, employeeId },
        orderBy: [{ createdAt: 'desc' }],
      }),
      this.db().attendanceOverride.findFirst({
        where: { organizationId: user.organizationId, employeeId, date: todayDate },
      }),
      this.prisma.employee.findUnique({
        where: { id: employeeId },
        select: { department: true },
      }),
      this.db()
        .companyHoliday.findMany({
          where: {
            organizationId: user.organizationId,
            date: todayDate,
            isCancelled: false,
          },
        })
        .catch(() => [] as HolidayRow[]),
      this.prisma.workSession.findFirst({
        where: {
          organizationId: user.organizationId,
          employeeId,
          clockInAt: { gte: new Date(`${todayKey}T00:00:00.000Z`) },
        },
        select: { id: true, clockInAt: true, status: true },
      }),
    ]);

    const items = requests.map((r) => this.serializeLeave(r));
    const todayLeave =
      items.find(
        (r) =>
          r.status === 'APPROVED' && r.startDate <= todayKey && r.endDate >= todayKey,
      ) ?? null;

    const applicableHoliday =
      todayHolidays.find((h) =>
        this.holidayAppliesToEmployee(h, employee?.department ?? ''),
      ) ?? null;
    const todayHoliday = applicableHoliday ? this.serializeHoliday(applicableHoliday) : null;

    // Centralized priority rule: Holiday -> Approved Leave -> Present -> Absent/Upcoming
    let todayAttendanceStatus: 'HOLIDAY' | 'LEAVE' | 'PRESENT' | 'ABSENT' | 'UPCOMING' = 'UPCOMING';
    let todayAttendanceMessage = 'Attendance will be recorded when you clock in.';
    if (todayHoliday) {
      todayAttendanceStatus = 'HOLIDAY';
      todayAttendanceMessage = 'Today is a declared company holiday.';
    } else if (todayLeave) {
      todayAttendanceStatus = 'LEAVE';
      todayAttendanceMessage = 'Your leave has been approved for today.';
    } else if (todayOverride?.status === 'HOLIDAY') {
      todayAttendanceStatus = 'HOLIDAY';
      todayAttendanceMessage = 'Today is a declared company holiday.';
    } else if (todayOverride?.status === 'LEAVE') {
      todayAttendanceStatus = 'LEAVE';
      todayAttendanceMessage = 'Your leave has been approved for today.';
    } else if (todayOverride?.status === 'PRESENT' || todaySession) {
      todayAttendanceStatus = 'PRESENT';
      todayAttendanceMessage = 'You have successfully clocked in today.';
    } else if (todayOverride?.status === 'ABSENT') {
      todayAttendanceStatus = 'ABSENT';
      todayAttendanceMessage = 'Attendance was not recorded for this working day.';
    }

    const pendingCount = items.filter((r) => r.status === 'PENDING').length;
    const approvedCount = items.filter((r) => r.status === 'APPROVED').length;
    const rejectedCount = items.filter((r) => r.status === 'REJECTED').length;
    const approvedDaysThisYear = items
      .filter((r) => r.status === 'APPROVED' && r.startDate.startsWith(yearPrefix))
      .reduce((sum, r) => sum + r.daysCount, 0);

    return {
      todayKey,
      todayHoliday,
      todayLeave,
      todayAttendanceStatus,
      todayAttendanceMessage,
      todayAttendanceOverride: todayOverride ? this.serializeOverride(todayOverride) : null,
      summary: {
        pendingCount,
        approvedCount,
        rejectedCount,
        approvedDaysThisYear,
      },
      items,
    };
  }

  async applyLeave(
    user: AuthenticatedUserContext,
    body: {
      leaveType?: string;
      startDate: string;
      endDate: string;
      reason: string;
      attachmentUrl?: string | null;
    },
  ) {
    const employeeId = this.requireEmployee(user);
    const leaveType = ((body.leaveType ?? 'PERSONAL').toUpperCase() as LeaveTypeValue);
    if (!VALID_LEAVE_TYPES.has(leaveType)) {
      throw new BadRequestException('Invalid leave type');
    }
    const start = parseDateKey(body.startDate, 'startDate');
    const end = parseDateKey(body.endDate, 'endDate');
    if (end.getTime() < start.getTime()) {
      throw new BadRequestException('End date cannot be before start date');
    }
    const reason = (body.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Please provide a reason for your leave request');
    }
    const days = eachDateInclusive(start, end);
    if (days.length > 90) {
      throw new BadRequestException('Single leave request cannot exceed 90 days');
    }

    const overlapping = await this.db().leaveRequest.findFirst({
      where: {
        organizationId: user.organizationId,
        employeeId,
        status: { in: ['PENDING', 'APPROVED'] },
        startDate: { lte: end },
        endDate: { gte: start },
      },
    });
    if (overlapping) {
      throw new ConflictException(
        `You already have a ${overlapping.status.toLowerCase()} leave request covering ${formatDateKey(overlapping.startDate)} to ${formatDateKey(overlapping.endDate)}`,
      );
    }

    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { fullName: true, employeeCode: true },
    });

    const created = await this.db().leaveRequest.create({
      data: {
        organizationId: user.organizationId,
        employeeId,
        leaveType,
        status: 'PENDING',
        source: 'EMPLOYEE_REQUEST',
        startDate: start,
        endDate: end,
        daysCount: days.length,
        reason,
        attachmentUrl: body.attachmentUrl?.trim() || null,
      },
    });

    await this.notificationsService
      .create({
        organizationId: user.organizationId,
        recipientUserId: null, // All admins
        type: 'LEAVE_REQUESTED' as NotificationType,
        title: `Leave Request: ${employee?.fullName ?? 'Employee'}`,
        message: `${employee?.fullName ?? 'An employee'} (${employee?.employeeCode ?? ''}) requested ${LEAVE_TYPE_LABELS[leaveType]} from ${formatDateKey(start)} to ${formatDateKey(end)} (${days.length} day${days.length === 1 ? '' : 's'}).`,
        entityType: 'LEAVE_REQUEST',
        entityId: created.id,
      })
      .catch(() => undefined);

    return this.serializeLeave(created);
  }

  async cancelLeave(user: AuthenticatedUserContext, leaveId: string) {
    const employeeId = this.requireEmployee(user);
    const existing = await this.db().leaveRequest.findFirst({
      where: { id: leaveId, organizationId: user.organizationId, employeeId },
    });
    if (!existing) throw new NotFoundException('Leave request not found');
    if (existing.status !== 'PENDING') {
      throw new BadRequestException('Only pending leave requests can be cancelled');
    }
    const updated = await this.db().leaveRequest.update({
      where: { id: leaveId },
      data: { status: 'CANCELLED' },
    });
    return this.serializeLeave(updated);
  }

  // -------------------------------------------------------------------------
  // Admin: Leave Requests & Approval
  // -------------------------------------------------------------------------

  async listLeaveRequests(
    organizationId: string,
    filters: {
      status?: string;
      source?: string;
      department?: string;
      employeeId?: string;
      search?: string;
    },
  ) {
    const where: Record<string, unknown> = { organizationId };
    if (filters.status && filters.status !== 'ALL') {
      where.status = filters.status.toUpperCase();
    }
    if (filters.source && filters.source !== 'ALL') {
      where.source = filters.source.toUpperCase();
    }
    if (filters.employeeId) {
      where.employeeId = filters.employeeId;
    }

    const [rows, employees] = await Promise.all([
      this.db().leaveRequest.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
      }),
      this.prisma.employee.findMany({
        where: { organizationId },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          email: true,
          department: true,
          designation: true,
        },
      }),
    ]);

    const empMap = new Map(employees.map((e) => [e.id, e]));
    const search = (filters.search ?? '').trim().toLowerCase();
    const dept = (filters.department ?? '').trim().toLowerCase();

    const items = rows
      .map((r) => {
        const emp = empMap.get(r.employeeId);
        return {
          ...this.serializeLeave(r),
          employee: emp ?? {
            id: r.employeeId,
            employeeCode: '—',
            fullName: 'Unknown Employee',
            email: '',
            department: '—',
            designation: '—',
          },
        };
      })
      .filter((item) => {
        if (dept && dept !== 'all' && item.employee.department.toLowerCase() !== dept) {
          return false;
        }
        if (search) {
          const hay =
            `${item.employee.fullName} ${item.employee.employeeCode} ${item.employee.department} ${item.reason} ${item.leaveTypeLabel}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

    const summary = {
      total: rows.length,
      pending: rows.filter((r) => r.status === 'PENDING').length,
      approved: rows.filter((r) => r.status === 'APPROVED').length,
      rejected: rows.filter((r) => r.status === 'REJECTED').length,
      adminAssigned: rows.filter((r) => r.source === 'ADMIN_ASSIGNED').length,
    };

    return { summary, items };
  }

  async decideLeaveRequest(
    actor: AuthenticatedUserContext,
    leaveId: string,
    body: {
      decision: 'APPROVE' | 'REJECT';
      adminRemarks?: string | null;
      rejectionReason?: string | null;
    },
  ) {
    const existing = await this.db().leaveRequest.findFirst({
      where: { id: leaveId, organizationId: actor.organizationId },
    });
    if (!existing) throw new NotFoundException('Leave request not found');
    if (existing.status !== 'PENDING') {
      throw new BadRequestException(`This request has already been ${existing.status.toLowerCase()}`);
    }

    const decision = body.decision;
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      throw new BadRequestException('Decision must be APPROVE or REJECT');
    }

    const now = new Date();
    const days = eachDateInclusive(existing.startDate, existing.endDate);
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await this.db(tx).leaveRequest.update({
        where: { id: leaveId },
        data: {
          status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          adminRemarks: body.adminRemarks?.trim() || null,
          rejectionReason: decision === 'REJECT' ? body.rejectionReason?.trim() || null : null,
          reviewedByUserId: actor.userId,
          reviewedAt: now,
        },
      });

      if (decision === 'APPROVE') {
        for (const dt of days) {
          await this.db(tx).attendanceOverride.upsert({
            where: {
              employeeId_date: {
                employeeId: existing.employeeId,
                date: dt,
              },
            },
            update: {
              status: 'LEAVE',
              remarks:
                body.adminRemarks?.trim() ||
                `${LEAVE_TYPE_LABELS[existing.leaveType]} (Approved)`,
              leaveRequestId: existing.id,
              markedByUserId: actor.userId,
            },
            create: {
              organizationId: actor.organizationId,
              employeeId: existing.employeeId,
              date: dt,
              status: 'LEAVE',
              remarks:
                body.adminRemarks?.trim() ||
                `${LEAVE_TYPE_LABELS[existing.leaveType]} (Approved)`,
              leaveRequestId: existing.id,
              markedByUserId: actor.userId,
            },
          });
        }
      }
      return next;
    });

    const empUserId = await this.findEmployeeUserId(existing.employeeId);
    if (empUserId) {
      const dateRange =
        formatDateKey(existing.startDate) === formatDateKey(existing.endDate)
          ? formatDateKey(existing.startDate)
          : `${formatDateKey(existing.startDate)} to ${formatDateKey(existing.endDate)}`;
      await this.notificationsService
        .create({
          organizationId: actor.organizationId,
          recipientUserId: empUserId,
          type: (decision === 'APPROVE' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED') as NotificationType,
          title:
            decision === 'APPROVE'
              ? `Leave Approved (${dateRange})`
              : `Leave Rejected (${dateRange})`,
          message:
            decision === 'APPROVE'
              ? `Your ${LEAVE_TYPE_LABELS[existing.leaveType]} for ${dateRange} has been approved.${body.adminRemarks?.trim() ? ` Remarks: ${body.adminRemarks.trim()}` : ''}`
              : `Your ${LEAVE_TYPE_LABELS[existing.leaveType]} for ${dateRange} was rejected.${body.rejectionReason?.trim() ? ` Reason: ${body.rejectionReason.trim()}` : ''}`,
          entityType: 'LEAVE_REQUEST',
          entityId: existing.id,
        })
        .catch(() => undefined);
    }

    return this.serializeLeave(updated);
  }

  // -------------------------------------------------------------------------
  // Admin: Direct Assign Leave (single or multiple employees)
  // -------------------------------------------------------------------------

  async assignLeave(
    actor: AuthenticatedUserContext,
    body: {
      employeeIds: string[];
      startDate: string;
      endDate: string;
      leaveType?: string;
      reason: string;
      adminRemarks?: string | null;
    },
  ) {
    const employeeIds = Array.from(new Set((body.employeeIds ?? []).filter(Boolean)));
    if (employeeIds.length === 0) {
      throw new BadRequestException('Select at least one employee');
    }
    const leaveType = ((body.leaveType ?? 'COMPANY_GRANTED').toUpperCase() as LeaveTypeValue);
    if (!VALID_LEAVE_TYPES.has(leaveType)) {
      throw new BadRequestException('Invalid leave type');
    }
    const start = parseDateKey(body.startDate, 'startDate');
    const end = parseDateKey(body.endDate, 'endDate');
    if (end.getTime() < start.getTime()) {
      throw new BadRequestException('End date cannot be before start date');
    }
    const reason = (body.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Please provide a reason for assigning leave');
    }
    const days = eachDateInclusive(start, end);
    if (days.length > 90) {
      throw new BadRequestException('Assigned leave cannot exceed 90 days');
    }

    const employees = await this.prisma.employee.findMany({
      where: { organizationId: actor.organizationId, id: { in: employeeIds } },
      select: { id: true, fullName: true },
    });
    if (employees.length === 0) {
      throw new NotFoundException('No matching employees found');
    }

    const now = new Date();
    const createdItems: LeaveRow[] = [];

    await this.prisma.$transaction(async (tx) => {
      for (const emp of employees) {
        const leave = await this.db(tx).leaveRequest.create({
          data: {
            organizationId: actor.organizationId,
            employeeId: emp.id,
            leaveType,
            status: 'APPROVED',
            source: 'ADMIN_ASSIGNED',
            startDate: start,
            endDate: end,
            daysCount: days.length,
            reason,
            adminRemarks: body.adminRemarks?.trim() || null,
            assignedByUserId: actor.userId,
            reviewedByUserId: actor.userId,
            reviewedAt: now,
          },
        });
        createdItems.push(leave);

        for (const dt of days) {
          await this.db(tx).attendanceOverride.upsert({
            where: {
              employeeId_date: {
                employeeId: emp.id,
                date: dt,
              },
            },
            update: {
              status: 'LEAVE',
              remarks:
                body.adminRemarks?.trim() ||
                `${LEAVE_TYPE_LABELS[leaveType]} (Admin Assigned): ${reason}`,
              leaveRequestId: leave.id,
              markedByUserId: actor.userId,
            },
            create: {
              organizationId: actor.organizationId,
              employeeId: emp.id,
              date: dt,
              status: 'LEAVE',
              remarks:
                body.adminRemarks?.trim() ||
                `${LEAVE_TYPE_LABELS[leaveType]} (Admin Assigned): ${reason}`,
              leaveRequestId: leave.id,
              markedByUserId: actor.userId,
            },
          });
        }
      }
    });

    const dateRange =
      formatDateKey(start) === formatDateKey(end)
        ? formatDateKey(start)
        : `${formatDateKey(start)} to ${formatDateKey(end)}`;

    for (const emp of employees) {
      const empUserId = await this.findEmployeeUserId(emp.id);
      if (empUserId) {
        await this.notificationsService
          .create({
            organizationId: actor.organizationId,
            recipientUserId: empUserId,
            type: 'LEAVE_ASSIGNED' as NotificationType,
            title: `Leave Granted (${dateRange})`,
            message: `${LEAVE_TYPE_LABELS[leaveType]} has been assigned to you for ${dateRange}. Reason: ${reason}${body.adminRemarks?.trim() ? ` · Remarks: ${body.adminRemarks.trim()}` : ''}`,
            entityType: 'LEAVE_REQUEST',
            entityId: createdItems.find((c) => c.employeeId === emp.id)?.id,
          })
          .catch(() => undefined);
      }
    }

    return {
      assignedCount: createdItems.length,
      items: createdItems.map((c) => this.serializeLeave(c)),
    };
  }

  // -------------------------------------------------------------------------
  // Admin: Manual Attendance Records (Daily / Weekly / Monthly)
  // -------------------------------------------------------------------------

  async getManualAttendance(
    organizationId: string,
    query: {
      from?: string;
      to?: string;
      employeeId?: string;
      department?: string;
      status?: string;
    },
  ) {
    const tz = await this.getTimezone(organizationId);
    const todayKey = toLocalDateKey(new Date(), tz);
    const fromKey = query.from?.slice(0, 10) || todayKey;
    const toKey = query.to?.slice(0, 10) || fromKey;
    const fromDate = parseDateKey(fromKey, 'from');
    const toDate = parseDateKey(toKey, 'to');
    if (toDate.getTime() < fromDate.getTime()) {
      throw new BadRequestException('End date cannot be before start date');
    }
    const dates = eachDateInclusive(fromDate, toDate);
    if (dates.length > 35) {
      throw new BadRequestException('Date range cannot exceed 35 days');
    }

    const empWhere: Record<string, unknown> = { organizationId };
    if (query.employeeId) empWhere.id = query.employeeId;
    if (query.department && query.department !== 'ALL') empWhere.department = query.department;

    const [employees, overrides, summaries, leaves] = await Promise.all([
      this.prisma.employee.findMany({
        where: empWhere,
        orderBy: { fullName: 'asc' },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          department: true,
          designation: true,
          status: true,
        },
      }),
      this.db().attendanceOverride.findMany({
        where: {
          organizationId,
          date: { gte: fromDate, lte: toDate },
          ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        },
      }),
      this.prisma.dailySummary.findMany({
        where: {
          organizationId,
          summaryDate: { gte: fromDate, lte: toDate },
          ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        },
        select: {
          employeeId: true,
          summaryDate: true,
          netWorkMinutes: true,
          activeMinutes: true,
          idleMinutes: true,
          breakMinutes: true,
          totalMinutes: true,
        },
      }),
      this.db().leaveRequest.findMany({
        where: {
          organizationId,
          status: 'APPROVED',
          startDate: { lte: toDate },
          endDate: { gte: fromDate },
          ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        },
      }),
    ]);

    const overrideMap = new Map(
      overrides.map((o) => [`${o.employeeId}:${formatDateKey(o.date)}`, o]),
    );
    const summaryMap = new Map(
      summaries.map((s) => [`${s.employeeId}:${formatDateKey(s.summaryDate)}`, s]),
    );

    const statusFilter = query.status && query.status !== 'ALL' ? query.status.toUpperCase() : null;
    const rows: Array<{
      employeeId: string;
      employeeCode: string;
      fullName: string;
      department: string;
      date: string;
      status: string;
      source: 'APPROVED_LEAVE' | 'ADMIN_OVERRIDE' | 'AUTO_TRACKED' | 'UNMARKED';
      remarks: string | null;
      leaveType: LeaveTypeValue | null;
      leaveSource: LeaveSourceValue | null;
      netWorkMinutes: number;
      activeMinutes: number;
      idleMinutes: number;
      firstClockInAt: string | null;
      lastClockOutAt: string | null;
    }> = [];

    for (const emp of employees) {
      for (const dt of dates) {
        const dk = formatDateKey(dt);
        const key = `${emp.id}:${dk}`;
        const ov = overrideMap.get(key);
        const sum = summaryMap.get(key);
        const approvedLeave =
          leaves.find(
            (l) =>
              l.employeeId === emp.id &&
              formatDateKey(l.startDate) <= dk &&
              formatDateKey(l.endDate) >= dk,
          ) ?? null;

        let status = 'ABSENT';
        let source: 'APPROVED_LEAVE' | 'ADMIN_OVERRIDE' | 'AUTO_TRACKED' | 'UNMARKED' = 'UNMARKED';
        let remarks: string | null = ov?.remarks ?? null;

        if (approvedLeave) {
          status = 'LEAVE';
          source = 'APPROVED_LEAVE';
          remarks =
            remarks ??
            `${LEAVE_TYPE_LABELS[approvedLeave.leaveType]}: ${approvedLeave.reason}`;
        } else if (ov) {
          status = ov.status;
          source = 'ADMIN_OVERRIDE';
        } else if (sum && (sum.netWorkMinutes > 0 || sum.totalMinutes > 0)) {
          status = 'PRESENT';
          source = 'AUTO_TRACKED';
        } else if (dk > todayKey) {
          status = 'UPCOMING';
          source = 'UNMARKED';
        }

        if (statusFilter && status !== statusFilter) continue;

        rows.push({
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          department: emp.department,
          date: dk,
          status,
          source,
          remarks,
          leaveType: approvedLeave?.leaveType ?? null,
          leaveSource: approvedLeave?.source ?? null,
          netWorkMinutes: sum?.netWorkMinutes ?? 0,
          activeMinutes: sum?.activeMinutes ?? 0,
          idleMinutes: sum?.idleMinutes ?? 0,
          firstClockInAt: null,
          lastClockOutAt: null,
        });
      }
    }

    return {
      from: fromKey,
      to: toKey,
      todayKey,
      employees,
      rows,
    };
  }

  async markManualAttendance(
    actor: AuthenticatedUserContext,
    body: {
      employeeId: string;
      date: string;
      status: string;
      remarks?: string | null;
      force?: boolean;
    },
  ) {
    const status = (body.status ?? '').toUpperCase() as AttendanceOverrideValue;
    if (!VALID_OVERRIDE_STATUSES.has(status)) {
      throw new BadRequestException('Status must be PRESENT, ABSENT, LEAVE, HALF_DAY, or HOLIDAY');
    }
    const date = parseDateKey(body.date, 'date');
    const employee = await this.prisma.employee.findFirst({
      where: { id: body.employeeId, organizationId: actor.organizationId },
      select: { id: true, fullName: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    // Protect approved leave dates from accidental Present/Absent marking
    if (status !== 'LEAVE' && !body.force) {
      const approvedLeave = await this.db().leaveRequest.findFirst({
        where: {
          organizationId: actor.organizationId,
          employeeId: body.employeeId,
          status: 'APPROVED',
          startDate: { lte: date },
          endDate: { gte: date },
        },
      });
      if (approvedLeave) {
        throw new ConflictException(
          `${employee.fullName} has an approved ${LEAVE_TYPE_LABELS[approvedLeave.leaveType]} on ${formatDateKey(date)}. Cannot mark as ${status} without overriding.`,
        );
      }
    }

    const saved = await this.db().attendanceOverride.upsert({
      where: {
        employeeId_date: {
          employeeId: body.employeeId,
          date,
        },
      },
      update: {
        status,
        remarks: body.remarks?.trim() || null,
        markedByUserId: actor.userId,
      },
      create: {
        organizationId: actor.organizationId,
        employeeId: body.employeeId,
        date,
        status,
        remarks: body.remarks?.trim() || null,
        markedByUserId: actor.userId,
      },
    });

    return this.serializeOverride(saved);
  }

  // -------------------------------------------------------------------------
  // Admin: Company Holiday Management
  // -------------------------------------------------------------------------

  async listHolidays(organizationId: string, includeCancelled = false) {
    const rows = await this.db().companyHoliday.findMany({
      where: {
        organizationId,
        ...(includeCancelled ? {} : { isCancelled: false }),
      },
      orderBy: [{ date: 'asc' }],
    });
    return {
      items: rows.map((r) => this.serializeHoliday(r)),
    };
  }

  async createHoliday(
    actor: AuthenticatedUserContext,
    body: {
      name: string;
      date: string;
      description?: string | null;
      scope?: 'ALL' | 'DEPARTMENTS';
      departments?: string[];
    },
  ) {
    const name = (body.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Holiday name is required');
    }
    const date = parseDateKey(body.date, 'date');
    const scope = body.scope === 'DEPARTMENTS' ? 'DEPARTMENTS' : 'ALL';
    const departments =
      scope === 'DEPARTMENTS'
        ? Array.from(new Set((body.departments ?? []).map((d) => d.trim()).filter(Boolean)))
        : [];
    if (scope === 'DEPARTMENTS' && departments.length === 0) {
      throw new BadRequestException('Select at least one department or choose All Employees');
    }

    const created = await this.db().companyHoliday.create({
      data: {
        organizationId: actor.organizationId,
        name,
        date,
        description: body.description?.trim() || null,
        scope,
        departments,
        isCancelled: false,
        createdByUserId: actor.userId,
      },
    });

    // Notify applicable employees
    const empWhere: Record<string, unknown> = { organizationId: actor.organizationId };
    if (scope === 'DEPARTMENTS') {
      empWhere.department = { in: departments };
    }
    const employees = await this.prisma.employee.findMany({
      where: empWhere,
      select: { id: true },
    });
    const dateKey = formatDateKey(date);
    for (const emp of employees) {
      const uid = await this.findEmployeeUserId(emp.id);
      if (uid) {
        await this.notificationsService
          .create({
            organizationId: actor.organizationId,
            recipientUserId: uid,
            type: 'SETTINGS_CHANGED' as NotificationType,
            title: `Company Holiday: ${name}`,
            message: `${name} has been declared a holiday on ${dateKey}.${body.description?.trim() ? ` ${body.description.trim()}` : ''}`,
            entityType: 'COMPANY_HOLIDAY',
            entityId: created.id,
          })
          .catch(() => undefined);
      }
    }

    return this.serializeHoliday(created);
  }

  async updateHoliday(
    actor: AuthenticatedUserContext,
    holidayId: string,
    body: {
      name?: string;
      date?: string;
      description?: string | null;
      scope?: 'ALL' | 'DEPARTMENTS';
      departments?: string[];
    },
  ) {
    const existing = await this.db().companyHoliday.findFirst({
      where: { id: holidayId, organizationId: actor.organizationId },
    });
    if (!existing) throw new NotFoundException('Holiday not found');

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) {
      const name = body.name.trim();
      if (name.length < 2) throw new BadRequestException('Holiday name is required');
      data.name = name;
    }
    if (body.date !== undefined) {
      data.date = parseDateKey(body.date, 'date');
    }
    if (body.description !== undefined) {
      data.description = body.description?.trim() || null;
    }
    if (body.scope !== undefined) {
      data.scope = body.scope === 'DEPARTMENTS' ? 'DEPARTMENTS' : 'ALL';
      data.departments =
        data.scope === 'DEPARTMENTS'
          ? Array.from(new Set((body.departments ?? []).map((d) => d.trim()).filter(Boolean)))
          : [];
    }

    const updated = await this.db().companyHoliday.update({
      where: { id: holidayId },
      data,
    });
    return this.serializeHoliday(updated);
  }

  async cancelHoliday(actor: AuthenticatedUserContext, holidayId: string) {
    const existing = await this.db().companyHoliday.findFirst({
      where: { id: holidayId, organizationId: actor.organizationId },
    });
    if (!existing) throw new NotFoundException('Holiday not found');

    const updated = await this.db().companyHoliday.update({
      where: { id: holidayId },
      data: { isCancelled: true },
    });
    return this.serializeHoliday(updated);
  }
}
