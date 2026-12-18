export type SmartRankingPeriodType = 'DAILY' | 'WEEKLY' | 'OVERALL';

export interface SmartRankingWeights {
  activeWorkWeight: number;
  taskCompletionWeight: number;
  taskPerformanceWeight: number;
  attendanceConsistencyWeight: number;
  deadlineAdherenceWeight: number;
  scheduleComplianceWeight: number;
}

export const DEFAULT_SMART_RANKING_WEIGHTS: SmartRankingWeights = {
  activeWorkWeight: 25,
  taskCompletionWeight: 25,
  taskPerformanceWeight: 20,
  attendanceConsistencyWeight: 15,
  deadlineAdherenceWeight: 10,
  scheduleComplianceWeight: 5,
};

export type SmartRankingFactorKey =
  | 'activeWork'
  | 'taskCompletion'
  | 'taskPerformance'
  | 'attendanceConsistency'
  | 'deadlineAdherence'
  | 'scheduleCompliance';

export interface SmartRankingFactorBreakdown {
  key: SmartRankingFactorKey;
  label: string;
  weight: number;
  points: number;
  maxPoints: number;
  achievementPct: number;
  detail: string;
}

export interface SmartRankingEmployeeInput {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  dailyTargetMinutes: number;
  weeklyTargetMinutes: number;
  expectedWorkDays: number;
  attendedDays: number;
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  breakSeconds: number;
  netWorkSeconds: number;
  completedTasks: number;
  totalTasks: number;
  completedMilestones: number;
  totalMilestones: number;
  avgGoalProgressPct: number;
  onTimeCompletedTasks: number;
  overdueOrAtRiskTasks: number;
  publishedEvaluationPct: number | null;
  scheduledWorkDaysWithSchedule: number;
  onTimeScheduledStarts: number;
  scheduledBreaksCount: number;
  takenBreaksCount: number;
  approvedLeaveDays: number;
  currentStatus: 'ACTIVE' | 'IDLE' | 'BREAK' | 'UNCLASSIFIED' | 'NOT_CLOCKED_IN' | 'OFFLINE';
  connectionState: string;
  lastLoginAt: string | null;
  clockInAt: string | null;
  clockOutAt: string | null;
  previousRank?: number | null;
  previousScore?: number | null;
}

