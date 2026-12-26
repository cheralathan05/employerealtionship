'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  formatSecondsAsClock,
  formatSecondsOfDay,
  getLocalClockInfo,
  parseTimeOfDayToSeconds,
  ResolvedScheduleTimeline,
  resolveScheduleTimelineAt,
  ScheduleDefinitionLike,
  ScheduleRecurrence,
  ScheduleSlotType,
  validateAndSortScheduleSlots,
} from '@tekzow/shared';
import {
  AlarmClock,
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  Coffee,
  FastForward,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, ErrorState, Input, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

export interface ScheduleSlotDto {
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
}

export interface WorkScheduleDto {
  id: string;
  title: string;
  description: string | null;
  recurrence: ScheduleRecurrence;
  scheduleDate: string | null;
  daysOfWeek: number[];
  customIntervalDays: number | null;
  timezone: string;
  isEnabled: boolean;
  isPaused: boolean;
  pausedAt: string | null;
  skippedBreaksByDate: Record<string, string[]>;
  manuallyStoppedDate: string | null;
  lastTriggeredDate: string | null;
  lastTriggeredState: string | null;
  activeWorkSessionId: string | null;
  slots: ScheduleSlotDto[];
  live: ResolvedScheduleTimeline;
}

export interface ScheduleEventDto {
  id: string;
  scheduleId: string;
  slotId: string | null;
  eventType: string;
  title: string;
  message: string;
  occurredAt: string;
}

export interface SchedulerDashboardPayload {
  schedules: WorkScheduleDto[];
  activeScheduleId: string | null;
  events: ScheduleEventDto[];
  timezone: string;
  serverNow: string;
}

interface DraftSlot {
  localId: string;
  slotType: ScheduleSlotType;
  title: string;
  description: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

const WEEKDAY_LABELS = [
  { val: 1, label: 'Mon' },
  { val: 2, label: 'Tue' },
  { val: 3, label: 'Wed' },
  { val: 4, label: 'Thu' },
  { val: 5, label: 'Fri' },
  { val: 6, label: 'Sat' },
  { val: 0, label: 'Sun' },
];

const BREAK_PRESETS = [
  { title: 'Tea Break', description: 'Short hydration & eye rest break', minutes: 15 },
  { title: 'Lunch Break', description: 'Mid-day meal & recharge break', minutes: 45 },
  { title: 'Exercise', description: 'Desk stretch & light mobility', minutes: 20 },
  { title: 'Relaxation', description: 'Mindfulness & breathing recovery', minutes: 15 },
];

function computeDurationMinutes(start: string, end: string): number {
  try {
    const s = parseTimeOfDayToSeconds(start);
    const e = parseTimeOfDayToSeconds(end);
    return Math.max(1, Math.round((e - s) / 60));
  } catch {
    return 15;
  }
}

function addMinutesToTime(start: string, minutes: number): string {
  try {
    const s = parseTimeOfDayToSeconds(start);
    const e = Math.min(86400, s + Math.max(1, Math.round(minutes * 60)));
    return formatSecondsOfDay(e);
  } catch {
    return start;
  }
}

function safeTimeToSeconds(raw: string, fallback = 0): number {
  try {
    return parseTimeOfDayToSeconds(raw);
  } catch {
    return fallback;
  }
}

function alignSlotsSequentially(drafts: DraftSlot[]): DraftSlot[] {
  const sorted = [...drafts].sort(
    (a, b) => safeTimeToSeconds(a.startTime) - safeTimeToSeconds(b.startTime),
  );
  const result: DraftSlot[] = [];
  let cursor = 0;

  for (let i = 0; i < sorted.length; i++) {
    const slot = sorted[i];
    const origStart = safeTimeToSeconds(slot.startTime);
    const origEnd = safeTimeToSeconds(slot.endTime);
    const durationSec =
      origEnd > origStart
        ? origEnd - origStart
        : Math.max(60, Math.round((slot.durationMinutes || 15) * 60));

    const startSec = i === 0 ? origStart : Math.max(origStart, cursor);
    const clampedStart = Math.min(startSec, 86400 - 60);
    const endSec = Math.min(86400, clampedStart + Math.max(60, durationSec));
    cursor = endSec;

    result.push({
      ...slot,
      startTime: formatSecondsOfDay(clampedStart),
      endTime: formatSecondsOfDay(endSec),
      durationMinutes: Math.max(1, Math.round((endSec - clampedStart) / 60)),
    });
  }

  return result;
}

function resolveTaskBreakOverlaps(drafts: DraftSlot[]): DraftSlot[] {
  const ordered = [...drafts].sort(
    (a, b) => safeTimeToSeconds(a.startTime) - safeTimeToSeconds(b.startTime),
  );
  const breaks = ordered.filter((s) => s.slotType === 'BREAK');
  let working: DraftSlot[] = ordered.filter((s) => s.slotType === 'TASK');

  for (const brk of breaks) {
    const bStart = safeTimeToSeconds(brk.startTime);
    const bEnd = safeTimeToSeconds(brk.endTime);
    if (bEnd <= bStart) continue;

    const nextWorking: DraftSlot[] = [];
    for (const task of working) {
      const tStart = safeTimeToSeconds(task.startTime);
      const tEnd = safeTimeToSeconds(task.endTime);
      if (tEnd <= tStart || bEnd <= tStart || bStart >= tEnd) {
        nextWorking.push(task);
        continue;
      }
      // If break completely covers the task, move the task to run right after the break
      if (bStart <= tStart && bEnd >= tEnd) {
        const dur = Math.max(60, tEnd - tStart);
        const shiftedStart = Math.min(bEnd, 86400 - 60);
        const shiftedEnd = Math.min(86400, shiftedStart + dur);
        nextWorking.push({
          ...task,
          startTime: formatSecondsOfDay(shiftedStart),
          endTime: formatSecondsOfDay(shiftedEnd),
          durationMinutes: Math.max(1, Math.round((shiftedEnd - shiftedStart) / 60)),
        });
        continue;
      }
      // Break starts inside the task: keep prefix before break
      if (bStart > tStart) {
        const prefixDur = bStart - tStart;
        nextWorking.push({
          ...task,
          localId: `${task.localId}-a-${bStart}`,
          startTime: formatSecondsOfDay(tStart),
          endTime: formatSecondsOfDay(bStart),
          durationMinutes: Math.max(1, Math.round(prefixDur / 60)),
        });
      }
      // Break ends before the task ends: resume remaining task portion after break
      if (bEnd < tEnd) {
        const suffixDur = tEnd - bEnd;
        nextWorking.push({
          ...task,
          localId: `${task.localId}-b-${bEnd}`,
          title: task.title.includes('(Resumed)') ? task.title : `${task.title} (Resumed)`,
          startTime: formatSecondsOfDay(bEnd),
          endTime: formatSecondsOfDay(tEnd),
          durationMinutes: Math.max(1, Math.round(suffixDur / 60)),
        });
      }
    }
    working = nextWorking;
  }

  return alignSlotsSequentially([...working, ...breaks]);
}

function makeDefaultSlots(): DraftSlot[] {
  return [
    {
      localId: 'slot-1',
      slotType: 'TASK',
      title: 'Deep Focus Session',
      description: 'Core engineering / deliverable focus block',
      startTime: '09:00:00',
      endTime: '12:30:00',
      durationMinutes: 210,
    },
    {
      localId: 'slot-2',
      slotType: 'BREAK',
      title: 'Lunch Break',
      description: 'Mid-day meal & recharge break',
      startTime: '12:30:00',
      endTime: '13:15:00',
      durationMinutes: 45,
    },
    {
      localId: 'slot-3',
      slotType: 'TASK',
      title: 'Afternoon Collaboration',
      description: 'Reviews, standups, and sprint delivery',
      startTime: '13:15:00',
      endTime: '17:30:00',
      durationMinutes: 255,
    },
  ];
}

export function SmartSchedulerTab({
  schedulerData,
  isLoading,
  isError,
  onRetry,
  clockOffsetMs,
  soundEnabled,
  onToggleSound,
  lastAlertBanner,
  onDismissBanner,
}: {
  schedulerData?: SchedulerDashboardPayload;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  clockOffsetMs: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  lastAlertBanner: { title: string; message: string; tone: 'emerald' | 'amber' | 'cyan' } | null;
  onDismissBanner: () => void;
}) {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [recurrence, setRecurrence] = useState<ScheduleRecurrence>('DAILY');
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [customIntervalDays, setCustomIntervalDays] = useState<number>(2);
  const [timezone, setTimezone] = useState(schedulerData?.timezone || 'Asia/Kolkata');
  const [slots, setSlots] = useState<DraftSlot[]>(() => makeDefaultSlots());
  const [formError, setFormError] = useState<string | null>(null);

  const nowDate = useMemo(() => new Date(Date.now() + clockOffsetMs), [clockOffsetMs, schedulerData, isLoading]);
  const activeSchedule = useMemo(() => {
    if (!schedulerData?.schedules?.length) return null;
    const found =
      schedulerData.schedules.find((s) => s.id === schedulerData.activeScheduleId) ??
      schedulerData.schedules[0];
    return {
      ...found,
      live: resolveScheduleTimelineAt(found as unknown as ScheduleDefinitionLike, new Date(Date.now() + clockOffsetMs)),
    };
  }, [schedulerData, clockOffsetMs]);

  const [tickNow, setTickNow] = useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const liveAdjustedNow = useMemo(() => new Date(tickNow + clockOffsetMs), [tickNow, clockOffsetMs]);
  const displayTz = activeSchedule?.timezone ?? schedulerData?.timezone ?? 'Asia/Kolkata';
  const clockInfo = useMemo(() => getLocalClockInfo(liveAdjustedNow, displayTz), [liveAdjustedNow, displayTz]);
  const liveResolved = useMemo(() => {
    if (!activeSchedule) return null;
    return resolveScheduleTimelineAt(activeSchedule as unknown as ScheduleDefinitionLike, liveAdjustedNow);
  }, [activeSchedule, liveAdjustedNow]);

  const validationPreview = useMemo(() => {
    try {
      const normalized = validateAndSortScheduleSlots(
        slots.map((s) => ({
          slotType: s.slotType,
          title: s.title || 'Untitled',
          description: s.description,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
      );
      return { valid: true as const, normalized, error: null };
    } catch (err) {
      return {
        valid: false as const,
        normalized: null,
        error: err instanceof Error ? err.message : 'Invalid schedule configuration',
      };
    }
  }, [slots]);

  const slotConflictInfo = useMemo(() => {
    const withBounds = slots.map((s) => ({
      localId: s.localId,
      slotType: s.slotType,
      startSec: safeTimeToSeconds(s.startTime, -1),
      endSec: safeTimeToSeconds(s.endTime, -1),
    }));
    const sorted = [...withBounds].sort((a, b) => a.startSec - b.startSec);
    const conflictReasons = new Map<string, string>();
    const snapTargets = new Map<string, string>();
    let hasTaskBreakOverlap = false;

    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      if (curr.startSec < 0 || curr.endSec <= curr.startSec) {
        conflictReasons.set(curr.localId, 'End time must be after start time');
      }
      if (i > 0) {
        const prev = sorted[i - 1];
        if (prev.endSec >= 0 && curr.startSec >= 0 && curr.startSec < prev.endSec) {
          conflictReasons.set(
            curr.localId,
            `Overlaps previous slot (ends ${formatSecondsOfDay(prev.endSec)})`,
          );
          snapTargets.set(curr.localId, formatSecondsOfDay(prev.endSec));
          if (prev.slotType !== curr.slotType) {
            hasTaskBreakOverlap = true;
          }
        }
      }
    }

    return { conflictReasons, snapTargets, hasTaskBreakOverlap };
  }, [slots]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setRecurrence('DAILY');
    setScheduleDate(new Date().toISOString().slice(0, 10));
    setDaysOfWeek([1, 2, 3, 4, 5]);
    setCustomIntervalDays(2);
    setTimezone(schedulerData?.timezone || 'Asia/Kolkata');
    setSlots(makeDefaultSlots());
    setFormError(null);
  };

  const loadForEdit = (s: WorkScheduleDto) => {
    setEditingId(s.id);
    setTitle(s.title);
    setDescription(s.description ?? '');
    setRecurrence(s.recurrence);
    setScheduleDate(s.scheduleDate ?? new Date().toISOString().slice(0, 10));
    setDaysOfWeek(s.daysOfWeek?.length ? s.daysOfWeek : [1, 2, 3, 4, 5]);
    setCustomIntervalDays(s.customIntervalDays ?? 2);
    setTimezone(s.timezone || 'Asia/Kolkata');
    setSlots(
      s.slots.map((sl, idx) => ({
        localId: sl.id || `edit-${idx}`,
        slotType: sl.slotType,
        title: sl.title,
        description: sl.description ?? '',
        startTime: sl.startTime,
        endTime: sl.endTime,
        durationMinutes: Math.max(1, Math.round(sl.durationSeconds / 60)),
      })),
    );
    setFormError(null);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        recurrence,
        scheduleDate: recurrence === 'ONCE' || recurrence === 'CUSTOM' ? scheduleDate : null,
        daysOfWeek: recurrence === 'WEEKLY' || recurrence === 'CUSTOM' ? daysOfWeek : [],
        customIntervalDays: recurrence === 'CUSTOM' ? customIntervalDays : null,
        timezone,
        isEnabled: true,
        slots: slots.map((s) => ({
          slotType: s.slotType,
          title: s.title.trim(),
          description: s.description.trim() || null,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
      };
      if (editingId) {
        return apiFetch(`/employee/scheduler/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/employee/scheduler', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast.success(editingId ? 'Schedule updated and armed' : 'Smart schedule saved and armed');
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Failed to save schedule';
      setFormError(msg);
      toast.error(msg);
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'skip-break' | 'stop' }) =>
      apiFetch(`/employee/scheduler/${id}/${action}`, { method: 'POST' }),
    onSuccess: (_res, vars) => {
      const labels = {
        pause: 'Schedule paused',
        resume: 'Schedule resumed',
        'skip-break': 'Break skipped — work resumed',
        stop: 'Scheduled session stopped',
      };
      toast.success(labels[vars.action]);
      queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  });

  const toggleEnabledMutation = useMutation({
    mutationFn: (s: WorkScheduleDto) =>
      apiFetch(`/employee/scheduler/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: s.title,
          description: s.description,
          recurrence: s.recurrence,
          scheduleDate: s.scheduleDate,
          daysOfWeek: s.daysOfWeek,
          customIntervalDays: s.customIntervalDays,
          timezone: s.timezone,
          isEnabled: !s.isEnabled,
          slots: s.slots.map((sl) => ({
            slotType: sl.slotType,
            title: sl.title,
            description: sl.description,
            startTime: sl.startTime,
            endTime: sl.endTime,
          })),
        }),
      }),
    onSuccess: () => {
      toast.success('Schedule state updated');
      queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Update failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/employee/scheduler/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Schedule deleted');
      queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Delete failed'),
  });

  const addSlot = (type: ScheduleSlotType) => {
    const last = slots[slots.length - 1];
    const nextStart = last ? last.endTime : '09:00:00';
    const durMins = type === 'BREAK' ? 15 : 60;
    const nextEnd = addMinutesToTime(nextStart, durMins);
    setSlots((prev) => [
      ...prev,
      {
        localId: `slot-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        slotType: type,
        title: type === 'BREAK' ? 'Tea Break' : 'Focused Task Block',
        description: type === 'BREAK' ? 'Scheduled recovery break' : '',
        startTime: nextStart,
        endTime: nextEnd,
        durationMinutes: durMins,
      },
    ]);
  };

  const updateSlot = (localId: string, patch: Partial<DraftSlot>) => {
    setSlots((prev) =>
      prev.map((s) => {
        if (s.localId !== localId) return s;
        const merged = { ...s, ...patch };
        if (patch.durationMinutes !== undefined && patch.endTime === undefined) {
          merged.endTime = addMinutesToTime(merged.startTime, patch.durationMinutes);
        } else if (patch.endTime !== undefined || patch.startTime !== undefined) {
          merged.durationMinutes = computeDurationMinutes(merged.startTime, merged.endTime);
        }
        return merged;
      }),
    );
  };

  const currentSlotProgressPct = useMemo(() => {
    if (!liveResolved?.currentSlot) return 0;
    const elapsed = Math.max(0, liveResolved.nowSecondsOfDay - liveResolved.currentSlot.startSecondsOfDay);
    return Math.min(100, Math.round((elapsed / Math.max(1, liveResolved.currentSlot.durationSeconds)) * 100));
  }, [liveResolved]);

  const phaseBadge = (phase?: string) => {
    switch (phase) {
      case 'WORKING':
        return { label: 'AUTO WORKING', tone: 'emerald' as const };
      case 'ON_BREAK':
        return { label: 'AUTO BREAK MODE', tone: 'amber' as const };
      case 'PAUSED':
        return { label: 'PAUSED', tone: 'rose' as const };
      case 'BEFORE_START':
        return { label: 'ARMED · WAITING', tone: 'cyan' as const };
      case 'COMPLETED':
        return { label: 'SESSION COMPLETED', tone: 'emerald' as const };
      case 'STOPPED_MANUALLY':
        return { label: 'STOPPED TODAY', tone: 'neutral' as const };
      default:
        return { label: phase ?? 'IDLE', tone: 'neutral' as const };
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#2563EB]" /> Automatic Smart Time &amp; Break Scheduler
          </h2>
          <p className="text-[var(--text-secondary)]">
            Configure multi-slot tasks and named breaks — Tekzow transitions sessions, breaks, and completions automatically in real time.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onToggleSound}>
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-emerald-500" /> : <VolumeX className="h-3.5 w-3.5" />}
            {soundEnabled ? 'Alerts Sound On' : 'Alerts Muted'}
          </Button>
          {typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'granted' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void Notification.requestPermission().then((perm) => {
                  toast.info(perm === 'granted' ? 'Desktop alerts enabled' : 'Browser notifications remain muted');
                });
              }}
            >
              <Bell className="h-3.5 w-3.5" /> Enable Desktop Alerts
            </Button>
          )}
        </div>
      </div>

      {/* Prominent Visual Alert Banner */}
      {lastAlertBanner && (
        <Card
          className={`p-3.5 flex items-center justify-between gap-3 animate-panel-enter ${
            lastAlertBanner.tone === 'amber'
              ? 'border-amber-500 bg-amber-500/15'
              : lastAlertBanner.tone === 'emerald'
                ? 'border-emerald-500 bg-emerald-500/15'
                : 'border-cyan-500 bg-cyan-500/15'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <AlarmClock className="h-4 w-4 shrink-0" />
            <div>
              <div className="font-bold text-[var(--text-primary)]">{lastAlertBanner.title}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">{lastAlertBanner.message}</div>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={onDismissBanner}>
            Dismiss
          </Button>
        </Card>
      )}

      {/* Live Digital Clock + Real-Time Countdown + Quick Controls */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
              <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#FACC15]" />
              <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
            </span>
            <span className="font-semibold tracking-wider text-[10px] uppercase ml-1">LIVE AUTOMATION CLOCK</span>
          </div>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {clockInfo.dateKey} · {displayTz}
          </span>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
          {/* Live Digital Clock */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[#DCE8B2] px-5 py-3.5 shadow-xs text-[#1A2E05]">
            <div className="font-semibold tracking-wider text-[9px] uppercase tracking-wider opacity-80">
              Current Local Clock
            </div>
            <div
              data-testid="scheduler-digital-clock"
              className="mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums"
            >
              {clockInfo.displayClock}
            </div>
            <div className="mt-1 text-[11px] font-medium">
              {liveAdjustedNow.toLocaleDateString('en-US', {
                timeZone: displayTz,
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
            </div>
          </div>

          {/* Active Slot & Real-Time Countdown Timer */}
          <div className="space-y-2">
            {activeSchedule && liveResolved ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={phaseBadge(liveResolved.phase).tone}>
                    {phaseBadge(liveResolved.phase).label}
                  </Badge>
                  <span className="font-semibold text-sm text-[var(--text-primary)] truncate">
                    {activeSchedule.title}
                  </span>
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {liveResolved.currentSlot ? (
                    <>
                      Current {liveResolved.currentSlot.slotType === 'BREAK' ? 'Break' : 'Task'}:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {liveResolved.currentSlot.title}
                      </strong>{' '}
                      ({liveResolved.currentSlot.startTime}–{liveResolved.currentSlot.endTime})
                    </>
                  ) : liveResolved.nextSlot ? (
                    <>
                      Next {liveResolved.nextSlot.slotType === 'BREAK' ? 'Break' : 'Task'}:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {liveResolved.nextSlot.title}
                      </strong>{' '}
                      at {liveResolved.nextSlot.startTime}
                    </>
                  ) : (
                    'No remaining scheduled slots for today.'
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-4 font-mono">
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)] block uppercase">
                      {liveResolved.currentSlot ? 'Slot Countdown' : 'Starts In'}
                    </span>
                    <span
                      data-testid="scheduler-countdown"
                      className="text-xl font-bold tabular-nums text-[#2563EB]"
                    >
                      {formatSecondsAsClock(liveResolved.countdownSeconds)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)] block uppercase">
                      Session Ends In
                    </span>
                    <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                      {formatSecondsAsClock(liveResolved.countdownToSessionEndSeconds)}
                    </span>
                  </div>
                </div>
                {liveResolved.currentSlot && (
                  <div className="h-2 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${
                        liveResolved.currentSlot.slotType === 'BREAK' ? 'bg-amber-400' : 'bg-[#16A34A]'
                      }`}
                      style={{ width: `${currentSlotProgressPct}%` }}
                    />
                  </div>
                )}
              </>
            ) : (
              <div className="text-[var(--text-secondary)]">
                Create and save a schedule below to enable automatic task, break, and session completion transitions.
              </div>
            )}
          </div>

          {/* Override Controls */}
          <div className="flex flex-wrap lg:justify-end gap-2">
            {activeSchedule && liveResolved && (
              <>
                {liveResolved.phase === 'PAUSED' ? (
                  <Button
                    size="sm"
                    disabled={actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ id: activeSchedule.id, action: 'resume' })}
                  >
                    <Play className="h-3.5 w-3.5" /> Resume
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      actionMutation.isPending ||
                      !['WORKING', 'ON_BREAK', 'BEFORE_START', 'BETWEEN_SLOTS'].includes(
                        liveResolved.phase,
                      )
                    }
                    onClick={() => actionMutation.mutate({ id: activeSchedule.id, action: 'pause' })}
                  >
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </Button>
                )}

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    actionMutation.isPending ||
                    (liveResolved.currentSlot?.slotType !== 'BREAK' &&
                      !activeSchedule.slots.some(
                        (s) =>
                          s.slotType === 'BREAK' &&
                          s.endSecondsOfDay > liveResolved.nowSecondsOfDay &&
                          !liveResolved.skippedBreakIds.includes(s.id),
                      ))
                  }
                  onClick={() =>
                    actionMutation.mutate({ id: activeSchedule.id, action: 'skip-break' })
                  }
                >
                  <FastForward className="h-3.5 w-3.5" /> Skip Break
                </Button>

                <Button
                  variant="danger"
                  size="sm"
                  disabled={
                    actionMutation.isPending ||
                    ['COMPLETED', 'STOPPED_MANUALLY', 'INACTIVE'].includes(liveResolved.phase)
                  }
                  onClick={() => actionMutation.mutate({ id: activeSchedule.id, action: 'stop' })}
                >
                  <Square className="h-3.5 w-3.5" /> Stop Session
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Visual Slot Timeline Bar for Active Schedule */}
        {activeSchedule && activeSchedule.slots.length > 0 && liveResolved && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-5 py-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>Today&apos;s Scheduled Blocks</span>
              <span>
                Work: {formatSecondsAsClock(liveResolved.totalTaskSeconds)} · Breaks:{' '}
                {formatSecondsAsClock(liveResolved.totalBreakSeconds)}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeSchedule.slots.map((sl) => {
                const isSkipped = liveResolved.skippedBreakIds.includes(sl.id);
                const isCurrent = liveResolved.currentSlot?.id === sl.id;
                const isDone = liveResolved.completedSlotIds.includes(sl.id);
                return (
                  <div
                    key={sl.id}
                    className={`flex items-center gap-2 rounded-lg border-2 px-2.5 py-1.5 text-[11px] ${
                      isCurrent
                        ? 'border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 text-[#0a0a0a] font-bold shadow-xs'
                        : isSkipped
                          ? 'border-[var(--border-subtle)] opacity-50 line-through'
                          : isDone
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    {sl.slotType === 'BREAK' ? (
                      <Coffee className="h-3.5 w-3.5 text-amber-500" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#8BAC0F]" />
                    )}
                    <span>{sl.title}</span>
                    <span className="font-mono text-[10px] opacity-80">
                      {sl.startTime}–{sl.endTime}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* Create / Edit Smart Schedule Form */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">
              {editingId ? 'Edit Scheduled Automation' : 'Create Smart Time & Break Schedule'}
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Add multiple activity slots and named breaks. Overlapping times are blocked automatically.
            </p>
          </div>
          {editingId && (
            <Button variant="secondary" size="sm" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2">
            <label className="mb-1 block text-[var(--text-secondary)]">Schedule Name</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Standard Engineering Shift"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Recurrence</label>
            <SelectInput
              className="w-full"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as ScheduleRecurrence)}
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="CUSTOM">Custom Recurring</option>
              <option value="ONCE">One Specific Date</option>
            </SelectInput>
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Timezone</label>
            <SelectInput
              className="w-full"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York</option>
              <option value="Europe/London">Europe/London</option>
              <option value="Asia/Singapore">Asia/Singapore</option>
            </SelectInput>
          </div>
        </div>

        {(recurrence === 'WEEKLY' || recurrence === 'CUSTOM') && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3">
            <span className="font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
              <Repeat className="h-3.5 w-3.5" /> Repeat Days:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_LABELS.map((d) => {
                const selected = daysOfWeek.includes(d.val);
                return (
                  <button
                    key={d.val}
                    type="button"
                    onClick={() =>
                      setDaysOfWeek((prev) =>
                        prev.includes(d.val) ? prev.filter((x) => x !== d.val) : [...prev, d.val],
                      )
                    }
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      selected
                        ? 'border-[var(--border-subtle)] bg-[#16A34A] text-[#0a0a0a]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
            {recurrence === 'CUSTOM' && (
              <div className="flex items-center gap-2 ml-auto">
                <span className="text-[var(--text-secondary)]">Or every</span>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={customIntervalDays}
                  onChange={(e) => setCustomIntervalDays(Math.max(1, Number(e.target.value)))}
                  className="w-20"
                />
                <span className="text-[var(--text-secondary)]">days from</span>
                <Input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="w-36"
                />
              </div>
            )}
          </div>
        )}

        {recurrence === 'ONCE' && (
          <div className="flex items-center gap-3">
            <label className="text-[var(--text-secondary)]">Execution Date:</label>
            <Input
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="w-44"
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-[var(--text-secondary)]">Description (optional)</label>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Morning deep work, lunch recharge, and afternoon sprint tasks"
          />
        </div>

        {/* Multi-Slot Editor */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold">Time Slots ({slots.length})</div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  const baseStart = Math.min(86400 - 300, clockInfo.secondsOfDay + 15);
                  let cursor = baseStart;
                  setSlots((prev) =>
                    prev.map((s) => {
                      const durSec = Math.max(60, Math.round((s.durationMinutes || 15) * 60));
                      const startSec = Math.min(cursor, 86400 - 60);
                      const endSec = Math.min(86400, startSec + durSec);
                      cursor = endSec;
                      return {
                        ...s,
                        startTime: formatSecondsOfDay(startSec),
                        endTime: formatSecondsOfDay(endSec),
                        durationMinutes: Math.max(1, Math.round((endSec - startSec) / 60)),
                      };
                    }),
                  );
                  setFormError(null);
                  toast.success('Aligned all slots sequentially starting from current clock');
                }}
              >
                <AlarmClock className="h-3.5 w-3.5 text-cyan-500" /> Align From Now
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSlots((prev) => alignSlotsSequentially(prev));
                  setFormError(null);
                }}
              >
                <Wand2 className="h-3.5 w-3.5 text-[#5848b8]" /> Auto-Align Times
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => addSlot('TASK')}>
                <Plus className="h-3.5 w-3.5" /> Add Task / Activity Slot
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => addSlot('BREAK')}>
                <Coffee className="h-3.5 w-3.5 text-amber-500" /> Add Break Slot
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            {slots.map((slot, idx) => {
              const conflictReason = slotConflictInfo.conflictReasons.get(slot.localId);
              const snapTime = slotConflictInfo.snapTargets.get(slot.localId);
              return (
              <div
                key={slot.localId}
                data-testid={`schedule-slot-row-${idx}`}
                className={`rounded-xl border p-3 space-y-2.5 ${
                  conflictReason
                    ? 'border-rose-500/70 bg-rose-500/5'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={slot.slotType === 'BREAK' ? 'amber' : 'cyan'}>
                      {slot.slotType === 'BREAK' ? `BREAK #${idx + 1}` : `TASK #${idx + 1}`}
                    </Badge>
                    <SelectInput
                      value={slot.slotType}
                      onChange={(e) =>
                        updateSlot(slot.localId, { slotType: e.target.value as ScheduleSlotType })
                      }
                    >
                      <option value="TASK">Work Task / Activity</option>
                      <option value="BREAK">Scheduled Break</option>
                    </SelectInput>
                    {conflictReason && (
                      <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-500">
                        <AlertTriangle className="h-3 w-3" />
                        {conflictReason}
                      </span>
                    )}
                    {snapTime && (
                      <button
                        type="button"
                        onClick={() => {
                          const durSec = Math.max(60, Math.round((slot.durationMinutes || 15) * 60));
                          const newStart = safeTimeToSeconds(snapTime);
                          const newEnd = Math.min(86400, newStart + durSec);
                          updateSlot(slot.localId, {
                            startTime: formatSecondsOfDay(newStart),
                            endTime: formatSecondsOfDay(newEnd),
                          });
                        }}
                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                      >
                        Start at {snapTime}
                      </button>
                    )}
                  </div>
                  {slot.slotType === 'BREAK' && (
                    <div className="flex flex-wrap items-center gap-1">
                      {BREAK_PRESETS.map((preset) => (
                        <button
                          key={preset.title}
                          type="button"
                          onClick={() =>
                            updateSlot(slot.localId, {
                              title: preset.title,
                              description: preset.description,
                              durationMinutes: preset.minutes,
                            })
                          }
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] hover:border-amber-400 cursor-pointer"
                        >
                          {preset.title} ({preset.minutes}m)
                        </button>
                      ))}
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={slots.length <= 1}
                    onClick={() =>
                      setSlots((prev) => prev.filter((item) => item.localId !== slot.localId))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {slot.slotType === 'BREAK' ? 'Break Name' : 'Task / Activity Name'}
                    </label>
                    <Input
                      value={slot.title}
                      onChange={(e) => updateSlot(slot.localId, { title: e.target.value })}
                      placeholder={
                        slot.slotType === 'BREAK' ? 'Lunch Break / Tea Break' : 'Sprint Task'
                      }
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      Start Time (HH:MM:SS)
                    </label>
                    <Input
                      type="time"
                      step={1}
                      value={slot.startTime}
                      onChange={(e) => updateSlot(slot.localId, { startTime: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      End Time (HH:MM:SS)
                    </label>
                    <Input
                      type="time"
                      step={1}
                      value={slot.endTime}
                      onChange={(e) => updateSlot(slot.localId, { endTime: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      Duration (min)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={720}
                      value={slot.durationMinutes}
                      onChange={(e) =>
                        updateSlot(slot.localId, {
                          durationMinutes: Math.max(1, Number(e.target.value)),
                        })
                      }
                    />
                  </div>
                </div>

                <div>
                  <Input
                    value={slot.description}
                    onChange={(e) => updateSlot(slot.localId, { description: e.target.value })}
                    placeholder={
                      slot.slotType === 'BREAK'
                        ? 'Break description (e.g., Lunch Break, Exercise, Walk, Relaxation)'
                        : 'Optional task notes'
                    }
                  />
                </div>
              </div>
              );
            })}
          </div>
        </div>

        {!validationPreview.valid && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-rose-500 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{validationPreview.error}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {slotConflictInfo.hasTaskBreakOverlap && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSlots((prev) => resolveTaskBreakOverlaps(prev));
                      setFormError(null);
                      toast.success('Paused task around break slot with zero overlap');
                    }}
                  >
                    <Coffee className="h-3.5 w-3.5 text-amber-500" /> Pause Task at Break
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSlots((prev) => alignSlotsSequentially(prev));
                    setFormError(null);
                    toast.success('Aligned overlapping slots sequentially');
                  }}
                >
                  <Wand2 className="h-3.5 w-3.5 text-[#5848b8]" /> Auto-Fix Overlap (Chain Slots)
                </Button>
              </div>
            </div>
          </div>
        )}
        {validationPreview.valid && title.trim().length < 2 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-600">
            Enter a Schedule Name (at least 2 characters) above to arm this schedule.
          </div>
        )}
        {formError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-rose-500">
            {formError}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button
            disabled={!validationPreview.valid || title.trim().length < 2 || saveMutation.isPending}
            onClick={() => {
              setFormError(null);
              saveMutation.mutate();
            }}
          >
            <CalendarClock className="h-4 w-4" />
            {saveMutation.isPending
              ? 'Saving...'
              : editingId
                ? 'Update Smart Schedule'
                : 'Save & Arm Smart Schedule'}
          </Button>
        </div>
      </Card>

      {/* Saved Schedules + Recent Automation Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 space-y-3">
          <div className="font-semibold text-sm">Saved Schedules</div>
          {isLoading ? (
            <div className="text-[var(--text-muted)]">Loading saved schedules...</div>
          ) : isError ? (
            <ErrorState message="Unable to load schedules" onRetry={onRetry} />
          ) : !schedulerData?.schedules.length ? (
            <EmptyState
              title="No schedules configured"
              description="Save a schedule above to automatically run tasks, breaks, and session completion."
            />
          ) : (
            <div className="space-y-2.5">
              {schedulerData.schedules.map((s) => {
                const resolved = resolveScheduleTimelineAt(
                  s as unknown as ScheduleDefinitionLike,
                  liveAdjustedNow,
                );
                const badge = phaseBadge(resolved.phase);
                return (
                  <div
                    key={s.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-[var(--text-primary)]">
                          {s.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {s.recurrence} · {s.slots.length} slots · {s.timezone}
                        </div>
                      </div>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={toggleEnabledMutation.isPending}
                        onClick={() => toggleEnabledMutation.mutate(s)}
                      >
                        {s.isEnabled ? 'Disable' : 'Enable'}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => loadForEdit(s)}>
                        <Pencil className="h-3 w-3" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(s.id)}
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Bell className="h-4 w-4 text-cyan-400" />
            <span>Automation Transition &amp; Alert History</span>
          </div>
          {!schedulerData?.events.length ? (
            <EmptyState
              title="No schedule transitions yet"
              description="Automatic starts, breaks, resumes, and completions will log here."
            />
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {schedulerData.events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">{ev.title}</span>
                    <Badge
                      tone={
                        ev.eventType.includes('BREAK_STARTED')
                          ? 'amber'
                          : ev.eventType.includes('COMPLETED') || ev.eventType.includes('TASK')
                            ? 'emerald'
                            : 'cyan'
                      }
                    >
                      {ev.eventType}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    {ev.message}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                    {formatIstTimestamp(ev.occurredAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
