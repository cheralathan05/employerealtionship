'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WS_EVENTS } from '@tekzow/shared';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  Timer,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  SelectInput,
} from '@/components/ui/primitives';
import { apiFetch, ApiError, createRealtimeSocket } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

interface GoalDto {
  id: string;
  employeeId: string;
  title: string;
  description: string;
  priority: string;
  successCriteria: string;
  evidenceNote: string | null;
  progressPct: number;
  requiresApproval: boolean;
  status: string;
  managerComment: string | null;
  activeDurationMinutes: number;
  activatedAt: string | null;
  deadlineAt: string | null;
  submittedAt: string | null;
  rejectedAt: string | null;
  startDate: string;
  targetDate: string;
  completedAt: string | null;
  createdAt: string;
  employee?: {
    id: string;
    fullName: string;
    employeeCode: string;
    email?: string;
    department?: string;
  };
  milestones?: Array<{
    id: string;
    title: string;
    isCompleted: boolean;
  }>;
}

interface GoalEmailLogDto {
  id: string;
  goalId: string;
  recipientEmail: string;
  eventType: 'GOAL_ASSIGNED' | 'GOAL_SUBMITTED' | 'GOAL_APPROVED' | 'GOAL_REJECTED';
  subject: string;
  status: 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED';
  provider: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
  employee: { id: string; fullName: string; employeeCode: string };
  goal: { id: string; title: string; status: string };
}

interface AchievementBadgeDto {
  id: string;
  badgeCode: string;
  title: string;
  description: string;
  awardedAt: string;
  employee?: { id: string; fullName: string; employeeCode: string };
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatCountdownMs(diffMs: number): string {
  const absSec = Math.floor(Math.abs(diffMs) / 1000);
  const days = Math.floor(absSec / 86400);
  const hrs = Math.floor((absSec % 86400) / 3600);
  const mins = Math.floor((absSec % 3600) / 60);
  const secs = absSec % 60;
  const hhmmss =
    hrs > 0 || days > 0
      ? `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hhmmss}` : hhmmss;
}

function resolveDisplayStatus(goal: GoalDto, nowMs: number): string {
  if (goal.status === 'COMPLETED' || goal.status === 'CANCELLED' || goal.status === 'SUBMITTED' || goal.status === 'UNDER_REVIEW') {
    return goal.status === 'UNDER_REVIEW' ? 'SUBMITTED' : goal.status;
  }
  if (goal.status === 'UPCOMING' && goal.activatedAt) {
    if (new Date(goal.activatedAt).getTime() > nowMs) return 'UPCOMING';
  }
  const deadlineMs = goal.deadlineAt
    ? new Date(goal.deadlineAt).getTime()
    : new Date(goal.targetDate).getTime();
  if (Number.isFinite(deadlineMs) && nowMs > deadlineMs) {
    return 'OVERDUE';
  }
  return 'ACTIVE';
}

function goalBadgeTone(status: string): 'emerald' | 'amber' | 'cyan' | 'danger' | 'indigo' | 'neutral' {
  if (status === 'COMPLETED') return 'emerald';
  if (status === 'SUBMITTED') return 'indigo';
  if (status === 'OVERDUE' || status === 'AT_RISK') return 'danger';
  if (status === 'UPCOMING') return 'amber';
  if (status === 'ACTIVE') return 'cyan';
  return 'neutral';
}

function GoalLiveCountdown({
  liveStatus,
  deadlineMs,
  activatedMs,
}: {
  liveStatus: string;
  deadlineMs: number;
  activatedMs: number;
}) {
  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    if (liveStatus !== 'ACTIVE' && liveStatus !== 'UPCOMING' && liveStatus !== 'OVERDUE') return;
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [liveStatus]);

  const remainingMs = deadlineMs - tickNow;
  const upcomingMs = activatedMs - tickNow;

  if (liveStatus === 'ACTIVE' && Number.isFinite(remainingMs)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-[#c4b5fd]">
        <Clock className="h-3 w-3 text-[#2563EB]" />
        {formatCountdownMs(remainingMs)} left
      </span>
    );
  }
  if (liveStatus === 'UPCOMING' && Number.isFinite(upcomingMs)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-600">
        Starts in {formatCountdownMs(upcomingMs)}
      </span>
    );
  }
  if (liveStatus === 'OVERDUE' && Number.isFinite(remainingMs)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-rose-500 bg-rose-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-rose-600">
        <AlertTriangle className="h-3 w-3" />
        Overdue by {formatCountdownMs(remainingMs)}
      </span>
    );
  }
  return null;
}

