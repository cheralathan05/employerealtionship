export interface BreakInterval {
  startedAt: Date | string;
  endedAt: Date | string | null;
}

export interface ActivityBucketTotals {
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  keyboardCount: number;
  mouseClickCount: number;
  mouseMovementCount: number;
}

export interface SessionCalculationResult {
  elapsedSeconds: number;
  breakSeconds: number;
  netWorkSeconds: number;
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  elapsedMinutes: number;
  breakMinutes: number;
  netWorkMinutes: number;
  activeMinutes: number;
  idleMinutes: number;
  unclassifiedMinutes: number;
  targetCompletionPct: number;
}

export function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Elapsed seconds = Clock Out (or reference time) - Clock In, clamped to >= 0.
 */
export function calculateElapsedSeconds(
  clockInAt: Date | string,
  clockOutAt: Date | string | null,
  referenceNow: Date = new Date(),
): number {
  const startMs = toDate(clockInAt).getTime();
  const endMs = clockOutAt ? toDate(clockOutAt).getTime() : referenceNow.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }
  return Math.floor((endMs - startMs) / 1000);
}

/**
 * Sum valid break durations, clamping any break bounds within the session window.
 */
export function calculateBreakSeconds(
  breaks: BreakInterval[],
  sessionStartAt: Date | string,
  sessionEndAt: Date | string | null,
  referenceNow: Date = new Date(),
): number {
  const sessionStartMs = toDate(sessionStartAt).getTime();
  const sessionEndMs = sessionEndAt ? toDate(sessionEndAt).getTime() : referenceNow.getTime();
  if (sessionEndMs <= sessionStartMs) return 0;

  // Merge overlapping intervals defensively so double-counting cannot occur.
  const intervals: Array<[number, number]> = [];
  for (const b of breaks) {
    const rawStart = toDate(b.startedAt).getTime();
    const rawEnd = b.endedAt ? toDate(b.endedAt).getTime() : sessionEndMs;
    const clampedStart = Math.max(sessionStartMs, rawStart);
    const clampedEnd = Math.min(sessionEndMs, rawEnd);
    if (clampedEnd > clampedStart) {
      intervals.push([clampedStart, clampedEnd]);
    }
  }
  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = intervals[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }

  const totalMs = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return Math.floor(totalMs / 1000);
}

/**
 * Net working seconds = max(0, Elapsed - Break).
 */
export function calculateNetWorkingSeconds(elapsedSeconds: number, breakSeconds: number): number {
  return Math.max(0, Math.floor(elapsedSeconds) - Math.max(0, Math.floor(breakSeconds)));
}

/**
 * Target completion percentage = (Net Working Minutes / Target Minutes) * 100, rounded to 1 decimal.
 */
export function calculateTargetCompletionPct(netWorkMinutes: number, targetMinutes: number): number {
  const safeNet = Number.isFinite(netWorkMinutes) ? netWorkMinutes : 0;
  const safeTarget = Number.isFinite(targetMinutes) ? targetMinutes : 0;
  if (safeTarget <= 0 || safeNet <= 0) return 0;
  return Math.round(((safeNet / safeTarget) * 100) * 10) / 10;
}

/**
 * Classify a single activity bucket without double counting and without fabricating missing data.
 */
export function classifyActivityBucket(params: {
  bucketSeconds: number;
  secondsSinceLastInput: number;
  idleThresholdSeconds: number;
  hasQualifyingInputInBucket: boolean;
  isOnBreak?: boolean;
  isDeviceLocked?: boolean;
  permissionLost?: boolean;
}): { activeSeconds: number; idleSeconds: number; unclassifiedSeconds: number } {
  const bucket = Math.max(0, Math.floor(params.bucketSeconds));
  if (bucket === 0) {
    return { activeSeconds: 0, idleSeconds: 0, unclassifiedSeconds: 0 };
  }
  // Break time is tracked separately and never counted as active or idle work time.
  if (params.isOnBreak) {
    return { activeSeconds: 0, idleSeconds: 0, unclassifiedSeconds: 0 };
  }
  // Permission loss or lock state is marked unclassified rather than guessing idle/active.
  if (params.permissionLost || params.isDeviceLocked) {
    return { activeSeconds: 0, idleSeconds: 0, unclassifiedSeconds: bucket };
  }
  if (params.hasQualifyingInputInBucket || params.secondsSinceLastInput < params.idleThresholdSeconds) {
    return { activeSeconds: bucket, idleSeconds: 0, unclassifiedSeconds: 0 };
  }
  return { activeSeconds: 0, idleSeconds: bucket, unclassifiedSeconds: 0 };
}

/**
 * Compute authoritative session metrics from clock-in/out, breaks, and activity buckets.
 */
