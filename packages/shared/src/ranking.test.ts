import { describe, expect, it } from 'vitest';
import {
  buildCombinedTeamLeaderboard,
  buildSmartLeaderboard,
  computeSmartRankingEntry,
  DEFAULT_SMART_RANKING_WEIGHTS,
  validateSmartRankingWeights,
  type SmartRankingEmployeeInput,
} from './ranking.js';

function makeInput(overrides: Partial<SmartRankingEmployeeInput> = {}): SmartRankingEmployeeInput {
  return {
    employeeId: 'emp-1',
    employeeCode: 'TZ-001',
    fullName: 'Alice Worker',
    department: 'Engineering',
    designation: 'Software Engineer',
    dailyTargetMinutes: 480,
    weeklyTargetMinutes: 2400,
    expectedWorkDays: 1,
    attendedDays: 1,
    activeSeconds: 26000,
    idleSeconds: 1200,
    unclassifiedSeconds: 0,
    breakSeconds: 3600,
    netWorkSeconds: 27200,
    completedTasks: 4,
    totalTasks: 4,
    completedMilestones: 5,
    totalMilestones: 5,
    avgGoalProgressPct: 100,
    onTimeCompletedTasks: 4,
    overdueOrAtRiskTasks: 0,
    publishedEvaluationPct: 92,
    scheduledWorkDaysWithSchedule: 1,
    onTimeScheduledStarts: 1,
    scheduledBreaksCount: 1,
    takenBreaksCount: 1,
    approvedLeaveDays: 0,
    currentStatus: 'ACTIVE',
    connectionState: 'CONNECTED',
    lastLoginAt: '2026-12-18T08:55:00.000Z',
    clockInAt: '2026-12-18T09:00:00.000Z',
    clockOutAt: null,
    ...overrides,
  };
}

