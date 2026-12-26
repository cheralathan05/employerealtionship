import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMinutesAsHoursMinutes,
  formatSecondsAsClock,
  passwordPolicySchema,
} from '@tekzow/shared';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Battery,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Clock,
  Coffee,
  Cpu,
  Download,
  Eye,
  FileEdit,
  HardDrive,
  HelpCircle,
  Laptop,
  Monitor,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Wifi,
} from 'lucide-react';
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
import { DEFAULT_API_BASE, desktopFetch } from '../lib/desktop-api';
import {
  HardwareInventorySnapshot,
  HardwareTelemetrySample,
  loadSecureSession,
  MonitoringCapabilityReport,
  MonitoringDiagnosticsSnapshot,
  QueuedActivityBatch,
  SecureAuthVault,
} from '../lib/tauri-bridge';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Modal, SelectInput, StatCard } from './ui';
import { SessionDetailView } from './SessionDetailView';

export type PortalTab =
  | 'overview'
  | 'attendance'
  | 'sessions'
  | 'analytics'
  | 'devices'
  | 'notifications'
  | 'corrections'
  | 'privacy'
  | 'support'
  | 'settings';

export interface DashboardPayload {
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
    lastClockDriftMs?: number;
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

// 1. OVERVIEW VIEW
export function OverviewView({
  dashboard,
  liveTimers,
  breakNote,
  setBreakNote,
  onClockIn,
  onClockOut,
  onStartBreak,
  onEndBreak,
  completedSummary,
  actionBusy,
  onNavigate,
  onInspectSession,
}: {
  dashboard: DashboardPayload;
  liveTimers: { elapsed: number; breakTotal: number; net: number; currentBreak: number };
  breakNote: string;
  setBreakNote: (v: string) => void;
  onClockIn: () => Promise<void>;
  onClockOut: () => Promise<void>;
  onStartBreak: () => Promise<void>;
  onEndBreak: () => Promise<void>;
  completedSummary: {
    elapsedSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
  } | null;
  actionBusy: boolean;
  onNavigate: (tab: PortalTab) => void;
  onInspectSession?: (sessionId: string) => void;
}) {
  const openSession = dashboard.openSession;
  const primarySessionId = openSession?.id ?? dashboard.recentSessions?.[0]?.id ?? null;
  const todayNetMinutes =
    (dashboard.todaySummary?.netWorkMinutes ?? 0) + Math.floor(liveTimers.net / 60);
  const dailyTarget = dashboard.employee.dailyTargetMinutes;
  const remainingDaily = Math.max(0, dailyTarget - todayNetMinutes);
  const dailyPct = Math.min(100, Math.round((todayNetMinutes / Math.max(1, dailyTarget)) * 100));

  return (
    <div className="space-y-5 animate-panel">
      {/* Main Session Card */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Badge
                tone={
                  openSession?.status === 'WORKING'
                    ? 'emerald'
                    : openSession?.status === 'ON_BREAK'
                      ? 'amber'
                      : 'neutral'
                }
              >
                {openSession ? openSession.status.replace('_', ' ') : 'NOT CLOCKED IN'}
              </Badge>
              {openSession && (
                <button
                  type="button"
                  onClick={() => onInspectSession?.(openSession.id)}
                  className="text-xs text-[var(--text-secondary)] hover:text-[#2563EB] dark:text-blue-300 underline-offset-2 hover:underline cursor-pointer"
                >
                  Clocked in at{' '}
                  {new Date(openSession.clockInAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </button>
              )}
            </div>
            {openSession ? (
              <button
                type="button"
                onClick={() => onInspectSession?.(openSession.id)}
                className="block font-mono text-3xl font-semibold tracking-tight tabular-nums hover:text-[#2563EB] dark:text-blue-300 transition-colors cursor-pointer"
                title="Open full Session Intelligence & 7-Page PDF Report"
              >
                {formatSecondsAsClock(liveTimers.elapsed)}
              </button>
            ) : (
              <div className="font-mono text-3xl font-semibold tracking-tight tabular-nums">
                {formatSecondsAsClock(liveTimers.elapsed)}
              </div>
            )}
            <p className="text-xs text-[var(--text-secondary)]">
              Today&apos;s net work: <strong>{formatMinutesAsHoursMinutes(todayNetMinutes)}</strong> ·{' '}
              {remainingDaily > 0
                ? `${formatMinutesAsHoursMinutes(remainingDaily)} remaining to reach ${formatMinutesAsHoursMinutes(dailyTarget)} target`
                : 'Daily target reached'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!openSession ? (
              <Button size="lg" disabled={actionBusy} onClick={onClockIn}>
                <Play className="h-4 w-4" /> Clock In
              </Button>
            ) : (
              <>
                {openSession.status !== 'ON_BREAK' ? (
                  <>
                    <Input
                      value={breakNote}
                      onChange={(e) => setBreakNote(e.target.value)}
                      placeholder="Break note (optional)"
                      className="w-40"
                    />
                    <Button variant="amber" disabled={actionBusy} onClick={onStartBreak}>
                      <Coffee className="h-4 w-4" /> Start Break
                    </Button>
                  </>
                ) : (
                  <Button variant="emerald" disabled={actionBusy} onClick={onEndBreak}>
                    <Play className="h-4 w-4" /> End Break (
                    {formatSecondsAsClock(liveTimers.currentBreak)})
                  </Button>
                )}
                <Button variant="danger" disabled={actionBusy} onClick={onClockOut}>
                  <Square className="h-4 w-4" /> Clock Out
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Target progress bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
            <span>Daily Target Progress</span>
            <span className="tabular-nums font-medium">{dailyPct}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-[var(--bg-canvas)] overflow-hidden">
            <div
              className="h-full bg-cyan-400 transition-all duration-300"
              style={{ width: `${dailyPct}%` }}
            />
          </div>
        </div>
      </Card>

      {completedSummary && (
        <Card className="p-4 border-emerald-500/30 bg-emerald-500/5 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Completed Session Summary
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono tabular-nums">
            <div>Elapsed: {formatSecondsAsClock(completedSummary.elapsedSeconds)}</div>
            <div>Break: {formatSecondsAsClock(completedSummary.breakSeconds)}</div>
            <div>Net: {formatSecondsAsClock(completedSummary.netWorkSeconds)}</div>
            <div>Active: {formatSecondsAsClock(completedSummary.activeSeconds)}</div>
            <div>Idle: {formatSecondsAsClock(completedSummary.idleSeconds)}</div>
          </div>
        </Card>
      )}

      {/* Today's Statistics (click any metric to open full Session Intelligence) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard
          label="Net Working Time"
          value={openSession ? formatSecondsAsClock(liveTimers.net) : formatMinutesAsHoursMinutes(todayNetMinutes)}
          sublabel="Elapsed minus breaks"
          accent="cyan"
          onClick={primarySessionId && onInspectSession ? () => onInspectSession(primarySessionId) : undefined}
        />
        <StatCard
          label="Break Duration"
          value={
            openSession
              ? formatSecondsAsClock(liveTimers.breakTotal)
              : formatMinutesAsHoursMinutes(dashboard.todaySummary?.breakMinutes ?? 0)
          }
          sublabel="Excluded from net work"
          accent="amber"
          onClick={primarySessionId && onInspectSession ? () => onInspectSession(primarySessionId) : undefined}
        />
        <StatCard
          label="Active Time"
          value={formatMinutesAsHoursMinutes(
            (dashboard.todaySummary?.activeMinutes ?? 0) +
              Math.floor((openSession?.activeSeconds ?? 0) / 60),
          )}
          sublabel="Qualifying interaction"
          accent="emerald"
          onClick={primarySessionId && onInspectSession ? () => onInspectSession(primarySessionId) : undefined}
        />
        <StatCard
          label="Idle Time"
          value={formatMinutesAsHoursMinutes(
            (dashboard.todaySummary?.idleMinutes ?? 0) +
              Math.floor((openSession?.idleSeconds ?? 0) / 60),
          )}
          sublabel="Above idle threshold"
          accent="neutral"
          onClick={primarySessionId && onInspectSession ? () => onInspectSession(primarySessionId) : undefined}
        />
        <StatCard
          label="Unclassified"
          value={formatMinutesAsHoursMinutes(
            (dashboard.todaySummary?.unclassifiedMinutes ?? 0) +
              Math.floor((openSession?.unclassifiedSeconds ?? 0) / 60),
          )}
          sublabel="Lock/unavailable periods"
          accent="rose"
          onClick={primarySessionId && onInspectSession ? () => onInspectSession(primarySessionId) : undefined}
        />
      </div>

      {/* Weekly Summary + Recent Activity + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-5 lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">Weekly Progress (Last 7 Days)</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {formatMinutesAsHoursMinutes(dashboard.weekly.netWorkMinutes)} recorded of{' '}
                {formatMinutesAsHoursMinutes(dashboard.weekly.targetMinutes)} weekly target (
                {dashboard.weekly.completionPct}%)
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('analytics')}>
              View Analytics
            </Button>
          </div>
          {dashboard.weekly.dailyBreakdown.length === 0 ? (
            <EmptyState
              title="No weekly records yet"
              description="Complete your first work session to populate your weekly breakdown."
            />
          ) : (
            <div className="space-y-2 text-xs">
              {dashboard.weekly.dailyBreakdown.map((day) => {
                const pct = Math.min(
                  100,
                  Math.round((day.netWorkMinutes / Math.max(1, day.targetMinutes)) * 100),
                );
                return (
                  <div key={day.summaryDate} className="flex items-center gap-3">
                    <span className="w-24 font-mono text-[var(--text-secondary)]">
                      {day.summaryDate.slice(0, 10)}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                      <div className="h-full bg-cyan-400" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-20 text-right tabular-nums">
                      {formatMinutesAsHoursMinutes(day.netWorkMinutes)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('attendance')}>
              <Calendar className="h-3.5 w-3.5" /> My Attendance
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('sessions')}>
              <Clock className="h-3.5 w-3.5" /> My Work Sessions
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('devices')}>
              <Laptop className="h-3.5 w-3.5" /> Device Status
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('corrections')}>
              <FileEdit className="h-3.5 w-3.5" /> Request Correction
            </Button>
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Recent Activity</h2>
          {dashboard.recentActivity.length === 0 ? (
            <EmptyState
              title="No activity events yet"
              description="Clock in, break, and sync events appear here chronologically."
            />
          ) : (
            <div className="space-y-2.5 text-xs max-h-72 overflow-y-auto pr-1">
              {dashboard.recentActivity.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <div className="font-medium text-[var(--text-primary)]">{ev.label}</div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                    {new Date(ev.timestamp).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recent Work Sessions */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Recent Work Sessions</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Latest PostgreSQL-persisted clock-in and clock-out sessions
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('sessions')}>
            All Sessions
          </Button>
        </div>
        {(dashboard.recentSessions?.length ?? 0) === 0 ? (
          <EmptyState
            title="No recorded sessions yet"
            description="Your completed and active work sessions appear here after clocking in."
          />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] text-xs">
            {(dashboard.recentSessions ?? []).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => (onInspectSession ? onInspectSession(s.id) : onNavigate('sessions'))}
                className="w-full text-left flex items-center justify-between py-2.5 px-2 -mx-2 rounded-lg gap-3 hover:bg-[var(--bg-elevated)]/40 transition-colors cursor-pointer"
              >
                <div>
                  <div className="font-medium tabular-nums">
                    {new Date(s.clockInAt).toLocaleString()}
                    {s.clockOutAt ? ` → ${new Date(s.clockOutAt).toLocaleTimeString()}` : ' (Active)'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                    Net: {formatSecondsAsClock(s.netWorkSeconds)} · Break:{' '}
                    {formatSecondsAsClock(s.breakSeconds)}
                  </div>
                </div>
                <Badge tone={s.status === 'COMPLETED' ? 'emerald' : s.status === 'ON_BREAK' ? 'amber' : 'cyan'}>
                  {s.status}
                </Badge>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// 2. MY ATTENDANCE VIEW (with Monthly Calendar + Date Detail + Export CSV)
export function AttendanceView() {
  const [rangePreset, setRangePreset] = useState<'7d' | '30d' | 'custom'>('30d');
  const [from, setFrom] = useState(() =>
    new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10),
  );
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const effectiveFrom =
    rangePreset === '7d'
      ? new Date(Date.now() - 6 * 86400 * 1000).toISOString().slice(0, 10)
      : rangePreset === '30d'
        ? new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10)
        : from;
  const effectiveTo = rangePreset === 'custom' ? to : new Date().toISOString().slice(0, 10);

  const query = useQuery({
    queryKey: ['emp-attendance', effectiveFrom, effectiveTo],
    queryFn: () =>
      desktopFetch<{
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

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const vault = await loadSecureSession();
      const base = vault?.apiBaseUrl ?? DEFAULT_API_BASE;
      const res = await fetch(
        `${base}/employee/reports?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}&format=csv`,
        {
          headers: {
            'X-Client-Type': 'desktop',
            ...(vault?.accessToken ? { Authorization: `Bearer ${vault.accessToken}` } : {}),
          },
        },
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

  // Build current month calendar grid
  const today = new Date();
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const monthLabel = today.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-5 animate-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">My Attendance</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Recorded attendance calendar, daily net hours, and incomplete-session notices
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button
            variant={rangePreset === '7d' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setRangePreset('7d')}
          >
            This Week
          </Button>
          <Button
            variant={rangePreset === '30d' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setRangePreset('30d')}
          >
            This Month (30D)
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
          message={query.error instanceof Error ? query.error.message : 'Failed to load attendance'}
          onRetry={() => query.refetch()}
        />
      ) : query.data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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
            {/* Monthly Calendar */}
            <Card className="p-4 lg:col-span-2 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">{monthLabel}</span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Click a date to inspect details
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
                          ? 'border-cyan-400 bg-[#2563EB]/12'
                          : rec?.hasDataQualityWarning
                            ? 'border-amber-500/35 bg-amber-500/8'
                            : rec
                              ? 'border-emerald-500/30 bg-emerald-500/8'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-semibold">{dayNum}</div>
                      <div className="mt-0.5 text-[10px] truncate text-[var(--text-secondary)]">
                        {rec ? formatMinutesAsHoursMinutes(rec.netWorkMinutes) : '—'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* Selected Date Detail */}
            <Card className="p-4 space-y-3 text-xs">
              <div className="font-semibold">
                {selectedDetail ? `Details — ${selectedDetail.date}` : 'Date Details'}
              </div>
              {!selectedDetail ? (
                <EmptyState
                  title="No record for selected date"
                  description="Days without tracking records are not marked absent automatically."
                />
              ) : (
                <div className="space-y-2.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Status</span>
                    <Badge tone={selectedDetail.hasDataQualityWarning ? 'amber' : 'emerald'}>
                      {selectedDetail.status}
                    </Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Net Work</span>
                    <span className="font-mono">
                      {formatMinutesAsHoursMinutes(selectedDetail.netWorkMinutes)} (
                      {selectedDetail.completionPct}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Breaks ({selectedDetail.breaksCount})</span>
                    <span className="font-mono">
                      {formatMinutesAsHoursMinutes(selectedDetail.breakMinutes)}
                    </span>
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

          {/* Daily Attendance List & Pagination */}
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
                  title="No matching attendance days"
                  description="Try adjusting the date range or status filter."
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2">Date</th>
                        <th className="px-4 py-2">First In / Last Out</th>
                        <th className="px-4 py-2">Net / Break</th>
                        <th className="px-4 py-2">Target %</th>
                        <th className="px-4 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {pagedDays.map((d) => (
                        <tr
                          key={d.date}
                          onClick={() => setSelectedDate(d.date)}
                          className="cursor-pointer hover:bg-[var(--bg-elevated)]/40"
                        >
                          <td className="px-4 py-2 font-mono">{d.date}</td>
                          <td className="px-4 py-2 tabular-nums text-[var(--text-secondary)]">
                            {d.firstClockInAt ? new Date(d.firstClockInAt).toLocaleTimeString() : '—'} /{' '}
                            {d.lastClockOutAt ? new Date(d.lastClockOutAt).toLocaleTimeString() : '—'}
                          </td>
                          <td className="px-4 py-2 font-mono tabular-nums">
                            {formatMinutesAsHoursMinutes(d.netWorkMinutes)} /{' '}
                            {formatMinutesAsHoursMinutes(d.breakMinutes)}
                          </td>
                          <td className="px-4 py-2 font-mono">{d.completionPct}%</td>
                          <td className="px-4 py-2">
                            <Badge tone={d.hasDataQualityWarning ? 'amber' : 'emerald'}>{d.status}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    Page {page} of {totalPages} ({filteredDays.length} days)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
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

// 3. MY WORK SESSIONS VIEW (Search, Filters, Pagination, Full Session Detail View)
export function SessionsView({
  selectedSessionId,
  onSelectSession,
}: {
  selectedSessionId?: string | null;
  onSelectSession?: (id: string | null) => void;
} = {}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [localDetailId, setLocalDetailId] = useState<string | null>(null);
  const detailId = selectedSessionId !== undefined ? selectedSessionId : localDetailId;
  const setDetailId = onSelectSession ?? setLocalDetailId;

  const query = useQuery({
    queryKey: ['emp-sessions', page, status, search],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: '10' });
      if (status) p.set('status', status);
      if (search.trim()) p.set('search', search.trim());
      return desktopFetch<{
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
    return <SessionDetailView sessionId={detailId} onClose={() => setDetailId(null)} />;
  }

  return (
    <div className="space-y-4 animate-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">My Work Sessions</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Click any session row, timestamp, duration, device, or Inspect for full interactive telemetry &amp; 7-page PDF export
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
              message={query.error instanceof Error ? query.error.message : 'Failed to load sessions'}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : (query.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No sessions found"
              description="Your recorded work sessions will appear here after clocking in."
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
                    <th className="px-4 py-2.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {query.data?.items.map((s) => (
                    <tr key={s.id} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="px-4 py-2.5 tabular-nums">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="text-left hover:text-[#2563EB] dark:text-blue-300 underline-offset-2 hover:underline cursor-pointer"
                        >
                          {new Date(s.clockInAt).toLocaleString()}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="hover:text-[#2563EB] dark:text-blue-300 cursor-pointer"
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
                          <span className="text-[#2563EB] dark:text-blue-300">{formatSecondsAsClock(s.netWorkSeconds)}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => setDetailId(s.id)}
                          className="cursor-pointer"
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
                        <Button variant="ghost" size="sm" onClick={() => setDetailId(s.id)}>
                          <Eye className="h-3.5 w-3.5" /> Inspect
                        </Button>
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
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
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

// 4. MY ANALYTICS VIEW (Daily/Weekly/Monthly + Target vs Actual + Neutral Insights)
export function AnalyticsView() {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [lookback, setLookback] = useState<'7' | '30' | '90'>('30');

  const fromDate = new Date(Date.now() - (Number(lookback) - 1) * 86400 * 1000)
    .toISOString()
    .slice(0, 10);
  const toDate = new Date().toISOString().slice(0, 10);

  const query = useQuery({
    queryKey: ['emp-analytics', period, lookback],
    queryFn: () =>
      desktopFetch<{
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
    <div className="space-y-5 animate-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> My Personal Analytics
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Factual working-hour summaries derived from your verified sessions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectInput
            value={lookback}
            onChange={(e) => setLookback(e.target.value as '7' | '30' | '90')}
          >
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
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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
              You have recorded{' '}
              <strong>{formatMinutesAsHoursMinutes(totals.netWorkMinutes)}</strong> of net working
              time across this window ({totals.completionPct}% of your cumulative target).
              {totals.unclassifiedMinutes > 0 &&
                ` ${formatMinutesAsHoursMinutes(totals.unclassifiedMinutes)} could not be classified because desktop tracking input was locked or unavailable.`}
            </p>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4">
              <div className="text-xs font-semibold mb-3">Target vs Actual Working Hours</div>
              {series.length === 0 ? (
                <EmptyState
                  title="No chart records"
                  description="Completed sessions generate daily/weekly/monthly analytics."
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e2736" />
                      <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0d1118',
                          border: '1px solid #2c384e',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="netWorkHours" name="Net Work (h)" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                      <Line
                        type="monotone"
                        dataKey="targetHours"
                        name="Target (h)"
                        stroke="#94a3b8"
                        strokeDasharray="4 4"
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-4">
              <div className="text-xs font-semibold mb-3">
                Active vs Idle vs Unclassified Breakdown
              </div>
              {series.length === 0 ? (
                <EmptyState
                  title="No classified intervals"
                  description="Activity classification intervals populate once sessions run."
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e2736" />
                      <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0d1118',
                          border: '1px solid #2c384e',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="activeHours" stackId="a" name="Active (h)" fill="#10b981" />
                      <Bar dataKey="idleHours" stackId="a" name="Idle (h)" fill="#f59e0b" />
                      <Bar dataKey="unclassifiedHours" stackId="a" name="Unclassified (h)" fill="#64748b" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          <Card className="p-4 space-y-3">
            <div>
              <div className="text-xs font-semibold">Application Usage Breakdown (Disclosed)</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Foreground process durations collected strictly during declared work sessions
              </div>
            </div>
            {topApps.length === 0 ? (
              <EmptyState
                title="No application usage intervals yet"
                description="Active foreground application summaries appear here after activity buckets synchronize."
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
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {app.windowTitle}
                        </div>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-[#2563EB] dark:text-blue-300 shrink-0">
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

// 5. MY DEVICES & LIVE HARDWARE TELEMETRY VIEW
export function DevicesView({
  vault,
  devices,
  hwInventory,
  hwTelemetry,
  hwCapabilities,
  hwDiagnostics,
  online,
  pendingQueueCount,
  syncState,
  backendLatencyMs,
  openSession,
  onRefresh,
}: {
  vault: SecureAuthVault;
  devices: DashboardPayload['devices'];
  hwInventory: HardwareInventorySnapshot | null;
  hwTelemetry: HardwareTelemetrySample | null;
  hwCapabilities: MonitoringCapabilityReport[];
  hwDiagnostics?: MonitoringDiagnosticsSnapshot | null;
  online: boolean;
  pendingQueueCount: number;
  syncState: string;
  backendLatencyMs: number | null;
  openSession: DashboardPayload['openSession'];
  onRefresh: () => void;
}) {
  const healthQuery = useQuery({
    queryKey: ['emp-device-health', vault.deviceId],
    enabled: Boolean(vault.deviceId),
    queryFn: () =>
      desktopFetch<{
        inventory: Record<string, any> | null;
        latestTelemetry: Record<string, any> | null;
        capabilities: Array<{ capability: string; status: string; detail: string | null; checkedAt: string }>;
        recentEvents: Array<{ id: string; eventType: string; source: string; occurredAt: string }>;
        errorLogs: Array<{ id: string; component: string; severity: string; message: string; occurredAt: string }>;
      }>(`/devices/${vault.deviceId}/health`),
    refetchInterval: 30000,
  });

  const currentDev = devices.find((d) => d.id === vault.deviceId) ?? devices[0] ?? null;
  const inv = hwInventory ?? (healthQuery.data?.inventory as HardwareInventorySnapshot | null);
  const tel = hwTelemetry ?? (healthQuery.data?.latestTelemetry as HardwareTelemetrySample | null);
  const caps =
    hwCapabilities.length > 0
      ? hwCapabilities
      : (healthQuery.data?.capabilities ?? []);

  return (
    <div className="space-y-5 animate-panel">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Laptop Hardware, System Telemetry &amp; Devices</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Live OS hardware readings, monitoring capability diagnostics, and registered devices
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onRefresh();
            healthQuery.refetch();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Diagnostics
        </Button>
      </div>

      {/* Section 13 A-F: Real-Time Employee Hardware & Monitoring Dashboard */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        {/* A. DEVICE OVERVIEW */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <Laptop className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> A. Device Overview
            </span>
            <Badge tone={currentDev?.isActive ? 'emerald' : 'rose'}>
              {currentDev?.isActive ? 'Authorized' : 'Pending / Revoked'}
            </Badge>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--text-secondary)]">
            <div>Hostname: <strong>{inv?.hostname ?? currentDev?.deviceName ?? 'Unavailable'}</strong></div>
            <div>Manufacturer / Model: {inv?.manufacturer ? `${inv.manufacturer} ${inv.model ?? ''}` : 'Unavailable in browser mode'}</div>
            <div>Windows: {inv?.windowsEdition ? `${inv.windowsEdition} ${inv.windowsVersion ?? ''} (Build ${inv.windowsBuild ?? '?'})` : currentDev?.osVersion ?? 'Unavailable'}</div>
            <div>CPU: {inv?.cpuModel ?? `${inv?.logicalProcessors ?? 1} logical cores (${inv?.architecture ?? 'x64'})`}</div>
            <div>Last Heartbeat: {currentDev?.lastSeenAt ? new Date(currentDev.lastSeenAt).toLocaleString() : '—'}</div>
          </div>
        </Card>

        {/* B. INPUT ACTIVITY */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" /> B. Input Activity (Aggregate Only)
            </span>
            <Badge tone={tel?.rawInputActive ? 'emerald' : openSession ? 'amber' : 'neutral'}>
              {tel?.rawInputActive ? 'Global RawInput' : openSession ? openSession.status : 'IDLE'}
            </Badge>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            <div>
              Keyboard (Session / Current Bucket):{' '}
              <strong>{(openSession?.keyboardCount ?? 0) + (tel?.keyboardCount ?? 0)}</strong>
              {tel?.keyboardCount ? ` (+${tel.keyboardCount} buffered)` : ''}
            </div>
            <div>
              Mouse Clicks (Session / Current):{' '}
              <strong>{(openSession?.mouseClickCount ?? 0) + (tel?.mouseClickCount ?? 0)}</strong>
              {tel?.mouseClickCount ? ` (+${tel.mouseClickCount} buffered)` : ''}
            </div>
            <div>
              Mouse Scrolls (Session / Current):{' '}
              <strong>{(openSession?.mouseScrollCount ?? 0) + (tel?.mouseScrollCount ?? 0)}</strong>
              {tel?.mouseScrollCount ? ` (+${tel.mouseScrollCount} buffered)` : ''}
            </div>
            <div>
              Last Keyboard / Mouse:{' '}
              {tel?.lastKeyboardAtMs ? new Date(tel.lastKeyboardAtMs).toLocaleTimeString() : '—'} /{' '}
              {tel?.lastMouseAtMs ? new Date(tel.lastMouseAtMs).toLocaleTimeString() : '—'}
            </div>
            <div>
              Active / Idle / Unclassified: {formatSecondsAsClock(openSession?.activeSeconds ?? 0)} /{' '}
              {formatSecondsAsClock(openSession?.idleSeconds ?? 0)} /{' '}
              {formatSecondsAsClock(openSession?.unclassifiedSeconds ?? 0)}
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">No typed text, passwords, or cursor coordinates stored.</div>
          </div>
        </Card>

        {/* C. SYSTEM STATUS */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> C. System &amp; Display Status
            </span>
            <Badge tone={tel?.isScreenLocked ? 'amber' : tel?.isDisplaySleeping ? 'neutral' : 'emerald'}>
              {tel?.isScreenLocked ? 'Screen Locked' : tel?.isDisplaySleeping ? 'Display Sleeping' : 'Active Screen'}
            </Badge>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            <div>CPU Usage: <strong>{tel?.cpuUsagePct !== null && tel?.cpuUsagePct !== undefined ? `${tel.cpuUsagePct}%` : 'Unavailable (browser sandbox)'}</strong></div>
            <div>RAM Usage: <strong>{tel?.ramUsagePct !== null && tel?.ramUsagePct !== undefined ? `${tel.ramUsagePct}% (${tel.ramUsedMb ?? 0}/${tel.ramTotalMb ?? 0} MB)` : inv?.ramTotalMb ? `~${Math.round(inv.ramTotalMb / 1024)} GB total` : 'Unavailable'}</strong></div>
            <div>Monitors: <strong>{tel?.displayCount ?? inv?.displayCount ?? 1}</strong> · {tel?.primaryResolution ?? inv?.primaryResolution ?? 'Unknown'}{tel?.refreshRateHz ? ` @ ${tel.refreshRateHz}Hz` : ''}</div>
            <div>OS Uptime: {tel?.systemUptimeSeconds ? formatSecondsAsClock(tel.systemUptimeSeconds) : 'Unavailable'}</div>
            <div>Active App (Disclosed): <span className="font-mono">{tel?.activeAppName ?? currentDev?.lastActiveApp ?? '—'}</span></div>
          </div>
        </Card>

        {/* D. POWER STATUS */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <Battery className="h-4 w-4 text-amber-400" /> D. Power &amp; Battery Status
            </span>
            <Badge tone={tel?.isCharging ? 'emerald' : tel?.powerStatus === 'LOW_BATTERY' || tel?.powerStatus === 'CRITICAL_BATTERY' ? 'rose' : 'neutral'}>
              {tel?.powerStatus ?? 'UNKNOWN'}
            </Badge>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            <div>Battery: <strong>{tel?.batteryPresent === false ? 'Not applicable (AC Desktop)' : tel?.batteryPercent !== null && tel?.batteryPercent !== undefined ? `${tel.batteryPercent}%` : 'Unavailable'}</strong></div>
            <div>AC Adapter: {tel?.acConnected === true ? 'Connected' : tel?.acConnected === false ? 'Disconnected (Battery)' : 'Unavailable'}</div>
            <div>Remaining Battery: {tel?.remainingBatteryMin ? `${tel.remainingBatteryMin} min` : 'Not exposed by OS'}</div>
            <div>Clock Drift Check: {tel?.clockDriftMs ? `${tel.clockDriftMs} ms` : '0 ms (In Sync)'}</div>
          </div>
        </Card>

        {/* E. NETWORK STATUS (Separate Wi-Fi, Ethernet, Internet, Backend, Sync) */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> E. Network &amp; Sync States
            </span>
            <Badge tone={tel?.backendReachable ?? online ? 'emerald' : 'rose'}>
              {tel?.backendReachable === false ? 'Backend Unreachable' : tel?.networkConnected === false ? 'No Adapter Link' : online ? 'Reachable' : 'Offline'}
            </Badge>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            <div>1. Wi-Fi Adapter: <strong>{tel?.wifiConnected === true ? `Connected (${tel.activeInterface ?? 'Wi-Fi'})` : tel?.wifiConnected === false ? 'Disconnected' : tel?.connectionType ?? 'Checking'}</strong></div>
            <div>2. Ethernet Adapter: <strong>{tel?.ethernetConnected === true ? 'Connected' : tel?.ethernetConnected === false ? 'Disconnected' : 'N/A'}</strong></div>
            <div>3. Internet Link: <strong>{tel?.internetReachable ? 'Available' : 'Unavailable'}</strong></div>
            <div>4. Backend API: <strong>{tel?.backendReachable ?? online ? 'Reachable' : 'Unreachable'}</strong> {(tel?.backendLatencyMs ?? backendLatencyMs) !== null ? `(${tel?.backendLatencyMs ?? backendLatencyMs} ms)` : ''}</div>
            <div>5. Sync Queue: <strong>{syncState}</strong> · Pending: <strong>{pendingQueueCount}</strong></div>
            <div>Last Server Sync: {currentDev?.lastSyncAt ? new Date(currentDev.lastSyncAt).toLocaleString() : '—'}</div>
          </div>
        </Card>

        {/* F. MONITORING HEALTH */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-emerald-400" /> F. Monitoring Health &amp; Diagnostics
            </span>
            <Badge tone={hwDiagnostics?.lifecycleState === 'ERROR' || tel?.status === 'error' ? 'rose' : tel?.status === 'collecting' ? 'emerald' : 'cyan'}>
              {hwDiagnostics?.lifecycleState ?? tel?.collectorState ?? tel?.status ?? 'available'}
            </Badge>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--text-secondary)]">
            <div>Source Runtime: <strong>{tel?.source ?? 'browser-preview'}</strong></div>
            <div>RawInput / WTS / Power: <strong>{hwDiagnostics?.rawInputRegistered ? 'Active' : 'Fallback'}</strong> · WTS: {hwDiagnostics?.wtsRegistered ? 'OK' : 'Off'} · Display: {hwDiagnostics?.powerSettingRegistered ? 'OK' : 'Off'}</div>
            <div>Last Collection: {tel?.collectedAt ? new Date(tel.collectedAt).toLocaleTimeString() : '—'}</div>
            <div>Events / Errors: <strong>{healthQuery.data?.recentEvents?.length ?? 0}</strong> / <strong>{healthQuery.data?.errorLogs?.length ?? 0}</strong></div>
            {hwDiagnostics?.lastError && (
              <div className="text-rose-300 font-mono text-[10px]">Error: {hwDiagnostics.lastError}</div>
            )}
          </div>
        </Card>
      </div>

      {/* Capability Diagnostics Matrix */}
      {caps.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold flex items-center gap-2">
              <Monitor className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Windows Integration Capabilities
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Updated per real OS check — unavailable integrations are never faked
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            {caps.map((cap) => (
              <div
                key={cap.capability}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-semibold">{cap.capability}</span>
                  <Badge
                    tone={
                      cap.status === 'available' || cap.status === 'collecting'
                        ? 'emerald'
                        : cap.status === 'unsupported'
                          ? 'neutral'
                          : cap.status === 'permission_required'
                            ? 'rose'
                            : 'amber'
                    }
                  >
                    {cap.status}
                  </Badge>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">{cap.detail}</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Registered Devices List */}
      {devices.length === 0 ? (
        <EmptyState
          title="No registered devices"
          description="Register this workstation during onboarding to clock in."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {devices.map((dev) => {
            const isCurrent = dev.id === vault.deviceId;
            return (
              <Card key={dev.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold">
                    <Laptop className="h-4 w-4 text-[#2563EB] dark:text-blue-400" />
                    {dev.deviceName}
                    {isCurrent && <Badge tone="cyan">Current Device</Badge>}
                  </div>
                  <Badge tone={dev.isActive ? 'emerald' : 'rose'}>
                    {dev.isActive ? 'Authorized' : 'Revoked'}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)]">
                  <div>Platform: {dev.platform}</div>
                  <div>App Version: {dev.appVersion ?? '1.0.0'}</div>
                  <div>
                    Last Seen: {dev.lastSeenAt ? new Date(dev.lastSeenAt).toLocaleString() : '—'}
                  </div>
                  <div>
                    Last Sync: {dev.lastSyncAt ? new Date(dev.lastSyncAt).toLocaleString() : '—'}
                  </div>
                  <div>
                    Power:{' '}
                    {dev.batteryPercent !== null && dev.batteryPercent !== undefined
                      ? `${dev.batteryPercent}% (${dev.isCharging ? 'Charging' : dev.powerStatus ?? 'Battery'})`
                      : dev.powerStatus ?? 'AC'}
                  </div>
                  <div>Monitors: {dev.monitorCount ?? 1}</div>
                  <div>
                    Screen State:{' '}
                    {dev.isScreenLocked
                      ? 'Locked'
                      : dev.isDisplaySleeping
                        ? 'Display Sleeping'
                        : 'Unlocked'}
                  </div>
                  <div className="truncate">
                    Active App: {dev.lastActiveApp ?? '—'}
                  </div>
                </div>
                {!dev.isActive && (
                  <p className="text-[11px] text-rose-300">
                    Access revoked by administrator. Contact your administrator if this was unexpected.
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// 6. NOTIFICATIONS VIEW
export function NotificationsView({ onNavigate }: { onNavigate: (tab: PortalTab) => void }) {
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const query = useQuery({
    queryKey: ['emp-notifications', unreadOnly],
    queryFn: () =>
      desktopFetch<{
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
    mutationFn: (id: string) => desktopFetch(`/employee/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['emp-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    },
  });

  const markAll = useMutation({
    mutationFn: () => desktopFetch('/employee/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['emp-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    },
  });

  return (
    <div className="space-y-4 animate-panel">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Notifications
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Updates on correction decisions, device revocations, and session events
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant={unreadOnly ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setUnreadOnly((v) => !v)}
          >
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
                  !n.isRead ? 'bg-[#2563EB]/5' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {!n.isRead && <span className="h-2 w-2 rounded-full bg-cyan-400" />}
                    <span className="font-semibold">{n.title}</span>
                    <Badge tone="neutral">{n.type.replace(/_/g, ' ')}</Badge>
                  </div>
                  <p className="text-[var(--text-secondary)]">{n.message}</p>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex gap-1.5">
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

// 7. CORRECTION REQUESTS VIEW
export function CorrectionsView() {
  const queryClient = useQueryClient();
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [reqClockIn, setReqClockIn] = useState('');
  const [reqClockOut, setReqClockOut] = useState('');
  const [reqBreakMin, setReqBreakMin] = useState('');
  const [reason, setReason] = useState('');

  const sessionsQuery = useQuery({
    queryKey: ['emp-sessions-for-correction'],
    queryFn: () =>
      desktopFetch<{
        items: Array<{
          id: string;
          clockInAt: string;
          clockOutAt: string | null;
          breakSeconds: number;
          status: string;
        }>;
      }>('/employee/sessions?limit=30'),
  });

  const correctionsQuery = useQuery({
    queryKey: ['emp-corrections'],
    queryFn: () =>
      desktopFetch<
        Array<{
          id: string;
          status: string;
          reason: string;
          originalClockInAt: string;
          originalClockOutAt: string | null;
          correctedClockInAt: string | null;
          correctedClockOutAt: string | null;
          createdAt: string;
          reviewedAt: string | null;
          approvedBy: { fullName: string } | null;
        }>
      >('/employee/correction-requests'),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      desktopFetch('/employee/correction-requests', {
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
      toast.success('Correction request submitted');
      setReason('');
      setReqClockIn('');
      setReqClockOut('');
      setReqBreakMin('');
      queryClient.invalidateQueries({ queryKey: ['emp-corrections'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Submission failed'),
  });

  return (
    <div className="space-y-5 animate-panel">
      <div>
        <h2 className="text-base font-semibold">Attendance &amp; Session Correction Requests</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Submit correction requests for administrator review; original timestamps remain preserved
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
                  {new Date(s.clockInAt).toLocaleString()} ({s.status})
                </option>
              ))}
            </SelectInput>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                Requested Clock In (Optional)
              </label>
              <Input
                type="datetime-local"
                value={reqClockIn}
                onChange={(e) => setReqClockIn(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                Requested Clock Out (Optional)
              </label>
              <Input
                type="datetime-local"
                value={reqClockOut}
                onChange={(e) => setReqClockOut(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Requested Break Minutes (Optional)
            </label>
            <Input
              type="number"
              min={0}
              value={reqBreakMin}
              onChange={(e) => setReqBreakMin(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Explanation (min 10 characters)
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why a correction is needed..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
            />
          </div>
          <Button
            disabled={!selectedSessionId || reason.trim().length < 10 || submitMutation.isPending}
            onClick={() => submitMutation.mutate()}
          >
            <Send className="h-3.5 w-3.5" />
            {submitMutation.isPending ? 'Submitting...' : 'Submit Correction Request'}
          </Button>
        </Card>

        <Card className="p-4 space-y-3 text-xs">
          <div className="font-semibold">Request History</div>
          {(correctionsQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              title="No correction requests"
              description="Submitted time-correction requests and administrator decisions appear here."
            />
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {correctionsQuery.data?.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">
                      Session {new Date(c.originalClockInAt).toLocaleDateString()}
                    </span>
                    <Badge
                      tone={
                        c.status === 'APPLIED'
                          ? 'emerald'
                          : c.status === 'PENDING'
                            ? 'amber'
                            : 'rose'
                      }
                    >
                      {c.status}
                    </Badge>
                  </div>
                  <p className="text-[var(--text-secondary)]">{c.reason}</p>
                  {c.approvedBy && (
                    <div className="text-[10px] text-[var(--text-muted)]">
                      Reviewed by {c.approvedBy.fullName}
                    </div>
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

// 8. PRIVACY & MONITORING VIEW
export function PrivacyView({ deviceId }: { deviceId: string | null }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['emp-privacy'],
    queryFn: () =>
      desktopFetch<{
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
      desktopFetch('/employee/monitoring-acknowledgement', {
        method: 'POST',
        body: JSON.stringify({ deviceId, version: 'V1.0' }),
      }),
    onSuccess: () => {
      toast.success('Monitoring notice acknowledged');
      queryClient.invalidateQueries({ queryKey: ['emp-privacy'] });
      queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    },
  });

  return (
    <div className="space-y-4 animate-panel text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Privacy &amp; Monitoring Transparency
          </h2>
          <p className="text-[var(--text-secondary)]">
            SRS V1.0 privacy boundaries, retention policy, and acknowledgement status
          </p>
        </div>
        {query.data && (
          <Badge tone={query.data.monitoringAcknowledgedAt ? 'emerald' : 'amber'}>
            {query.data.monitoringAcknowledgedAt
              ? `Acknowledged ${new Date(query.data.monitoringAcknowledgedAt).toLocaleDateString()}`
              : 'Acknowledgement Pending'}
          </Badge>
        )}
      </div>

      {query.data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-4 space-y-2 border-emerald-500/25">
            <div className="font-semibold text-emerald-300">What Tekzow Collects (Work Sessions Only)</div>
            <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
              {query.data.collected.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </Card>

          <Card className="p-4 space-y-2 border-rose-500/25">
            <div className="font-semibold text-rose-300">Strictly Never Collected</div>
            <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
              {query.data.neverCollected.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </Card>

          <Card className="p-4 md:col-span-2 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-[var(--text-secondary)]">
              <div>
                Retention: <strong>{query.data.policy.dataRetentionDays} days</strong> · Bucket:{' '}
                {query.data.policy.activityBucketSeconds}s · Idle Threshold:{' '}
                {query.data.policy.idleThresholdSeconds}s
              </div>
              <div>Accessible only to you and authorized organization administrators.</div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => ackMutation.mutate()}>
              <Eye className="h-3.5 w-3.5" /> Re-acknowledge Notice
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}

// 9. HELP & SUPPORT VIEW
export function SupportView() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState('CLOCK_IN_OUT');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');

  const query = useQuery({
    queryKey: ['emp-support'],
    queryFn: () =>
      desktopFetch<{
        organizationName: string;
        requests: Array<{
          id: string;
          category: string;
          subject: string;
          description: string;
          status: string;
          createdAt: string;
        }>;
      }>('/employee/support'),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      desktopFetch('/employee/support', {
        method: 'POST',
        body: JSON.stringify({ category, subject, description }),
      }),
    onSuccess: () => {
      toast.success('Support request submitted');
      setSubject('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['emp-support'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Unable to submit'),
  });

  return (
    <div className="space-y-5 animate-panel text-xs">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Help &amp; Support Center
        </h2>
        <p className="text-[var(--text-secondary)]">
          Troubleshooting guidance and support requests for {query.data?.organizationName ?? 'Tekzow'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 space-y-3">
          <div className="font-semibold">Common Guidance</div>
          <div className="space-y-2 text-[var(--text-secondary)]">
            <p>
              <strong>Clock-In Blocked?</strong> Verify your device is authorized under My Devices
              and you do not already have an open session.
            </p>
            <p>
              <strong>Offline Mode:</strong> Activity buckets are stored in AES-256-GCM encrypted
              local storage and automatically sync when connectivity returns.
            </p>
            <p>
              <strong>Inaccurate Session?</strong> Use Correction Requests to submit an explanation
              for administrator review.
            </p>
          </div>
          <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
            Tekzow Employee Desktop v1.0.0
          </div>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="font-semibold">Submit Support Request</div>
          <SelectInput
            className="w-full"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="CLOCK_IN_OUT">Clock In / Clock Out</option>
            <option value="DEVICE_REGISTRATION">Device Registration</option>
            <option value="OFFLINE_SYNC">Offline Synchronization</option>
            <option value="ATTENDANCE_CORRECTION">Attendance Correction</option>
            <option value="PRIVACY_QUESTION">Privacy Question</option>
            <option value="OTHER">Other</option>
          </SelectInput>
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (min 4 characters)"
          />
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
                  {r.category} · {new Date(r.createdAt).toLocaleString()}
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

// 10. SETTINGS & SYNC VIEW
export function SettingsView({
  dashboard,
  vault,
  online,
  pendingQueue,
  syncState,
  lastSyncError,
  onForceSync,
  onThemeChanged,
  onLogout,
}: {
  dashboard: DashboardPayload;
  vault: SecureAuthVault;
  online: boolean;
  pendingQueue: QueuedActivityBatch[];
  syncState: string;
  lastSyncError: string | null;
  onForceSync: () => Promise<void>;
  onThemeChanged: (theme: 'dark' | 'light') => void;
  onLogout: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(dashboard.employee.phone ?? '');
  const [theme, setTheme] = useState<'dark' | 'light'>(
    dashboard.employee.preferredTheme === 'light' ? 'light' : 'dark',
  );
  const [notifyCorrection, setNotifyCorrection] = useState(
    dashboard.employee.notifyOnCorrectionDecision,
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const saveProfile = useMutation({
    mutationFn: () =>
      desktopFetch('/employee/me', {
        method: 'PATCH',
        body: JSON.stringify({ phone: phone || null }),
      }),
    onSuccess: () => {
      toast.success('Profile updated');
      queryClient.invalidateQueries({ queryKey: ['emp-dashboard'] });
    },
  });

  const savePrefs = useMutation({
    mutationFn: (next: { preferredTheme: 'dark' | 'light'; notifyOnCorrectionDecision: boolean }) =>
      desktopFetch('/employee/settings', {
        method: 'PATCH',
        body: JSON.stringify(next),
      }),
    onSuccess: (_d, vars) => {
      onThemeChanged(vars.preferredTheme);
      toast.success('Preferences saved');
    },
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
      await desktopFetch('/auth/change-password', {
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
    <div className="space-y-5 animate-panel text-xs max-w-4xl">
      <div>
        <h2 className="text-base font-semibold">Profile, Preferences &amp; Sync Settings</h2>
        <p className="text-[var(--text-secondary)]">
          Manage permitted personal details, password, appearance, and offline sync diagnostics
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
              <label className="text-[11px] text-[var(--text-secondary)]">Contact Phone</label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <Button size="sm" onClick={() => saveProfile.mutate()}>
            Save Contact
          </Button>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="font-semibold">Application Preferences</div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Theme</label>
            <SelectInput
              className="w-full"
              value={theme}
              onChange={(e) => {
                const next = e.target.value as 'dark' | 'light';
                setTheme(next);
                savePrefs.mutate({
                  preferredTheme: next,
                  notifyOnCorrectionDecision: notifyCorrection,
                });
              }}
            >
              <option value="dark">Monolithic Dark (Default)</option>
              <option value="light">Clean Light</option>
            </SelectInput>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={notifyCorrection}
              onChange={(e) => {
                const next = e.target.checked;
                setNotifyCorrection(next);
                savePrefs.mutate({ preferredTheme: theme, notifyOnCorrectionDecision: next });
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

        <Card className="p-4 space-y-3">
          <div className="font-semibold">Offline Queue &amp; Sync Diagnostics</div>
          <div className="space-y-1 text-[var(--text-secondary)]">
            <div>
              Connectivity: <strong>{online ? 'Online' : 'Offline'}</strong> ({syncState})
            </div>
            <div>
              Waiting to sync: <strong className="font-mono">{pendingQueue.length} batches</strong>
            </div>
            <div className="font-mono text-[11px] truncate">Device: {vault.deviceName}</div>
            <div className="text-[11px] text-[var(--text-muted)]">Version: 1.0.0</div>
          </div>
          {lastSyncError && (
            <div className="rounded border border-rose-500/30 bg-rose-500/10 p-2 text-rose-300 flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{lastSyncError}</span>
            </div>
          )}
          <Button variant="secondary" size="sm" onClick={onForceSync}>
            <RefreshCw className="h-3.5 w-3.5" /> Sync Pending Records Now
          </Button>
        </Card>
      </div>
    </div>
  );
}
