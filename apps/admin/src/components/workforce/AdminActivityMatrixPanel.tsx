'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { WS_EVENTS } from '@tekzow/shared';
import { Activity, Clock, Coffee, LogIn, Search, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  SkeletonRow,
} from '@/components/ui/primitives';
import { apiFetch, createRealtimeSocket } from '@/lib/api';
import { formatSeconds } from '@/lib/format';

interface MatrixPeriodMetrics {
  rank: number;
  score: number;
  activeSeconds: number;
  idleSeconds: number;
  breakSeconds: number;
  netWorkSeconds: number;
  activePct: number;
  idlePct: number;
}

interface MatrixEmployeeRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  currentStatus: 'ACTIVE' | 'IDLE' | 'BREAK' | 'UNCLASSIFIED' | 'NOT_CLOCKED_IN' | 'OFFLINE';
  connectionState: string;
  lastLoginAt: string | null;
  clockInAt: string | null;
  clockOutAt: string | null;
  daily: MatrixPeriodMetrics;
  weekly: MatrixPeriodMetrics;
  overall: MatrixPeriodMetrics & {
    attendancePct: number;
    taskCompletionPct: number;
    completedTasks: number;
    totalTasks: number;
    reasons: string[];
    improvements: string[];
  };
  breakHistory: Array<{
    id: string;
    startedAt: string;
    endedAt: string | null;
    durationSeconds: number;
    note: string | null;
  }>;
  sessionHistory: Array<{
    id: string;
    clockInAt: string;
    clockOutAt: string | null;
    status: string;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    breakSeconds: number;
  }>;
}

interface ActivityMatrixResponse {
  timezone: string;
  serverNow: string;
  range: { fromDate: string; toDate: string; expectedWorkDays: number };
  departments: string[];
  summary: {
    totalEmployees: number;
    activeCount: number;
    idleCount: number;
    breakCount: number;
    offlineCount: number;
    avgProductivityPct: number;
  };
  employees: MatrixEmployeeRow[];
}

