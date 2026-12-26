'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Archive,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileBarChart2,
  FileText,
  Layers,
  Loader2,
  ShieldCheck,
  Target,
  Users,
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
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Modal,
  SelectInput,
  SkeletonRow,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp, formatMinutes } from '@/lib/format';

type ReportType = 'daily' | 'weekly' | 'monthly' | 'activity' | 'attendance' | 'data-quality';
type TableSection = 'rows' | 'employees' | 'sessions' | 'teams' | 'goals_bonuses' | 'quality';

interface ReportResponse {
  reportId: string;
  type: string;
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
  totals: {
    totalMinutes: number;
    breakMinutes: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    keyboardCount: number;
    mouseClickCount: number;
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
    keyboardCount: number;
    mouseClickCount: number;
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
  weeklyBreakdown: Array<{
    weekLabel: string;
    employeesActive: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    avgCompletionPct: number;
  }>;
  monthlyBreakdown: Array<{
    month: string;
    employeesActive: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    avgCompletionPct: number;
  }>;
  departmentComparison: Array<{
    department: string;
    employeeCount: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    avgCompletionPct: number;
    completedGoals: number;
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
    overallTop: Array<{
      rank: number;
      employeeCode: string;
      fullName: string;
      score: number;
      activeMinutes: number;
      reasons: string;
    }>;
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

function fmtMoney(cents: number, currency = 'INR'): string {
  const upper = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat(upper === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${upper} ${(cents / 100).toFixed(2)}`;
  }
}

export default function ReportsPage() {
  const { from, to, setCustomRange } = useDateRange();
  const [reportType, setReportType] = useState<ReportType>('daily');
  const [department, setDepartment] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [tableSection, setTableSection] = useState<TableSection>('rows');
  const [pageIdx, setPageIdx] = useState(0);
  const pageSize = 25;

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

  const employeesQuery = useQuery({
    queryKey: ['reports-employees'],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; fullName: string; employeeCode: string; department: string }>;
        departments: string[];
      }>('/employees?limit=250'),
  });

  const params = new URLSearchParams({ from, to });
  if (department) params.set('department', department);
  if (employeeId) params.set('employeeId', employeeId);

  const reportQuery = useQuery({
    queryKey: ['reports', reportType, from, to, department, employeeId],
    queryFn: () => apiFetch<ReportResponse>(`/reports/${reportType}?${params.toString()}`),
  });

  const report = reportQuery.data;
  const rows = report?.rows ?? [];
  const paginatedRows = useMemo(
    () => rows.slice(pageIdx * pageSize, (pageIdx + 1) * pageSize),
    [rows, pageIdx],
  );
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));

  const exportUrl = (format: 'csv' | 'pdf' | 'excel', bundleZip = false) => {
    const p = new URLSearchParams({ type: reportType, from, to });
    if (department) p.set('department', department);
    if (employeeId) p.set('employeeId', employeeId);
    if (bundleZip) p.set('bundle', 'zip');
    return `/api/reports/export/${format}?${p.toString()}`;
  };

  const triggerDownload = async (mode: 'csv' | 'zip' | 'pdf' | 'excel') => {
    const label =
      mode === 'pdf'
        ? 'Corporate PDF'
        : mode === 'excel'
          ? 'Excel Workbook'
          : mode === 'zip'
            ? 'Complete CSV ZIP'
            : 'CSV';
    setExportState((s) => ({ ...s, busy: true, formatLabel: label, progressPct: 25 }));
    try {
      const url = mode === 'zip' ? exportUrl('csv', true) : exportUrl(mode, false);
      const res = await fetch(url, { credentials: 'include' });
      setExportState((s) => ({ ...s, progressPct: 70 }));
      if (!res.ok) {
        let msg = `Export failed (${res.status})`;
        try {
          const errJson = (await res.json()) as { message?: string };
          if (errJson.message) msg = errJson.message;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') ?? '';
      const fnameMatch = /filename="?([^"]+)"?/.exec(disp);
      const fallbackExt = mode === 'zip' ? 'zip' : mode === 'excel' ? 'xls' : mode;
      const filename =
        fnameMatch?.[1] ?? `tekzow-${reportType}-report-${from}-to-${to}.${fallbackExt}`;
      const reportId = res.headers.get('x-report-id') ?? report?.reportId ?? 'RPT';
      const countHeader = Number(res.headers.get('x-export-count') ?? rows.length);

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
        lastResult: { reportId, filename, count: countHeader, format: label },
      });
      toast.success(`${label} exported (${countHeader} record(s) · ${reportId})`);
    } catch (err) {
      setExportState((s) => ({ ...s, busy: false, progressPct: 0 }));
      toast.error(err instanceof Error ? err.message : 'Report export failed');
    }
  };

  const dailyChartData = useMemo(
    () =>
      [...(report?.dailyBreakdown ?? [])]
        .reverse()
        .slice(-14)
        .map((d) => ({
          date: d.date.slice(5),
          Active: d.activeMinutes,
          Idle: d.idleMinutes,
          Break: d.breakMinutes,
          TargetPct: d.avgCompletionPct,
        })),
    [report?.dailyBreakdown],
  );

  const deptChartData = useMemo(
    () =>
      (report?.departmentComparison ?? []).map((d) => ({
        department: d.department,
        NetMinutes: d.netWorkMinutes,
        AvgTargetPct: d.avgCompletionPct,
      })),
    [report?.departmentComparison],
  );

  const es = report?.executiveSummary;

  return (
    <div className="space-y-5">
      {/* Header & Export Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <FileBarChart2 className="h-5 w-5 text-[#2563EB]" />
            <h1 className="text-xl font-bold tracking-tight">Reports Center</h1>
            {report?.reportId && (
              <Badge tone="indigo">{report.reportId}</Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Generate corporate multi-page PDF analytics and structured CSV datasets directly from PostgreSQL ({from} to {to})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={!report}
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-3.5 w-3.5" /> Preview Report
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerDownload('csv')}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerDownload('excel')}
          >
            <Download className="h-3.5 w-3.5" /> Export Excel
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerDownload('zip')}
          >
            <Archive className="h-3.5 w-3.5" /> Export All CSV (ZIP)
          </Button>
          <Button
            size="sm"
            disabled={exportState.busy}
            onClick={() => triggerDownload('pdf')}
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

      {/* Export Progress & Completion Feedback */}
      {(exportState.busy || exportState.lastResult) && (
        <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] px-4 py-3 text-xs text-slate-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-slate-100 flex flex-wrap items-center justify-between gap-3">
          {exportState.busy ? (
            <div className="flex items-center gap-3 flex-1">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
              <span>
                Compiling <strong>{exportState.formatLabel}</strong> across all matching PostgreSQL records...
              </span>
              <div className="h-2 w-36 overflow-hidden rounded-full bg-blue-100 dark:bg-slate-800">
                <div
                  className="h-full bg-[#2563EB] transition-all"
                  style={{ width: `${exportState.progressPct}%` }}
                />
              </div>
            </div>
          ) : exportState.lastResult ? (
            <>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Exported <strong>{exportState.lastResult.filename}</strong> ({exportState.lastResult.count} records) · Ref:{' '}
                  <span className="font-mono text-[#2563EB] dark:text-blue-400">{exportState.lastResult.reportId}</span>
                </span>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">Logged in Audit History</span>
            </>
          ) : null}
        </div>
      )}

      {/* Report Category, Custom Date Range, Department & Employee Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex flex-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
            {(['daily', 'weekly', 'monthly', 'attendance', 'activity', 'data-quality'] as ReportType[]).map((t) => (
              <Button
                key={t}
                variant={reportType === t ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => {
                  setReportType(t);
                  setPageIdx(0);
                }}
              >
                {t === 'data-quality' ? 'Data Quality' : t.charAt(0).toUpperCase() + t.slice(1)}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[var(--text-muted)]">Range:</span>
            <input
              type="date"
              aria-label="Report start date"
              value={from}
              onChange={(e) => {
                if (e.target.value) setCustomRange(e.target.value, to);
                setPageIdx(0);
              }}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
            />
            <span className="text-[var(--text-muted)]">to</span>
            <input
              type="date"
              aria-label="Report end date"
              value={to}
              onChange={(e) => {
                if (e.target.value) setCustomRange(from, e.target.value);
                setPageIdx(0);
              }}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SelectInput
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPageIdx(0);
            }}
            className="max-w-xs"
          >
            <option value="">All Departments</option>
            {(employeesQuery.data?.departments ?? []).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </SelectInput>

          <SelectInput
            value={employeeId}
            onChange={(e) => {
              setEmployeeId(e.target.value);
              setPageIdx(0);
            }}
            className="max-w-xs"
          >
            <option value="">All Employees</option>
            {(employeesQuery.data?.items ?? []).map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.employeeCode})
              </option>
            ))}
          </SelectInput>

          {report && (
            <div className="ml-auto text-xs text-[var(--text-muted)] font-mono">
              {rows.length} daily records · {report.employeeDetails.length} employee(s) · {report.sessionsAndBreaks.length} session(s)
            </div>
          )}
        </div>
      </Card>

      {/* Executive Summary KPI Strip */}
      {es && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-slate-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-white shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
              <span>Employees / Attendance</span>
              <Users className="h-4 w-4" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tabular-nums">
              {es.totalEmployees} · {es.attendancePct}%
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">Active staff &amp; period compliance</div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Net Work / Breaks</span>
              <Clock className="h-4 w-4 text-[#2563EB]" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tabular-nums">
              {formatMinutes(es.totalWorkingMinutes)}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Breaks: {formatMinutes(es.totalBreakMinutes)}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Active / Idle Time</span>
              <Activity className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tabular-nums">
              {formatMinutes(es.totalActiveMinutes)} / {formatMinutes(es.totalIdleMinutes)}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Avg Productivity: {es.avgProductivityPct}%
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Goals &amp; Bonuses</span>
              <Target className="h-4 w-4 text-[#2563EB]" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tabular-nums">
              {es.completedTasks} / {es.completedTasks + es.pendingTasks}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Bonuses Paid: {fmtMoney(es.totalBonusesPaidCents, es.bonusCurrency)}
            </div>
          </div>
        </div>
      )}

      {/* Visual Analytics Strip */}
      {report && (dailyChartData.length > 0 || deptChartData.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Active vs Idle vs Break Time (Minutes)
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Date-wise activity classification included in PDF Visual Analytics
                </p>
              </div>
              <Badge tone="indigo">Live DB</Badge>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.2)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Active" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Idle" fill="#71717A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Break" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Department Net Work &amp; Target Completion
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Department comparison across matched scope
                </p>
              </div>
              <Badge tone="neutral">{deptChartData.length} Depts</Badge>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.2)" />
                  <XAxis dataKey="department" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="NetMinutes" name="Net Work (min)" fill="#0a0a0a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="AvgTargetPct" name="Avg Target %" fill="#2563EB" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      )}

      {/* Multi-Dataset Explorer Tabs */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['rows', `Daily Metrics (${rows.length})`],
                ['employees', `Employees (${report?.employeeDetails.length ?? 0})`],
                ['sessions', `Sessions & Breaks (${report?.sessionsAndBreaks.length ?? 0})`],
                ['teams', `Teams & Rankings (${report?.teamPerformance.length ?? 0})`],
                ['goals_bonuses', `Goals & Bonuses (${(report?.goalsRecords.length ?? 0) + (report?.bonusRecords.length ?? 0)})`],
                ['quality', `Data Quality (${report?.dataQualityIssues.length ?? 0})`],
              ] as Array<[TableSection, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTableSection(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tableSection === key
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {tableSection === 'rows' && rows.length > pageSize && (
            <div className="flex items-center gap-2 text-xs">
              <Button
                size="sm"
                variant="secondary"
                disabled={pageIdx === 0}
                onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
              >
                Prev
              </Button>
              <span className="font-mono">
                Page {pageIdx + 1} / {totalPages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={pageIdx + 1 >= totalPages}
                onClick={() => setPageIdx((p) => Math.min(totalPages - 1, p + 1))}
              >
                Next
              </Button>
            </div>
          )}
        </div>

        {reportQuery.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                reportQuery.error instanceof ApiError
                  ? reportQuery.error.message
                  : 'Failed to generate report'
              }
              onRetry={() => reportQuery.refetch()}
            />
          </div>
        ) : reportQuery.isLoading ? (
          <div>
            <SkeletonRow cols={6} />
            <SkeletonRow cols={6} />
          </div>
        ) : tableSection === 'rows' ? (
          rows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No report rows for this selection"
                description="Adjust your date range or filters to preview and export recorded workforce data."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Net Work</th>
                    <th className="px-4 py-3">Break</th>
                    <th className="px-4 py-3">Active / Idle</th>
                    <th className="px-4 py-3">Keys / Clicks</th>
                    <th className="px-4 py-3">Target %</th>
                    <th className="px-4 py-3">Quality</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {paginatedRows.map((r) => (
                    <tr key={`${r.date}-${r.employeeId}`} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="px-4 py-3 font-mono">{r.date}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.fullName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {r.employeeCode} · {r.department}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums font-medium">
                        {formatMinutes(r.netWorkMinutes)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{formatMinutes(r.breakMinutes)}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatMinutes(r.activeMinutes)} / {formatMinutes(r.idleMinutes)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {r.keyboardCount.toLocaleString()} / {r.mouseClickCount.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{r.completionPct}%</td>
                      <td className="px-4 py-3">
                        <Badge tone={r.hasDataQualityWarning ? 'amber' : 'emerald'}>
                          {r.hasDataQualityWarning ? 'Flagged' : 'Clean'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tableSection === 'employees' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Att %</th>
                  <th className="px-4 py-3">Net Work</th>
                  <th className="px-4 py-3">Active / Idle</th>
                  <th className="px-4 py-3">Breaks</th>
                  <th className="px-4 py-3">Goals</th>
                  <th className="px-4 py-3">Rank / Score</th>
                  <th className="px-4 py-3">Bonuses Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(report?.employeeDetails ?? []).map((e) => (
                  <tr key={e.employeeId}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{e.fullName}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {e.employeeCode} · {e.department} · {e.designation}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{e.attendancePct}%</td>
                    <td className="px-4 py-3 tabular-nums font-medium">{formatMinutes(e.netWorkMinutes)}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatMinutes(e.activeMinutes)} / {formatMinutes(e.idleMinutes)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatMinutes(e.breakMinutes)} ({e.breakCount})
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {e.completedGoals}/{e.completedGoals + e.pendingGoals}
                    </td>
                    <td className="px-4 py-3 tabular-nums font-semibold">
                      #{e.rankingPosition ?? '—'} · {e.productivityScore.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold">
                      {fmtMoney(e.bonusesPaidCents, es?.bonusCurrency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tableSection === 'sessions' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Clock In / Out</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Break Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(report?.sessionsAndBreaks ?? []).slice(0, 80).map((s) => (
                  <tr key={s.sessionId}>
                    <td className="px-4 py-3 font-mono">{s.date}</td>
                    <td className="px-4 py-3">
                      {s.employeeName} ({s.employeeCode})
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      {formatIstTimestamp(s.clockInAt)} →{' '}
                      {s.clockOutAt ? formatIstTimestamp(s.clockOutAt) : 'Active'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={s.status === 'CLOSED' ? 'emerald' : 'cyan'}>{s.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-[11px] text-[var(--text-secondary)]">
                      {s.breakDetails}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tableSection === 'teams' ? (
          <div className="p-4 grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-[var(--text-muted)]">
                Combined Team Leaderboard
              </h4>
              {(report?.teamPerformance ?? []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No teams configured.</p>
              ) : (
                <div className="space-y-2">
                  {report!.teamPerformance.map((t) => (
                    <div
                      key={t.teamName}
                      className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-bold">
                          #{t.rank} {t.teamName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">{t.memberNames}</div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-bold">{t.productivityScore.toFixed(1)}/100</div>
                        <div className="text-[10px] text-emerald-500">
                          {formatMinutes(t.combinedActiveMinutes)} active
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-[var(--text-muted)]">
                Overall Employee Ranking
              </h4>
              <div className="space-y-2">
                {(report?.rankings.overallTop ?? []).slice(0, 10).map((r) => (
                  <div
                    key={r.employeeCode}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold">#{r.rank} {r.fullName}</span>{' '}
                      <span className="text-[11px] text-[var(--text-muted)]">({r.employeeCode})</span>
                    </div>
                    <span className="font-mono font-bold text-[#2563EB]">{r.score.toFixed(1)}/100</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : tableSection === 'goals_bonuses' ? (
          <div className="p-4 grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-[var(--text-muted)]">
                Goals &amp; Milestones ({report?.goalsRecords.length ?? 0})
              </h4>
              <div className="space-y-2">
                {(report?.goalsRecords ?? []).slice(0, 20).map((g, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold">{g.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {g.employeeName} ({g.employeeCode})
                      </div>
                    </div>
                    <Badge tone={g.status === 'COMPLETED' ? 'emerald' : 'amber'}>{g.status}</Badge>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-[var(--text-muted)]">
                Bonus Transactions ({report?.bonusRecords.length ?? 0})
              </h4>
              <div className="space-y-2">
                {(report?.bonusRecords ?? []).slice(0, 20).map((b) => (
                  <div
                    key={b.transactionCode}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold">
                        {b.employeeName} · {b.category}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {b.transactionCode}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-bold">{fmtMoney(b.amountCents, b.currency)}</div>
                      <Badge tone={b.paymentStatus === 'PAID' ? 'emerald' : 'danger'}>
                        {b.paymentStatus}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-2">
            {(report?.dataQualityIssues ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No telemetry anomalies or data quality issues detected in this scope.
              </p>
            ) : (
              report!.dataQualityIssues.map((dq, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-semibold">
                      {dq.employeeName} ({dq.employeeCode}) — {dq.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{dq.description}</div>
                  </div>
                  <Badge tone="amber">{dq.severity}</Badge>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {/* Pre-Export Corporate Report Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Corporate Report Preview — ${report?.reportId ?? ''}`}
        description="Verify cover metadata, executive KPIs, and dataset coverage prior to downloading PDF or CSV."
      >
        {report && (
          <div className="space-y-4 text-xs max-h-[72vh] overflow-y-auto pr-1">
            <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-slate-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-white space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                Cover Page Specification
              </div>
              <div className="text-base font-bold">{report.organizationName}</div>
              <div className="text-xs text-[var(--text-secondary)]">{report.reportTitle}</div>
              <div className="grid grid-cols-2 gap-2 pt-2 text-[11px] text-[var(--text-secondary)] border-t border-blue-200/70 dark:border-blue-500/20">
                <div>Range: {report.range.from} to {report.range.to}</div>
                <div>Generated By: {report.generatedByAdmin.name}</div>
                <div>Department: {report.filters.department ?? 'All Departments'}</div>
                <div>Employee: {report.filters.employeeLabel ?? 'All Employees'}</div>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
                Executive Summary (Included in PDF Page 2)
              </div>
              <p className="text-[var(--text-secondary)]">{report.executiveSummary.narrativeSummary}</p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 font-bold">
                <Layers className="h-4 w-4 text-[#2563EB]" />
                Datasets Included in Complete Export
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>• Employee Summaries: <strong>{report.employeeDetails.length}</strong></div>
                <div>• Daily Activity Rows: <strong>{report.rows.length}</strong></div>
                <div>• Sessions &amp; Breaks: <strong>{report.sessionsAndBreaks.length}</strong></div>
                <div>• Teams &amp; Rankings: <strong>{report.teamPerformance.length} / {report.rankings.overallTop.length}</strong></div>
                <div>• Goals &amp; Milestones: <strong>{report.goalsRecords.length}</strong></div>
                <div>• Bonus Transactions: <strong>{report.bonusRecords.length}</strong></div>
                <div>• Data Quality Flags: <strong>{report.dataQualityIssues.length}</strong></div>
                <div>• Vector Charts: <strong>4 Visual Graphs</strong></div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(false)}>
                Close
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPreviewOpen(false);
                  triggerDownload('zip');
                }}
              >
                <Archive className="h-3.5 w-3.5" /> Export All CSV (ZIP)
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setPreviewOpen(false);
                  triggerDownload('pdf');
                }}
              >
                <FileText className="h-3.5 w-3.5" /> Export Corporate PDF
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