describe('Smart Ranking Engine', () => {
  it('validates that ranking weights sum exactly to 100%', () => {
    expect(validateSmartRankingWeights(DEFAULT_SMART_RANKING_WEIGHTS).valid).toBe(true);
    expect(
      validateSmartRankingWeights({
        ...DEFAULT_SMART_RANKING_WEIGHTS,
        activeWorkWeight: 30,
      }).valid,
    ).toBe(false);
  });

  it('excludes breaks from idle penalty and normalizes part-time schedules fairly', () => {
    const fullTime = computeSmartRankingEntry(
      makeInput({
        employeeId: 'ft',
        employeeCode: 'TZ-010',
        dailyTargetMinutes: 480,
        activeSeconds: 25920, // 7.2h
        idleSeconds: 1440,
        breakSeconds: 7200, // 2h approved break should NOT inflate idlePct
      }),
    );

    const partTime = computeSmartRankingEntry(
      makeInput({
        employeeId: 'pt',
        employeeCode: 'TZ-011',
        dailyTargetMinutes: 240, // 4h part-time schedule
        activeSeconds: 12960, // 3.6h (same 90% ratio of their target)
        idleSeconds: 720,
        breakSeconds: 3600,
      }),
    );

    expect(fullTime.activePct).toBeCloseTo(partTime.activePct, 1);
    expect(fullTime.idlePct).toBeCloseTo(partTime.idlePct, 1);
    expect(fullTime.productivityScore).toBeCloseTo(partTime.productivityScore, 1);
    expect(fullTime.idlePct).toBeLessThan(10);
  });

  it('ranks balanced performers ahead of pure-keystroke/zero-task accounts and explains reasons', () => {
    const consistent = makeInput({
      employeeId: 'emp-a',
      employeeCode: 'TZ-001',
      fullName: 'Consistent Performer',
      activeSeconds: 25000,
      idleSeconds: 800,
      completedTasks: 4,
      totalTasks: 4,
      avgGoalProgressPct: 100,
      publishedEvaluationPct: 95,
      previousRank: 2,
      previousScore: 88,
    });

    const idleNoTasks = makeInput({
      employeeId: 'emp-b',
      employeeCode: 'TZ-002',
      fullName: 'Unfinished Tasks',
      activeSeconds: 16000,
      idleSeconds: 12000,
      completedTasks: 0,
      totalTasks: 4,
      completedMilestones: 0,
      totalMilestones: 4,
      avgGoalProgressPct: 20,
      onTimeCompletedTasks: 0,
      overdueOrAtRiskTasks: 2,
      publishedEvaluationPct: 60,
      previousRank: 1,
      previousScore: 70,
    });

    const board = buildSmartLeaderboard([idleNoTasks, consistent]);
    expect(board).toHaveLength(2);
    expect(board[0].employeeId).toBe('emp-a');
    expect(board[0].rank).toBe(1);
    expect(board[0].rankDelta).toBe(1); // moved up from #2 to #1
    expect(board[0].reasons.length).toBeGreaterThan(0);
    expect(board[0].factors).toHaveLength(6);
    const factorSum = board[0].factors.reduce((s, f) => s + f.points, 0);
    expect(board[0].productivityScore).toBeCloseTo(factorSum, 0);

    expect(board[1].employeeId).toBe('emp-b');
    expect(board[1].rank).toBe(2);
    expect(board[1].improvements.some((t) => t.toLowerCase().includes('overdue') || t.toLowerCase().includes('idle'))).toBe(true);
  });

  it('combines 2-4 assigned team members into one Team Active Time, combined score & single team rank', () => {
    const empA = makeInput({
      employeeId: 'emp-a',
      employeeCode: 'TZ-101',
      fullName: 'Employee A',
      activeSeconds: 4 * 3600, // 4 hours
      idleSeconds: 600,
      completedTasks: 2,
      totalTasks: 3,
      completedMilestones: 2,
      totalMilestones: 3,
      avgGoalProgressPct: 80,
    });
    const empB = makeInput({
      employeeId: 'emp-b',
      employeeCode: 'TZ-102',
      fullName: 'Employee B',
      activeSeconds: 5 * 3600, // 5 hours
      idleSeconds: 300,
      completedTasks: 3,
      totalTasks: 3,
      completedMilestones: 3,
      totalMilestones: 3,
      avgGoalProgressPct: 100,
    });
    const empC = makeInput({
      employeeId: 'emp-c',
      employeeCode: 'TZ-103',
      fullName: 'Employee C',
      activeSeconds: 2 * 3600,
      idleSeconds: 3600,
      completedTasks: 1,
      totalTasks: 4,
      completedMilestones: 1,
      totalMilestones: 4,
      avgGoalProgressPct: 30,
    });
    const empD = makeInput({
      employeeId: 'emp-d',
      employeeCode: 'TZ-104',
      fullName: 'Employee D',
      activeSeconds: 2 * 3600,
      idleSeconds: 3000,
      completedTasks: 1,
      totalTasks: 3,
      completedMilestones: 1,
      totalMilestones: 3,
      avgGoalProgressPct: 40,
    });

    const { teamLeaderboard, assignedEmployeeIds } = buildCombinedTeamLeaderboard(
      [
        { teamId: 'team-alpha', teamName: 'Team Alpha', memberIds: ['emp-a', 'emp-b'] },
        { teamId: 'team-beta', teamName: 'Team Beta', memberIds: ['emp-c', 'emp-d'] },
      ],
      [empA, empB, empC, empD],
    );

    expect(teamLeaderboard).toHaveLength(2);
    expect(assignedEmployeeIds).toHaveLength(4);
    expect(teamLeaderboard[0].teamName).toBe('Team Alpha');
    expect(teamLeaderboard[0].rank).toBe(1);
    expect(teamLeaderboard[0].memberCount).toBe(2);
    // 4 hours + 5 hours = 9 hours (32400s) combined team active time
    expect(teamLeaderboard[0].combinedActiveSeconds).toBe(9 * 3600);
    expect(teamLeaderboard[0].combinedIdleSeconds).toBe(900);
    expect(teamLeaderboard[0].completedTasks).toBe(5);
    expect(teamLeaderboard[0].totalTasks).toBe(6);
    expect(teamLeaderboard[0].reasons[0]).toContain('9h 0m active time across 2 members');
    expect(teamLeaderboard[1].teamName).toBe('Team Beta');
    expect(teamLeaderboard[1].rank).toBe(2);
  });
});