function formatTs(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const STATUS_BADGE: Record<
  MatrixEmployeeRow['currentStatus'],
  { label: string; tone: 'emerald' | 'amber' | 'cyan' | 'neutral' | 'rose' }
> = {
  ACTIVE: { label: 'Active', tone: 'emerald' },
  IDLE: { label: 'Idle', tone: 'amber' },
  BREAK: { label: 'Break', tone: 'cyan' },
  UNCLASSIFIED: { label: 'Unclassified', tone: 'neutral' },
  NOT_CLOCKED_IN: { label: 'Signed Out', tone: 'neutral' },
  OFFLINE: { label: 'Offline', tone: 'rose' },
};

export function AdminActivityMatrixPanel() {
  const queryClient = useQueryClient();
  const [department, setDepartment] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [inspected, setInspected] = useState<MatrixEmployeeRow | null>(null);

  const matrixQuery = useQuery({
    queryKey: ['workforce-activity-matrix', department, fromDate, toDate],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (department) qs.set('department', department);
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const q = qs.toString();
      return apiFetch<ActivityMatrixResponse>(`/workforce/activity-matrix${q ? `?${q}` : ''}`);
    },
    refetchInterval: 20_000,
  });

  useEffect(() => {
    const socket = createRealtimeSocket();
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['workforce-activity-matrix'] });
    };
    socket.on(WS_EVENTS.RANKING_UPDATED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_ACTIVITY_UPDATED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_CLOCKED_IN, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_CLOCKED_OUT, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_BREAK_STARTED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_BREAK_ENDED, refresh);
    socket.on(WS_EVENTS.EMPLOYEE_STATUS_CHANGED, refresh);
    socket.on(WS_EVENTS.SETTINGS_CHANGED, refresh);
    return () => {
      socket.disconnect();
    };
  }, [queryClient]);

  const rows = useMemo(() => {
    const list = matrixQuery.data?.employees ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (r) =>
        r.fullName.toLowerCase().includes(term) ||
        r.employeeCode.toLowerCase().includes(term) ||
        r.department.toLowerCase().includes(term) ||
        r.designation.toLowerCase().includes(term),
    );
  }, [matrixQuery.data?.employees, search]);

  if (matrixQuery.isLoading) {
    return (
      <Card>
        <SkeletonRow cols={6} />
        <SkeletonRow cols={6} />
      </Card>
    );
  }

  if (matrixQuery.isError || !matrixQuery.data) {
    return (
      <ErrorState
        message={(matrixQuery.error as Error)?.message ?? 'Unable to load activity matrix'}
        onRetry={() => matrixQuery.refetch()}
      />
    );
  }

  const data = matrixQuery.data;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Employee Activity Matrix — Daily, Weekly &amp; Overall Productivity
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Verified Active vs Idle vs Break vs Offline tracking · Range {data.range.fromDate} to{' '}
            {data.range.toDate} ({data.timezone})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or ID..."
              className="h-8 w-44 pl-8 text-xs"
            />
          </div>
          <select
            aria-label="Filter activity matrix by department"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
          >
            <option value="">All Departments</option>
            {data.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <Input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-8 w-36 text-xs"
          />
          <Input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-8 w-36 text-xs"
          />
        </div>
      </div>

      {/* Live Status Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
          <div className="text-[11px] text-[var(--text-muted)]">Active Now</div>
          <div className="text-lg font-extrabold text-emerald-500 tabular-nums">
            {data.summary.activeCount}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
          <div className="text-[11px] text-[var(--text-muted)]">Idle Now</div>
          <div className="text-lg font-extrabold text-amber-500 tabular-nums">
            {data.summary.idleCount}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
          <div className="text-[11px] text-[var(--text-muted)]">On Break</div>
          <div className="text-lg font-extrabold text-sky-500 tabular-nums">
            {data.summary.breakCount}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
          <div className="text-[11px] text-[var(--text-muted)]">Offline / Out</div>
          <div className="text-lg font-extrabold text-slate-400 tabular-nums">
            {data.summary.offlineCount}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
          <div className="text-[11px] text-[var(--text-muted)]">Avg Productivity</div>
          <div className="text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
            {data.summary.avgProductivityPct.toFixed(1)}%
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No matching employees"
          description="Adjust your department, search term, or date filters."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                <th className="py-2 pr-3">Employee &amp; Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Daily Active / Idle</th>
                <th className="py-2 pr-3">Weekly Active / Idle</th>
                <th className="py-2 pr-3">Breaks (History)</th>
                <th className="py-2 pr-3">Login &amp; Session</th>
                <th className="py-2 text-right">Productivity &amp; Rank</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.map((row) => {
                const st = STATUS_BADGE[row.currentStatus];
                return (
                  <tr
                    key={row.employeeId}
                    onClick={() => setInspected(row)}
                    className="cursor-pointer transition-colors hover:bg-[var(--bg-canvas)]"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-[var(--text-primary)]">{row.fullName}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {row.employeeCode} · {row.department} · {row.designation}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={st.tone}>{st.label}</Badge>
                      <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">{row.connectionState}</div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      <div>
                        <span className="font-semibold text-emerald-500">
                          {formatSeconds(row.daily.activeSeconds)}
                        </span>{' '}
                        / {formatSeconds(row.daily.idleSeconds)}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {row.daily.activePct}% active focus
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      <div>
                        <span className="font-semibold">{formatSeconds(row.weekly.activeSeconds)}</span> /{' '}
                        {formatSeconds(row.weekly.idleSeconds)}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {row.weekly.activePct}% active focus
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      <div>{formatSeconds(row.overall.breakSeconds)}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {row.breakHistory.length} break(s)
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-[11px]">
                      <div>In: {formatTs(row.clockInAt)}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        Login: {formatTs(row.lastLoginAt)}
                      </div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <div className="font-extrabold text-[var(--text-primary)]">
                        {row.overall.score.toFixed(1)}% · #{row.overall.rank}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        D #{row.daily.rank} · W #{row.weekly.rank} · {row.overall.attendancePct}% att.
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Detailed Employee Inspection Modal */}
      <Modal
        open={Boolean(inspected)}
        onClose={() => setInspected(null)}
        title={inspected ? `${inspected.fullName} (${inspected.employeeCode})` : 'Employee Details'}
        description={
          inspected
            ? `${inspected.department} · ${inspected.designation} · Attendance ${inspected.overall.attendancePct}%`
            : undefined
        }
      >
        {inspected && (
          <div className="space-y-4 text-xs max-h-[70vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                  <Activity className="h-3 w-3 text-emerald-500" />
                  Daily Rank &amp; Score
                </div>
                <div className="mt-0.5 font-bold">
                  #{inspected.daily.rank} · {inspected.daily.score.toFixed(1)}/100
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                  <Trophy className="h-3 w-3 text-indigo-500" />
                  Weekly Rank &amp; Score
                </div>
                <div className="mt-0.5 font-bold">
                  #{inspected.weekly.rank} · {inspected.weekly.score.toFixed(1)}/100
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                  <Clock className="h-3 w-3 text-sky-500" />
                  Overall Rank &amp; Score
                </div>
                <div className="mt-0.5 font-bold">
                  #{inspected.overall.rank} · {inspected.overall.score.toFixed(1)}/100
                </div>
              </div>
            </div>

            <div>
              <h4 className="mb-1.5 flex items-center gap-1.5 font-semibold">
                <Coffee className="h-3.5 w-3.5 text-sky-500" />
                Break History ({inspected.breakHistory.length})
              </h4>
              {inspected.breakHistory.length === 0 ? (
                <p className="text-[var(--text-muted)]">No breaks recorded in this period.</p>
              ) : (
                <div className="space-y-1">
                  {inspected.breakHistory.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-2.5 py-1.5"
                    >
                      <span>
                        {formatTs(b.startedAt)} → {b.endedAt ? formatTs(b.endedAt) : 'Active'}
                        {b.note ? ` (${b.note})` : ''}
                      </span>
                      <span className="font-mono font-semibold">{formatSeconds(b.durationSeconds)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="mb-1.5 flex items-center gap-1.5 font-semibold">
                <LogIn className="h-3.5 w-3.5 text-emerald-500" />
                Recent Login &amp; Work Sessions
              </h4>
              <p className="mb-1.5 text-[11px] text-[var(--text-muted)]">
                Last Portal Login: {formatTs(inspected.lastLoginAt)}
              </p>
              {inspected.sessionHistory.length === 0 ? (
                <p className="text-[var(--text-muted)]">No sessions in selected range.</p>
              ) : (
                <div className="space-y-1">
                  {inspected.sessionHistory.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-2.5 py-1.5"
                    >
                      <span>
                        {formatTs(s.clockInAt)} → {s.clockOutAt ? formatTs(s.clockOutAt) : 'Open'} ({s.status})
                      </span>
                      <span className="font-mono">
                        Net {formatSeconds(s.netWorkSeconds)} · Idle {formatSeconds(s.idleSeconds)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-3">
              <h4 className="font-semibold text-emerald-500">Ranking Drivers</h4>
              <ul className="mt-1 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                {inspected.overall.reasons.map((r, i) => (
                  <li key={i}>• {r}</li>
                ))}
              </ul>
              <h4 className="mt-2 font-semibold text-amber-500">Improvement Suggestions</h4>
              <ul className="mt-1 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                {inspected.overall.improvements.map((imp, i) => (
                  <li key={i}>• {imp}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}
