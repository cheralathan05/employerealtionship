import { describe, expect, it } from 'vitest';
import {
  doesScheduleApplyToDate,
  findCrossScheduleOverlap,
  parseTimeOfDayToSeconds,
  resolveScheduleTimelineAt,
  validateAndSortScheduleSlots,
} from './scheduler.js';

describe('Smart Time & Break Scheduler Engine', () => {
  it('validates slot bounds, computes exact durations, and rejects overlapping slots', () => {
    expect(() =>
      validateAndSortScheduleSlots([
        { slotType: 'TASK', title: 'Invalid', startTime: '10:00', endTime: '09:30' },
      ]),
    ).toThrow(/after start time/);

    expect(() =>
      validateAndSortScheduleSlots([
        { slotType: 'TASK', title: 'Morning Coding', startTime: '09:00', endTime: '12:00' },
        { slotType: 'BREAK', title: 'Lunch', startTime: '11:45', endTime: '12:30' },
      ]),
    ).toThrow(/Overlapping schedule slots/);

    const sorted = validateAndSortScheduleSlots([
      { slotType: 'TASK', title: 'Afternoon Review', startTime: '13:00', endTime: '17:00' },
      { slotType: 'TASK', title: 'Morning Coding', startTime: '09:00', endTime: '12:00' },
      { slotType: 'BREAK', title: 'Lunch Break', startTime: '12:00', endTime: '13:00' },
    ]);
    expect(sorted.map((s) => s.title)).toEqual([
      'Morning Coding',
      'Lunch Break',
      'Afternoon Review',
    ]);
    expect(sorted[1].durationSeconds).toBe(3600);
  });

  it('prevents cross-schedule overlaps across recurring patterns', () => {
    const slotsA = validateAndSortScheduleSlots([
      { slotType: 'TASK', title: 'Core Work', startTime: '09:00', endTime: '12:00' },
    ]);
    const slotsB = validateAndSortScheduleSlots([
      { slotType: 'TASK', title: 'Overlap Work', startTime: '11:00', endTime: '13:00' },
    ]);

    const conflict = findCrossScheduleOverlap(
      {
        isEnabled: true,
        recurrence: 'WEEKLY',
        daysOfWeek: [1, 3, 5],
        slots: slotsB,
      },
      [
        {
          id: 'sched-1',
          title: 'Daily Shift',
          isEnabled: true,
          recurrence: 'DAILY',
          daysOfWeek: [],
          slots: slotsA,
        },
      ],
    );
    expect(conflict).toContain('Daily Shift');
  });

  it('supports daily, weekly, one-time, and custom interval recurrence rules', () => {
    // 2026-12-17 is a Thursday (getUTCDay() === 4)
    expect(
      doesScheduleApplyToDate(
        { recurrence: 'WEEKLY', daysOfWeek: [4], scheduleDate: null },
        '2026-12-17',
      ),
    ).toBe(true);
    expect(
      doesScheduleApplyToDate(
        { recurrence: 'WEEKLY', daysOfWeek: [1], scheduleDate: null },
        '2026-12-17',
      ),
    ).toBe(false);
    expect(
      doesScheduleApplyToDate(
        { recurrence: 'CUSTOM', daysOfWeek: [], customIntervalDays: 3, scheduleDate: '2026-12-14' },
        '2026-12-17',
      ),
    ).toBe(true);
    expect(
      doesScheduleApplyToDate(
        { recurrence: 'ONCE', daysOfWeek: [], scheduleDate: '2026-12-18' },
        '2026-12-17',
      ),
    ).toBe(false);
  });

  it('resolves BEFORE_START, WORKING, ON_BREAK, skip-break, and COMPLETED phases with exact countdowns', () => {
    const slots = validateAndSortScheduleSlots([
      { slotType: 'TASK', title: 'Deep Work', startTime: '09:00:00', endTime: '12:00:00' },
      { slotType: 'BREAK', title: 'Lunch Break', startTime: '12:00:00', endTime: '12:30:00' },
      { slotType: 'TASK', title: 'Wrap Up', startTime: '12:30:00', endTime: '14:00:00' },
    ]);

    const schedule = {
      id: 's1',
      title: 'Standard Day',
      recurrence: 'DAILY' as const,
      daysOfWeek: [],
      timezone: 'UTC',
      isEnabled: true,
      isPaused: false,
      slots,
    };

    const before = resolveScheduleTimelineAt(schedule, new Date('2026-12-17T08:55:00Z'));
    expect(before.phase).toBe('BEFORE_START');
    expect(before.countdownSeconds).toBe(300);

    const working = resolveScheduleTimelineAt(schedule, new Date('2026-12-17T10:00:00Z'));
    expect(working.phase).toBe('WORKING');
    expect(working.currentSlot?.title).toBe('Deep Work');
    expect(working.countdownSeconds).toBe(7200);

    const onBreak = resolveScheduleTimelineAt(schedule, new Date('2026-12-17T12:10:00Z'));
    expect(onBreak.phase).toBe('ON_BREAK');
    expect(onBreak.currentSlot?.title).toBe('Lunch Break');
    expect(onBreak.countdownSeconds).toBe(1200);

    // Skip lunch break -> converts slot to active work seamlessly
    const skipped = resolveScheduleTimelineAt(
      { ...schedule, skippedBreaksByDate: { '2026-12-17': [slots[1].id] } },
      new Date('2026-12-17T12:10:00Z'),
    );
    expect(skipped.phase).toBe('WORKING');

    const completed = resolveScheduleTimelineAt(schedule, new Date('2026-12-17T14:05:00Z'));
    expect(completed.phase).toBe('COMPLETED');
    expect(parseTimeOfDayToSeconds('24:00:00')).toBe(86400);
  });
});
