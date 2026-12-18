import { toLocalDateKey } from './time.js';

export type ScheduleRecurrence = 'ONCE' | 'DAILY' | 'WEEKLY' | 'CUSTOM';
export type ScheduleSlotType = 'TASK' | 'BREAK';

export interface ScheduleSlotInputLike {
  id?: string;
  slotType: ScheduleSlotType;
  title: string;
  description?: string | null;
  startTime: string;
  endTime: string;
}

export interface NormalizedScheduleSlot extends ScheduleSlotInputLike {
  id: string;
  startTime: string;
  endTime: string;
  startSecondsOfDay: number;
  endSecondsOfDay: number;
  durationSeconds: number;
  sortOrder: number;
}

export interface ScheduleDefinitionLike {
  id: string;
  title: string;
  recurrence: ScheduleRecurrence;
  scheduleDate?: string | null;
  daysOfWeek: number[];
  customIntervalDays?: number | null;
  timezone: string;
  isEnabled: boolean;
  isPaused: boolean;
  manuallyStoppedDate?: string | null;
  skippedBreaksByDate?: Record<string, string[]> | null;
  slots: Array<{
    id: string;
    slotType: ScheduleSlotType;
    title: string;
    description?: string | null;
    startTime: string;
    endTime: string;
    startSecondsOfDay: number;
    endSecondsOfDay: number;
    durationSeconds: number;
    sortOrder?: number;
  }>;
}

export type ScheduleLivePhase =
  | 'INACTIVE'
  | 'NOT_SCHEDULED_TODAY'
  | 'STOPPED_MANUALLY'
  | 'PAUSED'
  | 'BEFORE_START'
  | 'WORKING'
  | 'ON_BREAK'
  | 'BETWEEN_SLOTS'
  | 'COMPLETED';

export interface ResolvedScheduleTimeline {
  dateKey: string;
  nowSecondsOfDay: number;
  appliesToday: boolean;
  phase: ScheduleLivePhase;
  currentSlot: ScheduleDefinitionLike['slots'][number] | null;
  nextSlot: ScheduleDefinitionLike['slots'][number] | null;
  countdownSeconds: number;
  sessionStartSeconds: number | null;
  sessionEndSeconds: number | null;
  countdownToSessionEndSeconds: number;
  completedSlotIds: string[];
  skippedBreakIds: string[];
  trackedTaskSeconds: number;
  trackedBreakSeconds: number;
  totalTaskSeconds: number;
  totalBreakSeconds: number;
}

/**
 * Parse "HH:MM" or "HH:MM:SS" (including "24:00" / "24:00:00") into seconds of day [0..86400].
 */
