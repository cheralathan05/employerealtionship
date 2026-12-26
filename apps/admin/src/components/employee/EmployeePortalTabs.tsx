'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMinutesAsHoursMinutes,
  formatSecondsAsClock,
  passwordPolicySchema,
} from '@tekzow/shared';
import {
  Activity,
  Archive,
  BarChart3,
  Battery,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Eye,
  FileBarChart2,
  FileEdit,
  FileText,
  HelpCircle,
  Laptop,
  Loader2,
  Monitor,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Target,
  Trophy,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  CHART_AXIS_TICK,
  CHART_CURSOR_STYLE,
  CHART_GRID_PROPS,
  ChartGradients,
  ChartLegendPills,
  ChartTooltip,
} from '@/components/ui/chart-theme';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  SelectInput,
  StatCard,
} from '@/components/ui/primitives';
import { ActiveSessionsPanel } from '@/components/auth/ActiveSessionsPanel';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp, getOffsetDateIstKey, getTodayIstKey } from '@/lib/format';
import { SessionDetailExperience } from './SessionDetailExperience';

export type EmpPortalTab =
  | 'overview'
  | 'scheduler'
  | 'attendance'
  | 'leaves'
  | 'sessions'
  | 'analytics'
  | 'devices'
  | 'reports'
  | 'notifications'
  | 'corrections'
  | 'privacy'
  | 'support'
  | 'settings'
  | 'team'
  | 'performance'
  | 'rankings'
  | 'rewards'
  | 'recognition'
  | 'goals'
  | 'sops'
  | 'learning'
  | 'messages';

export interface EmpDashboardPayload {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    phone: string | null;
    department: string;
    designation: string;
    dailyTargetMinutes: number;
    weeklyTargetMinutes: number;
    monitoringAcknowledgedAt: string | null;
    onboardingCompletedAt: string | null;
    preferredTheme: string;
    notifyOnCorrectionDecision: boolean;
  };
  openSession: {
    id: string;
    deviceId: string | null;
    clockInAt: string;
    status: 'WORKING' | 'ON_BREAK' | 'COMPLETED' | 'INTERRUPTED';
    breakSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    keyboardCount: number;
    mouseClickCount: number;
    mouseScrollCount?: number;
    mouseMovementCount: number;
    lastInputAt?: string | null;
    breaks: Array<{
      id: string;
      startedAt: string;
      endedAt: string | null;
      durationSeconds: number;
      note: string | null;
    }>;
  } | null;
  todaySummary: {
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    unclassifiedMinutes: number;
    breakMinutes: number;
    keyboardCount?: number;
    mouseClickCount?: number;
    mouseScrollCount?: number;
    mouseMovementCount?: number;
  } | null;
  weekly: {
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    targetMinutes: number;
    remainingMinutes: number;
    completionPct: number;
    dailyBreakdown: Array<{
      summaryDate: string;
      netWorkMinutes: number;
      targetMinutes: number;
    }>;
  };
  recentActivity: Array<{ id: string; type: string; label: string; timestamp: string }>;
  recentSessions?: Array<{
    id: string;
    clockInAt: string;
    clockOutAt: string | null;
    totalSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    status: string;
  }>;
  devices: Array<{
    id: string;
    deviceName: string;
    platform: string;
    osVersion: string | null;
    appVersion: string | null;
    lastSeenAt: string | null;
    lastSyncAt: string | null;
    syncPendingCount: number;
    batteryPercent?: number | null;
    isCharging?: boolean | null;
    powerStatus?: string | null;
    monitorCount?: number;
    systemUptimeSeconds?: number | null;
    isDisplaySleeping?: boolean;
    isScreenLocked?: boolean;
    lastActiveApp?: string | null;
    isActive: boolean;
    revokedAt: string | null;
    createdAt: string;
  }>;
  unreadNotificationsCount: number;
  settings: {
    timezone: string;
    idleThresholdSeconds: number;
    activityBucketSeconds: number;
    heartbeatIntervalSeconds: number;
    dataRetentionDays: number;
  } | null;
}

