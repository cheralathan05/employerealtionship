'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  List,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { useDateRange } from '@/components/admin-shell';
import { AdminLeaveAndManualPanel } from '@/components/workforce/AdminLeaveAndManualPanel';
import {
  CHART_AXIS_TICK,
  CHART_CURSOR_STYLE,
  CHART_GRID_PROPS,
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
  SkeletonRow,
  StatCard,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimeOnly, formatIstTimestamp, formatMinutes, formatSeconds } from '@/lib/format';

type AttendanceTab = 'live' | 'calendar' | 'leaves' | 'review' | 'reports' | 'settings';

interface ShiftDef {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  earlyDepartureGraceMinutes: number;
}

interface HolidayDef {
  date: string;
  name: string;
}

interface AttendanceConfig {
  shifts: ShiftDef[];
  defaultShiftId: string;
  graceMinutes: number;
  earlyDepartureGraceMinutes: number;
  weeklyOffDays: number[];
  holidays: HolidayDef[];
  employeeShiftMap: Record<string, string>;
}

interface LiveRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  assignedShift: ShiftDef;
  clockInAt: string | null;
  clockOutAt: string | null;
  hasOpenSession: boolean;
  sessionsCount: number;
  attendanceStatus:
    | 'PRESENT'
    | 'LATE'
    | 'ON_BREAK'
    | 'CLOCKED_OUT'
    | 'NOT_CLOCKED_IN'
    | 'ON_LEAVE'
    | 'ABSENT'
    | 'HOLIDAY'
    | 'WEEKLY_OFF'
    | 'NEEDS_REVIEW';
  activityStatus: 'ACTIVE' | 'IDLE' | 'ON_BREAK' | 'UNVERIFIED' | 'DISCONNECTED' | 'NOT_CLOCKED_IN';
  netWorkSeconds: number;
  activeSeconds: number;
  idleSeconds: number;
  breakSeconds: number;
  unverifiedSeconds: number;
  lateByMinutes: number;
  earlyByMinutes: number;
  needsReview: boolean;
  reviewReasons: string[];
  deviceName: string | null;
}

interface LiveResponse {
  date: string;
  timezone: string;
  holiday: HolidayDef | null;
  isWeeklyOff: boolean;
  summary: {
    totalEmployees: number;
    presentToday: number;
    notYetClockedIn: number;
    onBreak: number;
    clockedOut: number;
    onApprovedLeave: number;
    needsReview: number;
  };
  rows: LiveRow[];
  departments: string[];
  shifts: ShiftDef[];
  lastUpdatedAt: string;
}

interface CalendarResponse {
  month: string;
  timezone: string;
  dates: string[];
  employees: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    department: string;
    assignedShift: ShiftDef;
    days: Record<
      string,
      {
        status:
          | 'PRESENT'
          | 'LATE'
          | 'ABSENT'
          | 'APPROVED_LEAVE'
          | 'HOLIDAY'
          | 'WEEKLY_OFF'
          | 'PENDING_REVIEW'
          | 'UPCOMING';
        netWorkMinutes: number;
        activeMinutes: number;
        idleMinutes: number;
        breakMinutes: number;
        unverifiedMinutes: number;
        clockInAt: string | null;
        clockOutAt: string | null;
        hasCorrections: boolean;
      }
    >;
  }>;
}

interface TimelineResponse {
  date: string;
  timezone: string;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: string;
    designation: string;
    dailyTargetMinutes: number;
  };
  assignedShift: ShiftDef;
  sessions: Array<{
    id: string;
    clockInAt: string;
    clockOutAt: string | null;
    status: string;
    totalSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    hasDataQualityWarning: boolean;
    device: { deviceName: string; platform: string } | null;
    breaks: Array<{
      id: string;
      startedAt: string;
      endedAt: string | null;
      durationSeconds: number;
      note: string | null;
    }>;
    activityEvents: Array<{
      id: string;
      recordedAt: string;
      bucketSeconds: number;
      activeSeconds: number;
      idleSeconds: number;
      unclassifiedSeconds: number;
      keyboardCount: number;
      mouseClickCount: number;
    }>;
    corrections: Array<{
      id: string;
      status: string;
      reason: string;
      originalClockInAt: string;
      originalClockOutAt: string | null;
      correctedClockInAt: string | null;
      correctedClockOutAt: string | null;
      createdAt: string;
      reviewedAt: string | null;
      requestedBy: { fullName: string; email: string };
      approvedBy: { fullName: string; email: string } | null;
    }>;
  }>;
  issues: Array<{
    id: string;
    title: string;
    explanation: string;
    severity: string;
    status: string;
    detectedAt: string;
  }>;
}

interface ReviewQueueResponse {
  pendingCount: number;
  corrections: Array<{
    id: string;
    status: string;
    reason: string;
    originalClockInAt: string;
    originalClockOutAt: string | null;
    originalBreakSeconds: number;
    correctedClockInAt: string | null;
    correctedClockOutAt: string | null;
    correctedBreakSeconds: number | null;
    createdAt: string;
    reviewedAt: string | null;
    requestedBy: { fullName: string; email: string };
    approvedBy: { fullName: string; email: string } | null;
    session: {
      id: string;
      employee: { id: string; employeeCode: string; fullName: string; department: string };
    };
  }>;
  issues: Array<{
    id: string;
    issueType: string;
    severity: string;
    title: string;
    explanation: string;
    recommendedAction: string;
    detectedAt: string;
    employee: { id: string; employeeCode: string; fullName: string; department: string } | null;
  }>;
}

