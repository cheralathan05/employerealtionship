'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_SMART_RANKING_WEIGHTS,
  SmartRankingEntryDto,
  SmartRankingPeriodType,
  SmartRankingWeights,
  TeamRankingEntryDto,
  WS_EVENTS,
} from '@tekzow/shared';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Clock,
  Coffee,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  SkeletonRow,
} from '@/components/ui/primitives';
import { ApiError, apiFetch, createRealtimeSocket } from '@/lib/api';
import { formatSeconds } from '@/lib/format';

interface LiveRankingsResponse {
  periodType: SmartRankingPeriodType;
  range: { fromDate: string; toDate: string; expectedWorkDays: number };
  timezone: string;
  serverNow: string;
  config: SmartRankingWeights & { leaderboardVisibility: 'FULL' | 'ANONYMIZED_PEERS' | 'SELF_ONLY' };
  departments: string[];
  totalParticipants: number;
  leaderboard: SmartRankingEntryDto[];
  unassignedLeaderboard: SmartRankingEntryDto[];
  teamLeaderboard: TeamRankingEntryDto[];
  myEntry: SmartRankingEntryDto | null;
  myTeamEntry: TeamRankingEntryDto | null;
  history: Array<{
    id: string;
    employeeId: string;
    employeeName: string;
    employeeCode: string;
    periodType: string;
    snapshotDate: string;
    rank: number;
    score: number;
    activeSeconds: number;
    idleSeconds: number;
    breakSeconds: number;
    completedTasks: number;
    attendancePct: number;
    reasons: string[];
    improvements: string[];
  }>;
}

const STATUS_BADGE_MAP: Record<
  SmartRankingEntryDto['currentStatus'],
  { label: string; tone: 'emerald' | 'amber' | 'cyan' | 'neutral' | 'rose' }
> = {
  ACTIVE: { label: 'Active', tone: 'emerald' },
  IDLE: { label: 'Idle', tone: 'amber' },
  BREAK: { label: 'On Break', tone: 'cyan' },
  UNCLASSIFIED: { label: 'Unclassified', tone: 'neutral' },
  NOT_CLOCKED_IN: { label: 'Signed Out', tone: 'neutral' },
  OFFLINE: { label: 'Offline', tone: 'rose' },
};