export function parseTimeOfDayToSeconds(raw: string): number {
  const trimmed = raw.trim();
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid time format "${raw}". Expected HH:MM or HH:MM:SS`);
  }
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = Number(match[3] ?? '0');

  if (hh === 24 && mm === 0 && ss === 0) {
    return 86400;
  }
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    throw new Error(`Out-of-range time "${raw}"`);
  }
  return hh * 3600 + mm * 60 + ss;
}

export function formatSecondsOfDay(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(86400, Math.floor(totalSeconds)));
  const hh = Math.floor(clamped / 3600);
  const mm = Math.floor((clamped % 3600) / 60);
  const ss = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function validateAndSortScheduleSlots<T extends ScheduleSlotInputLike>(
  slots: T[],
): Array<NormalizedScheduleSlot> {
  if (!slots || slots.length === 0) {
    throw new Error('At least one scheduled task slot is required');
  }

  const parsed = slots.map((slot, index) => {
    const startSec = parseTimeOfDayToSeconds(slot.startTime);
    const endSec = parseTimeOfDayToSeconds(slot.endTime);
    if (endSec <= startSec) {
      throw new Error(
        `Slot "${slot.title || `Slot ${index + 1}`}" end time (${slot.endTime}) must be after start time (${slot.startTime})`,
      );
    }
    return {
      id: slot.id ?? `slot-${index}`,
      slotType: slot.slotType,
      title: slot.title.trim(),
      description: slot.description?.trim() || null,
      startTime: formatSecondsOfDay(startSec),
      endTime: formatSecondsOfDay(endSec),
      startSecondsOfDay: startSec,
      endSecondsOfDay: endSec,
      durationSeconds: endSec - startSec,
      sortOrder: index,
    };
  });

  if (!parsed.some((s) => s.slotType === 'TASK')) {
    throw new Error('Schedule must contain at least one task or work activity slot');
  }

  parsed.sort((a, b) => a.startSecondsOfDay - b.startSecondsOfDay);

  for (let i = 1; i < parsed.length; i++) {
    const prev = parsed[i - 1];
    const curr = parsed[i];
    if (curr.startSecondsOfDay < prev.endSecondsOfDay) {
      throw new Error(
        `Overlapping schedule slots detected: "${prev.title}" (${prev.startTime}–${prev.endTime}) overlaps "${curr.title}" (${curr.startTime}–${curr.endTime})`,
      );
    }
  }

  return parsed.map((s, idx) => ({ ...s, sortOrder: idx }));
}

export function getLocalDayOfWeekFromDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getLocalClockInfo(
  date: Date,
  timeZone: string,
): { dateKey: string; secondsOfDay: number; dayOfWeek: number; displayClock: string } {
  const dateKey = toLocalDateKey(date, timeZone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  const hh = get('hour') % 24;
  const mm = get('minute');
  const ss = get('second');
  const secondsOfDay = hh * 3600 + mm * 60 + ss;
  const displayClock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return {
    dateKey,
    secondsOfDay,
    dayOfWeek: getLocalDayOfWeekFromDateKey(dateKey),
    displayClock,
  };
}

export function doesScheduleApplyToDate(
  schedule: {
    recurrence: ScheduleRecurrence;
    scheduleDate?: string | null;
    daysOfWeek: number[];
    customIntervalDays?: number | null;
  },
  dateKey: string,
): boolean {
  if (schedule.recurrence === 'ONCE') {
    return Boolean(schedule.scheduleDate && schedule.scheduleDate === dateKey);
  }
  if (schedule.scheduleDate && dateKey < schedule.scheduleDate) {
    return false;
  }
  if (schedule.recurrence === 'DAILY') {
    return true;
  }
  const dow = getLocalDayOfWeekFromDateKey(dateKey);
  if (schedule.recurrence === 'WEEKLY') {
    return schedule.daysOfWeek.includes(dow);
  }
  // CUSTOM recurrence: either weekday match or interval-days cadence from anchor scheduleDate
  if (schedule.daysOfWeek.length > 0 && schedule.daysOfWeek.includes(dow)) {
    return true;
  }
  if (schedule.customIntervalDays && schedule.customIntervalDays >= 1) {
    const anchor = schedule.scheduleDate ?? dateKey;
    const [ay, am, ad] = anchor.split('-').map(Number);
    const [cy, cm, cd] = dateKey.split('-').map(Number);
    const diffDays = Math.round(
      (Date.UTC(cy, cm - 1, cd) - Date.UTC(ay, am - 1, ad)) / 86400000,
    );
    return diffDays >= 0 && diffDays % schedule.customIntervalDays === 0;
  }
  return false;
}

function schedulesShareAnyDay(
  a: {
    recurrence: ScheduleRecurrence;
    scheduleDate?: string | null;
    daysOfWeek: number[];
    customIntervalDays?: number | null;
  },
  b: {
    recurrence: ScheduleRecurrence;
    scheduleDate?: string | null;
    daysOfWeek: number[];
    customIntervalDays?: number | null;
  },
): boolean {
  if (a.recurrence === 'ONCE' && a.scheduleDate) {
    return doesScheduleApplyToDate(b, a.scheduleDate);
  }
  if (b.recurrence === 'ONCE' && b.scheduleDate) {
    return doesScheduleApplyToDate(a, b.scheduleDate);
  }
  if (a.recurrence === 'DAILY' || b.recurrence === 'DAILY') {
    return true;
  }
  if (a.daysOfWeek.length > 0 && b.daysOfWeek.length > 0) {
    return a.daysOfWeek.some((d) => b.daysOfWeek.includes(d));
  }
  // Check next 30 days overlap for custom intervals
  const start = new Date();
  for (let i = 0; i < 30; i++) {
    const dk = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    if (doesScheduleApplyToDate(a, dk) && doesScheduleApplyToDate(b, dk)) {
      return true;
    }
  }
  return false;
}

export function findCrossScheduleOverlap(
  candidate: {
    id?: string;
    isEnabled: boolean;
    recurrence: ScheduleRecurrence;
    scheduleDate?: string | null;
    daysOfWeek: number[];
    customIntervalDays?: number | null;
    slots: Array<{ title: string; startTime: string; endTime: string; startSecondsOfDay: number; endSecondsOfDay: number }>;
  },
  existing: Array<{
    id: string;
    title: string;
    isEnabled: boolean;
    recurrence: ScheduleRecurrence;
    scheduleDate?: string | null;
    daysOfWeek: number[];
    customIntervalDays?: number | null;
    slots: Array<{ title: string; startTime: string; endTime: string; startSecondsOfDay: number; endSecondsOfDay: number }>;
  }>,
): string | null {
  if (!candidate.isEnabled) return null;
  for (const other of existing) {
    if (!other.isEnabled) continue;
    if (candidate.id && other.id === candidate.id) continue;
    if (!schedulesShareAnyDay(candidate, other)) continue;
    for (const sA of candidate.slots) {
      for (const sB of other.slots) {
        if (sA.startSecondsOfDay < sB.endSecondsOfDay && sB.startSecondsOfDay < sA.endSecondsOfDay) {
          return `Schedule "${other.title}" already occupies ${sB.startTime}–${sB.endTime} (${sB.title}), overlapping with "${sA.title}" (${sA.startTime}–${sA.endTime}).`;
        }
      }
    }
  }
  return null;
}

export function resolveScheduleTimelineAt(
  schedule: ScheduleDefinitionLike,
  nowDate: Date = new Date(),
): ResolvedScheduleTimeline {
  const tz = schedule.timezone || 'Asia/Kolkata';
  const { dateKey, secondsOfDay } = getLocalClockInfo(nowDate, tz);
  const skippedBreakIds =
    (schedule.skippedBreaksByDate && schedule.skippedBreaksByDate[dateKey]) || [];

  const ordered = [...schedule.slots].sort((a, b) => a.startSecondsOfDay - b.startSecondsOfDay);
  const totalTaskSeconds = ordered
    .filter((s) => s.slotType === 'TASK')
    .reduce((acc, s) => acc + s.durationSeconds, 0);
  const totalBreakSeconds = ordered
    .filter((s) => s.slotType === 'BREAK' && !skippedBreakIds.includes(s.id))
    .reduce((acc, s) => acc + s.durationSeconds, 0);

  const sessionStartSeconds = ordered.length > 0 ? ordered[0].startSecondsOfDay : null;
  const sessionEndSeconds =
    ordered.length > 0 ? ordered[ordered.length - 1].endSecondsOfDay : null;

  const appliesToday = doesScheduleApplyToDate(schedule, dateKey);

  const base: Omit<
    ResolvedScheduleTimeline,
    'phase' | 'currentSlot' | 'nextSlot' | 'countdownSeconds' | 'countdownToSessionEndSeconds'
  > = {
    dateKey,
    nowSecondsOfDay: secondsOfDay,
    appliesToday,
    sessionStartSeconds,
    sessionEndSeconds,
    completedSlotIds: [],
    skippedBreakIds,
    trackedTaskSeconds: 0,
    trackedBreakSeconds: 0,
    totalTaskSeconds,
    totalBreakSeconds,
  };

  if (!schedule.isEnabled) {
    return {
      ...base,
      phase: 'INACTIVE',
      currentSlot: null,
      nextSlot: ordered[0] ?? null,
      countdownSeconds: 0,
      countdownToSessionEndSeconds: 0,
    };
  }

  if (!appliesToday) {
    return {
      ...base,
      phase: 'NOT_SCHEDULED_TODAY',
      currentSlot: null,
      nextSlot: ordered[0] ?? null,
      countdownSeconds: 0,
      countdownToSessionEndSeconds: 0,
    };
  }

  // Convert skipped breaks into effective working/active slots if flanked or keep skipped
  const effectiveSlots = ordered.map((slot) =>
    slot.slotType === 'BREAK' && skippedBreakIds.includes(slot.id)
      ? { ...slot, slotType: 'TASK' as const, title: `${slot.title} (Skipped → Work)` }
      : slot,
  );

  for (const s of effectiveSlots) {
    if (secondsOfDay >= s.endSecondsOfDay) {
      base.completedSlotIds.push(s.id);
      if (s.slotType === 'TASK') base.trackedTaskSeconds += s.durationSeconds;
      else base.trackedBreakSeconds += s.durationSeconds;
    } else if (secondsOfDay >= s.startSecondsOfDay && secondsOfDay < s.endSecondsOfDay) {
      const elapsed = secondsOfDay - s.startSecondsOfDay;
      if (s.slotType === 'TASK') base.trackedTaskSeconds += elapsed;
      else base.trackedBreakSeconds += elapsed;
    }
  }

  if (schedule.manuallyStoppedDate === dateKey) {
    return {
      ...base,
      phase: 'STOPPED_MANUALLY',
      currentSlot: null,
      nextSlot: null,
      countdownSeconds: 0,
      countdownToSessionEndSeconds: 0,
    };
  }

  if (sessionEndSeconds !== null && secondsOfDay >= sessionEndSeconds) {
    return {
      ...base,
      phase: 'COMPLETED',
      currentSlot: null,
      nextSlot: null,
      countdownSeconds: 0,
      countdownToSessionEndSeconds: 0,
    };
  }

  const currentSlot =
    effectiveSlots.find(
      (s) => secondsOfDay >= s.startSecondsOfDay && secondsOfDay < s.endSecondsOfDay,
    ) ?? null;

  const nextSlot =
    effectiveSlots.find((s) => s.startSecondsOfDay > secondsOfDay) ?? null;

  const countdownToSessionEndSeconds =
    sessionEndSeconds !== null && secondsOfDay < sessionEndSeconds
      ? Math.max(0, sessionEndSeconds - secondsOfDay)
      : 0;

  if (schedule.isPaused) {
    return {
      ...base,
      phase: 'PAUSED',
      currentSlot,
      nextSlot,
      countdownSeconds: currentSlot
        ? Math.max(0, currentSlot.endSecondsOfDay - secondsOfDay)
        : nextSlot
          ? Math.max(0, nextSlot.startSecondsOfDay - secondsOfDay)
          : 0,
      countdownToSessionEndSeconds,
    };
  }

  if (currentSlot) {
    return {
      ...base,
      phase: currentSlot.slotType === 'BREAK' ? 'ON_BREAK' : 'WORKING',
      currentSlot,
      nextSlot,
      countdownSeconds: Math.max(0, currentSlot.endSecondsOfDay - secondsOfDay),
      countdownToSessionEndSeconds,
    };
  }

  if (sessionStartSeconds !== null && secondsOfDay < sessionStartSeconds) {
    return {
      ...base,
      phase: 'BEFORE_START',
      currentSlot: null,
      nextSlot: effectiveSlots[0] ?? null,
      countdownSeconds: Math.max(0, sessionStartSeconds - secondsOfDay),
      countdownToSessionEndSeconds,
    };
  }

  return {
    ...base,
    phase: 'BETWEEN_SLOTS',
    currentSlot: null,
    nextSlot,
    countdownSeconds: nextSlot ? Math.max(0, nextSlot.startSecondsOfDay - secondsOfDay) : 0,
    countdownToSessionEndSeconds,
  };
}