export interface SmartRankingEntryDto {
  rank: number;
  previousRank: number | null;
  rankDelta: number | null;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  currentStatus: SmartRankingEmployeeInput['currentStatus'];
  connectionState: string;
  productivityScore: number;
  scoreDelta: number | null;
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  breakSeconds: number;
  netWorkSeconds: number;
  productiveSeconds: number;
  targetSeconds: number;
  activePct: number;
  idlePct: number;
  targetCompletionPct: number;
  attendancePct: number;
  taskCompletionPct: number;
  completedTasks: number;
  totalTasks: number;
  completedMilestones: number;
  totalMilestones: number;
  lastLoginAt: string | null;
  clockInAt: string | null;
  clockOutAt: string | null;
  factors: SmartRankingFactorBreakdown[];
  reasons: string[];
  improvements: string[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatDurationCompact(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${mins}m`;
}

export function validateSmartRankingWeights(weights: SmartRankingWeights): {
  valid: boolean;
  total: number;
  error?: string;
} {
  const values = [
    weights.activeWorkWeight,
    weights.taskCompletionWeight,
    weights.taskPerformanceWeight,
    weights.attendanceConsistencyWeight,
    weights.deadlineAdherenceWeight,
    weights.scheduleComplianceWeight,
  ];
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
    return { valid: false, total: 0, error: 'Each ranking weight must be between 0 and 100' };
  }
  const total = Math.round(values.reduce((sum, v) => sum + v, 0) * 100) / 100;
  if (Math.abs(total - 100) > 0.01) {
    return { valid: false, total, error: `Ranking weights must sum to 100% (currently ${total}%)` };
  }
  return { valid: true, total };
}

export function computeSmartRankingEntry(
  input: SmartRankingEmployeeInput,
  weights: SmartRankingWeights = DEFAULT_SMART_RANKING_WEIGHTS,
): Omit<SmartRankingEntryDto, 'rank' | 'rankDelta'> {
  const effectiveExpectedDays = Math.max(0, input.expectedWorkDays - input.approvedLeaveDays);
  const targetSeconds = Math.max(
    1800,
    Math.round(Math.max(0, input.dailyTargetMinutes) * Math.max(1, effectiveExpectedDays) * 60),
  );

  // Exclude scheduled/manual breaks from idle denominator so breaks NEVER reduce active percentage.
  const trackedInputSeconds = Math.max(
    0,
    input.activeSeconds + input.idleSeconds + input.unclassifiedSeconds,
  );
  const productiveSeconds = Math.max(0, input.activeSeconds);
  const activePct = trackedInputSeconds > 0 ? round1((productiveSeconds / trackedInputSeconds) * 100) : 0;
  const idlePct = trackedInputSeconds > 0 ? round1((input.idleSeconds / trackedInputSeconds) * 100) : 0;

  const targetCompletionRatio = clamp01(productiveSeconds / targetSeconds);
  const targetCompletionPct = round1(Math.min(100, (productiveSeconds / targetSeconds) * 100));

  // 1. Verified Active Work (schedule-normalized: blends target focus + low-idle ratio)
  const activeFocusRatio = trackedInputSeconds > 0 ? clamp01(productiveSeconds / trackedInputSeconds) : 0;
  const activeWorkRatio =
    productiveSeconds <= 0 && input.netWorkSeconds <= 0
      ? 0
      : clamp01(targetCompletionRatio * 0.55 + activeFocusRatio * 0.45);

  // 2. Task & Milestone Completion
  const hasTasks = input.totalTasks > 0 || input.totalMilestones > 0;
  const taskUnitTotal = input.totalTasks + input.totalMilestones;
  const taskUnitDone = input.completedTasks + input.completedMilestones;
  const directTaskRatio = taskUnitTotal > 0 ? taskUnitDone / taskUnitTotal : 0;
  const progressRatio = clamp01(input.avgGoalProgressPct / 100);
  const taskCompletionRatio = hasTasks
    ? clamp01(directTaskRatio * 0.6 + progressRatio * 0.4)
    : clamp01(activeWorkRatio * 0.55);
  const taskCompletionPct = hasTasks
    ? round1(clamp01(directTaskRatio * 0.6 + progressRatio * 0.4) * 100)
    : 0;

  // 3. Assigned Task / Evaluation Performance
  const evaluationRatio =
    input.publishedEvaluationPct !== null && Number.isFinite(input.publishedEvaluationPct)
      ? clamp01(input.publishedEvaluationPct / 100)
      : hasTasks
        ? clamp01(taskCompletionRatio * 0.65 + activeWorkRatio * 0.35)
        : clamp01(activeWorkRatio * 0.6);

  // 4. Attendance & Consistency (excluding approved leave days from expected denominator)
  const attendanceRatio =
    effectiveExpectedDays > 0
      ? clamp01(input.attendedDays / effectiveExpectedDays)
      : input.attendedDays > 0
        ? 1
        : 0;
  const attendancePct = round1(attendanceRatio * 100);

  // 5. Deadline Adherence
  const totalDeadlineRelevant = input.onTimeCompletedTasks + input.overdueOrAtRiskTasks;
  const deadlineRatio =
    totalDeadlineRelevant > 0
      ? clamp01(input.onTimeCompletedTasks / totalDeadlineRelevant)
      : hasTasks
        ? clamp01(Math.max(0.5, taskCompletionRatio) * (input.overdueOrAtRiskTasks > 0 ? 0.5 : 1))
        : clamp01(attendanceRatio * 0.8);

  // 6. Appropriate Break & Schedule Compliance
  let scheduleSignal = attendanceRatio > 0 ? 0.75 : 0.25;
  if (input.scheduledWorkDaysWithSchedule > 0) {
    scheduleSignal = clamp01(input.onTimeScheduledStarts / input.scheduledWorkDaysWithSchedule);
  }
  const idlePenalty = trackedInputSeconds > 0 && idlePct > 30 ? clamp01((idlePct - 30) / 70) * 0.35 : 0;
  const breakBonus = input.takenBreaksCount > 0 || input.scheduledBreaksCount === 0 ? 0.15 : 0;
  const scheduleComplianceRatio = clamp01(scheduleSignal + breakBonus - idlePenalty);

  const rawFactors: Array<{
    key: SmartRankingFactorKey;
    label: string;
    weight: number;
    ratio: number;
    detail: string;
  }> = [
    {
      key: 'activeWork',
      label: 'Verified Active Work',
      weight: weights.activeWorkWeight,
      ratio: activeWorkRatio,
      detail: `${formatDurationCompact(productiveSeconds)} active (${activePct}% focus vs ${formatDurationCompact(targetSeconds)} target)`,
    },
    {
      key: 'taskCompletion',
      label: 'Task Completion',
      weight: weights.taskCompletionWeight,
      ratio: taskCompletionRatio,
      detail: hasTasks
        ? `${input.completedTasks}/${input.totalTasks} goals & ${input.completedMilestones}/${input.totalMilestones} milestones (${round1(input.avgGoalProgressPct)}% avg progress)`
        : 'No goals or milestones assigned yet (provisional weight)',
    },
    {
      key: 'taskPerformance',
      label: 'Task Performance',
      weight: weights.taskPerformanceWeight,
      ratio: evaluationRatio,
      detail:
        input.publishedEvaluationPct !== null
          ? `Published review score ${round1(input.publishedEvaluationPct)}%`
          : 'Blended task execution & quality proxy (no published evaluation yet)',
    },
    {
      key: 'attendanceConsistency',
      label: 'Attendance & Consistency',
      weight: weights.attendanceConsistencyWeight,
      ratio: attendanceRatio,
      detail: `${input.attendedDays}/${Math.max(1, effectiveExpectedDays)} expected workdays attended (${attendancePct}%)`,
    },
    {
      key: 'deadlineAdherence',
      label: 'Deadline Adherence',
      weight: weights.deadlineAdherenceWeight,
      ratio: deadlineRatio,
      detail:
        totalDeadlineRelevant > 0
          ? `${input.onTimeCompletedTasks} on-time, ${input.overdueOrAtRiskTasks} overdue/at-risk`
          : 'No overdue milestones in period',
    },
    {
      key: 'scheduleCompliance',
      label: 'Schedule & Break Compliance',
      weight: weights.scheduleComplianceWeight,
      ratio: scheduleComplianceRatio,
      detail:
        input.scheduledWorkDaysWithSchedule > 0
          ? `${input.onTimeScheduledStarts}/${input.scheduledWorkDaysWithSchedule} scheduled starts on time • ${formatDurationCompact(input.breakSeconds)} excluded breaks`
          : `${formatDurationCompact(input.breakSeconds)} approved break time excluded from idle • ${idlePct}% unplanned idle`,
    },
  ];

  const factors: SmartRankingFactorBreakdown[] = rawFactors.map((f) => {
    const points = round1(f.weight * f.ratio);
    return {
      key: f.key,
      label: f.label,
      weight: f.weight,
      points,
      maxPoints: f.weight,
      achievementPct: round1(f.ratio * 100),
      detail: f.detail,
    };
  });

  const productivityScore = Math.min(
    100,
    round1(factors.reduce((sum, f) => sum + f.points, 0)),
  );

  // Build transparent reasons & improvement tips
  const reasons: string[] = [];
  const improvements: string[] = [];

  if (activePct >= 75 && productiveSeconds > 0) {
    reasons.push(`Strong verified active work (${activePct}% focus across ${formatDurationCompact(productiveSeconds)}).`);
  } else if (productiveSeconds > 0) {
    reasons.push(`Recorded ${formatDurationCompact(productiveSeconds)} verified active work time.`);
  }

  if (hasTasks && taskCompletionPct >= 70) {
    reasons.push(`${taskCompletionPct}% task & milestone completion (${input.completedTasks}/${input.totalTasks} goals finished).`);
  } else if (hasTasks && taskCompletionPct < 55) {
    improvements.push(`Raise goal completion rate (currently ${taskCompletionPct}% across ${input.totalTasks} tasks).`);
  } else if (!hasTasks) {
    improvements.push('Assign or claim structured goals and milestones to unlock full task scoring.');
  }

  if (input.overdueOrAtRiskTasks === 0 && hasTasks) {
    reasons.push('Zero overdue or at-risk deliverables in this period.');
  } else if (input.overdueOrAtRiskTasks > 0) {
    improvements.push(`Resolve ${input.overdueOrAtRiskTasks} overdue or at-risk goal(s) to boost deadline adherence.`);
  }

  if (attendancePct >= 85) {
    reasons.push(`${attendancePct}% attendance consistency against schedule target.`);
  } else {
    improvements.push(`Improve attendance consistency (${attendancePct}% of expected workdays).`);
  }

  if (idlePct <= 15 && trackedInputSeconds > 0) {
    reasons.push(`Low unplanned idle ratio (${idlePct}%; scheduled breaks excluded fairly).`);
  } else if (idlePct > 25) {
    improvements.push(`Reduce unplanned idle time (currently ${idlePct}% of active session window).`);
  }

  if (targetCompletionPct < 60) {
    improvements.push(`Increase verified active hours toward daily target (${targetCompletionPct}% reached).`);
  }

  if (reasons.length === 0) {
    reasons.push('Score is computed transparently from live attendance, task progress, and verified work time.');
  }
  if (improvements.length === 0) {
    improvements.push('Maintain current focus rhythm, schedule adherence, and on-time milestone delivery.');
  }

  const scoreDelta =
    input.previousScore !== null && input.previousScore !== undefined
      ? round1(productivityScore - input.previousScore)
      : null;

  return {
    previousRank: input.previousRank ?? null,
    employeeId: input.employeeId,
    employeeCode: input.employeeCode,
    fullName: input.fullName,
    department: input.department,
    designation: input.designation,
    currentStatus: input.currentStatus,
    connectionState: input.connectionState,
    productivityScore,
    scoreDelta,
    activeSeconds: Math.round(input.activeSeconds),
    idleSeconds: Math.round(input.idleSeconds),
    unclassifiedSeconds: Math.round(input.unclassifiedSeconds),
    breakSeconds: Math.round(input.breakSeconds),
    netWorkSeconds: Math.round(input.netWorkSeconds),
    productiveSeconds: Math.round(productiveSeconds),
    targetSeconds,
    activePct,
    idlePct,
    targetCompletionPct,
    attendancePct,
    taskCompletionPct,
    completedTasks: input.completedTasks,
    totalTasks: input.totalTasks,
    completedMilestones: input.completedMilestones,
    totalMilestones: input.totalMilestones,
    lastLoginAt: input.lastLoginAt,
    clockInAt: input.clockInAt,
    clockOutAt: input.clockOutAt,
    factors,
    reasons: reasons.slice(0, 5),
    improvements: improvements.slice(0, 3),
  };
}

export function buildSmartLeaderboard(
  inputs: SmartRankingEmployeeInput[],
  weights: SmartRankingWeights = DEFAULT_SMART_RANKING_WEIGHTS,
): SmartRankingEntryDto[] {
  const computed = inputs.map((item) => computeSmartRankingEntry(item, weights));

  computed.sort((a, b) => {
    if (b.productivityScore !== a.productivityScore) {
      return b.productivityScore - a.productivityScore;
    }
    if (b.taskCompletionPct !== a.taskCompletionPct) {
      return b.taskCompletionPct - a.taskCompletionPct;
    }
    if (b.attendancePct !== a.attendancePct) {
      return b.attendancePct - a.attendancePct;
    }
    if (b.productiveSeconds !== a.productiveSeconds) {
      return b.productiveSeconds - a.productiveSeconds;
    }
    return a.employeeCode.localeCompare(b.employeeCode);
  });

  return computed.map((entry, idx) => {
    const rank = idx + 1;
    const rankDelta =
      entry.previousRank !== null && entry.previousRank !== undefined
        ? entry.previousRank - rank
        : null;
    return {
      ...entry,
      rank,
      rankDelta,
    };
  });
}

export interface TeamRankingDefinition {
  teamId: string;
  teamName: string;
  departmentName?: string | null;
  objectives?: string | null;
  memberIds: string[];
}

export interface TeamRankingMemberSummary {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  currentStatus: SmartRankingEmployeeInput['currentStatus'];
  activeSeconds: number;
  idleSeconds: number;
  breakSeconds: number;
  completedTasks: number;
  totalTasks: number;
  individualScore: number;
}

export interface TeamRankingEntryDto {
  rank: number;
  teamId: string;
  teamName: string;
  departmentName: string;
  objectives: string | null;
  memberCount: number;
  members: TeamRankingMemberSummary[];
  currentStatus: 'ACTIVE' | 'IDLE' | 'BREAK' | 'UNCLASSIFIED' | 'NOT_CLOCKED_IN' | 'OFFLINE';
  productivityScore: number;
  combinedActiveSeconds: number;
  combinedIdleSeconds: number;
  combinedUnclassifiedSeconds: number;
  combinedBreakSeconds: number;
  combinedNetWorkSeconds: number;
  combinedTargetSeconds: number;
  activePct: number;
  idlePct: number;
  targetCompletionPct: number;
  attendancePct: number;
  taskCompletionPct: number;
  completedTasks: number;
  totalTasks: number;
  completedMilestones: number;
  totalMilestones: number;
  factors: SmartRankingFactorBreakdown[];
  reasons: string[];
  improvements: string[];
}

function resolveCombinedTeamStatus(
  statuses: SmartRankingEmployeeInput['currentStatus'][],
): TeamRankingEntryDto['currentStatus'] {
  if (statuses.includes('ACTIVE')) return 'ACTIVE';
  if (statuses.includes('BREAK')) return 'BREAK';
  if (statuses.includes('IDLE')) return 'IDLE';
  if (statuses.includes('UNCLASSIFIED')) return 'UNCLASSIFIED';
  if (statuses.includes('NOT_CLOCKED_IN')) return 'NOT_CLOCKED_IN';
  return 'OFFLINE';
}

export function buildCombinedTeamLeaderboard(
  teams: TeamRankingDefinition[],
  employeeInputs: SmartRankingEmployeeInput[],
  weights: SmartRankingWeights = DEFAULT_SMART_RANKING_WEIGHTS,
): {
  teamLeaderboard: TeamRankingEntryDto[];
  assignedEmployeeIds: string[];
} {
  const inputByEmpId = new Map(employeeInputs.map((e) => [e.employeeId, e]));
  const individualScores = new Map(
    employeeInputs.map((e) => [e.employeeId, computeSmartRankingEntry(e, weights).productivityScore]),
  );
  const assignedSet = new Set<string>();

  const teamEntries: Array<Omit<TeamRankingEntryDto, 'rank'>> = [];

  for (const team of teams) {
    const memberInputs = team.memberIds
      .map((id) => inputByEmpId.get(id))
      .filter((x): x is SmartRankingEmployeeInput => Boolean(x));

    if (memberInputs.length === 0) continue;

    for (const m of memberInputs) {
      assignedSet.add(m.employeeId);
    }

    const totalGoalsCount = memberInputs.reduce((s, m) => s + m.totalTasks, 0);
    const weightedGoalProgress =
      totalGoalsCount > 0
        ? memberInputs.reduce((s, m) => s + m.avgGoalProgressPct * m.totalTasks, 0) / totalGoalsCount
        : memberInputs.reduce((s, m) => s + m.avgGoalProgressPct, 0) / memberInputs.length;

    const evaluatedMembers = memberInputs.filter(
      (m) => m.publishedEvaluationPct !== null && Number.isFinite(m.publishedEvaluationPct),
    );
    const combinedEvalPct =
      evaluatedMembers.length > 0
        ? evaluatedMembers.reduce((s, m) => s + (m.publishedEvaluationPct ?? 0), 0) /
          evaluatedMembers.length
        : null;

    const combinedStatus = resolveCombinedTeamStatus(memberInputs.map((m) => m.currentStatus));

    const combinedInput: SmartRankingEmployeeInput = {
      employeeId: team.teamId,
      employeeCode: `TEAM-${team.teamName.slice(0, 8).toUpperCase().replace(/[^A-Z0-9]+/g, '')}`,
      fullName: team.teamName,
      department: team.departmentName ?? memberInputs[0].department,
      designation: `${memberInputs.length} Members`,
      dailyTargetMinutes: memberInputs.reduce((s, m) => s + m.dailyTargetMinutes, 0),
      weeklyTargetMinutes: memberInputs.reduce((s, m) => s + m.weeklyTargetMinutes, 0),
      expectedWorkDays: memberInputs.reduce((s, m) => s + m.expectedWorkDays, 0),
      attendedDays: memberInputs.reduce((s, m) => s + m.attendedDays, 0),
      activeSeconds: memberInputs.reduce((s, m) => s + m.activeSeconds, 0),
      idleSeconds: memberInputs.reduce((s, m) => s + m.idleSeconds, 0),
      unclassifiedSeconds: memberInputs.reduce((s, m) => s + m.unclassifiedSeconds, 0),
      breakSeconds: memberInputs.reduce((s, m) => s + m.breakSeconds, 0),
      netWorkSeconds: memberInputs.reduce((s, m) => s + m.netWorkSeconds, 0),
      completedTasks: memberInputs.reduce((s, m) => s + m.completedTasks, 0),
      totalTasks: totalGoalsCount,
      completedMilestones: memberInputs.reduce((s, m) => s + m.completedMilestones, 0),
      totalMilestones: memberInputs.reduce((s, m) => s + m.totalMilestones, 0),
      avgGoalProgressPct: weightedGoalProgress,
      onTimeCompletedTasks: memberInputs.reduce((s, m) => s + m.onTimeCompletedTasks, 0),
      overdueOrAtRiskTasks: memberInputs.reduce((s, m) => s + m.overdueOrAtRiskTasks, 0),
      publishedEvaluationPct: combinedEvalPct,
      scheduledWorkDaysWithSchedule: memberInputs.reduce(
        (s, m) => s + m.scheduledWorkDaysWithSchedule,
        0,
      ),
      onTimeScheduledStarts: memberInputs.reduce((s, m) => s + m.onTimeScheduledStarts, 0),
      scheduledBreaksCount: memberInputs.reduce((s, m) => s + m.scheduledBreaksCount, 0),
      takenBreaksCount: memberInputs.reduce((s, m) => s + m.takenBreaksCount, 0),
      approvedLeaveDays: memberInputs.reduce((s, m) => s + m.approvedLeaveDays, 0),
      currentStatus: combinedStatus,
      connectionState: 'CONNECTED',
      lastLoginAt: null,
      clockInAt: null,
      clockOutAt: null,
    };

    const scored = computeSmartRankingEntry(combinedInput, weights);

    const teamReasons: string[] = [
      `${team.teamName} combined ${formatDurationCompact(scored.activeSeconds)} active time across ${memberInputs.length} members (${scored.activePct}% active focus).`,
      ...scored.reasons.filter((r) => !r.startsWith('Recorded ') && !r.startsWith('Strong verified')),
    ];

    const members: TeamRankingMemberSummary[] = memberInputs
      .map((m) => ({
        employeeId: m.employeeId,
        employeeCode: m.employeeCode,
        fullName: m.fullName,
        designation: m.designation,
        currentStatus: m.currentStatus,
        activeSeconds: Math.round(m.activeSeconds),
        idleSeconds: Math.round(m.idleSeconds),
        breakSeconds: Math.round(m.breakSeconds),
        completedTasks: m.completedTasks,
        totalTasks: m.totalTasks,
        individualScore: individualScores.get(m.employeeId) ?? 0,
      }))
      .sort((a, b) => b.activeSeconds - a.activeSeconds);

    teamEntries.push({
      teamId: team.teamId,
      teamName: team.teamName,
      departmentName: team.departmentName ?? memberInputs[0].department,
      objectives: team.objectives ?? null,
      memberCount: members.length,
      members,
      currentStatus: combinedStatus,
      productivityScore: scored.productivityScore,
      combinedActiveSeconds: scored.activeSeconds,
      combinedIdleSeconds: scored.idleSeconds,
      combinedUnclassifiedSeconds: scored.unclassifiedSeconds,
      combinedBreakSeconds: scored.breakSeconds,
      combinedNetWorkSeconds: scored.netWorkSeconds,
      combinedTargetSeconds: scored.targetSeconds,
      activePct: scored.activePct,
      idlePct: scored.idlePct,
      targetCompletionPct: scored.targetCompletionPct,
      attendancePct: scored.attendancePct,
      taskCompletionPct: scored.taskCompletionPct,
      completedTasks: scored.completedTasks,
      totalTasks: scored.totalTasks,
      completedMilestones: scored.completedMilestones,
      totalMilestones: scored.totalMilestones,
      factors: scored.factors,
      reasons: teamReasons.slice(0, 5),
      improvements: scored.improvements,
    });
  }

  teamEntries.sort((a, b) => {
    if (b.productivityScore !== a.productivityScore) return b.productivityScore - a.productivityScore;
    if (b.combinedActiveSeconds !== a.combinedActiveSeconds) {
      return b.combinedActiveSeconds - a.combinedActiveSeconds;
    }
    if (b.taskCompletionPct !== a.taskCompletionPct) return b.taskCompletionPct - a.taskCompletionPct;
    return a.teamName.localeCompare(b.teamName);
  });

  return {
    teamLeaderboard: teamEntries.map((entry, idx) => ({ ...entry, rank: idx + 1 })),
    assignedEmployeeIds: Array.from(assignedSet),
  };
}