function attendanceTone(status: string): 'emerald' | 'amber' | 'rose' | 'cyan' | 'neutral' {
  if (status === 'PRESENT' || status === 'CLOCKED_OUT') return 'emerald';
  if (status === 'LATE' || status === 'ON_BREAK' || status === 'PENDING_REVIEW' || status === 'NEEDS_REVIEW')
    return 'amber';
  if (status === 'ABSENT') return 'rose';
  if (status === 'ON_LEAVE' || status === 'APPROVED_LEAVE' || status === 'HOLIDAY') return 'cyan';
  return 'neutral';
}

function activityTone(status: string): 'emerald' | 'amber' | 'rose' | 'cyan' | 'neutral' {
  if (status === 'ACTIVE') return 'emerald';
  if (status === 'IDLE') return 'amber';
  if (status === 'ON_BREAK') return 'cyan';
  if (status === 'DISCONNECTED' || status === 'UNVERIFIED') return 'rose';
  return 'neutral';
}

function calendarCellStyle(status: string): { bg: string; label: string } {
  switch (status) {
    case 'PRESENT':
      return { bg: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/40', label: 'P' };
    case 'LATE':
      return { bg: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40', label: 'L' };
    case 'ABSENT':
      return { bg: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/40', label: 'A' };
    case 'APPROVED_LEAVE':
      return { bg: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/40', label: 'LV' };
    case 'HOLIDAY':
      return { bg: 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/40', label: 'H' };
    case 'WEEKLY_OFF':
      return { bg: 'bg-slate-500/10 text-[var(--text-muted)] border-[var(--border-subtle)]', label: 'WO' };
    case 'PENDING_REVIEW':
      return { bg: 'bg-orange-500/20 text-orange-600 dark:text-orange-300 border-orange-500/50', label: 'PR' };
    default:
      return { bg: 'bg-transparent text-[var(--text-muted)] border-transparent', label: '·' };
  }
}

export default function AttendancePage() {
  const { from, to } = useDateRange();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<AttendanceTab>('live');
  const [liveDate, setLiveDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [department, setDepartment] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'net' | 'clockIn' | 'late'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [calendarMonth, setCalendarMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [timelineTarget, setTimelineTarget] = useState<{ employeeId: string; date: string } | null>(
    null,
  );

  // Review queue modal state
  const [reviewModal, setReviewModal] = useState<{
    id: string;
    decision: 'APPROVE' | 'REJECT';
    employeeName: string;
  } | null>(null);
  const [reviewReason, setReviewReason] = useState('');

  // Settings form state
  const [draftConfig, setDraftConfig] = useState<AttendanceConfig | null>(null);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');

  // 1. Live Attendance Query (keeps filters intact on refresh)
  const liveQuery = useQuery({
    queryKey: ['attendance-live', liveDate, department, shiftId, statusFilter, search],
    queryFn: () => {
      const p = new URLSearchParams({ date: liveDate });
      if (department) p.set('department', department);
      if (shiftId) p.set('shiftId', shiftId);
      if (statusFilter) p.set('status', statusFilter);
      if (search.trim()) p.set('search', search.trim());
      return apiFetch<LiveResponse>(`/attendance/live?${p.toString()}`);
    },
    refetchInterval: 15_000,
  });

  // 2. Calendar Query
  const calendarQuery = useQuery({
    queryKey: ['attendance-calendar', calendarMonth, department, shiftId, search],
    queryFn: () => {
      const p = new URLSearchParams({ month: calendarMonth });
      if (department) p.set('department', department);
      if (shiftId) p.set('shiftId', shiftId);
      if (search.trim()) p.set('search', search.trim());
      return apiFetch<CalendarResponse>(`/attendance/calendar?${p.toString()}`);
    },
    enabled: activeTab === 'calendar',
  });

  // 3. Review Queue Query
  const reviewQuery = useQuery({
    queryKey: ['attendance-review-queue'],
    queryFn: () => apiFetch<ReviewQueueResponse>('/attendance/review-queue'),
    refetchInterval: 30_000,
  });

  // 4. Reports Query
  const reportsQuery = useQuery({
    queryKey: ['attendance-reports', from, to, department],
    queryFn: () => {
      const p = new URLSearchParams({ from, to });
      if (department) p.set('department', department);
      return apiFetch<{
        records: Array<{
          id: string;
          date: string;
          employeeId: string;
          employeeCode: string;
          fullName: string;
          department: string;
          netWorkMinutes: number;
          activeMinutes: number;
          idleMinutes: number;
          breakMinutes: number;
          unclassifiedMinutes: number;
          targetMinutes: number;
          targetCompletionPct: number;
          attendanceState: string;
        }>;
        range: { from: string; to: string };
      }>(`/attendance?${p.toString()}`);
    },
    enabled: activeTab === 'reports',
  });

  // 5. Settings Query
  const settingsQuery = useQuery({
    queryKey: ['attendance-settings'],
    queryFn: async () => {
      const res = await apiFetch<{
        config: AttendanceConfig;
        employees: Array<{ id: string; employeeCode: string; fullName: string; department: string }>;
      }>('/attendance/settings');
      setDraftConfig(res.config);
      return res;
    },
    enabled: activeTab === 'settings',
  });

  // 6. Daily Timeline Modal Query
  const timelineQuery = useQuery({
    queryKey: ['attendance-timeline', timelineTarget?.employeeId, timelineTarget?.date],
    queryFn: () =>
      apiFetch<TimelineResponse>(
        `/attendance/timeline/${timelineTarget!.employeeId}/${timelineTarget!.date}`,
      ),
    enabled: Boolean(timelineTarget),
  });

  const decideMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/attendance/review-queue/${reviewModal!.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: reviewModal!.decision,
          reviewReason,
        }),
      }),
    onSuccess: () => {
      toast.success(
        reviewModal?.decision === 'APPROVE' ? 'Correction approved & audited' : 'Correction rejected',
      );
      setReviewModal(null);
      setReviewReason('');
      void queryClient.invalidateQueries({ queryKey: ['attendance-review-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-live'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-calendar'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  });

  const resolveIssueMutation = useMutation({
    mutationFn: (issueId: string) =>
      apiFetch(`/attendance/review-queue/issues/${issueId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ resolutionNote: 'Verified and resolved in Attendance Review Queue' }),
      }),
    onSuccess: () => {
      toast.success('Attendance issue resolved');
      void queryClient.invalidateQueries({ queryKey: ['attendance-review-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-live'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Resolve failed'),
  });

  const saveSettingsMutation = useMutation({
    mutationFn: (cfg: AttendanceConfig) =>
      apiFetch('/attendance/settings', {
        method: 'PATCH',
        body: JSON.stringify(cfg),
      }),
    onSuccess: () => {
      toast.success('Attendance shift, grace period, and holiday rules saved');
      void queryClient.invalidateQueries({ queryKey: ['attendance-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-live'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-calendar'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Save failed'),
  });

  const sortedRows = useMemo(() => {
    const list = [...(liveQuery.data?.rows ?? [])];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') cmp = a.fullName.localeCompare(b.fullName);
      else if (sortBy === 'net') cmp = a.netWorkSeconds - b.netWorkSeconds;
      else if (sortBy === 'late') cmp = a.lateByMinutes - b.lateByMinutes;
      else if (sortBy === 'clockIn') {
        cmp = (a.clockInAt ?? '').localeCompare(b.clockInAt ?? '');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [liveQuery.data?.rows, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const pagedRows = sortedRows.slice((page - 1) * pageSize, page * pageSize);

  const deptTrendData = useMemo(() => {
    const map = new Map<string, { department: string; netHours: number; activeHours: number; idleHours: number }>();
    for (const r of reportsQuery.data?.records ?? []) {
      const cur = map.get(r.department) ?? {
        department: r.department,
        netHours: 0,
        activeHours: 0,
        idleHours: 0,
      };
      cur.netHours = Math.round((cur.netHours + r.netWorkMinutes / 60) * 10) / 10;
      cur.activeHours = Math.round((cur.activeHours + r.activeMinutes / 60) * 10) / 10;
      cur.idleHours = Math.round((cur.idleHours + r.idleMinutes / 60) * 10) / 10;
      map.set(r.department, cur);
    }
    return Array.from(map.values());
  }, [reportsQuery.data?.records]);

  const handleExport = async (format: 'csv' | 'excel') => {
    try {
      const p = new URLSearchParams({ format, from, to });
      if (department) p.set('department', department);
      const res = await fetch(`/api/attendance/export?${p.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tekzow-attendance-${from}-to-${to}.${format === 'excel' ? 'xls' : 'csv'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Attendance ${format.toUpperCase()} exported`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setCalendarMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const toggleSort = (col: 'name' | 'net' | 'clockIn' | 'late') => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const summary = liveQuery.data?.summary;
  const pendingReviewCount = reviewQuery.data?.pendingCount ?? summary?.needsReview ?? 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <CalendarDays className="h-5 w-5 text-[#2563EB]" />
            <h1 className="font-display text-xl font-bold tracking-tight">Attendance</h1>
            {liveQuery.data?.holiday && (
              <Badge tone="cyan">Holiday: {liveQuery.data.holiday.name}</Badge>
            )}
            {liveQuery.data?.isWeeklyOff && !liveQuery.data?.holiday && (
              <Badge tone="neutral">Weekly Off</Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Authoritative attendance records kept separate from activity verification · Last updated:{' '}
            {liveQuery.data?.lastUpdatedAt ? formatIstTimeOnly(liveQuery.data.lastUpdatedAt) : '—'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-xs">
            {(
              [
                { id: 'live', label: 'Live Overview', icon: List },
                { id: 'calendar', label: 'Monthly Calendar', icon: CalendarDays },
                {
                  id: 'review',
                  label: `Review Queue${pendingReviewCount > 0 ? ` (${pendingReviewCount})` : ''}`,
                  icon: ShieldAlert,
                },
                { id: 'leaves', label: 'Leave & Manual Attendance', icon: UserCheck },
                { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
                { id: 'settings', label: 'Shifts & Rules', icon: Settings },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] text-white font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void liveQuery.refetch();
              void reviewQuery.refetch();
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* 1. LIVE ATTENDANCE OVERVIEW + TABLE */}
      {activeTab === 'live' && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {[
              {
                key: 'PRESENT_TODAY',
                label: 'Present Today',
                val: summary?.presentToday ?? 0,
                tone: 'emerald' as const,
                icon: <UserCheck className="h-4 w-4 text-emerald-500" />,
              },
              {
                key: 'NOT_CLOCKED_IN',
                label: 'Not Yet Clocked In',
                val: summary?.notYetClockedIn ?? 0,
                tone: 'amber' as const,
                icon: <Clock className="h-4 w-4 text-amber-500" />,
              },
              {
                key: 'ON_BREAK',
                label: 'On Break',
                val: summary?.onBreak ?? 0,
                tone: 'cyan' as const,
                icon: <Coffee className="h-4 w-4 text-cyan-500" />,
              },
              {
                key: 'CLOCKED_OUT',
                label: 'Clocked Out',
                val: summary?.clockedOut ?? 0,
                tone: 'emerald' as const,
                icon: <CheckCircle2 className="h-4 w-4 text-emerald-500" />,
              },
              {
                key: 'ON_LEAVE',
                label: 'On Approved Leave',
                val: summary?.onApprovedLeave ?? 0,
                tone: 'cyan' as const,
                icon: <CalendarDays className="h-4 w-4 text-cyan-500" />,
              },
              {
                key: 'NEEDS_REVIEW',
                label: 'Needs Review',
                val: summary?.needsReview ?? 0,
                tone: 'rose' as const,
                icon: <AlertTriangle className="h-4 w-4 text-rose-500" />,
              },
            ].map((c) => {
              const selected = statusFilter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter((prev) => (prev === c.key ? '' : c.key));
                    setPage(1);
                  }}
                  className={`text-left transition-transform hover:-translate-y-0.5 cursor-pointer rounded-xl ${
                    selected ? 'ring-2 ring-[#2563EB]' : ''
                  }`}
                >
                  <StatCard
                    label={c.label}
                    value={c.val}
                    sublabel={selected ? 'Filtered (click to clear)' : 'Click to filter'}
                    icon={c.icon}
                    accent={c.tone}
                  />
                </button>
              );
            })}
          </div>

          {/* Filter Toolbar */}
          <Card className="p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search employee name, ID, or department..."
                className="pl-8"
              />
            </div>

            <Input
              type="date"
              value={liveDate}
              onChange={(e) => {
                setLiveDate(e.target.value);
                setPage(1);
              }}
              className="w-40"
            />

            <SelectInput
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Departments</option>
              {(liveQuery.data?.departments ?? []).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </SelectInput>

            <SelectInput
              value={shiftId}
              onChange={(e) => {
                setShiftId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Shifts</option>
              {(liveQuery.data?.shifts ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.startTime}–{s.endTime})
                </option>
              ))}
            </SelectInput>

            <SelectInput
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="PRESENT_TODAY">Present Today</option>
              <option value="NOT_CLOCKED_IN">Not Yet Clocked In</option>
              <option value="LATE">Late Arrival</option>
              <option value="ON_BREAK">On Break</option>
              <option value="CLOCKED_OUT">Clocked Out</option>
              <option value="ON_LEAVE">On Approved Leave</option>
              <option value="NEEDS_REVIEW">Needs Review</option>
              <option value="ACTIVE">Activity: Active</option>
              <option value="IDLE">Activity: Idle</option>
              <option value="DISCONNECTED">Activity: Disconnected</option>
            </SelectInput>

            {(department || shiftId || statusFilter || search) && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDepartment('');
                  setShiftId('');
                  setStatusFilter('');
                  setSearch('');
                  setPage(1);
                }}
              >
                <Filter className="h-3.5 w-3.5" /> Clear
              </Button>
            )}
          </Card>

          {/* Live Employee Attendance Table */}
          {liveQuery.isError ? (
            <ErrorState
              message={
                liveQuery.error instanceof ApiError
                  ? liveQuery.error.message
                  : 'Failed to load live attendance'
              }
              onRetry={() => liveQuery.refetch()}
            />
          ) : liveQuery.isLoading ? (
            <Card>
              <SkeletonRow cols={9} />
              <SkeletonRow cols={9} />
            </Card>
          ) : pagedRows.length === 0 ? (
            <EmptyState
              title="No employees match the current filters"
              description="Adjust search, date, department, shift, or status filters."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-3 cursor-pointer" onClick={() => toggleSort('name')}>
                        Employee {sortBy === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="px-4 py-3">Department &amp; Shift</th>
                      <th className="px-4 py-3 cursor-pointer" onClick={() => toggleSort('clockIn')}>
                        Clock In / Out {sortBy === 'clockIn' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="px-4 py-3">Attendance</th>
                      <th className="px-4 py-3">Activity State</th>
                      <th className="px-4 py-3 cursor-pointer" onClick={() => toggleSort('net')}>
                        Net Work {sortBy === 'net' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="px-4 py-3">Active / Idle / Break / Unverified</th>
                      <th className="px-4 py-3 cursor-pointer" onClick={() => toggleSort('late')}>
                        Late / Early {sortBy === 'late' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                      </th>
                      <th className="px-4 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {pagedRows.map((r) => (
                      <tr
                        key={r.employeeId}
                        onClick={() => setTimelineTarget({ employeeId: r.employeeId, date: liveDate })}
                        className="hover:bg-[var(--bg-elevated)]/50 cursor-pointer"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--text-primary)]">{r.fullName}</div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)]">
                            {r.employeeCode}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{r.department}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {r.assignedShift.name} ({r.assignedShift.startTime}–{r.assignedShift.endTime})
                          </div>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {r.clockInAt ? formatIstTimeOnly(r.clockInAt) : '—'} →{' '}
                          {r.hasOpenSession ? 'Active' : r.clockOutAt ? formatIstTimeOnly(r.clockOutAt) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            <Badge tone={attendanceTone(r.attendanceStatus)}>
                              {r.attendanceStatus.replace(/_/g, ' ')}
                            </Badge>
                            {r.needsReview && <Badge tone="rose">Review</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={activityTone(r.activityStatus)}>
                            {r.activityStatus.replace(/_/g, ' ')}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                          {formatSeconds(r.netWorkSeconds)}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] tabular-nums">
                          <span className="text-emerald-500">{formatSeconds(r.activeSeconds)}</span> /{' '}
                          <span className="text-amber-500">{formatSeconds(r.idleSeconds)}</span> /{' '}
                          <span className="text-cyan-500">{formatSeconds(r.breakSeconds)}</span> /{' '}
                          <span className="text-rose-500">{formatSeconds(r.unverifiedSeconds)}</span>
                        </td>
                        <td className="px-4 py-3 text-[11px] tabular-nums">
                          {r.lateByMinutes > 0 && (
                            <span className="text-amber-500 font-medium">+{r.lateByMinutes}m late</span>
                          )}
                          {r.earlyByMinutes > 0 && (
                            <span className="text-rose-500 font-medium ml-1.5">
                              -{r.earlyByMinutes}m early
                            </span>
                          )}
                          {r.lateByMinutes === 0 && r.earlyByMinutes === 0 && 'On schedule'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTimelineTarget({ employeeId: r.employeeId, date: liveDate });
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" /> View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs">
                  <span className="text-[var(--text-muted)]">
                    Page {page} of {totalPages} ({sortedRows.length} employees)
                  </span>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {/* 2. MONTHLY ATTENDANCE CALENDAR */}
      {activeTab === 'calendar' && (() => {
        const [yr, mo] = calendarMonth.split('-').map(Number);
        const monthTitle =
          yr && mo
            ? new Date(Date.UTC(yr, mo - 1, 1)).toLocaleDateString('en-US', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })
            : calendarMonth;
        const now = new Date();
        const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
        const dates = calendarQuery.data?.dates ?? [];
        return (
          <Card className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="min-w-[140px] text-center text-sm font-bold text-[var(--text-primary)]">
                  {monthTitle}
                </span>
                <Button size="sm" variant="secondary" onClick={() => shiftMonth(1)} aria-label="Next month">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {[
                  { code: 'P', name: 'Present', dot: 'bg-emerald-500' },
                  { code: 'L', name: 'Late', dot: 'bg-amber-500' },
                  { code: 'A', name: 'Absent', dot: 'bg-rose-500' },
                  { code: 'LV', name: 'Leave', dot: 'bg-cyan-500' },
                  { code: 'H', name: 'Holiday', dot: 'bg-violet-500' },
                  { code: 'WO', name: 'Off', dot: 'bg-slate-400' },
                  { code: 'PR', name: 'Review', dot: 'bg-orange-500' },
                ].map((l) => (
                  <span
                    key={l.code}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-0.5 font-medium text-[var(--text-secondary)]"
                  >
                    <span className={`h-2 w-2 rounded-full ${l.dot}`} />
                    <span>{l.name}</span>
                    <span className="font-mono text-[10px] font-bold text-[var(--text-muted)]">
                      {l.code}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <div className="text-[11px] text-[var(--text-muted)]">
              Click any date cell to inspect that day&apos;s attendance timeline. Today is highlighted in blue.
            </div>

            {calendarQuery.isLoading ? (
              <SkeletonRow cols={8} />
            ) : calendarQuery.isError ? (
              <ErrorState message="Failed to load monthly calendar" onRetry={() => calendarQuery.refetch()} />
            ) : (calendarQuery.data?.employees ?? []).length === 0 ? (
              <EmptyState title="No employees found" description="Adjust filters to view calendar." />
            ) : (
              <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-xl">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)]">
                    <tr>
                      <th className="sticky left-0 z-20 bg-[var(--bg-canvas)] px-3 py-2 min-w-[160px] border-r border-[var(--border-subtle)] font-semibold text-[var(--text-secondary)]">
                        Employee
                      </th>
                      {dates.map((d) => {
                        const dt = new Date(`${d}T00:00:00.000Z`);
                        const dow = dt.getUTCDay();
                        const isWeekend = dow === 0 || dow === 6;
                        const isToday = d === todayKey;
                        return (
                          <th
                            key={d}
                            className={`px-0.5 py-1.5 text-center font-mono min-w-[28px] ${
                              isToday
                                ? 'bg-[#2563EB]/10 text-[#2563EB]'
                                : isWeekend
                                  ? 'bg-[var(--bg-elevated)]/60 text-[var(--text-muted)]'
                                  : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            <div className={`text-[10px] leading-tight ${isToday ? 'font-extrabold' : 'font-semibold'}`}>
                              {Number(d.slice(8))}
                            </div>
                            <div className="text-[9px] font-normal opacity-70">{DOW[dow]}</div>
                          </th>
                        );
                      })}
                      <th className="sticky right-0 z-20 bg-[var(--bg-canvas)] px-3 py-2 min-w-[100px] border-l border-[var(--border-subtle)] text-center font-semibold text-[var(--text-secondary)]">
                        Summary
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {(calendarQuery.data?.employees ?? []).map((emp) => {
                      let presentCount = 0;
                      let absentCount = 0;
                      let leaveCount = 0;
                      for (const d of dates) {
                        const s = emp.days[d]?.status;
                        if (s === 'PRESENT' || s === 'LATE') {
                          presentCount += 1;
                        } else if (s === 'ABSENT') {
                          absentCount += 1;
                        } else if (s === 'APPROVED_LEAVE') {
                          leaveCount += 1;
                        }
                      }
                      return (
                        <tr key={emp.employeeId} className="hover:bg-[var(--bg-elevated)]/30">
                          <td className="sticky left-0 z-10 bg-[var(--bg-surface)] px-3 py-2 border-r border-[var(--border-subtle)]">
                            <div className="font-semibold text-[var(--text-primary)] truncate max-w-[148px]">
                              {emp.fullName}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] truncate max-w-[148px]">
                              {emp.employeeCode} · {emp.department}
                            </div>
                          </td>
                          {dates.map((d) => {
                            const cell = emp.days[d];
                            const status = cell?.status ?? 'UPCOMING';
                            const st = calendarCellStyle(status);
                            const dt = new Date(`${d}T00:00:00.000Z`);
                            const isWeekend = dt.getUTCDay() === 0 || dt.getUTCDay() === 6;
                            const isToday = d === todayKey;
                            const readableStatus = status.replace(/_/g, ' ');
                            return (
                              <td
                                key={d}
                                className={`p-0.5 text-center ${
                                  isToday
                                    ? 'bg-[#2563EB]/10'
                                    : isWeekend
                                      ? 'bg-[var(--bg-elevated)]/40'
                                      : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  title={`${emp.fullName} · ${d}\nStatus: ${readableStatus}\nWorked: ${formatMinutes(cell?.netWorkMinutes ?? 0)}`}
                                  onClick={() => setTimelineTarget({ employeeId: emp.employeeId, date: d })}
                                  className={`w-6 h-6 rounded border font-mono text-[9px] font-bold cursor-pointer hover:scale-110 transition-transform ${
                                    isToday ? 'ring-2 ring-[#2563EB]/60 ' : ''
                                  }${st.bg}`}
                                >
                                  {st.label}
                                </button>
                              </td>
                            );
                          })}
                          <td className="sticky right-0 z-10 bg-[var(--bg-surface)] px-2.5 py-2 border-l border-[var(--border-subtle)] text-center tabular-nums whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold">
                              <span className="text-emerald-500" title="Present days">
                                {presentCount}P
                              </span>
                              <span className="text-rose-500" title="Absent days">
                                {absentCount}A
                              </span>
                              <span className="text-cyan-500" title="Leave days">
                                {leaveCount}LV
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        );
      })()}

      {/* 3. ATTENDANCE REVIEW QUEUE */}
      {activeTab === 'review' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="text-sm font-bold mb-3">Employee Correction Requests</h2>
            {reviewQuery.isLoading ? (
              <SkeletonRow cols={5} />
            ) : (reviewQuery.data?.corrections ?? []).length === 0 ? (
              <EmptyState
                title="No correction requests"
                description="Submitted employee attendance corrections will appear here for review."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3 py-2.5">Employee</th>
                      <th className="px-3 py-2.5">Original Record</th>
                      <th className="px-3 py-2.5">Requested Change</th>
                      <th className="px-3 py-2.5">Reason</th>
                      <th className="px-3 py-2.5">Status / Reviewer</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {(reviewQuery.data?.corrections ?? []).map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold">{c.session.employee.fullName}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {c.session.employee.employeeCode} · {c.session.employee.department}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          <div>In: {formatIstTimestamp(c.originalClockInAt)}</div>
                          <div>Out: {c.originalClockOutAt ? formatIstTimestamp(c.originalClockOutAt) : 'Open'}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          <div>In: {c.correctedClockInAt ? formatIstTimestamp(c.correctedClockInAt) : 'Unchanged'}</div>
                          <div>Out: {c.correctedClockOutAt ? formatIstTimestamp(c.correctedClockOutAt) : 'Unchanged'}</div>
                        </td>
                        <td className="px-3 py-2.5 max-w-xs">{c.reason}</td>
                        <td className="px-3 py-2.5">
                          <Badge tone={c.status === 'PENDING' ? 'amber' : c.status === 'APPLIED' ? 'emerald' : 'rose'}>
                            {c.status}
                          </Badge>
                          {c.approvedBy && (
                            <div className="text-[10px] text-[var(--text-muted)] mt-1">
                              By {c.approvedBy.fullName} · {c.reviewedAt ? formatIstTimestamp(c.reviewedAt) : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {c.status === 'PENDING' && (
                            <div className="inline-flex gap-1.5">
                              <Button
                                size="sm"
                                onClick={() =>
                                  setReviewModal({
                                    id: c.id,
                                    decision: 'APPROVE',
                                    employeeName: c.session.employee.fullName,
                                  })
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() =>
                                  setReviewModal({
                                    id: c.id,
                                    decision: 'REJECT',
                                    employeeName: c.session.employee.fullName,
                                  })
                                }
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-bold mb-3">Missed Clock-Outs, Overlaps &amp; Unverified Tracker Gaps</h2>
            {(reviewQuery.data?.issues ?? []).length === 0 ? (
              <EmptyState
                title="No open attendance anomalies"
                description="All missed clock-outs, overlaps, and unverified intervals have been reviewed."
              />
            ) : (
              <div className="space-y-2.5">
                {(reviewQuery.data?.issues ?? []).map((iss) => (
                  <div
                    key={iss.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="amber">{iss.severity}</Badge>
                        <span className="font-semibold">{iss.title}</span>
                        {iss.employee && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {iss.employee.fullName} ({iss.employee.employeeCode})
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">{iss.explanation}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resolveIssueMutation.isPending}
                      onClick={() => resolveIssueMutation.mutate(iss.id)}
                    >
                      Mark Reviewed
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 4. REPORTS & DEPARTMENT TRENDS */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold">Attendance Reports &amp; Department Trends</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Range: {from} to {to} · Reconciled from authoritative work sessions
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => handleExport('csv')}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
              <Button size="sm" onClick={() => handleExport('excel')}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
            </div>
          </Card>

          {deptTrendData.length > 0 && (
            <Card className="p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-3">
                Department Hours Breakdown
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={deptTrendData}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="department" tick={CHART_AXIS_TICK} />
                    <YAxis tick={CHART_AXIS_TICK} />
                    <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip />} />
                    <Bar dataKey="activeHours" name="Active (h)" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="idleHours" name="Idle (h)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Net Work</th>
                    <th className="px-4 py-3">Active / Idle / Unverified</th>
                    <th className="px-4 py-3">Break</th>
                    <th className="px-4 py-3">Target %</th>
                    <th className="px-4 py-3">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {(reportsQuery.data?.records ?? []).map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-mono">{r.date}</td>
                      <td className="px-4 py-2.5 font-medium">{r.fullName} ({r.employeeCode})</td>
                      <td className="px-4 py-2.5">{r.department}</td>
                      <td className="px-4 py-2.5 font-mono">{formatMinutes(r.netWorkMinutes)}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">
                        {formatMinutes(r.activeMinutes)} / {formatMinutes(r.idleMinutes)} /{' '}
                        {formatMinutes(r.unclassifiedMinutes)}
                      </td>
                      <td className="px-4 py-2.5 font-mono">{formatMinutes(r.breakMinutes)}</td>
                      <td className="px-4 py-2.5 font-mono">{r.targetCompletionPct}%</td>
                      <td className="px-4 py-2.5">
                        <Badge tone={attendanceTone(r.attendanceState)}>{r.attendanceState}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* 5. SHIFTS, GRACE PERIODS, WEEKLY OFF & HOLIDAYS */}
      {activeTab === 'leaves' && <AdminLeaveAndManualPanel />}

      {activeTab === 'settings' && draftConfig && (
        <div className="space-y-4">
          <Card className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold">Shifts &amp; Grace Period Configuration</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Configure work shifts, late arrival grace minutes, early departure thresholds, weekly days off, and holidays.
                </p>
              </div>
              <Button
                disabled={saveSettingsMutation.isPending}
                onClick={() => saveSettingsMutation.mutate(draftConfig)}
              >
                Save Attendance Rules
              </Button>
            </div>

            <div className="space-y-3">
              {draftConfig.shifts.map((sh, idx) => (
                <div
                  key={sh.id}
                  className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                >
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-[var(--text-muted)] mb-1">Shift Name</label>
                    <Input
                      value={sh.name}
                      onChange={(e) => {
                        const next = [...draftConfig.shifts];
                        next[idx] = { ...sh, name: e.target.value };
                        setDraftConfig({ ...draftConfig, shifts: next });
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)] mb-1">Start</label>
                    <Input
                      type="time"
                      value={sh.startTime}
                      onChange={(e) => {
                        const next = [...draftConfig.shifts];
                        next[idx] = { ...sh, startTime: e.target.value };
                        setDraftConfig({ ...draftConfig, shifts: next });
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)] mb-1">End</label>
                    <Input
                      type="time"
                      value={sh.endTime}
                      onChange={(e) => {
                        const next = [...draftConfig.shifts];
                        next[idx] = { ...sh, endTime: e.target.value };
                        setDraftConfig({ ...draftConfig, shifts: next });
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)] mb-1">Late Grace (m)</label>
                    <Input
                      type="number"
                      min={0}
                      max={180}
                      value={sh.graceMinutes}
                      onChange={(e) => {
                        const next = [...draftConfig.shifts];
                        next[idx] = { ...sh, graceMinutes: Number(e.target.value) || 0 };
                        setDraftConfig({ ...draftConfig, shifts: next });
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={draftConfig.defaultShiftId === sh.id ? 'primary' : 'secondary'}
                      onClick={() => setDraftConfig({ ...draftConfig, defaultShiftId: sh.id })}
                    >
                      {draftConfig.defaultShiftId === sh.id ? 'Default' : 'Set Default'}
                    </Button>
                    {draftConfig.shifts.length > 1 && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          const next = draftConfig.shifts.filter((s) => s.id !== sh.id);
                          setDraftConfig({
                            ...draftConfig,
                            shifts: next,
                            defaultShiftId:
                              draftConfig.defaultShiftId === sh.id ? next[0].id : draftConfig.defaultShiftId,
                          });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}

              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setDraftConfig({
                    ...draftConfig,
                    shifts: [
                      ...draftConfig.shifts,
                      {
                        id: `shift-${Date.now()}`,
                        name: 'Custom Shift',
                        startTime: '10:00',
                        endTime: '19:00',
                        graceMinutes: 15,
                        earlyDepartureGraceMinutes: 15,
                      },
                    ],
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Shift
              </Button>
            </div>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <h3 className="text-sm font-bold">Weekly Days Off</h3>
              <div className="flex flex-wrap gap-2">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, dayIdx) => {
                  const active = draftConfig.weeklyOffDays.includes(dayIdx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? draftConfig.weeklyOffDays.filter((d) => d !== dayIdx)
                          : [...draftConfig.weeklyOffDays, dayIdx].sort();
                        setDraftConfig({ ...draftConfig, weeklyOffDays: next });
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        active
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <h3 className="text-sm font-bold">Holidays</h3>
              <div className="flex gap-2">
                <Input
                  type="date"
                  value={newHolidayDate}
                  onChange={(e) => setNewHolidayDate(e.target.value)}
                  className="w-40"
                />
                <Input
                  value={newHolidayName}
                  onChange={(e) => setNewHolidayName(e.target.value)}
                  placeholder="Holiday name"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (!newHolidayDate || !newHolidayName.trim()) return;
                    setDraftConfig({
                      ...draftConfig,
                      holidays: [
                        ...draftConfig.holidays.filter((h) => h.date !== newHolidayDate),
                        { date: newHolidayDate, name: newHolidayName.trim() },
                      ].sort((a, b) => a.date.localeCompare(b.date)),
                    });
                    setNewHolidayDate('');
                    setNewHolidayName('');
                  }}
                >
                  Add
                </Button>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {draftConfig.holidays.map((h) => (
                  <div
                    key={h.date}
                    className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-2.5 py-1 text-xs"
                  >
                    <span>
                      <strong className="font-mono">{h.date}</strong> · {h.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftConfig({
                          ...draftConfig,
                          holidays: draftConfig.holidays.filter((x) => x.date !== h.date),
                        })
                      }
                      className="text-rose-500 hover:underline text-[11px] cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* DAILY TIMELINE MODAL */}
      <Modal
        open={Boolean(timelineTarget)}
        onClose={() => setTimelineTarget(null)}
        title={
          timelineQuery.data
            ? `${timelineQuery.data.employee.fullName} (${timelineQuery.data.employee.employeeCode}) · ${timelineQuery.data.date}`
            : 'Daily Attendance Timeline'
        }
        description={
          timelineQuery.data
            ? `${timelineQuery.data.employee.department} · Shift: ${timelineQuery.data.assignedShift.name} (${timelineQuery.data.assignedShift.startTime}–${timelineQuery.data.assignedShift.endTime})`
            : 'Loading timeline...'
        }
      >
        {timelineQuery.isLoading ? (
          <SkeletonRow cols={3} />
        ) : timelineQuery.isError ? (
          <ErrorState message="Could not load daily timeline" onRetry={() => timelineQuery.refetch()} />
        ) : !timelineQuery.data || timelineQuery.data.sessions.length === 0 ? (
          <EmptyState
            title="No sessions recorded on this date"
            description="No clock-in sessions were recorded for this employee on the selected date."
          />
        ) : (
          <div className="space-y-4 max-h-[70vh] overflow-y-auto text-xs">
            {timelineQuery.data.sessions.map((s) => (
              <div key={s.id} className="rounded-xl border border-[var(--border-subtle)] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono font-semibold">
                    {formatIstTimeOnly(s.clockInAt)} →{' '}
                    {s.clockOutAt ? formatIstTimeOnly(s.clockOutAt) : 'Active Session'}
                  </div>
                  <Badge tone={s.status === 'COMPLETED' ? 'emerald' : 'amber'}>{s.status}</Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono">
                  <div>Net: {formatSeconds(s.netWorkSeconds)}</div>
                  <div className="text-emerald-500">Active: {formatSeconds(s.activeSeconds)}</div>
                  <div className="text-amber-500">Idle: {formatSeconds(s.idleSeconds)}</div>
                  <div className="text-cyan-500">Break: {formatSeconds(s.breakSeconds)}</div>
                  <div className="text-rose-500">Unverified: {formatSeconds(s.unclassifiedSeconds)}</div>
                </div>
                {s.breaks.length > 0 && (
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    <strong>Breaks:</strong>{' '}
                    {s.breaks
                      .map(
                        (b) =>
                          `${formatIstTimeOnly(b.startedAt)}–${b.endedAt ? formatIstTimeOnly(b.endedAt) : 'Open'} (${formatSeconds(b.durationSeconds)})`,
                      )
                      .join(', ')}
                  </div>
                )}
                {s.corrections.length > 0 && (
                  <div className="border-t border-[var(--border-subtle)] pt-2 space-y-1 text-[11px]">
                    <strong>Correction History:</strong>
                    {s.corrections.map((c) => (
                      <div key={c.id} className="text-[var(--text-secondary)]">
                        [{c.status}] {c.reason} · Requested by {c.requestedBy.fullName}
                        {c.approvedBy ? ` · Reviewed by ${c.approvedBy.fullName}` : ''}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* CORRECTION DECISION MODAL */}
      <Modal
        open={Boolean(reviewModal)}
        onClose={() => setReviewModal(null)}
        title={
          reviewModal
            ? `${reviewModal.decision === 'APPROVE' ? 'Approve' : 'Reject'} Correction — ${reviewModal.employeeName}`
            : 'Review Correction'
        }
        description="Original session records are preserved and your decision will be recorded in the audit log."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Review Reason (required)
            </label>
            <Input
              value={reviewReason}
              onChange={(e) => setReviewReason(e.target.value)}
              placeholder="Enter approval or rejection reason..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReviewModal(null)}>
              Cancel
            </Button>
            <Button
              variant={reviewModal?.decision === 'REJECT' ? 'danger' : 'primary'}
              disabled={decideMutation.isPending || reviewReason.trim().length < 3}
              onClick={() => decideMutation.mutate()}
            >
              Confirm {reviewModal?.decision === 'APPROVE' ? 'Approval' : 'Rejection'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
