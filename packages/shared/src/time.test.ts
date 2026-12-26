import { describe, expect, it } from 'vitest';
import {
  calculateBreakSeconds,
  calculateElapsedSeconds,
  calculateNetWorkingSeconds,
  calculateSessionMetrics,
  calculateTargetCompletionPct,
  classifyActivityBucket,
  classifyLiveEmployeeState,
  computeLiveOpenIntervalMetrics,
  formatMinutesAsHoursMinutes,
  formatSecondsAsClock,
  getLocalDayBoundsUtc,
  splitIntervalByLocalDay,
  toLocalDateKey,
} from './time.js';

describe('Centralized Time & Activity Calculation Engine', () => {
  it('computes elapsed, break, net working time, and target completion accurately', () => {
    const clockIn = '2026-12-16T03:30:00.000Z'; // 09:00 IST
    const clockOut = '2026-12-16T12:30:00.000Z'; // 18:00 IST (9h elapsed = 540m)
    const result = calculateSessionMetrics({
      clockInAt: clockIn,
      clockOutAt: clockOut,
      breaks: [
        {
          startedAt: '2026-12-16T07:30:00.000Z', // 13:00 IST
          endedAt: '2026-12-16T08:30:00.000Z', // 14:00 IST (60m break)
        },
      ],
      buckets: [
        {
          activeSeconds: 25200,
          idleSeconds: 3600,
          unclassifiedSeconds: 0,
          keyboardCount: 4200,
          mouseClickCount: 900,
          mouseMovementCount: 15000,
        },
      ],
      dailyTargetMinutes: 480,
    });

    expect(result.elapsedMinutes).toBe(540);
    expect(result.breakMinutes).toBe(60);
    expect(result.netWorkMinutes).toBe(480);
    expect(result.activeMinutes).toBe(420);
    expect(result.idleMinutes).toBe(60);
    expect(result.targetCompletionPct).toBe(100);
  });

  it('merges overlapping breaks without double counting and clamps negative values to zero', () => {
    const clockIn = '2026-12-16T04:00:00.000Z';
    const clockOut = '2026-12-16T06:00:00.000Z'; // 7200s
    const breakSec = calculateBreakSeconds(
      [
        { startedAt: '2026-12-16T04:30:00.000Z', endedAt: '2026-12-16T05:00:00.000Z' },
        { startedAt: '2026-12-16T04:45:00.000Z', endedAt: '2026-12-16T05:15:00.000Z' },
      ],
      clockIn,
      clockOut,
    );
    expect(breakSec).toBe(2700); // 45 mins, not 60 mins
    expect(calculateNetWorkingSeconds(7200, breakSec)).toBe(4500);
    expect(calculateElapsedSeconds(clockOut, clockIn)).toBe(0);
    expect(calculateTargetCompletionPct(0, 480)).toBe(0);
  });

  it('splits a session crossing midnight in Asia/Kolkata accurately', () => {
    // 2026-12-16 23:00 IST = 2026-12-16T17:30:00Z
    // 2026-12-17 02:00 IST = 2026-12-16T20:30:00Z
    const slices = splitIntervalByLocalDay(
      '2026-12-16T17:30:00.000Z',
      '2026-12-16T20:30:00.000Z',
      'Asia/Kolkata',
    );
    expect(slices).toHaveLength(2);
    expect(slices[0].dateKey).toBe('2026-12-16');
    expect(slices[0].seconds).toBe(3600); // 1h before midnight IST
    expect(slices[1].dateKey).toBe('2026-12-17');
    expect(slices[1].seconds).toBe(7200); // 2h after midnight IST
  });

  it('handles DST spring-forward transitions in America/New_York without drifting day keys', () => {
    // 2026-03-08 is US DST spring forward (23-hour day in America/New_York)
    const slices = splitIntervalByLocalDay(
      '2026-03-08T04:00:00.000Z', // 2026-03-07 23:00 EST
      '2026-03-09T05:00:00.000Z', // 2026-03-09 01:00 EDT
      'America/New_York',
    );
    expect(slices.map((s) => s.dateKey)).toEqual(['2026-03-07', '2026-03-08', '2026-03-09']);
    expect(slices[0].seconds).toBe(3600);
    expect(slices[1].seconds).toBe(23 * 3600);
    expect(slices[2].seconds).toBe(3600);
  });

  it('classifies activity buckets without fabricating missing or locked intervals', () => {
    expect(
      classifyActivityBucket({
        bucketSeconds: 60,
        secondsSinceLastInput: 10,
        idleThresholdSeconds: 300,
        hasQualifyingInputInBucket: true,
      }),
    ).toEqual({ activeSeconds: 60, idleSeconds: 0, unclassifiedSeconds: 0 });

    expect(
      classifyActivityBucket({
        bucketSeconds: 60,
        secondsSinceLastInput: 400,
        idleThresholdSeconds: 300,
        hasQualifyingInputInBucket: false,
      }),
    ).toEqual({ activeSeconds: 0, idleSeconds: 60, unclassifiedSeconds: 0 });

    expect(
      classifyActivityBucket({
        bucketSeconds: 60,
        secondsSinceLastInput: 400,
        idleThresholdSeconds: 300,
        hasQualifyingInputInBucket: false,
        permissionLost: true,
      }),
    ).toEqual({ activeSeconds: 0, idleSeconds: 0, unclassifiedSeconds: 60 });

    expect(
      classifyActivityBucket({
        bucketSeconds: 60,
        secondsSinceLastInput: 0,
        idleThresholdSeconds: 300,
        hasQualifyingInputInBucket: true,
        isOnBreak: true,
      }),
    ).toEqual({ activeSeconds: 0, idleSeconds: 0, unclassifiedSeconds: 0 });
  });

  it('formats local dates and clocks correctly', () => {
    expect(toLocalDateKey('2026-12-16T18:45:00.000Z', 'Asia/Kolkata')).toBe('2026-12-17');
    const bounds = getLocalDayBoundsUtc('2026-12-17', 'Asia/Kolkata');
    expect(bounds.startUtc.toISOString()).toBe('2026-12-16T18:30:00.000Z');
    expect(bounds.endUtc.toISOString()).toBe('2026-12-17T18:29:59.999Z');
    expect(formatMinutesAsHoursMinutes(485)).toBe('8h 05m');
    expect(formatSecondsAsClock(3661)).toBe('01:01:01');
  });

  it('computes ongoing session elapsed, open break, and net work using referenceNow', () => {
    const refNow = new Date('2026-12-16T05:00:00.000Z');
    const result = calculateSessionMetrics({
      clockInAt: '2026-12-16T03:00:00.000Z', // 2h ago = 7200s
      clockOutAt: null,
      breaks: [
        { startedAt: '2026-12-16T04:00:00.000Z', endedAt: '2026-12-16T04:15:00.000Z' }, // 900s
        { startedAt: '2026-12-16T04:50:00.000Z', endedAt: null }, // ongoing 10m = 600s
      ],
      buckets: [
        {
          activeSeconds: 4500,
          idleSeconds: 600,
          unclassifiedSeconds: 600,
          keyboardCount: 800,
          mouseClickCount: 220,
          mouseMovementCount: 1500,
        },
      ],
      dailyTargetMinutes: 480,
      referenceNow: refNow,
    });

    expect(result.elapsedSeconds).toBe(7200);
    expect(result.breakSeconds).toBe(1500);
    expect(result.netWorkSeconds).toBe(5700);
    expect(result.netWorkMinutes).toBe(95);
    expect(result.targetCompletionPct).toBe(19.8);
  });

  it('classifies live employee state cleanly against configurable idle threshold & break exclusion', () => {
    const refNow = new Date('2026-12-18T10:00:00.000Z');
    expect(
      classifyLiveEmployeeState({
        hasOpenSession: true,
        sessionStatus: 'WORKING',
        lastInputAt: '2026-12-18T09:59:35.000Z',
        idleThresholdSeconds: 60,
        referenceNow: refNow,
      }).status,
    ).toBe('ACTIVE');

    const idleState = classifyLiveEmployeeState({
      hasOpenSession: true,
      sessionStatus: 'WORKING',
      lastInputAt: '2026-12-18T09:58:50.000Z',
      idleThresholdSeconds: 60,
      referenceNow: refNow,
    });
    expect(idleState.status).toBe('IDLE');
    expect(idleState.isThresholdExceeded).toBe(true);
    expect(idleState.secondsSinceLastInput).toBe(70);

    expect(
      classifyLiveEmployeeState({
        hasOpenSession: true,
        sessionStatus: 'ON_BREAK',
        onBreak: true,
        lastInputAt: '2026-12-18T09:30:00.000Z',
        idleThresholdSeconds: 60,
        referenceNow: refNow,
      }).status,
    ).toBe('BREAK');

    expect(
      classifyLiveEmployeeState({
        hasOpenSession: false,
        idleThresholdSeconds: 60,
        referenceNow: refNow,
      }).status,
    ).toBe('NOT_CLOCKED_IN');

    // Honors configurable 10s idle threshold without clamping to 15s
    expect(
      classifyLiveEmployeeState({
        hasOpenSession: true,
        sessionStatus: 'WORKING',
        lastInputAt: '2026-12-18T09:59:50.000Z',
        idleThresholdSeconds: 10,
        referenceNow: refNow,
      }).status,
    ).toBe('IDLE');
  });

  it('reconciles unverified gaps into unclassifiedSeconds so active + idle + unclassified === netWorkSeconds', () => {
    const result = calculateSessionMetrics({
      clockInAt: '2026-12-18T09:00:00.000Z',
      clockOutAt: '2026-12-18T10:00:00.000Z', // 3600s
      breaks: [
        { startedAt: '2026-12-18T09:30:00.000Z', endedAt: '2026-12-18T09:40:00.000Z' }, // 600s
      ],
      buckets: [
        {
          activeSeconds: 2000,
          idleSeconds: 500,
          unclassifiedSeconds: 0,
          keyboardCount: 100,
          mouseClickCount: 50,
          mouseMovementCount: 200,
        },
      ],
      dailyTargetMinutes: 480,
    });
    expect(result.netWorkSeconds).toBe(3000);
    expect(result.activeSeconds).toBe(2000);
    expect(result.idleSeconds).toBe(500);
    expect(result.unclassifiedSeconds).toBe(500);
    expect(result.activeSeconds + result.idleSeconds + result.unclassifiedSeconds).toBe(
      result.netWorkSeconds,
    );
  });

  it('computes open-interval live active and idle totals accurately across threshold', () => {
    const clockIn = '2026-12-26T10:00:00.000Z';

    // 0-9s: grace period -> ACTIVE
    const grace = computeLiveOpenIntervalMetrics({
      clockInAt: clockIn,
      clockOutAt: null,
      breaks: [],
      sessionStatus: 'WORKING',
      persistedActiveSeconds: 0,
      persistedIdleSeconds: 0,
      persistedUnclassifiedSeconds: 0,
      lastInputAt: clockIn,
      idleThresholdSeconds: 10,
      referenceNow: new Date('2026-12-26T10:00:09.000Z'),
    });
    expect(grace.currentState).toBe('ACTIVE');
    expect(grace.verificationStatus).toBe('VERIFIED');
    expect(grace.activeSeconds).toBe(9);
    expect(grace.idleSeconds).toBe(0);

    // At 60s without input (10s threshold): 9s grace active, 51s continuous idle
    const oneMinIdle = computeLiveOpenIntervalMetrics({
      clockInAt: clockIn,
      clockOutAt: null,
      breaks: [],
      sessionStatus: 'WORKING',
      persistedActiveSeconds: 0,
      persistedIdleSeconds: 0,
      persistedUnclassifiedSeconds: 0,
      lastInputAt: clockIn,
      idleThresholdSeconds: 10,
      referenceNow: new Date('2026-12-26T10:01:00.000Z'),
    });
    expect(oneMinIdle.currentState).toBe('IDLE');
    expect(oneMinIdle.activeSeconds).toBe(9);
    expect(oneMinIdle.idleSeconds).toBe(51);
    expect(oneMinIdle.activeSeconds + oneMinIdle.idleSeconds + oneMinIdle.unclassifiedSeconds).toBe(
      oneMinIdle.netWorkSeconds,
    );

    // Suspended or screen-locked open interval goes to unclassified, never active/idle
    const locked = computeLiveOpenIntervalMetrics({
      clockInAt: clockIn,
      clockOutAt: null,
      breaks: [],
      sessionStatus: 'WORKING',
      persistedActiveSeconds: 30,
      persistedIdleSeconds: 20,
      persistedUnclassifiedSeconds: 0,
      lastInputAt: clockIn,
      idleThresholdSeconds: 10,
      isScreenLocked: true,
      referenceNow: new Date('2026-12-26T10:01:30.000Z'),
    });
    expect(locked.verificationStatus).toBe('UNVERIFIED');
    expect(locked.activeSeconds).toBe(30);
    expect(locked.idleSeconds).toBe(20);
    expect(locked.unclassifiedSeconds).toBe(40);
  });
});
