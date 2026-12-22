import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  NotificationType,
  Prisma,
  ScheduleRecurrence,
  ScheduleSlotType,
  SessionStatus,
} from '@prisma/client';
import {
  calculateSessionMetrics,
  findCrossScheduleOverlap,
  getLocalClockInfo,
  resolveScheduleTimelineAt,
  ScheduleDefinitionLike,
  validateAndSortScheduleSlots,
  WS_EVENTS,
} from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingService } from '../tracking/tracking.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';

export interface ScheduleUpsertPayload {
  title: string;
  description?: string | null;
  recurrence: 'ONCE' | 'DAILY' | 'WEEKLY' | 'CUSTOM';
  scheduleDate?: string | null;
  daysOfWeek?: number[];
  customIntervalDays?: number | null;
  timezone?: string;
  isEnabled?: boolean;
  slots: Array<{
    id?: string;
    slotType: 'TASK' | 'BREAK';
    title: string;
    description?: string | null;
    startTime: string;
    endTime: string;
  }>;
}

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private readonly syncingScheduleIds = new Set<string>();
  private sweepTimer: NodeJS.Timeout | null = null;
  private isSweeping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly trackingService: TrackingService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (process.env.VITEST === 'true') return;
    this.sweepTimer = setInterval(() => {
      void this.sweepEnabledSchedules();
    }, 5000);
    if (typeof this.sweepTimer.unref === 'function') {
      this.sweepTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private requireEmployeeId(user: AuthenticatedUserContext): string {
    if (!user.employeeId) {
      throw new ForbiddenException('Employee profile required for Smart Time & Break Scheduler');
    }
    return user.employeeId;
  }

  private toDefinitionLike(row: {
    id: string;
    title: string;
    recurrence: ScheduleRecurrence;
    scheduleDate: string | null;
    daysOfWeek: number[];
    customIntervalDays: number | null;
    timezone: string;
    isEnabled: boolean;
    isPaused: boolean;
    manuallyStoppedDate: string | null;
    skippedBreaksByDate: Prisma.JsonValue;
    slots: Array<{
      id: string;
      slotType: ScheduleSlotType;
      title: string;
      description: string | null;
      startTime: string;
      endTime: string;
      startSecondsOfDay: number;
      endSecondsOfDay: number;
      durationSeconds: number;
      sortOrder: number;
    }>;
  }): ScheduleDefinitionLike {
    const skipped =
      row.skippedBreaksByDate &&
      typeof row.skippedBreaksByDate === 'object' &&
      !Array.isArray(row.skippedBreaksByDate)
        ? (row.skippedBreaksByDate as Record<string, string[]>)
        : {};
    return {
      id: row.id,
      title: row.title,
      recurrence: row.recurrence,
      scheduleDate: row.scheduleDate,
      daysOfWeek: row.daysOfWeek ?? [],
      customIntervalDays: row.customIntervalDays,
      timezone: row.timezone || 'Asia/Kolkata',
      isEnabled: row.isEnabled,
      isPaused: row.isPaused,
      manuallyStoppedDate: row.manuallyStoppedDate,
      skippedBreaksByDate: skipped,
      slots: row.slots.map((s) => ({
        id: s.id,
        slotType: s.slotType,
        title: s.title,
        description: s.description,
        startTime: s.startTime,
        endTime: s.endTime,
        startSecondsOfDay: s.startSecondsOfDay,
        endSecondsOfDay: s.endSecondsOfDay,
        durationSeconds: s.durationSeconds,
        sortOrder: s.sortOrder,
      })),
    };
  }

  async sweepEnabledSchedules() {
    if (this.isSweeping) return;
    this.isSweeping = true;
    try {
      const active = await this.prisma.workSchedule.findMany({
        where: { isEnabled: true },
        select: { id: true },
        take: 500,
      });
      for (const s of active) {
        await this.syncScheduleById(s.id);
      }
    } catch (err) {
      this.logger.warn(
        `Scheduler sweep warning: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    } finally {
      this.isSweeping = false;
    }
  }

  async listSchedules(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployeeId(user);
    const allIds = await this.prisma.workSchedule.findMany({
      where: { employeeId, isEnabled: true },
      select: { id: true },
    });
    for (const s of allIds) {
      await this.syncScheduleById(s.id);
    }

    const now = new Date();
    const [schedules, events, openSession, orgSettings] = await this.prisma.$transaction([
      this.prisma.workSchedule.findMany({
        where: { employeeId },
        include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
        orderBy: [{ isEnabled: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.scheduleExecutionEvent.findMany({
        where: { employeeId },
        orderBy: { occurredAt: 'desc' },
        take: 40,
      }),
      this.prisma.workSession.findFirst({
        where: { employeeId, clockOutAt: null },
        include: { breaks: { orderBy: { startedAt: 'asc' } } },
      }),
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: user.organizationId },
      }),
    ]);

    const tz = orgSettings?.timezone ?? 'Asia/Kolkata';
    const enriched = schedules.map((row) => ({
      ...row,
      live: resolveScheduleTimelineAt(this.toDefinitionLike(row), now),
    }));

    const activeSchedule =
      enriched.find((s) =>
        ['WORKING', 'ON_BREAK', 'PAUSED', 'BEFORE_START', 'BETWEEN_SLOTS'].includes(s.live.phase),
      ) ??
      enriched.find((s) => s.live.phase === 'COMPLETED') ??
      enriched[0] ??
      null;

    return {
      schedules: enriched,
      activeScheduleId: activeSchedule?.id ?? null,
      events,
      openSession,
      timezone: tz,
      serverNow: now.toISOString(),
      localClock: getLocalClockInfo(now, tz),
    };
  }

  async createSchedule(
    user: AuthenticatedUserContext,
    input: ScheduleUpsertPayload,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employeeId = this.requireEmployeeId(user);
    let normalizedSlots: ReturnType<typeof validateAndSortScheduleSlots>;
    try {
      normalizedSlots = validateAndSortScheduleSlots(input.slots);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid schedule slot configuration',
      );
    }

    const existing = await this.prisma.workSchedule.findMany({
      where: { employeeId },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });

    const overlapError = findCrossScheduleOverlap(
      {
        isEnabled: input.isEnabled ?? true,
        recurrence: input.recurrence,
        scheduleDate: input.scheduleDate ?? null,
        daysOfWeek: input.daysOfWeek ?? [],
        customIntervalDays: input.customIntervalDays ?? null,
        slots: normalizedSlots,
      },
      existing.map((e) => this.toDefinitionLike(e)),
    );
    if (overlapError) {
      throw new ConflictException(overlapError);
    }

    const created = await this.prisma.workSchedule.create({
      data: {
        organizationId: user.organizationId,
        employeeId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        recurrence: input.recurrence as ScheduleRecurrence,
        scheduleDate: input.scheduleDate ?? null,
        daysOfWeek: Array.from(new Set(input.daysOfWeek ?? [])).sort((a, b) => a - b),
        customIntervalDays: input.customIntervalDays ?? null,
        timezone: input.timezone || 'Asia/Kolkata',
        isEnabled: input.isEnabled ?? true,
        slots: {
          create: normalizedSlots.map((slot, idx) => ({
            slotType: slot.slotType as ScheduleSlotType,
            title: slot.title,
            description: slot.description ?? null,
            startTime: slot.startTime,
            endTime: slot.endTime,
            startSecondsOfDay: slot.startSecondsOfDay,
            endSecondsOfDay: slot.endSecondsOfDay,
            durationSeconds: slot.durationSeconds,
            sortOrder: idx,
          })),
        },
      },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SCHEDULE_CREATED',
      entityType: 'work_schedule',
      entityId: created.id,
      details: {
        title: created.title,
        recurrence: created.recurrence,
        slotsCount: created.slots.length,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const synced = await this.syncScheduleById(created.id);
    return synced ?? created;
  }

  async updateSchedule(
    user: AuthenticatedUserContext,
    id: string,
    input: ScheduleUpsertPayload,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employeeId = this.requireEmployeeId(user);
    const current = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
    });
    if (!current) {
      throw new NotFoundException('Schedule not found');
    }

    let normalizedSlots: ReturnType<typeof validateAndSortScheduleSlots>;
    try {
      normalizedSlots = validateAndSortScheduleSlots(input.slots);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid schedule slot configuration',
      );
    }

    const others = await this.prisma.workSchedule.findMany({
      where: { employeeId, NOT: { id } },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });

    const overlapError = findCrossScheduleOverlap(
      {
        id,
        isEnabled: input.isEnabled ?? true,
        recurrence: input.recurrence,
        scheduleDate: input.scheduleDate ?? null,
        daysOfWeek: input.daysOfWeek ?? [],
        customIntervalDays: input.customIntervalDays ?? null,
        slots: normalizedSlots,
      },
      others.map((e) => this.toDefinitionLike(e)),
    );
    if (overlapError) {
      throw new ConflictException(overlapError);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.scheduleSlot.deleteMany({ where: { scheduleId: id } });
      return tx.workSchedule.update({
        where: { id },
        data: {
          title: input.title.trim(),
          description: input.description?.trim() || null,
          recurrence: input.recurrence as ScheduleRecurrence,
          scheduleDate: input.scheduleDate ?? null,
          daysOfWeek: Array.from(new Set(input.daysOfWeek ?? [])).sort((a, b) => a - b),
          customIntervalDays: input.customIntervalDays ?? null,
          timezone: input.timezone || 'Asia/Kolkata',
          isEnabled: input.isEnabled ?? true,
          manuallyStoppedDate: null,
          slots: {
            create: normalizedSlots.map((slot, idx) => ({
              slotType: slot.slotType as ScheduleSlotType,
              title: slot.title,
              description: slot.description ?? null,
              startTime: slot.startTime,
              endTime: slot.endTime,
              startSecondsOfDay: slot.startSecondsOfDay,
              endSecondsOfDay: slot.endSecondsOfDay,
              durationSeconds: slot.durationSeconds,
              sortOrder: idx,
            })),
          },
        },
        include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
      });
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SCHEDULE_UPDATED',
      entityType: 'work_schedule',
      entityId: id,
      details: { title: updated.title, recurrence: updated.recurrence },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const synced = await this.syncScheduleById(id);
    return synced ?? updated;
  }

  async deleteSchedule(
    user: AuthenticatedUserContext,
    id: string,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employeeId = this.requireEmployeeId(user);
    const existing = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
    });
    if (!existing) {
      throw new NotFoundException('Schedule not found');
    }

    await this.prisma.workSchedule.delete({ where: { id } });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'SCHEDULE_DELETED',
      entityType: 'work_schedule',
      entityId: id,
      details: { title: existing.title },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { success: true };
  }

  async pauseSchedule(user: AuthenticatedUserContext, id: string) {
    const employeeId = this.requireEmployeeId(user);
    const schedule = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });
    if (!schedule) throw new NotFoundException('Schedule not found');

    const now = new Date();
    const openSession = await this.prisma.workSession.findFirst({
      where: { employeeId, clockOutAt: null },
      include: { breaks: true },
    });

    await this.prisma.$transaction(async (tx) => {
      if (
        openSession &&
        openSession.status === SessionStatus.WORKING &&
        !openSession.breaks.some((b) => b.endedAt === null)
      ) {
        await tx.break.create({
          data: {
            sessionId: openSession.id,
            startedAt: now,
            note: 'Paused manually in Smart Scheduler',
          },
        });
        await tx.workSession.update({
          where: { id: openSession.id },
          data: { status: SessionStatus.ON_BREAK, lastHeartbeatAt: now },
        });
      }

      await tx.workSchedule.update({
        where: { id },
        data: {
          isPaused: true,
          pausedAt: now,
          lastTriggeredState: 'PAUSED',
          lastTransitionAt: now,
        },
      });

      await tx.scheduleExecutionEvent.create({
        data: {
          scheduleId: id,
          employeeId,
          eventType: 'SESSION_PAUSED',
          title: `Schedule Paused: ${schedule.title}`,
          message: 'Task tracking paused manually. Resume anytime to continue automated progression.',
          occurredAt: now,
        },
      });
    });

    return this.getScheduleWithState(id, employeeId, now);
  }

  async resumeSchedule(user: AuthenticatedUserContext, id: string) {
    const employeeId = this.requireEmployeeId(user);
    const schedule = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });
    if (!schedule) throw new NotFoundException('Schedule not found');

    const now = new Date();
    const openSession = await this.prisma.workSession.findFirst({
      where: { employeeId, clockOutAt: null },
      include: { breaks: true },
    });

    await this.prisma.$transaction(async (tx) => {
      const pauseBreak = openSession?.breaks.find(
        (b) => b.endedAt === null && b.note === 'Paused manually in Smart Scheduler',
      );
      if (openSession && pauseBreak) {
        const dur = Math.max(
          0,
          Math.floor((now.getTime() - pauseBreak.startedAt.getTime()) / 1000),
        );
        await tx.break.update({
          where: { id: pauseBreak.id },
          data: { endedAt: now, durationSeconds: dur },
        });
        await tx.workSession.update({
          where: { id: openSession.id },
          data: { status: SessionStatus.WORKING, lastHeartbeatAt: now },
        });
      }

      await tx.workSchedule.update({
        where: { id },
        data: {
          isPaused: false,
          pausedAt: null,
          manuallyStoppedDate: null,
        },
      });

      await tx.scheduleExecutionEvent.create({
        data: {
          scheduleId: id,
          employeeId,
          eventType: 'SESSION_RESUMED',
          title: `Schedule Resumed: ${schedule.title}`,
          message: 'Automated schedule tracking resumed.',
          occurredAt: now,
        },
      });
    });

    await this.syncScheduleById(id, now);
    return this.getScheduleWithState(id, employeeId, now);
  }

  async skipBreak(user: AuthenticatedUserContext, id: string, slotId?: string) {
    const employeeId = this.requireEmployeeId(user);
    const schedule = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });
    if (!schedule) throw new NotFoundException('Schedule not found');

    const now = new Date();
    const def = this.toDefinitionLike(schedule);
    const live = resolveScheduleTimelineAt(def, now);

    let targetBreak = slotId
      ? schedule.slots.find((s) => s.id === slotId && s.slotType === ScheduleSlotType.BREAK)
      : undefined;

    if (!targetBreak && live.currentSlot?.slotType === 'BREAK') {
      targetBreak = schedule.slots.find((s) => s.id === live.currentSlot!.id);
    }
    if (!targetBreak) {
      targetBreak = schedule.slots.find(
        (s) =>
          s.slotType === ScheduleSlotType.BREAK &&
          s.endSecondsOfDay > live.nowSecondsOfDay &&
          !live.skippedBreakIds.includes(s.id),
      );
    }

    if (!targetBreak) {
      throw new BadRequestException('No active or upcoming break slot available to skip today');
    }

    const skippedMap: Record<string, string[]> =
      schedule.skippedBreaksByDate &&
      typeof schedule.skippedBreaksByDate === 'object' &&
      !Array.isArray(schedule.skippedBreaksByDate)
        ? { ...(schedule.skippedBreaksByDate as Record<string, string[]>) }
        : {};
    const existingList = skippedMap[live.dateKey] ?? [];
    if (!existingList.includes(targetBreak.id)) {
      skippedMap[live.dateKey] = [...existingList, targetBreak.id];
    }

    const openSession = await this.prisma.workSession.findFirst({
      where: { employeeId, clockOutAt: null },
      include: { breaks: true },
    });

    await this.prisma.$transaction(async (tx) => {
      if (openSession && openSession.status === SessionStatus.ON_BREAK) {
        const openBreak = openSession.breaks.find((b) => b.endedAt === null);
        if (openBreak) {
          const dur = Math.max(
            0,
            Math.floor((now.getTime() - openBreak.startedAt.getTime()) / 1000),
          );
          await tx.break.update({
            where: { id: openBreak.id },
            data: { endedAt: now, durationSeconds: dur },
          });
        }
        await tx.workSession.update({
          where: { id: openSession.id },
          data: { status: SessionStatus.WORKING, lastHeartbeatAt: now },
        });
      }

      await tx.workSchedule.update({
        where: { id },
        data: {
          skippedBreaksByDate: skippedMap as Prisma.InputJsonValue,
        },
      });

      await tx.scheduleExecutionEvent.create({
        data: {
          scheduleId: id,
          employeeId,
          slotId: targetBreak.id,
          eventType: 'BREAK_SKIPPED',
          title: `Break Skipped: ${targetBreak.title}`,
          message: `Skipped "${targetBreak.title}" for ${live.dateKey} and resumed active work.`,
          occurredAt: now,
        },
      });
    });

    await this.syncScheduleById(id, now);
    return this.getScheduleWithState(id, employeeId, now);
  }

  async stopSchedule(user: AuthenticatedUserContext, id: string) {
    const employeeId = this.requireEmployeeId(user);
    const schedule = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });
    if (!schedule) throw new NotFoundException('Schedule not found');

    const now = new Date();
    const tz = schedule.timezone || 'Asia/Kolkata';
    const { dateKey } = getLocalClockInfo(now, tz);

    await this.completeOpenSessionForEmployee(employeeId, now, tz);

    await this.prisma.$transaction([
      this.prisma.workSchedule.update({
        where: { id },
        data: {
          manuallyStoppedDate: dateKey,
          isPaused: false,
          pausedAt: null,
          lastTriggeredDate: dateKey,
          lastTriggeredState: 'STOPPED',
          lastTransitionAt: now,
        },
      }),
      this.prisma.scheduleExecutionEvent.create({
        data: {
          scheduleId: id,
          employeeId,
          eventType: 'SESSION_STOPPED',
          title: `Session Stopped: ${schedule.title}`,
          message: 'Scheduled session stopped manually and saved to PostgreSQL.',
          occurredAt: now,
        },
      }),
    ]);

    return this.getScheduleWithState(id, employeeId, now);
  }

  async syncForEmployeeSchedule(user: AuthenticatedUserContext, id: string) {
    const employeeId = this.requireEmployeeId(user);
    const exists = await this.prisma.workSchedule.findFirst({
      where: { id, employeeId },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException('Schedule not found');
    const synced = await this.syncScheduleById(id, new Date());
    return synced ?? this.getScheduleWithState(id, employeeId, new Date());
  }

  private async getScheduleWithState(scheduleId: string, employeeId: string, now: Date) {
    const row = await this.prisma.workSchedule.findFirst({
      where: { id: scheduleId, employeeId },
      include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
    });
    if (!row) return null;
    const events = await this.prisma.scheduleExecutionEvent.findMany({
      where: { scheduleId },
      orderBy: { occurredAt: 'desc' },
      take: 15,
    });
    return {
      ...row,
      live: resolveScheduleTimelineAt(this.toDefinitionLike(row), now),
      events,
      serverNow: now.toISOString(),
    };
  }

  async syncScheduleById(scheduleId: string, now: Date = new Date()) {
    if (this.syncingScheduleIds.has(scheduleId)) {
      return null;
    }
    this.syncingScheduleIds.add(scheduleId);

    try {
      const schedule = await this.prisma.workSchedule.findUnique({
        where: { id: scheduleId },
        include: {
          slots: { orderBy: { startSecondsOfDay: 'asc' } },
          employee: { include: { user: true } },
        },
      });
      if (!schedule || !schedule.employee) return null;

      const def = this.toDefinitionLike(schedule);
      const live = resolveScheduleTimelineAt(def, now);
      const empId = schedule.employeeId;
      const orgId = schedule.organizationId;
      const userId = schedule.employee.user?.id ?? null;

      if (
        live.phase === 'INACTIVE' ||
        live.phase === 'NOT_SCHEDULED_TODAY' ||
        live.phase === 'STOPPED_MANUALLY' ||
        live.phase === 'PAUSED' ||
        live.phase === 'BEFORE_START'
      ) {
        return {
          ...schedule,
          live,
          serverNow: now.toISOString(),
        };
      }

      const prevDate = schedule.lastTriggeredDate;
      const prevState = schedule.lastTriggeredState;
      const prevSlotId = schedule.lastTriggeredSlotId;
      const isNewDay = prevDate !== live.dateKey;

      const openSession = await this.prisma.workSession.findFirst({
        where: { employeeId: empId, clockOutAt: null },
        include: {
          breaks: { orderBy: { startedAt: 'asc' } },
        },
      });

      if (live.phase === 'WORKING' && live.currentSlot) {
        const slot = live.currentSlot;
        let sessionId = openSession?.id ?? null;

        if (!openSession) {
          const device = await this.prisma.device.findFirst({
            where: { employeeId: empId, isActive: true },
            orderBy: { lastSeenAt: 'desc' },
          });
          const createdSession = await this.prisma.$transaction(async (tx) => {
            if (!schedule.employee.monitoringAcknowledgedAt) {
              await tx.employee.update({
                where: { id: empId },
                data: { monitoringAcknowledgedAt: now },
              });
            }
            return tx.workSession.create({
              data: {
                organizationId: orgId,
                employeeId: empId,
                deviceId: device?.id ?? null,
                clockInAt: now,
                status: SessionStatus.WORKING,
                lastHeartbeatAt: now,
              },
            });
          });
          sessionId = createdSession.id;
          this.realtimeGateway.emitEmployeeAndAdmins(orgId, empId, WS_EVENTS.EMPLOYEE_CLOCKED_IN, {
            employeeId: empId,
            sessionId: createdSession.id,
            clockInAt: createdSession.clockInAt.toISOString(),
            status: SessionStatus.WORKING,
            source: 'SMART_SCHEDULER',
          });
        } else if (openSession.status === SessionStatus.ON_BREAK) {
          const openBreak = openSession.breaks.find((b) => b.endedAt === null);
          await this.prisma.$transaction(async (tx) => {
            if (openBreak) {
              const dur = Math.max(
                0,
                Math.floor((now.getTime() - openBreak.startedAt.getTime()) / 1000),
              );
              await tx.break.update({
                where: { id: openBreak.id },
                data: { endedAt: now, durationSeconds: dur },
              });
            }
            await tx.workSession.update({
              where: { id: openSession.id },
              data: { status: SessionStatus.WORKING, lastHeartbeatAt: now },
            });
          });
          this.realtimeGateway.emitEmployeeAndAdmins(orgId, empId, WS_EVENTS.EMPLOYEE_BREAK_ENDED, {
            employeeId: empId,
            sessionId: openSession.id,
            source: 'SMART_SCHEDULER',
          });
        }

        const slotChanged = isNewDay || prevState !== 'WORKING' || prevSlotId !== slot.id;
        if (slotChanged) {
          const comingFromBreak = !isNewDay && prevState === 'ON_BREAK';
          await this.prisma.$transaction(async (tx) => {
            if (comingFromBreak) {
              await tx.scheduleExecutionEvent.create({
                data: {
                  scheduleId,
                  employeeId: empId,
                  slotId: prevSlotId,
                  eventType: 'BREAK_ENDED',
                  title: 'Break Ended — Resuming Work',
                  message: `Break ended automatically. Starting scheduled task "${slot.title}" (${slot.startTime}–${slot.endTime}).`,
                  occurredAt: now,
                },
              });
            }
            await tx.scheduleExecutionEvent.create({
              data: {
                scheduleId,
                employeeId: empId,
                slotId: slot.id,
                eventType: 'TASK_STARTED',
                title: `Task Started: ${slot.title}`,
                message: `Scheduled activity "${slot.title}" started automatically (${slot.startTime}–${slot.endTime}).`,
                occurredAt: now,
              },
            });
            await tx.workSchedule.update({
              where: { id: scheduleId },
              data: {
                lastTriggeredDate: live.dateKey,
                lastTriggeredState: 'WORKING',
                lastTriggeredSlotId: slot.id,
                lastTransitionAt: now,
                activeWorkSessionId: sessionId,
              },
            });
          });

          if (userId) {
            await this.notificationsService.create({
              organizationId: orgId,
              recipientUserId: userId,
              type: comingFromBreak
                ? NotificationType.SCHEDULE_BREAK_ENDED
                : NotificationType.SCHEDULE_TASK_STARTED,
              title: comingFromBreak
                ? `Break Ended · Started ${slot.title}`
                : `Task Started · ${slot.title}`,
              message: `Smart Scheduler automatically activated "${slot.title}" (${slot.startTime}–${slot.endTime}).`,
              entityType: 'work_schedule',
              entityId: scheduleId,
            });
          }
        }
      } else if (live.phase === 'ON_BREAK' && live.currentSlot) {
        const slot = live.currentSlot;
        let sessionId = openSession?.id ?? null;

        if (!openSession) {
          const device = await this.prisma.device.findFirst({
            where: { employeeId: empId, isActive: true },
            orderBy: { lastSeenAt: 'desc' },
          });
          const created = await this.prisma.workSession.create({
            data: {
              organizationId: orgId,
              employeeId: empId,
              deviceId: device?.id ?? null,
              clockInAt: now,
              status: SessionStatus.ON_BREAK,
              lastHeartbeatAt: now,
              breaks: {
                create: {
                  startedAt: now,
                  note: slot.description ? `${slot.title} — ${slot.description}` : slot.title,
                },
              },
            },
          });
          sessionId = created.id;
        } else if (
          openSession.status !== SessionStatus.ON_BREAK ||
          !openSession.breaks.some((b) => b.endedAt === null)
        ) {
          await this.prisma.$transaction([
            this.prisma.break.create({
              data: {
                sessionId: openSession.id,
                startedAt: now,
                note: slot.description ? `${slot.title} — ${slot.description}` : slot.title,
              },
            }),
            this.prisma.workSession.update({
              where: { id: openSession.id },
              data: { status: SessionStatus.ON_BREAK, lastHeartbeatAt: now },
            }),
          ]);
        }

        const enteringBreak = isNewDay || prevState !== 'ON_BREAK' || prevSlotId !== slot.id;
        if (enteringBreak) {
          this.realtimeGateway.emitEmployeeAndAdmins(orgId, empId, WS_EVENTS.EMPLOYEE_BREAK_STARTED, {
            employeeId: empId,
            sessionId,
            note: slot.title,
            source: 'SMART_SCHEDULER',
          });

          await this.prisma.$transaction([
            this.prisma.scheduleExecutionEvent.create({
              data: {
                scheduleId,
                employeeId: empId,
                slotId: slot.id,
                eventType: 'BREAK_STARTED',
                title: `Break Started: ${slot.title}`,
                message: `Task paused automatically. "${slot.title}" break is active until ${slot.endTime}.`,
                occurredAt: now,
              },
            }),
            this.prisma.workSchedule.update({
              where: { id: scheduleId },
              data: {
                lastTriggeredDate: live.dateKey,
                lastTriggeredState: 'ON_BREAK',
                lastTriggeredSlotId: slot.id,
                lastTransitionAt: now,
                activeWorkSessionId: sessionId,
              },
            }),
          ]);

          if (userId) {
            await this.notificationsService.create({
              organizationId: orgId,
              recipientUserId: userId,
              type: NotificationType.SCHEDULE_BREAK_STARTED,
              title: `Break Started · ${slot.title}`,
              message: `${slot.description ? `${slot.description} · ` : ''}Ends automatically at ${slot.endTime}.`,
              entityType: 'work_schedule',
              entityId: scheduleId,
            });
          }
        }
      } else if (live.phase === 'COMPLETED') {
        const justFinished = prevDate === live.dateKey && prevState === 'COMPLETED';
        const ownsOpenSession =
          openSession &&
          (schedule.activeWorkSessionId === openSession.id || prevDate === live.dateKey);

        if (!justFinished || ownsOpenSession) {
          if (ownsOpenSession && openSession) {
            await this.completeOpenSessionForEmployee(empId, now, schedule.timezone || 'Asia/Kolkata');
          }

          if (!justFinished) {
            await this.prisma.$transaction([
              this.prisma.scheduleExecutionEvent.create({
                data: {
                  scheduleId,
                  employeeId: empId,
                  eventType: 'SESSION_COMPLETED',
                  title: `Scheduled Session Finished: ${schedule.title}`,
                  message: 'All scheduled activities and breaks reached end time. Work session completed automatically.',
                  occurredAt: now,
                },
              }),
              this.prisma.workSchedule.update({
                where: { id: scheduleId },
                data: {
                  lastTriggeredDate: live.dateKey,
                  lastTriggeredState: 'COMPLETED',
                  lastTriggeredSlotId: null,
                  lastTransitionAt: now,
                },
              }),
            ]);

            if (userId) {
              await this.notificationsService.create({
                organizationId: orgId,
                recipientUserId: userId,
                type: NotificationType.SCHEDULE_SESSION_COMPLETED,
                title: `Session Finished · ${schedule.title}`,
                message: 'Your scheduled work session reached completion and was saved automatically.',
                entityType: 'work_schedule',
                entityId: scheduleId,
              });
            }
          }
        }
      }

      const fresh = await this.prisma.workSchedule.findUnique({
        where: { id: scheduleId },
        include: { slots: { orderBy: { startSecondsOfDay: 'asc' } } },
      });
      if (!fresh) return null;
      return {
        ...fresh,
        live: resolveScheduleTimelineAt(this.toDefinitionLike(fresh), now),
        serverNow: now.toISOString(),
      };
    } finally {
      this.syncingScheduleIds.delete(scheduleId);
    }
  }

  private async completeOpenSessionForEmployee(employeeId: string, now: Date, tz: string) {
    const session = await this.prisma.workSession.findFirst({
      where: { employeeId, clockOutAt: null },
      include: {
        breaks: { orderBy: { startedAt: 'asc' } },
        activityEvents: true,
        employee: true,
      },
    });
    if (!session) return null;

    const closed = await this.prisma.$transaction(async (tx) => {
      const effectiveNow = now.getTime() < session.clockInAt.getTime() ? session.clockInAt : now;
      const openBreak = session.breaks.find((b) => b.endedAt === null);
      if (openBreak) {
        const dur = Math.max(0, Math.floor((effectiveNow.getTime() - openBreak.startedAt.getTime()) / 1000));
        const breakEnd = effectiveNow.getTime() < openBreak.startedAt.getTime() ? openBreak.startedAt : effectiveNow;
        await tx.break.update({
          where: { id: openBreak.id },
          data: { endedAt: breakEnd, durationSeconds: dur },
        });
        openBreak.endedAt = breakEnd;
        openBreak.durationSeconds = dur;
      }

      const metrics = calculateSessionMetrics({
        clockInAt: session.clockInAt,
        clockOutAt: effectiveNow,
        breaks: session.breaks.map((b) => ({
          startedAt: b.startedAt,
          endedAt: b.endedAt,
        })),
        buckets: session.activityEvents.map((e) => ({
          activeSeconds: e.activeSeconds,
          idleSeconds: e.idleSeconds,
          unclassifiedSeconds: e.unclassifiedSeconds,
          keyboardCount: e.keyboardCount,
          mouseClickCount: e.mouseClickCount,
          mouseMovementCount: e.mouseMovementCount,
        })),
        dailyTargetMinutes: session.employee.dailyTargetMinutes,
        referenceNow: effectiveNow,
      });

      const keyboardCount = session.activityEvents.reduce((s, e) => s + e.keyboardCount, 0);
      const mouseClickCount = session.activityEvents.reduce((s, e) => s + e.mouseClickCount, 0);
      const mouseMovementCount = session.activityEvents.reduce(
        (s, e) => s + e.mouseMovementCount,
        0,
      );

      const updated = await tx.workSession.update({
        where: { id: session.id },
        data: {
          clockOutAt: effectiveNow,
          totalSeconds: metrics.elapsedSeconds,
          breakSeconds: metrics.breakSeconds,
          netWorkSeconds: metrics.netWorkSeconds,
          activeSeconds: metrics.activeSeconds,
          idleSeconds: metrics.idleSeconds,
          unclassifiedSeconds: metrics.unclassifiedSeconds,
          keyboardCount,
          mouseClickCount,
          mouseMovementCount,
          status: SessionStatus.COMPLETED,
        },
      });

      await this.trackingService.recomputeDailySummariesForSessionRange(
        tx,
        session.organizationId,
        session.employeeId,
        session.employee.dailyTargetMinutes,
        session.clockInAt,
        effectiveNow,
        tz,
      );

      return updated;
    });

    this.realtimeGateway.emitEmployeeAndAdmins(
      session.organizationId,
      session.employeeId,
      WS_EVENTS.EMPLOYEE_CLOCKED_OUT,
      {
        employeeId: session.employeeId,
        sessionId: closed.id,
        clockOutAt: closed.clockOutAt?.toISOString(),
        netWorkSeconds: closed.netWorkSeconds,
        breakSeconds: closed.breakSeconds,
        source: 'SMART_SCHEDULER',
      },
    );

    return closed;
  }
}