export function calculateSessionMetrics(params: {
  clockInAt: Date | string;
  clockOutAt: Date | string | null;
  breaks: BreakInterval[];
  buckets: ActivityBucketTotals[];
  dailyTargetMinutes: number;
  referenceNow?: Date;
}): SessionCalculationResult {
  const now = params.referenceNow ?? new Date();
  const elapsedSeconds = calculateElapsedSeconds(params.clockInAt, params.clockOutAt, now);
  const breakSeconds = calculateBreakSeconds(params.breaks, params.clockInAt, params.clockOutAt, now);
  const netWorkSeconds = calculateNetWorkingSeconds(elapsedSeconds, breakSeconds);

  let activeSeconds = 0;
  let idleSeconds = 0;
  let unclassifiedSeconds = 0;
  for (const b of params.buckets) {
    activeSeconds += Math.max(0, Math.floor(b.activeSeconds));
    idleSeconds += Math.max(0, Math.floor(b.idleSeconds));
    unclassifiedSeconds += Math.max(0, Math.floor(b.unclassifiedSeconds));
  }

  // Ensure classified work intervals never exceed net working seconds,
  // and any unrecorded/disconnected gap within netWorkSeconds is accounted as unclassifiedSeconds
  // so that active + idle + unclassified === netWorkSeconds.
  const totalClassified = activeSeconds + idleSeconds + unclassifiedSeconds;
  if (totalClassified > netWorkSeconds && totalClassified > 0) {
    const scale = netWorkSeconds / totalClassified;
    activeSeconds = Math.floor(activeSeconds * scale);
    idleSeconds = Math.floor(idleSeconds * scale);
    unclassifiedSeconds = Math.max(0, netWorkSeconds - activeSeconds - idleSeconds);
  } else if (totalClassified < netWorkSeconds) {
    unclassifiedSeconds += netWorkSeconds - totalClassified;
  }

  const elapsedMinutes = Math.floor(elapsedSeconds / 60);
  const breakMinutes = Math.floor(breakSeconds / 60);
  const netWorkMinutes = Math.floor(netWorkSeconds / 60);
  const activeMinutes = Math.floor(activeSeconds / 60);
  const idleMinutes = Math.floor(idleSeconds / 60);
  const unclassifiedMinutes = Math.floor(unclassifiedSeconds / 60);
  const targetCompletionPct = calculateTargetCompletionPct(
    netWorkMinutes,
    params.dailyTargetMinutes,
  );

  return {
    elapsedSeconds,
    breakSeconds,
    netWorkSeconds,
    activeSeconds,
    idleSeconds,
    unclassifiedSeconds,
    elapsedMinutes,
    breakMinutes,
    netWorkMinutes,
    activeMinutes,
    idleMinutes,
    unclassifiedMinutes,
    targetCompletionPct,
  };
}

/**
 * Format a UTC Date into YYYY-MM-DD in the given IANA timezone (default Asia/Kolkata).
 */
export function toLocalDateKey(date: Date | string, timeZone: string = 'Asia/Kolkata'): string {
  const d = toDate(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Find the exact UTC timestamp of the next local midnight after `utcDate` in `timeZone`.
 * Handles half-hour offsets (Asia/Kolkata +05:30) and DST transitions accurately.
 */
export function getNextLocalMidnightUtc(
  utcDate: Date,
  timeZone: string = 'Asia/Kolkata',
): Date {
  const startDayKey = toLocalDateKey(utcDate, timeZone);
  // Step forward in 1-hour increments up to 28 hours to cross local midnight even on 25h DST days.
  let lo = utcDate.getTime();
  let hi = lo + 28 * 3600 * 1000;
  let probe = lo;
  while (probe <= hi) {
    if (toLocalDateKey(new Date(probe), timeZone) !== startDayKey) {
      hi = probe;
      lo = Math.max(utcDate.getTime(), probe - 3600 * 1000);
      break;
    }
    probe += 3600 * 1000;
  }
  // Binary search to exact second boundary.
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (toLocalDateKey(new Date(mid), timeZone) === startDayKey) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return new Date(lo);
}

/**
 * Convert a local calendar date key (`YYYY-MM-DD`) in `timeZone` into exact UTC [startUtc, endUtc].
 */
export function getLocalDayBoundsUtc(
  dateKey: string,
  timeZone: string = 'Asia/Kolkata',
): { startUtc: Date; endUtc: Date } {
  const base = new Date(`${dateKey}T00:00:00.000Z`);
  let cursor = new Date(base.getTime() - 16 * 3600 * 1000);
  let guard = 0;
  while (toLocalDateKey(cursor, timeZone) < dateKey && guard < 4) {
    cursor = getNextLocalMidnightUtc(cursor, timeZone);
    guard += 1;
  }
  const startUtc = cursor;
  const endUtc = new Date(getNextLocalMidnightUtc(startUtc, timeZone).getTime() - 1);
  return { startUtc, endUtc };
}

export interface DaySlice {
  dateKey: string;
  startUtc: Date;
  endUtc: Date;
  seconds: number;
}

/**
 * Split any [start, end] interval across local midnight boundaries in `timeZone`.
 */
export function splitIntervalByLocalDay(
  start: Date | string,
  end: Date | string,
  timeZone: string = 'Asia/Kolkata',
): DaySlice[] {
  const startUtc = toDate(start);
  const endUtc = toDate(end);
  if (endUtc.getTime() <= startUtc.getTime()) return [];

  const slices: DaySlice[] = [];
  let cursor = startUtc;
  while (cursor.getTime() < endUtc.getTime()) {
    const dateKey = toLocalDateKey(cursor, timeZone);
    const nextMidnight = getNextLocalMidnightUtc(cursor, timeZone);
    const sliceEnd = nextMidnight.getTime() < endUtc.getTime() ? nextMidnight : endUtc;
    const seconds = Math.max(0, Math.floor((sliceEnd.getTime() - cursor.getTime()) / 1000));
    if (seconds > 0) {
      slices.push({
        dateKey,
        startUtc: cursor,
        endUtc: sliceEnd,
        seconds,
      });
    }
    cursor = sliceEnd;
  }
  return slices;
}

export function formatMinutesAsHoursMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalMinutes) ? totalMinutes : 0));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hours}h ${mins.toString().padStart(2, '0')}m`;
}

export function formatSecondsAsClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs
    .toString()
    .padStart(2, '0')}`;
}