export function LiveSmartRankingBoard({ isManagement }: { isManagement: boolean }) {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'overall'>('daily');
  const [department, setDepartment] = useState<string>('');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [breakdownEmpId, setBreakdownEmpId] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [showAllIndividuals, setShowAllIndividuals] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);

  const [weightsDraft, setWeightsDraft] = useState<
    SmartRankingWeights & { leaderboardVisibility: 'FULL' | 'ANONYMIZED_PEERS' | 'SELF_ONLY' }
  >({
    ...DEFAULT_SMART_RANKING_WEIGHTS,
    leaderboardVisibility: 'FULL',
  });

  const liveQuery = useQuery({
    queryKey: ['smart-ranking-live', period, department],
    queryFn: () => {
      const qs = new URLSearchParams({ period });
      if (department) qs.set('department', department);
      return apiFetch<LiveRankingsResponse>(`/workforce/rankings/live?${qs.toString()}`);
    },
    refetchInterval: 30_000,
  });

  useEffect(() => {
    const socket = createRealtimeSocket();
    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['smart-ranking-live'] });
    };

    socket.on(WS_EVENTS.RANKING_UPDATED, refresh);
    socket.on(WS_EVENTS.RANKING_CONFIG_UPDATED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_ACTIVITY_UPDATED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_CLOCKED_IN, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_CLOCKED_OUT, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_BREAK_STARTED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_BREAK_ENDED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_STATUS_CHANGED, refresh);
    socket.on(WS_EVENTS.SETTINGS_CHANGED, refresh);

    return () => {
      socket.disconnect();
      setSocketConnected(false);
    };
  }, [queryClient]);

  useEffect(() => {
    if (liveQuery.data?.config) {
      setWeightsDraft(liveQuery.data.config);
    }
  }, [liveQuery.data?.config]);

  const recalcMutation = useMutation({
    mutationFn: () => apiFetch('/workforce/rankings/live/recalculate', { method: 'POST' }),
    onSuccess: () => {
      toast.success('Live rankings recalculated and snapshot saved');
      queryClient.invalidateQueries({ queryKey: ['smart-ranking-live'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Recalculation failed'),
  });

  const saveConfigMutation = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/rankings/config', {
        method: 'PATCH',
        body: JSON.stringify(weightsDraft),
      }),
    onSuccess: () => {
      toast.success('Smart ranking formula weights updated and recalculated');
      setConfigOpen(false);
      queryClient.invalidateQueries({ queryKey: ['smart-ranking-live'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to save weights'),
  });

  const data = liveQuery.data;

  const spotlight: SmartRankingEntryDto | null = useMemo(() => {
    if (!data) return null;
    if (selectedEmpId) {
      const found = data.leaderboard.find((e) => e.employeeId === selectedEmpId);
      if (found) return found;
    }
    if (!isManagement && data.myEntry) return data.myEntry;
    return data.leaderboard[0] ?? null;
  }, [data, selectedEmpId, isManagement]);

  const spotlightTeam: TeamRankingEntryDto | null = useMemo(() => {
    if (!data || !data.teamLeaderboard || data.teamLeaderboard.length === 0) return null;
    if (selectedTeamId) {
      const found = data.teamLeaderboard.find((t) => t.teamId === selectedTeamId);
      if (found) return found;
    }
    if (!isManagement && data.myTeamEntry) return data.myTeamEntry;
    return data.teamLeaderboard[0] ?? null;
  }, [data, selectedTeamId, isManagement]);

  const totalDraftWeight =
    Number(weightsDraft.activeWorkWeight || 0) +
    Number(weightsDraft.taskCompletionWeight || 0) +
    Number(weightsDraft.taskPerformanceWeight || 0) +
    Number(weightsDraft.attendanceConsistencyWeight || 0) +
    Number(weightsDraft.deadlineAdherenceWeight || 0) +
    Number(weightsDraft.scheduleComplianceWeight || 0);

  const breakdownEntry: SmartRankingEntryDto | null = useMemo(() => {
    if (!data || !breakdownEmpId) return null;
    return data.leaderboard.find((e) => e.employeeId === breakdownEmpId) ?? null;
  }, [data, breakdownEmpId]);

  if (liveQuery.isLoading) {
    return (
      <Card>
        <SkeletonRow cols={6} />
        <SkeletonRow cols={6} />
      </Card>
    );
  }

  if (liveQuery.isError || !data) {
    return (
      <ErrorState
        message={(liveQuery.error as Error)?.message ?? 'Unable to load Smart Ranking leaderboard'}
        onRetry={() => liveQuery.refetch()}
      />
    );
  }

  const spotlightHistory = spotlight
    ? data.history.filter((h) => h.employeeId === spotlight.employeeId)
    : data.history;

  const podiumRows = (
    isManagement && data.teamLeaderboard.length > 0 && !showAllIndividuals
      ? data.unassignedLeaderboard
      : data.leaderboard
  ).slice(0, 3);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <Card className="p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Award className="h-5 w-5 text-[#7546FF]" />
              <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                Smart Employee Ranking — Live Leaderboard
              </h2>
              <Badge tone={socketConnected ? 'emerald' : 'neutral'}>
                {socketConnected ? 'WS Live Sync' : 'Auto Refresh'}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Transparent productivity score normalized by work schedule target ({data.range.fromDate} to{' '}
              {data.range.toDate} · {data.timezone}). Approved breaks are never penalized as idle time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['daily', 'weekly', 'overall'] as const).map((p) => (
              <Button
                key={p}
                size="sm"
                variant={period === p ? 'primary' : 'secondary'}
                onClick={() => setPeriod(p)}
              >
                {p === 'daily' ? 'Daily Ranking' : p === 'weekly' ? 'Weekly Ranking' : 'Overall Ranking'}
              </Button>
            ))}

            <select
              aria-label="Filter ranking by department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="h-8 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
            >
              <option value="">All Departments</option>
              {data.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            {isManagement && (
              <>
                <Button size="sm" variant="secondary" onClick={() => setConfigOpen(true)}>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Weights ({data.config.activeWorkWeight}/{data.config.taskCompletionWeight}/...)
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={recalcMutation.isPending}
                  onClick={() => recalcMutation.mutate()}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${recalcMutation.isPending ? 'animate-spin' : ''}`} />
                  Recalculate &amp; Save
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Formula Transparency Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">Active Formula:</span>
          <Badge tone="cyan">Active Work {data.config.activeWorkWeight}%</Badge>
          <Badge tone="indigo">Task Completion {data.config.taskCompletionWeight}%</Badge>
          <Badge tone="indigo">Task Performance {data.config.taskPerformanceWeight}%</Badge>
          <Badge tone="emerald">Attendance {data.config.attendanceConsistencyWeight}%</Badge>
          <Badge tone="amber">Deadlines {data.config.deadlineAdherenceWeight}%</Badge>
          <Badge tone="neutral">Schedule &amp; Breaks {data.config.scheduleComplianceWeight}%</Badge>
        </div>
      </Card>

      {/* Combined Team Rankings Leaderboard (One combined ranking per team; assigned members grouped inside team) */}
      {data.teamLeaderboard && data.teamLeaderboard.length > 0 && (
        <div className="space-y-6">
          {!isManagement && data.myTeamEntry && (
            <div className="rounded-xl border-2 border-[#0a0a0a] bg-[#0a0a0a] p-6 text-white shadow-[4px_4px_0_#D4AF37]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-9 min-w-9 items-center justify-center rounded-md border-2 border-[#D4AF37] bg-[#D4AF37] px-2.5 text-sm font-extrabold text-[#0a0a0a]">
                    #{data.myTeamEntry.rank}
                  </span>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#D4AF37]">
                      Your Team Ranking Breakdown
                    </div>
                    <div className="text-base font-bold">
                      {data.myTeamEntry.teamName} · {data.myTeamEntry.memberCount} Members
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-400">Team Active</div>
                    <div className="font-mono font-bold text-emerald-400">
                      {formatSeconds(data.myTeamEntry.combinedActiveSeconds)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Tasks</div>
                    <div className="font-mono font-bold">
                      {data.myTeamEntry.completedTasks}/{data.myTeamEntry.totalTasks}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-[#D4AF37]">Combined Score</div>
                    <div className="font-display text-2xl font-extrabold tabular-nums">
                      {data.myTeamEntry.productivityScore.toFixed(1)}
                      <span className="text-xs font-normal text-zinc-400">/100</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <Card className="p-6 sm:p-7 space-y-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <Users className="h-5 w-5 text-[#7546FF]" />
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    Team Productivity Leaderboard (Combined)
                  </h3>
                </div>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  One combined rank per team — all assigned members&apos; active time, idle time, and tasks are merged.
                </p>
              </div>
              <Badge tone="indigo">{data.teamLeaderboard.length} Teams</Badge>
            </div>

            {spotlightTeam && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-sm">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="h-4 w-4 text-emerald-500 shrink-0" />
                  <span className="font-semibold text-[var(--text-primary)]">
                    Why {spotlightTeam.teamName} achieved rank #{spotlightTeam.rank}:
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {spotlightTeam.reasons[0] ?? `${formatSeconds(spotlightTeam.combinedActiveSeconds)} combined active`}
                  </span>
                </div>
                <span className="font-mono text-xs font-bold">
                  {spotlightTeam.productivityScore.toFixed(1)}/100
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                    <th className="py-3 pr-3">Rank</th>
                    <th className="py-3 pr-3">Team &amp; Members</th>
                    <th className="py-3 pr-3">Status</th>
                    <th className="py-3 pr-3">Team Active Time</th>
                    <th className="py-3 pr-3">Combined Idle</th>
                    <th className="py-3 pr-3">Tasks</th>
                    <th className="py-3 text-right">Team Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.teamLeaderboard.map((team) => {
                    const isSelected = spotlightTeam?.teamId === team.teamId;
                    const isMyTeam = data.myTeamEntry?.teamId === team.teamId;
                    const st = STATUS_BADGE_MAP[team.currentStatus];
                    return (
                      <tr
                        key={team.teamId}
                        onClick={() => setSelectedTeamId(team.teamId)}
                        className={`cursor-pointer transition-colors hover:bg-[var(--bg-canvas)] ${
                          isSelected ? 'bg-[var(--bg-canvas)] font-medium' : ''
                        }`}
                      >
                        <td className="py-4 pr-3 font-bold tabular-nums">#{team.rank}</td>
                        <td className="py-4 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">{team.teamName}</span>
                            {isMyTeam && <Badge tone="cyan">Your Team</Badge>}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                            {team.members.map((m) => m.fullName).join(', ')}
                          </div>
                        </td>
                        <td className="py-4 pr-3">
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </td>
                        <td className="py-4 pr-3 font-semibold tabular-nums text-emerald-500">
                          {formatSeconds(team.combinedActiveSeconds)}
                          <div className="text-xs font-normal text-[var(--text-muted)]">
                            {team.activePct}% focus
                          </div>
                        </td>
                        <td className="py-4 pr-3 tabular-nums">
                          {formatSeconds(team.combinedIdleSeconds)}
                        </td>
                        <td className="py-4 pr-3 tabular-nums">
                          {team.completedTasks}/{team.totalTasks}
                        </td>
                        <td className="py-4 text-right text-base font-extrabold tabular-nums text-[var(--text-primary)]">
                          {team.productivityScore.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {data.leaderboard.length === 0 ? (
        <EmptyState
          title="No ranking entries for selected filter"
          description="Employees with verified work sessions, attendance, or goals will appear automatically."
        />
      ) : (
        <div className="space-y-6">
          {/* Employee Self-Service Compact Rank Banner */}
          {!isManagement && data.myEntry && (
            <div className="rounded-xl border-2 border-[#0a0a0a] bg-[#0a0a0a] p-6 text-white shadow-[4px_4px_0_#D4AF37]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 min-w-10 items-center justify-center rounded-lg border-2 border-[#D4AF37] bg-[#D4AF37] px-2.5 text-base font-extrabold text-[#0a0a0a]">
                    #{data.myEntry.rank}
                  </span>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#D4AF37]">
                      Your Ranking Breakdown
                    </div>
                    <div className="text-base font-bold">
                      {data.myEntry.fullName}{' '}
                      <span className="text-xs font-normal text-zinc-400">
                        ({data.myEntry.employeeCode})
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-300">
                      {data.myEntry.reasons[0] ?? 'Live schedule-normalized score'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-400">Active</div>
                    <div className="font-mono font-bold text-emerald-400">
                      {formatSeconds(data.myEntry.activeSeconds)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Idle</div>
                    <div className="font-mono font-bold text-amber-400">
                      {formatSeconds(data.myEntry.idleSeconds)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Tasks</div>
                    <div className="font-mono font-bold">
                      {data.myEntry.completedTasks}/{data.myEntry.totalTasks}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-[#D4AF37]">Score</div>
                    <div className="font-display text-2xl font-extrabold tabular-nums">
                      {data.myEntry.productivityScore.toFixed(1)}
                      <span className="text-xs font-normal text-zinc-400">/100</span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setBreakdownEmpId(data.myEntry!.employeeId)}
                  >
                    Score Breakdown
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Top 3 Podium Cards */}
          {podiumRows.length > 0 && (
            <div className="grid gap-4 md:grid-cols-3">
              {podiumRows.map((entry, idx) => {
                const isFirst = idx === 0;
                const st = STATUS_BADGE_MAP[entry.currentStatus];
                return (
                  <div
                    key={entry.employeeId}
                    onClick={() => {
                      setSelectedEmpId(entry.employeeId);
                      setBreakdownEmpId(entry.employeeId);
                    }}
                    className={`rounded-xl border-2 p-6 cursor-pointer transition-all hover:-translate-y-0.5 ${
                      isFirst
                        ? 'border-[#D4AF37] bg-[#0a0a0a] text-white shadow-[4px_4px_0_#D4AF37]'
                        : 'border-[var(--border-ink)] bg-[var(--bg-surface)] shadow-[4px_4px_0_var(--shadow-ink)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md border-2 px-2 text-xs font-extrabold ${
                            isFirst
                              ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0a0a0a]'
                              : 'border-[#0a0a0a] bg-[#FEF08A] text-[#0a0a0a]'
                          }`}
                        >
                          #{entry.rank}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-sm truncate">{entry.fullName}</div>
                          <div className={`text-[11px] truncate ${isFirst ? 'text-zinc-300' : 'text-[var(--text-muted)]'}`}>
                            {entry.employeeCode} · {formatSeconds(entry.activeSeconds)} active
                          </div>
                        </div>
                      </div>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>

                    <div className="mt-3 flex items-end justify-between border-t border-current/10 pt-2.5">
                      <div className={`text-[11px] ${isFirst ? 'text-zinc-300' : 'text-[var(--text-secondary)]'}`}>
                        {entry.completedTasks}/{entry.totalTasks} goals · {entry.attendancePct}% att.
                      </div>
                      <div className="font-display text-xl font-extrabold tabular-nums">
                        {entry.productivityScore.toFixed(1)}
                        <span className="text-[11px] font-normal opacity-70">/100</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Full-Width Leaderboard Table + Snapshot History */}
          {/* Leaderboard & Snapshot History */}
          <div className="space-y-6">
            <Card className="p-6 sm:p-7 space-y-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    {data.periodType === 'DAILY'
                      ? "Today's Leaderboard"
                      : data.periodType === 'WEEKLY'
                        ? 'Current Week Leaderboard'
                        : 'Overall Period Leaderboard'}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {isManagement && data.teamLeaderboard.length > 0 && !showAllIndividuals
                      ? `Showing unassigned individuals (${data.unassignedLeaderboard.length}); assigned team members are ranked together by team above.`
                      : `Click Score Breakdown on any row to inspect score factors & tips (${data.totalParticipants} participants).`}
                  </p>
                </div>
                {isManagement && data.teamLeaderboard.length > 0 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setShowAllIndividuals((v) => !v)}
                  >
                    {showAllIndividuals
                      ? `Unassigned Only (${data.unassignedLeaderboard.length})`
                      : `Show All Individuals (${data.leaderboard.length})`}
                  </Button>
                )}
              </div>

              {(() => {
                const tableRows =
                  isManagement && data.teamLeaderboard.length > 0 && !showAllIndividuals
                    ? data.unassignedLeaderboard
                    : data.leaderboard;
                if (tableRows.length === 0) {
                  return (
                    <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                      All employees are assigned to teams in the Combined Team Leaderboard above.
                    </p>
                  );
                }
                return (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                          <th className="py-3 pr-3">Rank</th>
                          <th className="py-3 pr-3">Employee</th>
                          <th className="py-3 pr-3">Status</th>
                          <th className="py-3 pr-3">Active</th>
                          <th className="py-3 pr-3">Idle</th>
                          <th className="py-3 pr-3">Break</th>
                          <th className="py-3 pr-3">Tasks</th>
                          <th className="py-3 pr-3">Att.</th>
                          <th className="py-3 pr-3 text-right">Score</th>
                          <th className="py-3 text-right">Breakdown</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {tableRows.map((row) => {
                          const isSelected = spotlight?.employeeId === row.employeeId;
                          const isMe = data.myEntry?.employeeId === row.employeeId;
                          const st = STATUS_BADGE_MAP[row.currentStatus];
                          return (
                            <tr
                              key={row.employeeId}
                              onClick={() => setSelectedEmpId(row.employeeId)}
                              className={`cursor-pointer transition-colors hover:bg-[var(--bg-canvas)] ${
                                isSelected ? 'bg-[var(--bg-canvas)] font-medium' : ''
                              }`}
                            >
                              <td className="py-4 pr-3 font-bold tabular-nums">
                                #{row.rank}
                                {row.rankDelta !== null && row.rankDelta !== 0 && (
                                  <span
                                    className={`ml-1 text-xs ${
                                      row.rankDelta > 0 ? 'text-emerald-500' : 'text-amber-500'
                                    }`}
                                  >
                                    {row.rankDelta > 0 ? `▲${row.rankDelta}` : `▼${Math.abs(row.rankDelta)}`}
                                  </span>
                                )}
                              </td>
                              <td className="py-4 pr-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-[var(--text-primary)]">{row.fullName}</span>
                                  {isMe && <Badge tone="cyan">You</Badge>}
                                </div>
                                <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                                  {row.employeeCode}
                                </div>
                              </td>
                              <td className="py-4 pr-3">
                                <Badge tone={st.tone}>{st.label}</Badge>
                              </td>
                              <td className="py-4 pr-3 tabular-nums">
                                {formatSeconds(row.activeSeconds)}
                                <div className="text-xs text-[var(--text-muted)]">{row.activePct}%</div>
                              </td>
                              <td className="py-4 pr-3 tabular-nums">{formatSeconds(row.idleSeconds)}</td>
                              <td className="py-4 pr-3 tabular-nums">{formatSeconds(row.breakSeconds)}</td>
                              <td className="py-4 pr-3 tabular-nums">
                                {row.completedTasks}/{row.totalTasks}
                              </td>
                              <td className="py-4 pr-3 tabular-nums">{row.attendancePct}%</td>
                              <td className="py-4 pr-3 text-right text-base font-extrabold tabular-nums text-[var(--text-primary)]">
                                {row.productivityScore.toFixed(1)}
                              </td>
                              <td className="py-4 text-right">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedEmpId(row.employeeId);
                                    setBreakdownEmpId(row.employeeId);
                                  }}
                                >
                                  Score Breakdown
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </Card>

            {/* Historical Ranking Snapshots */}
            <Card className="p-6 sm:p-7 space-y-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Saved Ranking History ({spotlight?.fullName ?? 'Organization'})
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  {spotlightHistory.length} snapshot(s)
                </span>
              </div>
              {spotlightHistory.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  Snapshots record automatically on activity sync, goal completions, or recalculation.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
                  {spotlightHistory.slice(-9).reverse().map((snap) => (
                    <div
                      key={snap.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:p-5 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-[var(--text-muted)]">
                          {snap.snapshotDate}
                        </span>
                        <Badge tone="indigo">Rank #{snap.rank}</Badge>
                      </div>
                      <div className="mt-2.5 flex items-baseline justify-between">
                        <span className="text-lg font-bold tabular-nums">{snap.score.toFixed(1)} pts</span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {formatSeconds(snap.activeSeconds)} active
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* On-Demand Score Contribution Breakdown Modal */}
      <Modal
        open={Boolean(breakdownEntry)}
        onClose={() => setBreakdownEmpId(null)}
        title={
          breakdownEntry
            ? `#${breakdownEntry.rank} ${breakdownEntry.fullName} — ${breakdownEntry.productivityScore.toFixed(1)}/100`
            : 'Score Contribution Breakdown'
        }
        description="Transparent productivity score factors & actionable coaching notes"
      >
        {breakdownEntry && (
          <div className="space-y-4 text-xs">
            <div className="space-y-2.5">
              <h4 className="font-semibold text-[var(--text-primary)]">
                Score Contribution Breakdown
              </h4>
              {breakdownEntry.factors.map((f) => {
                const widthPct = f.maxPoints > 0 ? Math.min(100, (f.points / f.maxPoints) * 100) : 0;
                return (
                  <div key={f.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--text-primary)]">{f.label}</span>
                      <span className="font-bold tabular-nums text-[var(--text-primary)]">
                        {f.points.toFixed(1)} / {f.maxPoints} pts ({f.achievementPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
                      <div
                        className="h-full rounded-full bg-[#7546FF] transition-all duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)]">{f.detail}</p>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-3 border-t border-[var(--border-subtle)] pt-3">
              <div>
                <h4 className="flex items-center gap-1.5 font-semibold text-emerald-500">
                  <Sparkles className="h-3.5 w-3.5" />
                  Why ranked #{breakdownEntry.rank}
                </h4>
                <ul className="mt-1 space-y-1 text-[11px] text-[var(--text-secondary)]">
                  {breakdownEntry.reasons.map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="flex items-center gap-1.5 font-semibold text-amber-500">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Areas Requiring Improvement
                </h4>
                <ul className="mt-1 space-y-1 text-[11px] text-[var(--text-secondary)]">
                  {breakdownEntry.improvements.map((imp, i) => (
                    <li key={i}>• {imp}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Admin Weight Configuration Modal */}
      <Modal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Configure Smart Ranking Weights"
        description="Define transparent organizational priorities. All 6 factor weights must sum to 100%."
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium">Verified Active Work (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={weightsDraft.activeWorkWeight}
                onChange={(e) =>
                  setWeightsDraft((d) => ({ ...d, activeWorkWeight: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Task Completion (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={weightsDraft.taskCompletionWeight}
                onChange={(e) =>
                  setWeightsDraft((d) => ({ ...d, taskCompletionWeight: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Task Performance (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={weightsDraft.taskPerformanceWeight}
                onChange={(e) =>
                  setWeightsDraft((d) => ({ ...d, taskPerformanceWeight: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Attendance Consistency (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={weightsDraft.attendanceConsistencyWeight}
                onChange={(e) =>
                  setWeightsDraft((d) => ({
                    ...d,
                    attendanceConsistencyWeight: Number(e.target.value),
                  }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Deadline Adherence (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={weightsDraft.deadlineAdherenceWeight}
                onChange={(e) =>
                  setWeightsDraft((d) => ({ ...d, deadlineAdherenceWeight: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Schedule &amp; Breaks (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={weightsDraft.scheduleComplianceWeight}
                onChange={(e) =>
                  setWeightsDraft((d) => ({
                    ...d,
                    scheduleComplianceWeight: Number(e.target.value),
                  }))
                }
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium">Employee Leaderboard Visibility</label>
            <select
              value={weightsDraft.leaderboardVisibility}
              onChange={(e) =>
                setWeightsDraft((d) => ({
                  ...d,
                  leaderboardVisibility: e.target.value as 'FULL' | 'ANONYMIZED_PEERS' | 'SELF_ONLY',
                }))
              }
              className="h-9 w-full rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 text-xs"
            >
              <option value="FULL">Full Organization Leaderboard</option>
              <option value="ANONYMIZED_PEERS">Anonymized Peer Names</option>
              <option value="SELF_ONLY">Self Rank &amp; Score Only</option>
            </select>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
            <span>Total Weight Allocation:</span>
            <Badge tone={Math.abs(totalDraftWeight - 100) < 0.01 ? 'emerald' : 'danger'}>
              {totalDraftWeight}% {Math.abs(totalDraftWeight - 100) < 0.01 ? '(Valid)' : '(Must equal 100%)'}
            </Badge>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setConfigOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={Math.abs(totalDraftWeight - 100) >= 0.01 || saveConfigMutation.isPending}
              onClick={() => saveConfigMutation.mutate()}
            >
              Save Weights &amp; Recalculate
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