export function GoalManagementWorkspace({ isManagement }: { isManagement: boolean }) {
  const qc = useQueryClient();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Form state
  const [empId, setEmpId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [successCriteria, setSuccessCriteria] = useState('');
  const [activeDurationMinutes, setActiveDurationMinutes] = useState<number>(5);
  const [deadlineLocal, setDeadlineLocal] = useState<string>(() =>
    toDatetimeLocalValue(new Date(Date.now() + 5 * 60_000)),
  );
  const [startLater, setStartLater] = useState(false);
  const [startAtLocal, setStartAtLocal] = useState<string>(() =>
    toDatetimeLocalValue(new Date(Date.now() + 10 * 60_000)),
  );

  // Per-goal interactive controls
  const [progressDraft, setProgressDraft] = useState<Record<string, { pct: number; note: string }>>({});
  const [reviewCommentByGoal, setReviewCommentByGoal] = useState<Record<string, string>>({});

  // Refresh status evaluation every 15s (live 1s timer isolated in GoalLiveCountdown)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Real-time WebSocket synchronization for goals
  useEffect(() => {
    const socket = createRealtimeSocket();
    const onGoalUpdate = () => {
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
      qc.invalidateQueries({ queryKey: ['wf-goal-achievements'] });
      qc.invalidateQueries({ queryKey: ['wf-goal-email-logs'] });
    };
    socket.on(WS_EVENTS.GOAL_UPDATED, onGoalUpdate);
    return () => {
      socket.off(WS_EVENTS.GOAL_UPDATED, onGoalUpdate);
      socket.disconnect();
    };
  }, [qc]);

  const employeesQuery = useQuery({
    queryKey: ['wf-employees-list'],
    queryFn: () => apiFetch<{ items?: any[] } | any[]>('/employees'),
    enabled: isManagement,
  });
  const employees: any[] = Array.isArray(employeesQuery.data)
    ? employeesQuery.data
    : (employeesQuery.data?.items ?? []);

  const goalsQuery = useQuery({
    queryKey: ['wf-goals'],
    queryFn: () => apiFetch<GoalDto[]>('/workforce/goals'),
    refetchInterval: 20_000,
  });

  const achievementsQuery = useQuery({
    queryKey: ['wf-goal-achievements'],
    queryFn: () => apiFetch<AchievementBadgeDto[]>('/workforce/goals/achievements'),
  });

  const emailLogsQuery = useQuery({
    queryKey: ['wf-goal-email-logs'],
    queryFn: () => apiFetch<GoalEmailLogDto[]>('/workforce/goals/email-logs'),
    enabled: isManagement,
  });

  const syncDurationToDeadline = (minutes: number) => {
    const safeMin = Math.max(1, minutes || 5);
    setActiveDurationMinutes(safeMin);
    const baseMs = startLater ? new Date(startAtLocal).getTime() : Date.now();
    if (Number.isFinite(baseMs)) {
      setDeadlineLocal(toDatetimeLocalValue(new Date(baseMs + safeMin * 60_000)));
    }
  };

  const createGoalMut = useMutation({
    mutationFn: () => {
      const startDateIso = startLater && startAtLocal ? new Date(startAtLocal).toISOString() : null;
      const deadlineIso = deadlineLocal
        ? new Date(deadlineLocal).toISOString()
        : new Date(
            (startDateIso ? new Date(startDateIso).getTime() : Date.now()) +
              Math.max(1, activeDurationMinutes) * 60_000,
          ).toISOString();

      return apiFetch<GoalDto>('/workforce/goals', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: isManagement ? empId || undefined : undefined,
          title: title.trim(),
          description: description.trim(),
          successCriteria: successCriteria.trim(),
          priority: 'HIGH',
          requiresApproval: true,
          activeDurationMinutes: Math.max(1, activeDurationMinutes),
          startAt: startDateIso,
          deadlineAt: deadlineIso,
        }),
      });
    },
    onSuccess: (created) => {
      toast.success(
        isManagement
          ? `Goal "${created.title}" assigned (${created.status}) & notification sent`
          : `Goal "${created.title}" created & activated`,
      );
      setTitle('');
      setDescription('');
      setSuccessCriteria('');
      setStartLater(false);
      syncDurationToDeadline(activeDurationMinutes);
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
      qc.invalidateQueries({ queryKey: ['wf-goal-email-logs'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to create goal'),
  });

  const updateProgressMut = useMutation({
    mutationFn: ({ id, progressPct, evidenceNote }: { id: string; progressPct: number; evidenceNote?: string | null }) =>
      apiFetch(`/workforce/goals/${id}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ progressPct, evidenceNote, status: 'ACTIVE' }),
      }),
    onSuccess: () => {
      toast.success('Progress saved');
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to update progress'),
  });

  const submitGoalMut = useMutation({
    mutationFn: ({ id, evidenceNote }: { id: string; evidenceNote?: string | null }) =>
      apiFetch(`/workforce/goals/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify({ evidenceNote }),
      }),
    onSuccess: () => {
      toast.success('Goal marked completed & submitted for admin approval!');
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
      qc.invalidateQueries({ queryKey: ['wf-goal-email-logs'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Submission failed'),
  });

  const reviewGoalMut = useMutation({
    mutationFn: ({
      id,
      decision,
      managerComment,
    }: {
      id: string;
      decision: 'APPROVE_COMPLETED' | 'REJECT_SUBMISSION';
      managerComment: string;
    }) =>
      apiFetch(`/workforce/goals/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, managerComment }),
      }),
    onSuccess: (_res, vars) => {
      toast.success(
        vars.decision === 'APPROVE_COMPLETED'
          ? 'Goal approved as COMPLETED & employee notified!'
          : 'Revision requested & employee notified.',
      );
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
      qc.invalidateQueries({ queryKey: ['wf-goal-achievements'] });
      qc.invalidateQueries({ queryKey: ['wf-goal-email-logs'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Review action failed'),
  });

  const resendEmailMut = useMutation({
    mutationFn: (logId: string) =>
      apiFetch(`/workforce/goals/email-logs/${logId}/resend`, { method: 'POST' }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['wf-goal-email-logs'] });
      if (res?.status === 'SENT') {
        toast.success('Goal email notification resent cleanly');
      } else {
        toast.error(res?.errorMessage || 'Email resend failed');
      }
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to resend email'),
  });

  const enrichedGoals = useMemo(() => {
    return (goalsQuery.data ?? []).map((g) => ({
      ...g,
      liveStatus: resolveDisplayStatus(g, nowMs),
    }));
  }, [goalsQuery.data, nowMs]);

  const stats = useMemo(() => {
    const total = enrichedGoals.length;
    const active = enrichedGoals.filter((g) => g.liveStatus === 'ACTIVE' || g.liveStatus === 'UPCOMING').length;
    const submitted = enrichedGoals.filter((g) => g.liveStatus === 'SUBMITTED').length;
    const completed = enrichedGoals.filter((g) => g.liveStatus === 'COMPLETED').length;
    const overdue = enrichedGoals.filter((g) => g.liveStatus === 'OVERDUE').length;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, active, submitted, completed, overdue, completionRate };
  }, [enrichedGoals]);

  const filteredGoals = useMemo(() => {
    if (statusFilter === 'ALL') return enrichedGoals;
    return enrichedGoals.filter((g) => g.liveStatus === statusFilter);
  }, [enrichedGoals, statusFilter]);

  const badges = achievementsQuery.data ?? [];

  return (
    <div className="space-y-6 animate-panel-enter">
      {/* Top 4 Completion & Achievement Summary Cards — Black & White + Subtle Purple */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 p-4 text-slate-900 dark:text-white shadow-xs">
          <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[#c4b5fd]">
            <span>Active &amp; Upcoming</span>
            <Timer className="h-4 w-4 text-[#2563EB]" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums">
            {stats.active}
          </div>
          <div className="text-xs text-zinc-300">Live countdown goals running</div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
          <div className="h-1 w-full rounded bg-[#2563EB] mb-3" />
          <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
            <span>Submitted for Review</span>
            <Send className="h-4 w-4 text-[#2563EB]" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {stats.submitted}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">Awaiting manager verification</div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
          <div className="h-1 w-full rounded bg-emerald-500 mb-3" />
          <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
            <span>Completed &amp; Approved</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {stats.completed} <span className="text-sm font-normal text-[var(--text-muted)]">({stats.completionRate}%)</span>
          </div>
          <div className="text-xs text-[var(--text-secondary)]">{badges.length} achievement badge(s)</div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
          <div className="h-1 w-full rounded bg-rose-500 mb-3" />
          <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
            <span>Overdue Goals</span>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {stats.overdue}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">Past configured deadline</div>
        </div>
      </div>

      {/* Achievement Badges Banner */}
      {badges.length > 0 && (
        <Card
          title="Verified Goal Achievements"
          subtitle="Automatically unlocked upon verified manager approval"
          action={<Award className="h-4 w-4 text-[#2563EB]" />}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {badges.map((b) => (
              <div
                key={b.id}
                className="rounded-lg border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 p-3.5 text-slate-900 dark:text-white shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#c4b5fd]">
                    <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" /> {b.title}
                  </span>
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    EARNED
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-300">{b.description}</p>
                <div className="mt-1.5 font-mono text-[10px] text-zinc-400">
                  {b.employee?.fullName ? `${b.employee.fullName} · ` : ''}
                  {formatIstTimestamp(b.awardedAt)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Goal Assignment / Creation Card */}
      <Card
        title="Employee Goal Assignment & Achievement Tracking"
        subtitle="Real-time countdown timers, evidence-backed approval workflow, and automatic HTML email notifications"
        action={<Target className="h-4 w-4 text-[#2563EB]" />}
      >
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3 mb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold tracking-wider text-[10px] uppercase text-[#2563EB]">
              {isManagement ? 'Assign Individual Employee Goal' : 'Create Personal Goal'}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[var(--text-muted)]">Quick Duration:</span>
              {[5, 15, 30, 60].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => syncDurationToDeadline(mins)}
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${
                    activeDurationMinutes === mins
                      ? 'border-[var(--border-subtle)] bg-[#2563EB] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            {isManagement && (
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Employee</label>
                <SelectInput
                  value={empId}
                  onChange={(e) => setEmpId(e.target.value)}
                  className="w-full"
                >
                  <option value="">Select Employee...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.employeeCode})
                    </option>
                  ))}
                </SelectInput>
              </div>
            )}
            <div className={isManagement ? '' : 'sm:col-span-2'}>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Goal Title</label>
              <Input
                placeholder="Goal Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                Active Duration (minutes)
              </label>
              <Input
                type="number"
                min={1}
                max={43200}
                value={String(activeDurationMinutes)}
                onChange={(e) => syncDurationToDeadline(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Description</label>
              <Input
                placeholder="Description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                Success Criteria
              </label>
              <Input
                placeholder="Success Criteria"
                value={successCriteria}
                onChange={(e) => setSuccessCriteria(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 items-end">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Deadline</label>
              <Input
                type="datetime-local"
                value={deadlineLocal}
                onChange={(e) => {
                  setDeadlineLocal(e.target.value);
                  const dMs = new Date(e.target.value).getTime();
                  const bMs = startLater ? new Date(startAtLocal).getTime() : Date.now();
                  if (Number.isFinite(dMs) && Number.isFinite(bMs) && dMs > bMs) {
                    setActiveDurationMinutes(Math.max(1, Math.round((dMs - bMs) / 60_000)));
                  }
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={startLater}
                  onChange={(e) => setStartLater(e.target.checked)}
                  className="accent-[#2563EB]"
                />
                <span>Schedule Future Start (Upcoming)</span>
              </label>
              {startLater && (
                <Input
                  type="datetime-local"
                  value={startAtLocal}
                  onChange={(e) => setStartAtLocal(e.target.value)}
                  className="max-w-[220px]"
                />
              )}
            </div>
          </div>

          <Button
            size="sm"
            loading={createGoalMut.isPending}
            disabled={
              title.trim().length < 3 ||
              description.trim().length < 8 ||
              successCriteria.trim().length < 5 ||
              (isManagement && !empId)
            }
            onClick={() => createGoalMut.mutate()}
            className="bg-[#0a0a0a] text-white border-[#2563EB]"
          >
            <Target className="h-3.5 w-3.5 text-[#c4b5fd]" />
            {isManagement ? 'Assign & Activate Goal' : 'Create Goal'}
          </Button>
        </div>

        {/* Status Filter Pills */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'ACTIVE', 'UPCOMING', 'SUBMITTED', 'COMPLETED', 'OVERDUE'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
                    statusFilter === st
                      ? 'border-[var(--border-subtle)] bg-[#0a0a0a] text-white shadow-xs'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {st}
                </button>
              ),
            )}
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Showing {filteredGoals.length} goal(s)
          </span>
        </div>

        {/* Goals List */}
        {goalsQuery.isLoading ? (
          <div className="text-xs text-[var(--text-secondary)]">Loading goals...</div>
        ) : goalsQuery.isError ? (
          <ErrorState message="Unable to load goals" onRetry={() => goalsQuery.refetch()} />
        ) : filteredGoals.length === 0 ? (
          <EmptyState
            title="No goals in this view"
            description="Assigned and personal goals appear here immediately with live countdowns."
          />
        ) : (
          <div className="space-y-4">
            {filteredGoals.map((g) => {
              const deadlineMs = g.deadlineAt
                ? new Date(g.deadlineAt).getTime()
                : new Date(g.targetDate).getTime();
              const activatedMs = g.activatedAt ? new Date(g.activatedAt).getTime() : nowMs;
              const isCompleted = g.liveStatus === 'COMPLETED';
              const isOverdue = g.liveStatus === 'OVERDUE';
              const isSubmitted = g.liveStatus === 'SUBMITTED';

              const draft = progressDraft[g.id] ?? {
                pct: g.progressPct,
                note: g.evidenceNote ?? '',
              };

              return (
                <div
                  key={g.id}
                  className={`rounded-xl border-2 p-4 space-y-3 text-xs transition-all ${
                    isCompleted
                      ? 'border-emerald-600 bg-emerald-500/5 shadow-xs'
                      : isOverdue
                        ? 'border-rose-600 bg-rose-500/5 shadow-xs'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-xs'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-sm text-[var(--text-primary)]">{g.title}</h3>
                        {g.employee?.fullName && (
                          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium">
                            {g.employee.fullName}
                          </span>
                        )}
                      </div>
                      <p className="text-[var(--text-secondary)]">{g.description}</p>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        <strong>Success Criteria:</strong> {g.successCriteria}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Badge tone={goalBadgeTone(g.liveStatus)}>{g.liveStatus}</Badge>
                      <GoalLiveCountdown
                        liveStatus={g.liveStatus}
                        deadlineMs={deadlineMs}
                        activatedMs={activatedMs}
                      />
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono text-[var(--text-muted)]">
                        Duration: {g.activeDurationMinutes}m · Deadline:{' '}
                        {formatIstTimestamp(g.deadlineAt ?? g.targetDate)}
                      </span>
                      <span className="font-mono font-bold text-[#2563EB]">{g.progressPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                      <div
                        className={`h-full transition-all duration-300 ${
                          isCompleted
                            ? 'bg-emerald-500'
                            : isOverdue
                              ? 'bg-rose-500'
                              : 'bg-[#2563EB]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, g.progressPct))}%` }}
                      />
                    </div>
                  </div>

                  {/* Completion / Evidence / Feedback Metadata */}
                  {g.evidenceNote && (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                      <strong>Completion Evidence:</strong> {g.evidenceNote}
                      {g.submittedAt && (
                        <span className="ml-2 font-mono text-[10px] text-[var(--text-muted)]">
                          (Submitted {formatIstTimestamp(g.submittedAt)})
                        </span>
                      )}
                    </div>
                  )}

                  {isCompleted && g.completedAt && (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>Completed &amp; Approved on {formatIstTimestamp(g.completedAt)}</span>
                    </div>
                  )}

                  {g.managerComment && (
                    <div className="rounded-lg border border-[#2563EB]/40 bg-[#2563EB]/10 px-3 py-2 text-[var(--text-primary)]">
                      <strong>Manager Review Note:</strong> {g.managerComment}
                    </div>
                  )}

                  {/* Employee Actions */}
                  {!isManagement && !isCompleted && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-subtle)]">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        aria-label="Progress percentage"
                        value={String(draft.pct)}
                        onChange={(e) =>
                          setProgressDraft((p) => ({
                            ...p,
                            [g.id]: { pct: Math.min(100, Math.max(0, Number(e.target.value))), note: draft.note },
                          }))
                        }
                        className="w-24 h-8"
                      />
                      <Input
                        placeholder="Completion evidence note or deliverable URL..."
                        value={draft.note}
                        onChange={(e) =>
                          setProgressDraft((p) => ({
                            ...p,
                            [g.id]: { pct: draft.pct, note: e.target.value },
                          }))
                        }
                        className="flex-1 min-w-[200px] h-8"
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={updateProgressMut.isPending}
                        onClick={() =>
                          updateProgressMut.mutate({
                            id: g.id,
                            progressPct: draft.pct,
                            evidenceNote: draft.note,
                          })
                        }
                      >
                        Update Progress
                      </Button>
                      {!isSubmitted && (
                        <Button
                          size="sm"
                          loading={submitGoalMut.isPending}
                          onClick={() =>
                            submitGoalMut.mutate({
                              id: g.id,
                              evidenceNote: draft.note || 'Completed all success criteria.',
                            })
                          }
                          className="bg-[#0a0a0a] text-white border-[#2563EB]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Mark as Completed &amp; Submit
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Admin Review Actions */}
                  {isManagement && !isCompleted && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-subtle)]">
                      <Input
                        placeholder="Manager approval note or rejection reason..."
                        value={reviewCommentByGoal[g.id] ?? ''}
                        onChange={(e) =>
                          setReviewCommentByGoal((p) => ({ ...p, [g.id]: e.target.value }))
                        }
                        className="flex-1 min-w-[200px] h-8"
                      />
                      <Button
                        size="sm"
                        disabled={(reviewCommentByGoal[g.id] ?? '').trim().length < 3 || reviewGoalMut.isPending}
                        onClick={() =>
                          reviewGoalMut.mutate({
                            id: g.id,
                            decision: 'APPROVE_COMPLETED',
                            managerComment: reviewCommentByGoal[g.id],
                          })
                        }
                        className="bg-emerald-600 text-white border-[var(--border-subtle)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve Complete
                      </Button>
                      {isSubmitted && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={(reviewCommentByGoal[g.id] ?? '').trim().length < 3 || reviewGoalMut.isPending}
                          onClick={() =>
                            reviewGoalMut.mutate({
                              id: g.id,
                              decision: 'REJECT_SUBMISSION',
                              managerComment: reviewCommentByGoal[g.id],
                            })
                          }
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Admin Goal Email Delivery History & Failed Retry */}
      {isManagement && (
        <Card
          title="Goal Email Notification History"
          subtitle="Tracks goal assignment, completion submission, approval, and rejection emails with one-click resend"
          action={<Mail className="h-4 w-4 text-[#2563EB]" />}
        >
          {(emailLogsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No goal emails dispatched yet"
              description="Email logs appear automatically when goals are assigned, submitted, approved, or rejected."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b-2 border-[var(--border-subtle)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Event</th>
                    <th className="py-2 pr-3">Goal &amp; Employee</th>
                    <th className="py-2 pr-3">Recipient</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {(emailLogsQuery.data ?? []).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap">
                        {formatIstTimestamp(log.sentAt ?? log.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold">
                        {log.eventType}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{log.goal?.title}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {log.employee?.fullName} ({log.employee?.employeeCode})
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                        {log.recipientEmail}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          tone={
                            log.status === 'SENT' || log.status === 'DELIVERED'
                              ? 'emerald'
                              : log.status === 'FAILED'
                                ? 'danger'
                                : 'amber'
                          }
                        >
                          {log.status}
                        </Badge>
                        {log.errorMessage && (
                          <div className="mt-1 text-[10px] text-rose-500 max-w-[180px] truncate" title={log.errorMessage}>
                            {log.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5">
                        {log.status === 'FAILED' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={resendEmailMut.isPending}
                            onClick={() => resendEmailMut.mutate(log.id)}
                          >
                            <RefreshCw className="h-3 w-3" /> Resend Email
                          </Button>
                        ) : (
                          <span className="text-[11px] text-emerald-600 font-medium">Delivered</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