export function classifyLiveEmployeeState(params: {
  hasOpenSession: boolean;
  sessionStatus?: string | null;
  onBreak?: boolean;
  clockInAt?: Date | string | null;
  lastInputAt?: Date | string | null;
  lastHeartbeatAt?: Date | string | null;
  latestBucketRecordedAt?: Date | string | null;
  latestBucketActiveSeconds?: number | null;
  latestBucketIdleSeconds?: number | null;
  latestBucketUnclassifiedSeconds?: number | null;
  idleThresholdSeconds: number;
  referenceNow?: Date;
}): {
  status: 'ACTIVE' | 'IDLE' | 'BREAK' | 'UNCLASSIFIED' | 'NOT_CLOCKED_IN';
  secondsSinceLastInput: number | null;
  isThresholdExceeded: boolean;
} {
  if (!params.hasOpenSession) {
    return { status: 'NOT_CLOCKED_IN', secondsSinceLastInput: null, isThresholdExceeded: false };
  }
  if (params.onBreak || params.sessionStatus === 'ON_BREAK') {
    return { status: 'BREAK', secondsSinceLastInput: null, isThresholdExceeded: false };
  }

  const nowMs = (params.referenceNow ?? new Date()).getTime();
  const threshold = Math.max(1, Math.floor(params.idleThresholdSeconds || 300));
  const bucketRecMs = params.latestBucketRecordedAt ? toDate(params.latestBucketRecordedAt).getTime() : null;
  const lastInputMs = params.lastInputAt ? toDate(params.lastInputAt).getTime() : null;
  const clockInMs = params.clockInAt ? toDate(params.clockInAt).getTime() : nowMs;

  const anchorMs = lastInputMs ?? bucketRecMs ?? clockInMs;
  const secondsSinceLastInput = Math.max(0, Math.floor((nowMs - anchorMs) / 1000));

  const actSec = Math.max(0, params.latestBucketActiveSeconds ?? 0);
  const idleSec = Math.max(0, params.latestBucketIdleSeconds ?? 0);
  const unclSec = Math.max(0, params.latestBucketUnclassifiedSeconds ?? 0);

  if (unclSec >= actSec && unclSec > idleSec && unclSec > 0) {
    const bucketAge = bucketRecMs ? Math.max(0, Math.floor((nowMs - bucketRecMs) / 1000)) : 0;
    if (bucketAge < threshold) {
      return { status: 'UNCLASSIFIED', secondsSinceLastInput, isThresholdExceeded: false };
    }
  }

  if (secondsSinceLastInput >= threshold) {
    return { status: 'IDLE', secondsSinceLastInput, isThresholdExceeded: true };
  }

  if (
    idleSec > actSec &&
    bucketRecMs !== null &&
    (lastInputMs === null || bucketRecMs >= lastInputMs)
  ) {
    return { status: 'IDLE', secondsSinceLastInput: Math.max(secondsSinceLastInput, threshold), isThresholdExceeded: true };
  }

  return { status: 'ACTIVE', secondsSinceLastInput, isThresholdExceeded: false };
}