// MY ATTENDANCE TAB
export function WebAttendanceTab() {
  const [rangePreset, setRangePreset] = useState<'7d' | '30d' | 'custom'>('30d');
  const [from, setFrom] = useState(() => getOffsetDateIstKey(-29));
  const [to, setTo] = useState(() => getTodayIstKey());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const effectiveFrom =
    rangePreset === '7d'
      ? getOffsetDateIstKey(-6)
      : rangePreset === '30d'
        ? getOffsetDateIstKey(-29)
        : from;
  const effectiveTo = rangePreset === 'custom' ? to : getTodayIstKey();

  const query = useQuery({
    queryKey: ['web-emp-attendance', effectiveFrom, effectiveTo],
    queryFn: () =>
      apiFetch<{
        summary: {
          recordedDays: number;
          totalNetWorkMinutes: number;
          averageMinutesPerDay: number;
          warningsCount: number;
        };
        days: Array<{
          date: string;
          firstClockInAt: string | null;
          lastClockOutAt: string | null;
          sessionsCount: number;
          breaksCount: number;
          totalMinutes: number;
          breakMinutes: number;
          netWorkMinutes: number;
          activeMinutes: number;
          idleMinutes: number;
          unclassifiedMinutes: number;
          targetMinutes: number;
          completionPct: number;
          status: string;
          hasDataQualityWarning: boolean;
        }>;
      }>(`/employee/attendance?from=${effectiveFrom}&to=${effectiveTo}`),
  });

  const days = query.data?.days ?? [];
  const filteredDays = useMemo(
    () => (statusFilter ? days.filter((d) => d.status === statusFilter) : days),
    [days, statusFilter],
  );
  const pageSize = 8;
  const totalPages = Math.max(1, Math.ceil(filteredDays.length / pageSize));
  const pagedDays = filteredDays.slice((page - 1) * pageSize, page * pageSize);
  const dayByDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const selectedDetail = selectedDate ? dayByDate.get(selectedDate) ?? null : days[0] ?? null;

  const todayIst = getTodayIstKey();
  const [yearStr, monthStr] = todayIst.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr) - 1;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const monthLabel = new Date(Date.UTC(year, month, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const res = await fetch(
        `/api/employee/reports?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}&format=csv`,
        { credentials: 'include' },
      );
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tekzow-attendance-${effectiveFrom}-to-${effectiveTo}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Attendance CSV exported');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Calendar className="h-4 w-4 text-cyan-400" /> My Attendance &amp; Calendar
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Verified attendance calendar, daily net hours, and incomplete-session alerts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={rangePreset === '7d' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setRangePreset('7d')}
          >
            7 Days
          </Button>
          <Button
            variant={rangePreset === '30d' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setRangePreset('30d')}
          >
            30 Days
          </Button>
          <Button
            variant={rangePreset === 'custom' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setRangePreset('custom')}
          >
            Custom
          </Button>
          {rangePreset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-36" />
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-36" />
            </div>
          )}
          <Button variant="secondary" size="sm" disabled={exporting} onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5" /> {exporting ? 'Exporting...' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {query.isError ? (
        <ErrorState
          message={query.error instanceof ApiError ? query.error.message : 'Failed to load attendance'}
          onRetry={() => query.refetch()}
        />
      ) : query.data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard label="Recorded Days" value={query.data.summary.recordedDays} accent="cyan" />
            <StatCard
              label="Total Net Work"
              value={formatMinutesAsHoursMinutes(query.data.summary.totalNetWorkMinutes)}
              accent="emerald"
            />
            <StatCard
              label="Avg Per Recorded Day"
              value={formatMinutesAsHoursMinutes(query.data.summary.averageMinutesPerDay)}
              accent="neutral"
            />
            <StatCard
              label="Requires Review"
              value={query.data.summary.warningsCount}
              accent={query.data.summary.warningsCount > 0 ? 'amber' : 'emerald'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="p-4 lg:col-span-2 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">{monthLabel}</span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Click any date to inspect attendance
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-[var(--text-muted)]">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <div key={`pad-${i}`} />
                ))}
                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const dayNum = idx + 1;
                  const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                  const rec = dayByDate.get(key);
                  const active = (selectedDetail?.date ?? selectedDate) === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedDate(key)}
                      className={`rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/15'
                          : rec?.hasDataQualityWarning
                            ? 'border-amber-500/35 bg-amber-500/10'
                            : rec
                              ? 'border-emerald-500/30 bg-emerald-500/10'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50'
                      }`}
                    >
                      <div className="font-mono text-[11px]">{dayNum}</div>
                      <div className="mt-0.5 text-[10px] truncate text-[var(--text-secondary)]">
                        {rec ? formatMinutesAsHoursMinutes(rec.netWorkMinutes) : '—'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card className="p-4 space-y-3 text-xs">
              <div className="font-semibold">Selected Date Summary</div>
              {!selectedDetail ? (
                <EmptyState
                  title="No record for this date"
                  description="Only days with recorded work sessions generate attendance summaries."
                />
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold">{selectedDetail.date}</span>
                    <Badge tone={selectedDetail.hasDataQualityWarning ? 'amber' : 'emerald'}>
                      {selectedDetail.status}
                    </Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Clock In</span>
                    <span className="tabular-nums">{formatIstTimestamp(selectedDetail.firstClockInAt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Clock Out</span>
                    <span className="tabular-nums">{formatIstTimestamp(selectedDetail.lastClockOutAt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Net Work</span>
                    <span className="font-mono font-semibold text-cyan-300">
                      {formatMinutesAsHoursMinutes(selectedDetail.netWorkMinutes)} (
                      {selectedDetail.completionPct}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Breaks ({selectedDetail.breaksCount})</span>
                    <span className="font-mono">{formatMinutesAsHoursMinutes(selectedDetail.breakMinutes)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Active / Idle</span>
                    <span className="font-mono">
                      {formatMinutesAsHoursMinutes(selectedDetail.activeMinutes)} /{' '}
                      {formatMinutesAsHoursMinutes(selectedDetail.idleMinutes)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Unclassified</span>
                    <span className="font-mono">
                      {formatMinutesAsHoursMinutes(selectedDetail.unclassifiedMinutes)}
                    </span>
                  </div>
                </div>
              )}
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3 text-xs">
              <span className="font-semibold">Daily Attendance History</span>
              <SelectInput
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="RECORDED">Recorded</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="REQUIRES_REVIEW">Requires Review</option>
                <option value="INCOMPLETE">Incomplete</option>
              </SelectInput>
            </div>
            {pagedDays.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No matching attendance records"
                  description="Adjust your date window or status filter."
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">First In / Last Out</th>
                        <th className="px-4 py-2.5">Net / Break</th>
                        <th className="px-4 py-2.5">Target %</th>
                        <th className="px-4 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {pagedDays.map((d) => (
                        <tr
                          key={d.date}
                          onClick={() => setSelectedDate(d.date)}
                          className="cursor-pointer hover:bg-[var(--bg-elevated)]/40"
                        >
                          <td className="px-4 py-2.5 font-mono">{d.date}</td>
                          <td className="px-4 py-2.5 tabular-nums text-[var(--text-secondary)]">
                            {formatIstTimestamp(d.firstClockInAt)} / {formatIstTimestamp(d.lastClockOutAt)}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums">
                            {formatMinutesAsHoursMinutes(d.netWorkMinutes)} /{' '}
                            {formatMinutesAsHoursMinutes(d.breakMinutes)}
                          </td>
                          <td className="px-4 py-2.5 font-mono">{d.completionPct}%</td>
                          <td className="px-4 py-2.5">
                            <Badge tone={d.hasDataQualityWarning ? 'amber' : 'emerald'}>{d.status}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                  <span>
                    Page {page} of {totalPages} ({filteredDays.length} days)
                  </span>
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              </>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}

// MY WORK SESSIONS TAB
export function WebSessionsTab({ onRequestCorrection }: { onRequestCorrection: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['web-emp-sessions', page, status, search],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: '10' });
      if (status) p.set('status', status);
      if (search.trim()) p.set('search', search.trim());
      return apiFetch<{
        items: Array<{
          id: string;
          clockInAt: string;
          clockOutAt: string | null;
          totalSeconds: number;
          breakSeconds: number;
          netWorkSeconds: number;
          activeSeconds: number;
          idleSeconds: number;
          unclassifiedSeconds: number;
          status: string;
          hasDataQualityWarning: boolean;
          device: { deviceName: string } | null;
        }>;
        page: number;
        totalPages: number;
        total: number;
      }>(`/employee/sessions?${p.toString()}`);
    },
  });

  if (detailId) {
    return (
      <SessionDetailExperience
        sessionId={detailId}
        onClose={() => setDetailId(null)}
        backLabel="Back to Work Sessions"
        onRequestCorrection={(id) => {
          setDetailId(null);
          onRequestCorrection(id);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">My Work Sessions</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Click any session row, timestamp, duration, device, or Inspect to open full session intelligence &amp; 7-page PDF export
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by device name..."
            className="w-48"
          />
          <SelectInput
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="WORKING">Working</option>
            <option value="ON_BREAK">On Break</option>
            <option value="COMPLETED">Completed</option>
            <option value="INTERRUPTED">Interrupted</option>
          </SelectInput>
        </div>
      </div>

      <Card className="overflow-hidden">
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={query.error instanceof ApiError ? query.error.message : 'Failed to load sessions'}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : (query.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No sessions found"
              description="Recorded sessions appear here as soon as you clock in."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-2.5">Clock In</th>
                    <th className="px-4 py-2.5">Device</th>
                    <th className="px-4 py-2.5">Elapsed / Break / Net</th>
                    <th className="px-4 py-2.5">Active / Idle / Uncl.</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {query.data?.items.map((s) => (
                    <tr key={s.id} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="px-4 py-2.5 tabular-nums">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="text-left hover:text-cyan-300 underline-offset-2 hover:underline cursor-pointer"
                        >
                          {formatIstTimestamp(s.clockInAt)}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="hover:text-cyan-300 cursor-pointer"
                        >
                          {s.device?.deviceName ?? '—'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="hover:text-cyan-200 cursor-pointer"
                        >
                          {formatSecondsAsClock(s.totalSeconds)} / {formatSecondsAsClock(s.breakSeconds)} /{' '}
                          <span className="text-cyan-300">{formatSecondsAsClock(s.netWorkSeconds)}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="hover:opacity-80 cursor-pointer"
                        >
                          <span className="text-emerald-300">{formatSecondsAsClock(s.activeSeconds)}</span> /{' '}
                          <span className="text-amber-300">{formatSecondsAsClock(s.idleSeconds)}</span> /{' '}
                          <span>{formatSecondsAsClock(s.unclassifiedSeconds)}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <button type="button" onClick={() => setDetailId(s.id)} className="cursor-pointer">
                          <Badge tone={s.hasDataQualityWarning ? 'amber' : 'cyan'}>{s.status}</Badge>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="ghost" size="sm" onClick={() => setDetailId(s.id)}>
                            <Eye className="h-3.5 w-3.5" /> Inspect
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => onRequestCorrection(s.id)}>
                            <Pencil className="h-3 w-3" /> Request
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
              <span>
                Page {query.data?.page} of {query.data?.totalPages} ({query.data?.total} sessions)
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= (query.data?.totalPages ?? 1)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

// MY ANALYTICS TAB
export function WebAnalyticsTab() {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [lookback, setLookback] = useState<'7' | '30' | '90'>('30');

  const fromDate = getOffsetDateIstKey(-(Number(lookback) - 1));
  const toDate = getTodayIstKey();

  const query = useQuery({
    queryKey: ['web-emp-analytics', period, lookback],
    queryFn: () =>
      apiFetch<{
        totals: {
          netWorkMinutes: number;
          activeMinutes: number;
          idleMinutes: number;
          unclassifiedMinutes: number;
          breakMinutes: number;
          targetMinutes: number;
          averageMinutesPerDay: number;
          completionPct: number;
        };
        series: Array<{
          label: string;
          netWorkHours: number;
          activeHours: number;
          idleHours: number;
          unclassifiedHours: number;
          targetHours: number;
        }>;
        topApps?: Array<{
          appName: string;
          windowTitle: string | null;
          seconds: number;
        }>;
      }>(`/employee/analytics/${period}?from=${fromDate}&to=${toDate}`),
  });

  const totals = query.data?.totals;
  const series = query.data?.series ?? [];
  const topApps = query.data?.topApps ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-cyan-400" /> My Personal Analytics
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Factual working-hour &amp; disclosed application summaries derived from your PostgreSQL records
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectInput value={lookback} onChange={(e) => setLookback(e.target.value as '7' | '30' | '90')}>
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
            <option value="90">Last 90 Days</option>
          </SelectInput>
          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <Button
                key={p}
                variant={period === p ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setPeriod(p)}
              >
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {totals && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="Total Net Work"
              value={formatMinutesAsHoursMinutes(totals.netWorkMinutes)}
              sublabel={`${totals.completionPct}% of target`}
              accent="cyan"
            />
            <StatCard
              label="Avg Per Recorded Day"
              value={formatMinutesAsHoursMinutes(totals.averageMinutesPerDay)}
              accent="neutral"
            />
            <StatCard
              label="Active / Idle"
              value={formatMinutesAsHoursMinutes(totals.activeMinutes)}
              sublabel={`Idle: ${formatMinutesAsHoursMinutes(totals.idleMinutes)}`}
              accent="emerald"
            />
            <StatCard
              label="Unclassified / Break"
              value={formatMinutesAsHoursMinutes(totals.unclassifiedMinutes)}
              sublabel={`Break: ${formatMinutesAsHoursMinutes(totals.breakMinutes)}`}
              accent="amber"
            />
          </div>

          <Card className="p-4 text-xs text-[var(--text-secondary)] space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">Factual Summary</div>
            <p>
              You have recorded <strong>{formatMinutesAsHoursMinutes(totals.netWorkMinutes)}</strong> of net working
              time across this window ({totals.completionPct}% of your cumulative target).
              {totals.unclassifiedMinutes > 0 &&
                ` ${formatMinutesAsHoursMinutes(totals.unclassifiedMinutes)} could not be classified because desktop input was locked, asleep, or unavailable.`}
            </p>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">Target vs Actual Working Hours</div>
                <ChartLegendPills
                  items={[
                    { label: 'Net Work', color: '#06b6d4' },
                    { label: 'Target', color: '#2563EB' },
                  ]}
                />
              </div>
              {series.length === 0 ? (
                <EmptyState
                  title="No chart records"
                  description="Completed sessions generate daily/weekly/monthly analytics."
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={series} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <ChartGradients />
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={CHART_AXIS_TICK}
                        tickFormatter={(v) => `${v}h`}
                      />
                      <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip unit="h" />} />
                      <Bar
                        dataKey="netWorkHours"
                        name="Net Work (h)"
                        fill="url(#tkzCyanGrad)"
                        stroke="#0a0a0a"
                        strokeWidth={1.5}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                        minPointSize={3}
                      />
                      <Line
                        type="monotone"
                        dataKey="targetHours"
                        name="Target (h)"
                        stroke="#2563EB"
                        strokeWidth={2.5}
                        strokeDasharray="5 4"
                        dot={{ r: 3, fill: '#2563EB', stroke: '#0a0a0a', strokeWidth: 1 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">Active vs Idle vs Unclassified</div>
                <ChartLegendPills
                  items={[
                    { label: 'Active', color: '#22c55e' },
                    { label: 'Idle', color: '#f59e0b' },
                    { label: 'Unclassified', color: '#64748b' },
                  ]}
                />
              </div>
              {series.length === 0 ? (
                <EmptyState title="No breakdown data" description="Activity buckets populate as sessions synchronize." />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={series} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <ChartGradients />
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={CHART_AXIS_TICK}
                        tickFormatter={(v) => `${v}h`}
                      />
                      <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip unit="h" />} />
                      <Bar
                        dataKey="activeHours"
                        stackId="a"
                        name="Active (h)"
                        fill="url(#tkzActiveGrad)"
                        stroke="#0a0a0a"
                        strokeWidth={1.25}
                        maxBarSize={42}
                      />
                      <Bar
                        dataKey="idleHours"
                        stackId="a"
                        name="Idle (h)"
                        fill="url(#tkzIdleGrad)"
                        stroke="#0a0a0a"
                        strokeWidth={1.25}
                        maxBarSize={42}
                      />
                      <Bar
                        dataKey="unclassifiedHours"
                        stackId="a"
                        name="Unclassified (h)"
                        fill="url(#tkzNeutralGrad)"
                        stroke="#0a0a0a"
                        strokeWidth={1.25}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          <Card className="p-4 space-y-3">
            <div className="text-xs font-semibold">Application Usage Breakdown (Disclosed)</div>
            {topApps.length === 0 ? (
              <EmptyState
                title="No application usage intervals yet"
                description="Foreground application summaries from your laptop sync here during work sessions."
              />
            ) : (
              <div className="space-y-2 text-xs">
                {topApps.map((app) => (
                  <div
                    key={app.appName}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{app.appName}</div>
                      {app.windowTitle && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate">{app.windowTitle}</div>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-cyan-300 shrink-0">
                      {formatSecondsAsClock(app.seconds)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

// MY DEVICES & HARDWARE DIAGNOSTICS TAB
export function WebDevicesTab({
  devices,
  onRegisterWebDevice,
  registerBusy,
  onRefresh,
  agentOnline = false,
  agentTelemetry = null,
  agentDiagnostics = null,
  openSession = null,
}: {
  devices: EmpDashboardPayload['devices'];
  onRegisterWebDevice: () => Promise<void>;
  registerBusy: boolean;
  onRefresh: () => void;
  agentOnline?: boolean;
  agentTelemetry?: Record<string, any> | null;
  agentDiagnostics?: Record<string, any> | null;
  openSession?: EmpDashboardPayload['openSession'] | null;
}) {
  const activeDevice = devices.find((d) => d.isActive && !d.revokedAt) ?? devices[0] ?? null;

  const healthQuery = useQuery({
    queryKey: ['web-emp-device-health', activeDevice?.id],
    enabled: Boolean(activeDevice?.id),
    queryFn: () =>
      apiFetch<{
        inventory: Record<string, any> | null;
        latestTelemetry: Record<string, any> | null;
        capabilities: Array<{ capability: string; status: string; detail: string | null; checkedAt: string }>;
        recentEvents: Array<{ id: string; eventType: string; source: string; occurredAt: string }>;
      }>(`/devices/${activeDevice!.id}/health`),
    refetchInterval: 15000,
  });

  const inv = healthQuery.data?.inventory;
  const tel = agentTelemetry ?? healthQuery.data?.latestTelemetry;
  const caps = healthQuery.data?.capabilities ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Laptop Hardware, System Telemetry &amp; Devices</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Live OS hardware, Win32 RawInput counts, network &amp; battery states, and authorized workstations
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={registerBusy} onClick={onRegisterWebDevice}>
            <Laptop className="h-3.5 w-3.5" /> {registerBusy ? 'Registering...' : 'Register This Browser Workstation'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onRefresh();
              healthQuery.refetch();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {!agentOnline && (
        <Card className="p-3.5 border-amber-500/35 bg-amber-500/5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 flex-1 min-w-[260px]">
            <div>
              Tekzow Windows Native Agent (127.0.0.1:43111) is not currently responding on this laptop. Only active browser-tab counts are collected until the Windows agent or Tauri desktop app is running.
            </div>
            <div className="text-[11px] text-amber-200/80">
              On any Windows laptop, download and double-click <code>Start-Tekzow-Agent.cmd</code> to enable OS-wide activity &amp; hardware telemetry.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/agent/windows?format=cmd"
              download="Start-Tekzow-Agent.cmd"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/25 transition-colors"
            >
              <Download className="h-3.5 w-3.5" /> Download Agent (.cmd)
            </a>
            <a
              href="/api/agent/windows?format=ps1"
              download="tekzow-agent.ps1"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-white/10 transition-colors"
            >
              <Download className="h-3.5 w-3.5" /> Script (.ps1)
            </a>
            <Badge tone="amber">Agent Offline</Badge>
          </div>
        </Card>
      )}

      {activeDevice && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <Card className="p-4 space-y-2">
            <div className="font-semibold flex items-center gap-2">
              <Cpu className="h-4 w-4 text-cyan-400" /> Hardware &amp; OS
            </div>
            <div className="space-y-1 text-[11px] text-[var(--text-secondary)]">
              <div>Hostname: <strong>{inv?.hostname ?? activeDevice.deviceName}</strong></div>
              <div>Model: {inv?.manufacturer ? `${inv.manufacturer} ${inv.model ?? ''}` : 'Awaiting native Windows inventory'}</div>
              <div>OS: {inv?.windowsEdition ? `${inv.windowsEdition} ${inv.windowsVersion ?? ''}` : `${activeDevice.platform} ${activeDevice.osVersion ?? ''}`}</div>
              <div>CPU: {inv?.cpuModel ?? 'Available via Windows Agent / Desktop'}</div>
              <div>RAM Usage: {tel?.ramUsagePct ?? 'N/A'}% · CPU Usage: {tel?.cpuUsagePct ?? 'N/A'}%</div>
            </div>
          </Card>

          <Card className="p-4 space-y-2">
            <div className="font-semibold flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" /> Keyboard &amp; Mouse (OS-Wide)
              </span>
              <Badge tone={tel?.rawInputActive ? 'emerald' : 'neutral'}>
                {tel?.rawInputActive ? 'RawInput Active' : 'Browser Only'}
              </Badge>
            </div>
            <div className="space-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
              <div>
                Keyboard Counts: <strong>{(openSession?.keyboardCount ?? 0) + (tel?.keyboardCount ?? 0)}</strong>
              </div>
              <div>
                Mouse Clicks / Scrolls:{' '}
                <strong>
                  {(openSession?.mouseClickCount ?? 0) + (tel?.mouseClickCount ?? 0)} clicks ·{' '}
                  {(openSession?.mouseScrollCount ?? 0) + (tel?.mouseScrollCount ?? 0)} scrolls
                </strong>
              </div>
              <div>
                Last Key / Mouse:{' '}
                {tel?.lastKeyboardAtMs ? new Date(tel.lastKeyboardAtMs).toLocaleTimeString() : '—'} /{' '}
                {tel?.lastMouseAtMs ? new Date(tel.lastMouseAtMs).toLocaleTimeString() : '—'}
              </div>
              <div>Active App (Disclosed): <span className="font-mono">{tel?.activeAppName ?? activeDevice.lastActiveApp ?? '—'}</span></div>
            </div>
          </Card>

          <Card className="p-4 space-y-2">
            <div className="font-semibold flex items-center gap-2">
              <Battery className="h-4 w-4 text-amber-400" /> Power, Display &amp; Network
            </div>
            <div className="space-y-1 text-[11px] text-[var(--text-secondary)]">
              <div>
                Battery:{' '}
                {tel?.batteryPresent === false
                  ? 'Not applicable (Desktop AC)'
                  : (tel?.batteryPercent ?? activeDevice.batteryPercent) !== null &&
                      (tel?.batteryPercent ?? activeDevice.batteryPercent) !== undefined
                    ? `${tel?.batteryPercent ?? activeDevice.batteryPercent}% (${(tel?.isCharging ?? activeDevice.isCharging) ? 'Charging' : tel?.powerStatus ?? activeDevice.powerStatus ?? 'Discharging'})`
                    : 'Unavailable'}
              </div>
              <div>
                Screen / Monitors: {tel?.isScreenLocked ?? activeDevice.isScreenLocked ? 'Locked' : tel?.isDisplaySleeping ?? activeDevice.isDisplaySleeping ? 'Sleeping' : 'Active'} · {tel?.displayCount ?? activeDevice.monitorCount ?? 1} display(s)
              </div>
              <div>
                Wi-Fi / Ethernet: {tel?.wifiConnected ? 'Wi-Fi Up' : 'Wi-Fi Down'} / {tel?.ethernetConnected ? 'Ethernet Up' : 'Ethernet Down'}
              </div>
              <div>
                Internet / Backend: {tel?.internetReachable ? 'Internet OK' : 'Internet Unavailable'} · {tel?.backendReachable ?? true ? 'Backend OK' : 'Backend Unreachable'}
              </div>
              {agentDiagnostics && (
                <div>
                  Lifecycle: <strong>{agentDiagnostics.lifecycleState}</strong> (WTS: {agentDiagnostics.wtsRegistered ? 'OK' : 'Off'}, Power: {agentDiagnostics.powerSettingRegistered ? 'OK' : 'Off'})
                </div>
              )}
            </div>
          </Card>

          <Card className="p-4 space-y-2 lg:col-span-3">
            <div className="font-semibold flex items-center gap-2">
              <Monitor className="h-4 w-4 text-emerald-400" /> Capabilities &amp; Events
            </div>
            {caps.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Waiting for Windows Native Agent capability report.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {caps.map((c) => (
                  <Badge key={c.capability} tone={c.status === 'available' || c.status === 'collecting' ? 'emerald' : 'neutral'}>
                    {c.capability}: {c.status}
                  </Badge>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {devices.length === 0 ? (
        <EmptyState
          title="No registered devices"
          description="Register this workstation above or sign into the Tekzow Windows Desktop Application."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {devices.map((dev) => (
            <Card key={dev.id} className="p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <Laptop className="h-4 w-4 text-cyan-400" />
                  {dev.deviceName}
                </div>
                <Badge tone={dev.isActive ? 'emerald' : 'rose'}>
                  {dev.isActive ? 'Authorized' : 'Revoked'}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)]">
                <div>Platform: {dev.platform}</div>
                <div>App Version: {dev.appVersion ?? '1.0.0'}</div>
                <div>Last Seen: {formatIstTimestamp(dev.lastSeenAt)}</div>
                <div>Last Sync: {formatIstTimestamp(dev.lastSyncAt)}</div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// NOTIFICATIONS TAB
export function WebNotificationsTab({ onNavigate }: { onNavigate: (tab: EmpPortalTab) => void }) {
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const query = useQuery({
    queryKey: ['web-emp-notifications', unreadOnly],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          type: string;
          title: string;
          message: string;
          entityType: string | null;
          isRead: boolean;
          createdAt: string;
        }>;
        unreadCount: number;
      }>(`/employee/notifications?unreadOnly=${unreadOnly}`),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/employee/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['web-emp-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
    },
  });

  const markAll = useMutation({
    mutationFn: () => apiFetch('/employee/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['web-emp-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Bell className="h-4 w-4 text-cyan-400" /> Notifications
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Updates on correction decisions, device revocations, and session recovery
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant={unreadOnly ? 'primary' : 'secondary'} size="sm" onClick={() => setUnreadOnly((v) => !v)}>
            {unreadOnly ? 'Showing Unread' : 'Unread Only'}
          </Button>
          {(query.data?.unreadCount ?? 0) > 0 && (
            <Button variant="secondary" size="sm" onClick={() => markAll.mutate()}>
              <CheckCheck className="h-3.5 w-3.5" /> Mark All Read
            </Button>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        {(query.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No notifications"
              description="Notifications appear when administrators review your correction requests or device status changes."
            />
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {query.data?.items.map((n) => (
              <div
                key={n.id}
                className={`flex items-center justify-between gap-3 px-4 py-3 text-xs ${
                  !n.isRead ? 'bg-cyan-500/5' : ''
                }`}
              >
                <div>
                  <div className="font-medium flex items-center gap-2">
                    <span>{n.title}</span>
                    {!n.isRead && <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />}
                  </div>
                  <div className="text-[var(--text-secondary)] mt-0.5">{n.message}</div>
                  <div className="text-[10px] text-[var(--text-muted)] mt-1">{formatIstTimestamp(n.createdAt)}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {n.entityType === 'work_session' && (
                    <Button variant="secondary" size="sm" onClick={() => onNavigate('corrections')}>
                      View
                    </Button>
                  )}
                  {!n.isRead && (
                    <Button variant="ghost" size="sm" onClick={() => markRead.mutate(n.id)}>
                      Read
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// CORRECTION REQUESTS TAB
export function WebCorrectionsTab() {
  const queryClient = useQueryClient();
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [reqClockIn, setReqClockIn] = useState('');
  const [reqClockOut, setReqClockOut] = useState('');
  const [reqBreakMin, setReqBreakMin] = useState('');
  const [reason, setReason] = useState('');

  const sessionsQuery = useQuery({
    queryKey: ['web-emp-sessions-corr'],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; clockInAt: string; status: string }>;
      }>('/employee/sessions?limit=30'),
  });

  const correctionsQuery = useQuery({
    queryKey: ['web-emp-corrections'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          status: string;
          reason: string;
          originalClockInAt: string;
          createdAt: string;
          approvedBy: { fullName: string } | null;
        }>
      >('/employee/correction-requests'),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      apiFetch('/employee/correction-requests', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSessionId,
          ...(reqClockIn ? { requestedClockInAt: new Date(reqClockIn).toISOString() } : {}),
          ...(reqClockOut ? { requestedClockOutAt: new Date(reqClockOut).toISOString() } : {}),
          ...(reqBreakMin !== '' ? { requestedBreakMinutes: Number(reqBreakMin) } : {}),
          reason,
        }),
      }),
    onSuccess: () => {
      toast.success('Correction request submitted to administrators');
      setReason('');
      setReqClockIn('');
      setReqClockOut('');
      setReqBreakMin('');
      queryClient.invalidateQueries({ queryKey: ['web-emp-corrections'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Submission failed'),
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <FileEdit className="h-4 w-4 text-cyan-400" /> Attendance &amp; Session Correction Requests
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Submit time correction requests for administrator approval while preserving original timestamps
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 space-y-3 text-xs">
          <div className="font-semibold">Submit New Request</div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Work Session</label>
            <SelectInput
              className="w-full"
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
            >
              <option value="">Select a session...</option>
              {(sessionsQuery.data?.items ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {formatIstTimestamp(s.clockInAt)} ({s.status})
                </option>
              ))}
            </SelectInput>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Requested Clock In</label>
              <Input type="datetime-local" value={reqClockIn} onChange={(e) => setReqClockIn(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Requested Clock Out</label>
              <Input type="datetime-local" value={reqClockOut} onChange={(e) => setReqClockOut(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Requested Break Minutes</label>
            <Input
              type="number"
              min={0}
              value={reqBreakMin}
              onChange={(e) => setReqBreakMin(e.target.value)}
              placeholder="Optional"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Reason (min 10 characters)</label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why adjustment is needed..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
            />
          </div>
          <Button
            disabled={!selectedSessionId || reason.trim().length < 10 || submitMutation.isPending}
            onClick={() => submitMutation.mutate()}
          >
            {submitMutation.isPending ? 'Submitting...' : 'Submit Correction Request'}
          </Button>
        </Card>

        <Card className="p-4 space-y-3 text-xs">
          <div className="font-semibold">My Request History</div>
          {(correctionsQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              title="No correction requests"
              description="Submitted time correction requests and admin review statuses appear here."
            />
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {correctionsQuery.data?.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px]">{formatIstTimestamp(c.originalClockInAt)}</span>
                    <Badge tone={c.status === 'APPLIED' ? 'emerald' : c.status === 'PENDING' ? 'amber' : 'rose'}>
                      {c.status}
                    </Badge>
                  </div>
                  <p className="text-[var(--text-secondary)]">{c.reason}</p>
                  {c.approvedBy && (
                    <div className="text-[10px] text-[var(--text-muted)]">Reviewed by {c.approvedBy.fullName}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

// PRIVACY & MONITORING TAB
export function WebPrivacyTab() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['web-emp-privacy'],
    queryFn: () =>
      apiFetch<{
        monitoringAcknowledgedAt: string | null;
        policy: {
          timezone: string;
          idleThresholdSeconds: number;
          activityBucketSeconds: number;
          heartbeatIntervalSeconds: number;
          dataRetentionDays: number;
        };
        collected: string[];
        neverCollected: string[];
      }>('/employee/privacy'),
  });

  const ackMutation = useMutation({
    mutationFn: () =>
      apiFetch('/employee/monitoring-acknowledgement', {
        method: 'POST',
        body: JSON.stringify({ version: 'V1.1' }),
      }),
    onSuccess: () => {
      toast.success('Monitoring acknowledgement saved');
      queryClient.invalidateQueries({ queryKey: ['web-emp-privacy'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
    },
  });

  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" /> Privacy &amp; Monitoring Disclosure
          </h2>
          <p className="text-[var(--text-secondary)]">
            Transparent summary of disclosed telemetry and strict prohibited-capture boundaries
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={ackMutation.isPending}
          onClick={() => ackMutation.mutate()}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {query.data?.monitoringAcknowledgedAt ? 'Re-Acknowledge Notice' : 'Acknowledge Notice'}
        </Button>
      </div>

      {query.data && (
        <>
          <Card className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Acknowledgement Status:</strong>{' '}
              {query.data.monitoringAcknowledgedAt
                ? `Confirmed at ${formatIstTimestamp(query.data.monitoringAcknowledgedAt)}`
                : 'Pending'}
            </div>
            <div className="text-[var(--text-muted)]">
              Retention: {query.data.policy.dataRetentionDays} days · Bucket: {query.data.policy.activityBucketSeconds}s ·
              Idle: {Math.round(query.data.policy.idleThresholdSeconds / 60)} min
            </div>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 border-emerald-500/25 space-y-2">
              <div className="font-semibold text-emerald-300">Disclosed Telemetry (Work Sessions Only)</div>
              <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
                {query.data.collected.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Card>
            <Card className="p-4 border-rose-500/25 space-y-2">
              <div className="font-semibold text-rose-300">Strictly Never Collected</div>
              <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
                {query.data.neverCollected.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

// HELP & SUPPORT TAB
export function WebSupportTab() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState('CLOCK_IN_OUT');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');

  const query = useQuery({
    queryKey: ['web-emp-support'],
    queryFn: () =>
      apiFetch<{
        organizationName: string;
        requests: Array<{
          id: string;
          category: string;
          subject: string;
          status: string;
          createdAt: string;
        }>;
      }>('/employee/support'),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      apiFetch('/employee/support', {
        method: 'POST',
        body: JSON.stringify({ category, subject, description }),
      }),
    onSuccess: () => {
      toast.success('Support request submitted');
      setSubject('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['web-emp-support'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Unable to submit'),
  });

  return (
    <div className="space-y-5 text-xs">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-cyan-400" /> Help &amp; Support Center
        </h2>
        <p className="text-[var(--text-secondary)]">
          Troubleshooting guidance and persisted support requests for {query.data?.organizationName ?? 'Tekzow'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 space-y-3">
          <div className="font-semibold">Quick Guidance</div>
          <div className="space-y-2 text-[var(--text-secondary)]">
            <p>
              <strong>Native Desktop App:</strong> For full Windows OS-wide keyboard/mouse hooks, power/lock events,
              and AES-256-GCM encrypted offline queue, sign into the Tekzow Windows Desktop Application.
            </p>
            <p>
              <strong>Inaccurate Session?</strong> Use Correction Requests to explain needed timestamp adjustments.
            </p>
          </div>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="font-semibold">Submit Support Request</div>
          <SelectInput className="w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="CLOCK_IN_OUT">Clock In / Clock Out</option>
            <option value="DEVICE_REGISTRATION">Device Registration</option>
            <option value="OFFLINE_SYNC">Offline Synchronization</option>
            <option value="ATTENDANCE_CORRECTION">Attendance Correction</option>
            <option value="PRIVACY_QUESTION">Privacy Question</option>
            <option value="OTHER">Other</option>
          </SelectInput>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject (min 4 characters)" />
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the issue (min 10 characters)..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
          />
          <Button
            disabled={subject.trim().length < 4 || description.trim().length < 10 || submitMutation.isPending}
            onClick={() => submitMutation.mutate()}
          >
            {submitMutation.isPending ? 'Submitting...' : 'Submit Support Request'}
          </Button>
        </Card>
      </div>

      {(query.data?.requests.length ?? 0) > 0 && (
        <Card className="p-4 space-y-2">
          <div className="font-semibold">My Support Requests</div>
          {query.data?.requests.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
            >
              <div>
                <div className="font-medium">{r.subject}</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {r.category} · {formatIstTimestamp(r.createdAt)}
                </div>
              </div>
              <Badge tone="cyan">{r.status}</Badge>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

// PROFILE & SETTINGS TAB
export function WebSettingsTab({
  dashboard,
  onLogout,
}: {
  dashboard: EmpDashboardPayload;
  onLogout: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(dashboard.employee.phone ?? '');
  const [notifyCorrection, setNotifyCorrection] = useState(
    dashboard.employee.notifyOnCorrectionDecision,
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const saveProfile = useMutation({
    mutationFn: () =>
      apiFetch('/employee/me', {
        method: 'PATCH',
        body: JSON.stringify({ phone: phone || null }),
      }),
    onSuccess: () => {
      toast.success('Profile updated');
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
    },
  });

  const savePrefs = useMutation({
    mutationFn: (next: { notifyOnCorrectionDecision: boolean }) =>
      apiFetch('/employee/settings', {
        method: 'PATCH',
        body: JSON.stringify(next),
      }),
    onSuccess: () => toast.success('Preferences saved'),
  });

  const changePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    const parsed = passwordPolicySchema.safeParse(newPassword);
    if (!parsed.success) {
      toast.error(parsed.error.errors[0]?.message ?? 'Weak password');
      return;
    }
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast.success('Password updated — please sign in again');
      await onLogout();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Password change failed');
    }
  };

  return (
    <div className="space-y-5 text-xs max-w-4xl">
      <div>
        <h2 className="text-base font-semibold">Profile &amp; Account Settings</h2>
        <p className="text-[var(--text-secondary)]">
          Manage permitted contact fields, password, and notification preferences
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-4 space-y-3">
          <div className="font-semibold">Employee Profile</div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">Employee Code (Read-only)</label>
              <Input value={dashboard.employee.employeeCode} disabled />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)]">Department (Read-only)</label>
              <Input value={dashboard.employee.department} disabled />
            </div>
            <div className="col-span-2">
              <label className="text-[11px] text-[var(--text-muted)]">Official Email (Immutable Account Identity)</label>
              <Input value={dashboard.employee.email} disabled readOnly />
            </div>
            <div className="col-span-2">
              <label className="text-[11px] text-[var(--text-secondary)]">Contact Phone</label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <Button size="sm" onClick={() => saveProfile.mutate()}>
            Save Contact
          </Button>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="font-semibold">Notification Preferences</div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={notifyCorrection}
              onChange={(e) => {
                const next = e.target.checked;
                setNotifyCorrection(next);
                savePrefs.mutate({ notifyOnCorrectionDecision: next });
              }}
              className="accent-cyan-500"
            />
            Notify me on correction request decisions
          </label>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="font-semibold">Change Password</div>
          <form onSubmit={changePwd} className="space-y-2.5">
            <Input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
            />
            <Input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
            />
            <Input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
            />
            <Button type="submit" size="sm">
              Update Password
            </Button>
          </form>
        </Card>
      </div>

      <ActiveSessionsPanel />
    </div>
  );
}

interface EmpReportResponse {
  range: { from: string; to: string };
  timezone: string;
  summary: {
    daysCount: number;
    presentDays: number;
    totalNetMinutes: number;
    totalBreakMinutes: number;
    totalActiveMinutes: number;
    totalIdleMinutes: number;
    totalUnclassifiedMinutes: number;
    avgCompletionPct: number;
  };
  analyticsTotals: {
    keyboardCount: number;
    mouseClickCount: number;
    scrollCount: number;
  };
  days: Array<{
    date: string;
    status: string;
    firstClockInAt: string | null;
    lastClockOutAt: string | null;
    sessionsCount: number;
    totalMinutes: number;
    breakMinutes: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    unclassifiedMinutes: number;
    targetMinutes: number;
    completionPct: number;
  }>;
}

interface EmpComprehensiveReport {
  reportId: string;
  type: string;
  scope?: 'ADMIN' | 'EMPLOYEE';
  reportTitle: string;
  categoryLabel: string;
  organizationName: string;
  generatedAt: string;
  generatedByAdmin: { name: string; email: string };
  range: { from: string; to: string };
  timezone: string;
  filters: {
    department: string | null;
    employeeId: string | null;
    employeeLabel: string | null;
  };
  executiveSummary: {
    totalEmployees: number;
    totalWorkingMinutes: number;
    totalActiveMinutes: number;
    totalIdleMinutes: number;
    totalBreakMinutes: number;
    totalElapsedMinutes: number;
    avgProductivityPct: number;
    attendancePct: number;
    completedTasks: number;
    pendingTasks: number;
    totalKeyboardCount: number;
    totalMouseClickCount: number;
    totalBonusesPaidCents: number;
    bonusCurrency: string;
    dataQualityFlagCount: number;
    narrativeSummary: string;
  };
  rows: Array<{
    date: string;
    employeeId: string;
    employeeCode: string;
    fullName: string;
    department: string;
    designation: string;
    totalMinutes: number;
    breakMinutes: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    unclassifiedMinutes: number;
    keyboardCount: number;
    mouseClickCount: number;
    mouseMovementCount: number;
    targetMinutes: number;
    completionPct: number;
    hasDataQualityWarning: boolean;
  }>;
  employeeDetails: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    email: string;
    department: string;
    designation: string;
    daysAttended: number;
    firstLoginAt: string | null;
    lastLogoutAt: string | null;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    breakCount: number;
    keyboardCount: number;
    mouseClickCount: number;
    targetCompletionPct: number;
    attendancePct: number;
    completedGoals: number;
    pendingGoals: number;
    rankingPosition: number | null;
    productivityScore: number;
    bonusesPaidCents: number;
    bonusCount: number;
    warningDays: number;
  }>;
  sessionsAndBreaks: Array<{
    sessionId: string;
    date: string;
    employeeCode: string;
    employeeName: string;
    department: string;
    status: string;
    clockInAt: string;
    clockOutAt: string | null;
    netWorkSeconds: number;
    breakSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    breakDetails: string;
  }>;
  dailyBreakdown: Array<{
    date: string;
    employeesActive: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    avgCompletionPct: number;
    attendancePct: number;
  }>;
  teamPerformance: Array<{
    teamName: string;
    memberCount: number;
    memberNames: string;
    combinedActiveMinutes: number;
    combinedIdleMinutes: number;
    completedGoals: number;
    productivityScore: number;
    rank: number;
  }>;
  rankings: {
    dailyTop: Array<{ rank: number; employeeCode: string; fullName: string; score: number; activeMinutes: number }>;
    weeklyTop: Array<{ rank: number; employeeCode: string; fullName: string; score: number; activeMinutes: number }>;
    overallTop: Array<{ rank: number; employeeCode: string; fullName: string; score: number; activeMinutes: number; reasons: string }>;
  };
  goalsRecords: Array<{
    title: string;
    employeeCode: string;
    employeeName: string;
    status: string;
    progressPct: number;
    deadlineAt: string | null;
    completedAt: string | null;
  }>;
  bonusRecords: Array<{
    transactionCode: string;
    employeeCode: string;
    employeeName: string;
    category: string;
    amountCents: number;
    currency: string;
    paymentStatus: string;
    reason: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
  dataQualityIssues: Array<{
    detectedAt: string;
    employeeCode: string;
    employeeName: string;
    issueType: string;
    severity: string;
    status: string;
    title: string;
    description: string;
  }>;
}

type EmpReportType = 'daily' | 'weekly' | 'monthly' | 'attendance' | 'activity' | 'data-quality';
type EmpDatasetTab = 'daily' | 'sessions' | 'goals_ranking' | 'bonuses' | 'quality';

function fmtEmpMoney(cents: number, currency = 'INR'): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const upper = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat(upper === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: 2,
    }).format(safeCents / 100);
  } catch {
    return `${upper} ${(safeCents / 100).toFixed(2)}`;
  }
}

export function WebReportsTab() {
  const [reportType, setReportType] = useState<EmpReportType>('weekly');
  const [datasetTab, setDatasetTab] = useState<EmpDatasetTab>('daily');
  const [from, setFrom] = useState(() => getOffsetDateIstKey(-6));
  const [to, setTo] = useState(() => getTodayIstKey());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [exportState, setExportState] = useState<{
    busy: boolean;
    formatLabel: string;
    progressPct: number;
    lastResult: { reportId: string; filename: string; count: number; format: string } | null;
  }>({
    busy: false,
    formatLabel: '',
    progressPct: 0,
    lastResult: null,
  });

  const basePeriod: 'daily' | 'weekly' | 'monthly' =
    reportType === 'daily' || reportType === 'monthly' ? reportType : 'weekly';

  const reportQuery = useQuery({
    queryKey: ['web-emp-reports', basePeriod, from, to],
    queryFn: () =>
      apiFetch<EmpReportResponse>(
        `/employee/reports?period=${encodeURIComponent(basePeriod)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
  });

  const comprehensiveQuery = useQuery({
    queryKey: ['web-emp-reports-comprehensive', reportType, from, to],
    queryFn: () =>
      apiFetch<EmpComprehensiveReport>(
        `/employee/reports/comprehensive?type=${encodeURIComponent(reportType)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
  });

  const sessionsQuery = useQuery({
    queryKey: ['web-emp-reports-sessions', from, to],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; clockInAt: string; status: string; netWorkSeconds: number }> }>(
        `/employee/sessions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&pageSize=15`,
      ),
  });

  const compReport = comprehensiveQuery.data;

  const dailyChartData = useMemo(
    () =>
      [...(compReport?.dailyBreakdown ?? [])]
        .reverse()
        .slice(-14)
        .map((d) => ({
          date: d.date.slice(5),
          Active: Number.isFinite(d.activeMinutes) ? d.activeMinutes : 0,
          Idle: Number.isFinite(d.idleMinutes) ? d.idleMinutes : 0,
          Break: Number.isFinite(d.breakMinutes) ? d.breakMinutes : 0,
          TargetPct: Number.isFinite(d.avgCompletionPct) ? d.avgCompletionPct : 0,
        })),
    [compReport?.dailyBreakdown],
  );

  const applyPresetRange = (daysBack: number) => {
    setFrom(getOffsetDateIstKey(-daysBack));
    setTo(getTodayIstKey());
  };

  const triggerExport = async (mode: 'csv' | 'zip' | 'pdf') => {
    const label = mode === 'pdf' ? 'Corporate PDF' : mode === 'zip' ? 'Complete CSV ZIP' : 'CSV';
    setExportState((s) => ({ ...s, busy: true, formatLabel: label, progressPct: 25 }));
    try {
      const p = new URLSearchParams({ type: reportType, from, to });
      if (mode === 'zip') p.set('bundle', 'zip');
      const endpoint =
        mode === 'pdf'
          ? `/api/employee/reports/export/pdf?${p.toString()}`
          : `/api/employee/reports/export/csv?${p.toString()}`;

      const res = await fetch(endpoint, { credentials: 'include' });
      setExportState((s) => ({ ...s, progressPct: 75 }));
      if (!res.ok) {
        let msg = `Export failed (${res.status})`;
        try {
          const errJson = (await res.json()) as { message?: string };
          if (errJson.message) msg = errJson.message;
        } catch {
          // ignore non-JSON body
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') ?? '';
      const fnameMatch = /filename="?([^"]+)"?/.exec(disp);
      const fallbackExt = mode === 'zip' ? 'zip' : mode;
      const filename =
        fnameMatch?.[1] ?? `personal-tekzow-${reportType}-report-${from}-to-${to}.${fallbackExt}`;
      const reportId = res.headers.get('x-report-id') ?? compReport?.reportId ?? 'RPT';
      const countRaw = Number(res.headers.get('x-export-count') ?? reportQuery.data?.days?.length ?? 0);
      const count = Number.isFinite(countRaw) ? countRaw : 0;

      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);

      setExportState({
        busy: false,
        formatLabel: label,
        progressPct: 100,
        lastResult: { reportId, filename, count, format: label },
      });
      toast.success(`${label} exported (${count} record(s) · ${reportId})`);
    } catch (err) {
      setExportState((s) => ({ ...s, busy: false, progressPct: 0 }));
      toast.error(err instanceof Error ? err.message : 'Unable to export report');
    }
  };

  const s = reportQuery.data?.summary;
  const t = reportQuery.data?.analyticsTotals;
  const es = compReport?.executiveSummary;
  const empProfile = compReport?.employeeDetails?.[0];

  const totalNetMinutes = s?.totalNetMinutes ?? es?.totalWorkingMinutes ?? 0;
  const presentDays = s?.presentDays ?? empProfile?.daysAttended ?? 0;
  const totalActiveMinutes = s?.totalActiveMinutes ?? es?.totalActiveMinutes ?? 0;
  const totalIdleMinutes = s?.totalIdleMinutes ?? es?.totalIdleMinutes ?? 0;
  const totalUnclassifiedMinutes = s?.totalUnclassifiedMinutes ?? 0;
  const keyboardCount = t?.keyboardCount ?? es?.totalKeyboardCount ?? 0;
  const mouseClickCount = t?.mouseClickCount ?? es?.totalMouseClickCount ?? 0;
  const scrollCount = t?.scrollCount ?? 0;
  const avgCompletionPct = Number.isFinite(s?.avgCompletionPct)
    ? s!.avgCompletionPct
    : Number.isFinite(es?.avgProductivityPct)
      ? es!.avgProductivityPct
      : 0;
  const totalInteractions = keyboardCount + mouseClickCount + scrollCount;
  const formatPct = (pct: number) =>
    `${(Number.isFinite(pct) ? pct : 0).toFixed(1).replace(/\.0$/, '')}%`;

  const dayMetaByDate = useMemo(() => {
    const map = new Map<string, EmpReportResponse['days'][number]>();
    for (const d of reportQuery.data?.days ?? []) map.set(d.date, d);
    return map;
  }, [reportQuery.data?.days]);

  return (
    <div className="space-y-5 text-xs">
      {/* Header & Corporate Export Action Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <FileBarChart2 className="h-5 w-5 text-[#2563EB]" />
            <h2 className="text-lg font-bold tracking-tight">My Personal Reports &amp; Exports</h2>
            {compReport?.reportId && <Badge tone="indigo">{compReport.reportId}</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Generate your audited multi-page corporate PDF dossier, complete CSV datasets, and 7-page session reports ({from} to {to})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={!compReport}
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-3.5 w-3.5" /> Preview Report
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerExport('csv')}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerExport('zip')}
          >
            <Archive className="h-3.5 w-3.5" /> Export All CSV (ZIP)
          </Button>
          <Button
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerExport('pdf')}
            className="bg-[#2563EB] text-white hover:bg-[#1D4ED8] border-[var(--border-subtle)]"
          >
            {exportState.busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}{' '}
            Export PDF
          </Button>
        </div>
      </div>

      {/* Live Export Progress & Confirmation Banner */}
      {(exportState.busy || exportState.lastResult) && (
        <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 px-4 py-3 text-xs text-slate-900 dark:text-white flex flex-wrap items-center justify-between gap-3">
          {exportState.busy ? (
            <div className="flex items-center gap-3 flex-1">
              <Loader2 className="h-4 w-4 animate-spin text-[#c4b5fd]" />
              <span>
                Compiling <strong>{exportState.formatLabel}</strong> across your verified PostgreSQL records...
              </span>
              <div className="h-2 w-36 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-[#2563EB] transition-all"
                  style={{ width: `${exportState.progressPct}%` }}
                />
              </div>
            </div>
          ) : exportState.lastResult ? (
            <>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>
                  Exported <strong>{exportState.lastResult.filename}</strong> ({exportState.lastResult.count} records) · Ref:{' '}
                  <span className="font-mono text-[#c4b5fd]">{exportState.lastResult.reportId}</span>
                </span>
              </div>
              <span className="text-[11px] text-zinc-400">Logged in Personal Audit History</span>
            </>
          ) : null}
        </div>
      )}

      {/* Report Category Pills & Custom Range Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 gap-0.5">
            {(['daily', 'weekly', 'monthly', 'attendance', 'activity', 'data-quality'] as EmpReportType[]).map(
              (tOpt) => (
                <Button
                  key={tOpt}
                  variant={reportType === tOpt ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => setReportType(tOpt)}
                >
                  {tOpt === 'data-quality'
                    ? 'Data Quality'
                    : tOpt.charAt(0).toUpperCase() + tOpt.slice(1)}
                </Button>
              ),
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
              <Button variant="ghost" size="sm" onClick={() => applyPresetRange(0)}>
                Today
              </Button>
              <Button variant="ghost" size="sm" onClick={() => applyPresetRange(6)}>
                7D
              </Button>
              <Button variant="ghost" size="sm" onClick={() => applyPresetRange(29)}>
                30D
              </Button>
            </div>
            <span className="font-semibold text-[var(--text-muted)]">Range:</span>
            <Input
              type="date"
              aria-label="Personal report start date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-36"
            />
            <span className="text-[var(--text-muted)]">to</span>
            <Input
              type="date"
              aria-label="Personal report end date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-36"
            />
          </div>
        </div>
      </Card>

      {reportQuery.isLoading && comprehensiveQuery.isLoading ? (
        <Card className="p-6 text-[var(--text-secondary)]">
          Compiling personal corporate analytics and telemetry datasets...
        </Card>
      ) : reportQuery.isError && comprehensiveQuery.isError ? (
        <ErrorState
          message="Unable to load personal report"
          onRetry={() => {
            reportQuery.refetch();
            comprehensiveQuery.refetch();
          }}
        />
      ) : (
        <>
          {/* 4 Required Personal KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Net Working Total"
              value={formatMinutesAsHoursMinutes(totalNetMinutes)}
              sublabel={`${presentDays} present ${presentDays === 1 ? 'day' : 'days'} · ${empProfile?.attendancePct ?? es?.attendancePct ?? 0}% attendance`}
              accent="cyan"
            />
            <StatCard
              label="Active Classified"
              value={formatMinutesAsHoursMinutes(totalActiveMinutes)}
              sublabel={`${totalIdleMinutes}m idle · ${totalUnclassifiedMinutes}m unclassified`}
              accent="emerald"
            />
            <StatCard
              label="Interaction Volume"
              value={totalInteractions.toLocaleString()}
              sublabel={`${keyboardCount.toLocaleString()} keys · ${mouseClickCount.toLocaleString()} clicks · ${scrollCount.toLocaleString()} scrolls`}
            />
            <StatCard
              label="Target Completion"
              value={formatPct(avgCompletionPct)}
              sublabel={`Goals: ${es?.completedTasks ?? 0} done · Score: ${empProfile?.productivityScore ?? 0}/100`}
              accent="amber"
            />
          </div>

          {/* Executive Summary Narrative */}
          {es && (
            <Card className="p-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between border-l-4 border-l-[#2563EB]">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Personal Executive Summary ({compReport?.categoryLabel ?? 'Report'})
                </div>
                <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                  {es.narrativeSummary}
                </p>
              </div>
              <div className="flex flex-wrap gap-3 shrink-0 text-[11px]">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5">
                  <span className="text-[var(--text-muted)]">Rank</span>
                  <div className="font-mono font-bold text-[var(--text-primary)]">
                    {empProfile?.rankingPosition ? `#${empProfile.rankingPosition}` : 'Unranked'}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5">
                  <span className="text-[var(--text-muted)]">Bonuses</span>
                  <div className="font-mono font-bold text-emerald-500">
                    {fmtEmpMoney(es.totalBonusesPaidCents ?? 0, es.bonusCurrency)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5">
                  <span className="text-[var(--text-muted)]">Timezone</span>
                  <div className="font-mono font-bold text-[var(--text-primary)]">
                    {compReport?.timezone ?? reportQuery.data?.timezone ?? 'Asia/Kolkata'}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Interactive Recharts Visual Analytics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Active vs Idle vs Break Time (min)</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Daily verified minutes across active engagement, idle &amp; approved breaks
                  </p>
                </div>
                <ChartLegendPills
                  items={[
                    { label: 'Active', color: '#2563EB' },
                    { label: 'Idle', color: '#f59e0b' },
                    { label: 'Break', color: '#06b6d4' },
                  ]}
                />
              </div>
              <div className="h-56 w-full">
                {dailyChartData.length === 0 ? (
                  <EmptyState
                    title="No daily timeline bars"
                    description="Adjust date range to chart recorded work days."
                  />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyChartData}>
                      <ChartGradients />
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="date" tick={CHART_AXIS_TICK} />
                      <YAxis tick={CHART_AXIS_TICK} />
                      <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip />} />
                      <Bar dataKey="Active" stackId="a" fill="#2563EB" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="Idle" stackId="a" fill="#f59e0b" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="Break" stackId="a" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Daily Productivity &amp; Target Attainment (%)</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Net working hours attained relative to your assigned daily work target
                  </p>
                </div>
                <Badge tone="cyan">{formatPct(avgCompletionPct)} Avg</Badge>
              </div>
              <div className="h-56 w-full">
                {dailyChartData.length === 0 ? (
                  <EmptyState
                    title="No completion trend data"
                    description="Clock in on your desktop app to generate daily target metrics."
                  />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={dailyChartData}>
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="date" tick={CHART_AXIS_TICK} />
                      <YAxis domain={[0, 120]} tick={CHART_AXIS_TICK} />
                      <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip />} />
                      <Bar dataKey="TargetPct" name="Completion %" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Line
                        type="monotone"
                        dataKey="TargetPct"
                        stroke="#2563EB"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>
          </div>

          {/* Multi-Dataset Explorer Tabs */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant={datasetTab === 'daily' ? 'secondary' : 'ghost'}
                  onClick={() => setDatasetTab('daily')}
                >
                  <Calendar className="h-3.5 w-3.5" /> Daily Breakdown ({reportQuery.data?.days?.length ?? 0})
                </Button>
                <Button
                  size="sm"
                  variant={datasetTab === 'sessions' ? 'secondary' : 'ghost'}
                  onClick={() => setDatasetTab('sessions')}
                >
                  <Clock className="h-3.5 w-3.5" /> Sessions &amp; Breaks ({compReport?.sessionsAndBreaks?.length ?? 0})
                </Button>
                <Button
                  size="sm"
                  variant={datasetTab === 'goals_ranking' ? 'secondary' : 'ghost'}
                  onClick={() => setDatasetTab('goals_ranking')}
                >
                  <Trophy className="h-3.5 w-3.5" /> Goals &amp; Ranking ({compReport?.goalsRecords?.length ?? 0})
                </Button>
                <Button
                  size="sm"
                  variant={datasetTab === 'bonuses' ? 'secondary' : 'ghost'}
                  onClick={() => setDatasetTab('bonuses')}
                >
                  <Wallet className="h-3.5 w-3.5" /> My Bonuses ({compReport?.bonusRecords?.length ?? 0})
                </Button>
                <Button
                  size="sm"
                  variant={datasetTab === 'quality' ? 'secondary' : 'ghost'}
                  onClick={() => setDatasetTab('quality')}
                >
                  <Activity className="h-3.5 w-3.5" /> Data Quality ({compReport?.dataQualityIssues?.length ?? 0})
                </Button>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                Timezone: {compReport?.timezone ?? reportQuery.data?.timezone ?? 'Asia/Kolkata'}
              </span>
            </div>

            {datasetTab === 'daily' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                      <th className="py-2.5 px-4 font-medium">
                        Date ({reportQuery.data?.timezone ?? 'Asia/Kolkata'})
                      </th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium">Sessions</th>
                      <th className="py-2.5 px-4 font-medium">Net Work</th>
                      <th className="py-2.5 px-4 font-medium">Break</th>
                      <th className="py-2.5 px-4 font-medium">Active / Idle</th>
                      <th className="py-2.5 px-4 font-medium">Keys / Clicks</th>
                      <th className="py-2.5 px-4 font-medium">Completion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(reportQuery.data?.days?.length ?? 0) === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-[var(--text-muted)]">
                          No attendance rows recorded in selected date range.
                        </td>
                      </tr>
                    ) : (
                      (reportQuery.data?.days ?? []).map((d) => {
                        const rowExtra = compReport?.rows?.find((r) => r.date === d.date);
                        return (
                          <tr key={d.date} className="border-b border-[var(--border-subtle)]/60">
                            <td className="py-2.5 px-4 font-mono">{d.date}</td>
                            <td className="py-2.5 px-4">
                              <Badge
                                tone={
                                  d.status === 'PRESENT' || d.status === 'RECORDED'
                                    ? 'emerald'
                                    : d.status === 'IN_PROGRESS'
                                      ? 'cyan'
                                      : d.status === 'REQUIRES_REVIEW'
                                        ? 'amber'
                                        : 'neutral'
                                }
                              >
                                {d.status}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-4 font-mono">{d.sessionsCount}</td>
                            <td className="py-2.5 px-4 font-mono font-medium">
                              {formatMinutesAsHoursMinutes(d.netWorkMinutes)}
                            </td>
                            <td className="py-2.5 px-4 font-mono">
                              {formatMinutesAsHoursMinutes(d.breakMinutes)}
                            </td>
                            <td className="py-2.5 px-4 font-mono">
                              {d.activeMinutes}m / {d.idleMinutes}m
                            </td>
                            <td className="py-2.5 px-4 font-mono text-[var(--text-secondary)]">
                              {(rowExtra?.keyboardCount ?? 0).toLocaleString()} /{' '}
                              {(rowExtra?.mouseClickCount ?? 0).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4 font-mono">{formatPct(d.completionPct)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {datasetTab === 'sessions' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                      <th className="py-2.5 px-4 font-medium">Clock In</th>
                      <th className="py-2.5 px-4 font-medium">Clock Out</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium">Net Work</th>
                      <th className="py-2.5 px-4 font-medium">Active / Idle</th>
                      <th className="py-2.5 px-4 font-medium">Break Intervals</th>
                      <th className="py-2.5 px-4 font-medium">Session Dossier</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(compReport?.sessionsAndBreaks?.length ?? 0) === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--text-muted)]">
                          No work sessions found in this date range.
                        </td>
                      </tr>
                    ) : (
                      (compReport?.sessionsAndBreaks ?? []).map((sess) => (
                        <tr key={sess.sessionId} className="border-b border-[var(--border-subtle)]/60">
                          <td className="py-2.5 px-4 font-mono">{formatIstTimestamp(sess.clockInAt)}</td>
                          <td className="py-2.5 px-4 font-mono">
                            {sess.clockOutAt ? formatIstTimestamp(sess.clockOutAt) : 'Active Now'}
                          </td>
                          <td className="py-2.5 px-4">
                            <Badge
                              tone={
                                sess.status === 'COMPLETED'
                                  ? 'emerald'
                                  : sess.status === 'WORKING'
                                    ? 'cyan'
                                    : 'amber'
                              }
                            >
                              {sess.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-4 font-mono font-medium">
                            {formatSecondsAsClock(sess.netWorkSeconds)}
                          </td>
                          <td className="py-2.5 px-4 font-mono">
                            {Math.round(sess.activeSeconds / 60)}m / {Math.round(sess.idleSeconds / 60)}m
                          </td>
                          <td className="py-2.5 px-4 text-[var(--text-secondary)] max-w-xs truncate">
                            {sess.breakDetails}
                          </td>
                          <td className="py-2.5 px-4">
                            <Link
                              href={`/employee/sessions/${sess.sessionId}`}
                              className="text-cyan-400 hover:underline font-medium"
                            >
                              Inspect PDF →
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {datasetTab === 'goals_ranking' && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Personal Productivity Score</div>
                    <div className="mt-1 text-lg font-bold font-mono text-[#2563EB]">
                      {empProfile?.productivityScore ?? 0} / 100
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {compReport?.rankings?.overallTop?.[0]?.reasons ?? 'Derived from verified target & goal attainment'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Snapshot Rank &amp; Attendance</div>
                    <div className="mt-1 text-lg font-bold font-mono">
                      {empProfile?.rankingPosition ? `#${empProfile.rankingPosition}` : 'Pending Snapshot'}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {empProfile?.attendancePct ?? 0}% period attendance compliance
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Assigned Team</div>
                    <div className="mt-1 text-sm font-bold">
                      {compReport?.teamPerformance?.[0]?.teamName ?? 'Individual Contributor'}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {compReport?.teamPerformance?.[0]
                        ? `${compReport.teamPerformance[0].memberCount} members · ${formatMinutesAsHoursMinutes(compReport.teamPerformance[0].combinedActiveMinutes)} combined active`
                        : 'Not assigned to a team group'}
                    </div>
                  </div>
                </div>

                {(compReport?.goalsRecords?.length ?? 0) === 0 ? (
                  <EmptyState
                    title="No goals recorded"
                    description="Assigned goals and milestone completions will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                          <th className="py-2 px-3 font-medium">Goal Title</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                          <th className="py-2 px-3 font-medium">Progress</th>
                          <th className="py-2 px-3 font-medium">Deadline</th>
                          <th className="py-2 px-3 font-medium">Completed At</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(compReport?.goalsRecords ?? []).map((g, idx) => (
                          <tr key={`${g.title}-${idx}`} className="border-b border-[var(--border-subtle)]/60">
                            <td className="py-2 px-3 font-medium">{g.title}</td>
                            <td className="py-2 px-3">
                              <Badge
                                tone={
                                  g.status === 'COMPLETED'
                                    ? 'emerald'
                                    : g.status === 'OVERDUE'
                                      ? 'amber'
                                      : 'cyan'
                                }
                              >
                                {g.status}
                              </Badge>
                            </td>
                            <td className="py-2 px-3 font-mono">{g.progressPct}%</td>
                            <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">
                              {g.deadlineAt ? formatIstTimestamp(g.deadlineAt) : '—'}
                            </td>
                            <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">
                              {g.completedAt ? formatIstTimestamp(g.completedAt) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {datasetTab === 'bonuses' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                      <th className="py-2.5 px-4 font-medium">Transaction</th>
                      <th className="py-2.5 px-4 font-medium">Category</th>
                      <th className="py-2.5 px-4 font-medium">Amount</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium">Reason</th>
                      <th className="py-2.5 px-4 font-medium">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(compReport?.bonusRecords?.length ?? 0) === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                          No bonus transactions recorded in selected date range.
                        </td>
                      </tr>
                    ) : (
                      (compReport?.bonusRecords ?? []).map((b) => (
                        <tr key={b.transactionCode} className="border-b border-[var(--border-subtle)]/60">
                          <td className="py-2.5 px-4 font-mono">{b.transactionCode}</td>
                          <td className="py-2.5 px-4">{b.category}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-emerald-500">
                            {fmtEmpMoney(b.amountCents, b.currency)}
                          </td>
                          <td className="py-2.5 px-4">
                            <Badge tone={b.paymentStatus === 'PAID' ? 'emerald' : 'amber'}>
                              {b.paymentStatus}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-4 text-[var(--text-secondary)]">{b.reason ?? '—'}</td>
                          <td className="py-2.5 px-4 font-mono">
                            {formatIstTimestamp(b.paidAt ?? b.createdAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {datasetTab === 'quality' && (
              <div className="p-4">
                {(compReport?.dataQualityIssues?.length ?? 0) === 0 &&
                Array.from(dayMetaByDate.values()).every((d) => d.status !== 'REQUIRES_REVIEW') ? (
                  <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-600 dark:text-emerald-300">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    <div>
                      <div className="font-semibold">Clean Telemetry &amp; Clock Integrity</div>
                      <div className="text-[11px] opacity-90">
                        Zero telemetry gaps, clock skew warnings, or session anomalies were flagged across {from} to {to}.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(compReport?.dataQualityIssues ?? []).map((dq, idx) => (
                      <div
                        key={`${dq.detectedAt}-${idx}`}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">{dq.title}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">{dq.description}</div>
                        </div>
                        <Badge tone="amber">{dq.severity}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Preserved 7-Page Per-Session Intelligence PDF Drawer Section */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-semibold flex items-center gap-2">
                <FileBarChart2 className="h-4 w-4 text-cyan-400" />
                <span>7-Page Session Intelligence PDF Reports</span>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                Open any work session below to generate or download its 7-page PDF
              </span>
            </div>
            {sessionsQuery.data?.items?.length ? (
              <div className="divide-y divide-[var(--border-subtle)]/60">
                {sessionsQuery.data.items.map((sess) => (
                  <div key={sess.id} className="py-2 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-mono text-[var(--text-primary)]">
                        {formatIstTimestamp(sess.clockInAt)}
                      </span>{' '}
                      <span className="text-[var(--text-muted)]">
                        · Net {formatSecondsAsClock(sess.netWorkSeconds)} · {sess.status}
                      </span>
                    </div>
                    <Link
                      href={`/employee/sessions/${sess.id}`}
                      className="text-cyan-400 hover:underline font-medium"
                    >
                      Open Session PDF Drawer →
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No sessions in range"
                description="Adjust date filters above to locate sessions for PDF export."
              />
            )}
          </Card>
        </>
      )}

      {/* Pre-Export Corporate PDF & CSV Bundle Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Personal Corporate Report Preview"
        description={
          compReport
            ? `${compReport.organizationName} · ${compReport.categoryLabel} (${compReport.range.from} to ${compReport.range.to})`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {compReport && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Report Ref</div>
                <div className="font-mono font-bold text-[#2563EB]">{compReport.reportId}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Net Work Total</div>
                <div className="font-mono font-bold">
                  {formatMinutesAsHoursMinutes(compReport.executiveSummary.totalWorkingMinutes)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Avg Completion</div>
                <div className="font-mono font-bold">
                  {compReport.executiveSummary.avgProductivityPct}%
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Bonuses Paid</div>
                <div className="font-mono font-bold text-emerald-500">
                  {fmtEmpMoney(
                    compReport.executiveSummary.totalBonusesPaidCents,
                    compReport.executiveSummary.bonusCurrency,
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[#2563EB]/40 bg-[#2563EB]/5 p-3 space-y-1">
              <div className="font-semibold text-[#2563EB] flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5" /> Scoped Employee Verification
              </div>
              <p className="text-[var(--text-secondary)]">
                Scoped exclusively to{' '}
                <strong>{compReport.filters.employeeLabel ?? compReport.generatedByAdmin.name}</strong>. Contains{' '}
                {compReport.rows.length} daily summaries, {compReport.sessionsAndBreaks.length} sessions with breaks,{' '}
                {compReport.goalsRecords.length} goal records, and {compReport.bonusRecords.length} bonus payouts.
              </p>
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] p-3 space-y-1.5">
              <div className="font-semibold">Included Sections in Corporate PDF &amp; 8-Dataset ZIP</div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-[var(--text-secondary)]">
                <li>• Cover Sheet &amp; Audit Certification</li>
                <li>• Personal Executive Summary &amp; KPIs</li>
                <li>• Visual Activity &amp; Productivity Bar Charts</li>
                <li>• Daily Attendance &amp; Clock Windows Table</li>
                <li>• Work Sessions &amp; Approved Break Intervals</li>
                <li>• Goals Achievement, Rank &amp; Bonus History</li>
              </ul>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(false)}>
                Close
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={exportState.busy}
                onClick={() => triggerExport('zip')}
              >
                <Archive className="h-3.5 w-3.5" /> Download 8-File CSV (ZIP)
              </Button>
              <Button
                size="sm"
                disabled={exportState.busy}
                onClick={() => triggerExport('pdf')}
                className="bg-[#2563EB] text-white hover:bg-[#1D4ED8] border-[var(--border-subtle)]"
              >
                <FileText className="h-3.5 w-3.5" /> Download Corporate PDF
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
