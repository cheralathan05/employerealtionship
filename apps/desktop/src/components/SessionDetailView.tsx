import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMinutesAsHoursMinutes, formatSecondsAsClock } from '@tekzow/shared';
import {
  AlertTriangle,
  ArrowLeft,
  Battery,
  CheckCircle2,
  Coffee,
  Cpu,
  Download,
  FileCheck2,
  FileText,
  HardDrive,
  Laptop,
  Printer,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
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
import { desktopFetch, desktopFetchBlob } from '../lib/desktop-api';
import { Badge, Button, Card, EmptyState, ErrorState } from './ui';

type TimelineCategory =
  | 'ALL'
  | 'ATTENDANCE'
  | 'BREAK'
  | 'ACTIVITY'
  | 'SYSTEM'
  | 'SYNC'
  | 'AUDIT';

interface SessionOverviewResponse {
  sessionId: string;
  readableRef: string;
  sessionDate: string;
  timezone: string;
  status: string;
  derivedStatusLabel: string;
  isOngoing: boolean;
  snapshotAt: string;
  clockInAt: string;
  clockOutAt: string | null;
  lastHeartbeatAt: string | null;
  employee: {
    id: string;
    fullName: string;
    employeeCode: string;
    department: string | null;
    designation: string | null;
  };
  device: {
    id: string;
    deviceName: string;
    platform: string;
    osVersion: string | null;
    appVersion: string | null;
    status: string;
    lastSyncAt: string | null;
    lastActiveApp: string | null;
  } | null;
  calculations: {
    elapsedSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    dailyTargetMinutes: number;
    targetCompletionPct: number;
  };
  aggregates: {
    keyboardCount: number;
    mouseClickCount: number;
    mouseMovementCount: number;
    mouseScrollCount: number;
    breaksCount: number;
    activityBucketsCount: number;
  };
  policy: {
    idleThresholdMinutes: number;
    bucketSeconds: number;
    heartbeatIntervalSeconds: number;
  };
  dataQualityFlags: string[];
  hasDataQualityWarning: boolean;
  generatedReports: Array<{
    id: string;
    reportRef: string;
    reportType: string;
    status: string;
    filename: string;
    pageCount: number | null;
    byteLength: number | null;
    timezone: string;
    isSnapshot: boolean;
    generatedAt: string;
  }>;
}

interface TimelineEventItem {
  id: string;
  timestamp: string;
  endTimestamp: string | null;
  durationSeconds: number | null;
  category: Exclude<TimelineCategory, 'ALL'>;
  eventType: string;
  title: string;
  status: string;
  source: string;
  explanation: string;
}

interface TimelineResponse {
  sessionId: string;
  totalCount: number;
  filteredCount: number;
  events: TimelineEventItem[];
}

interface SessionActivityResponse {
  sessionId: string;
  keyboard: {
    totalCount: number;
    firstInteractionAt: string | null;
    lastInteractionAt: string | null;
  };
  mouse: {
    clickCount: number;
    scrollCount: number;
    movementCount: number;
  };
  minuteSeries: Array<{
    timestamp: string;
    keyboardCount: number;
    mouseClickCount: number;
    mouseScrollCount: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
  }>;
  topApps: Array<{
    appName: string;
    seconds: number;
  }>;
}

interface SessionBreaksResponse {
  sessionId: string;
  totalBreaks: number;
  totalBreakSeconds: number;
  averageCompletedBreakSeconds: number;
  items: Array<{
    id: string;
    reference: string;
    startedAt: string;
    endedAt: string | null;
    durationSeconds: number;
    status: string;
    recoveryClosed: boolean;
    note: string;
  }>;
}

interface SessionDeviceResponse {
  sessionId: string;
  device: {
    id: string;
    deviceName: string;
    platform: string;
    osVersion: string | null;
    status: string;
    powerStatus: string | null;
    monitorCount: number | null;
    hardwareInventory: {
      hostname: string | null;
      manufacturer: string | null;
      model: string | null;
      windowsEdition: string | null;
      windowsBuild: string | null;
      cpuModel: string | null;
      logicalProcessors: number | null;
      ramTotalMb: number | null;
      displayCount: number | null;
      primaryResolution: string | null;
      activeInterface: string | null;
    } | null;
    capabilities: Array<{
      capability: string;
      status: string;
    }>;
  } | null;
  latestTelemetry: {
    batteryPercent: number | null;
    isCharging: boolean | null;
    powerStatus: string | null;
    activeInterface: string | null;
    backendLatencyMs: number | null;
  } | null;
}

interface SessionTelemetryResponse {
  sessionId: string;
  interval: '1m' | '5m' | '15m';
  totalRawSamples: number;
  gapsCount: number;
  samples: Array<{
    timestamp: string;
    cpuUsagePct: number | null;
    ramUsagePct: number | null;
    batteryPercent: number | null;
  }>;
}

interface SessionDataQualityResponse {
  sessionId: string;
  reliabilityState: string;
  monitoringAvailabilityPct: number;
  missingTelemetryIntervals: number;
  issues: Array<{
    id: string;
    issueType: string;
    status: string;
    description: string;
  }>;
}

interface SessionAuditResponse {
  sessionId: string;
  corrections: Array<{
    id: string;
    source: string;
    requestType?: string;
    status: string;
    reason: string;
    reviewerNote?: string | null;
    originalClockInAt: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    createdAt: string;
  }>;
}

function fmtTimestamp(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

function fmtTimeOnly(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(d);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function statusTone(status: string): 'emerald' | 'cyan' | 'amber' | 'rose' | 'neutral' {
  if (status === 'COMPLETED' || status === 'VERIFIED' || status === 'READY') return 'emerald';
  if (status === 'ACTIVE' || status === 'OPEN') return 'cyan';
  if (status === 'INCOMPLETE' || status === 'DELAYED' || status === 'PENDING') return 'amber';
  if (status === 'INTERRUPTED' || status === 'REQUIRES_REVIEW' || status === 'UNAVAILABLE' || status === 'FAILED') {
    return 'rose';
  }
  return 'neutral';
}

export function SessionDetailView({
  sessionId,
  onClose,
}: {
  sessionId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [timelineCategory, setTimelineCategory] = useState<TimelineCategory>('ALL');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [expandedBreakId, setExpandedBreakId] = useState<string | null>(null);
  const [telemetryInterval, setTelemetryInterval] = useState<'1m' | '5m' | '15m'>('1m');
  const [pdfState, setPdfState] = useState<{ status: 'IDLE' | 'GENERATING' | 'READY' | 'FAILED'; message?: string }>({
    status: 'IDLE',
  });
  const [tickNow, setTickNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const overviewQuery = useQuery({
    queryKey: ['desktop-session-overview', sessionId],
    queryFn: () => desktopFetch<SessionOverviewResponse>(`/employee/sessions/${sessionId}`),
    refetchInterval: (q) => (q.state.data?.isOngoing ? 15_000 : false),
  });

  const isOngoing = overviewQuery.data?.isOngoing ?? false;

  useEffect(() => {
    if (!isOngoing) return;
    const id = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isOngoing]);

  const timelineQuery = useQuery({
    queryKey: ['desktop-session-timeline', sessionId, timelineCategory],
    queryFn: () =>
      desktopFetch<TimelineResponse>(
        `/employee/sessions/${sessionId}/timeline${timelineCategory === 'ALL' ? '' : `?category=${timelineCategory}`}`,
      ),
    refetchInterval: isOngoing ? 15_000 : false,
  });

  const activityQuery = useQuery({
    queryKey: ['desktop-session-activity', sessionId],
    queryFn: () => desktopFetch<SessionActivityResponse>(`/employee/sessions/${sessionId}/activity`),
    refetchInterval: isOngoing ? 15_000 : false,
  });

  const breaksQuery = useQuery({
    queryKey: ['desktop-session-breaks', sessionId],
    queryFn: () => desktopFetch<SessionBreaksResponse>(`/employee/sessions/${sessionId}/breaks`),
    refetchInterval: isOngoing ? 15_000 : false,
  });

  const deviceQuery = useQuery({
    queryKey: ['desktop-session-device', sessionId],
    queryFn: () => desktopFetch<SessionDeviceResponse>(`/employee/sessions/${sessionId}/device`),
    refetchInterval: isOngoing ? 30_000 : false,
  });

  const telemetryQuery = useQuery({
    queryKey: ['desktop-session-telemetry', sessionId, telemetryInterval],
    queryFn: () =>
      desktopFetch<SessionTelemetryResponse>(
        `/employee/sessions/${sessionId}/telemetry?interval=${telemetryInterval}`,
      ),
    refetchInterval: isOngoing ? 30_000 : false,
  });

  const dqQuery = useQuery({
    queryKey: ['desktop-session-dq', sessionId],
    queryFn: () => desktopFetch<SessionDataQualityResponse>(`/employee/sessions/${sessionId}/data-quality`),
    refetchInterval: isOngoing ? 30_000 : false,
  });

  const auditQuery = useQuery({
    queryKey: ['desktop-session-audit', sessionId],
    queryFn: () => desktopFetch<SessionAuditResponse>(`/employee/sessions/${sessionId}/audit`),
  });

  const liveElapsedDelta = useMemo(() => {
    if (!overviewQuery.data?.isOngoing) return 0;
    const snap = new Date(overviewQuery.data.snapshotAt).getTime();
    return Math.max(0, Math.floor((tickNow - snap) / 1000));
  }, [overviewQuery.data, tickNow]);

  const overview = overviewQuery.data;
  const elapsedSeconds = (overview?.calculations.elapsedSeconds ?? 0) + liveElapsedDelta;
  const breakSeconds = overview?.calculations.breakSeconds ?? 0;
  const netWorkSeconds = Math.max(0, elapsedSeconds - breakSeconds);

  const selectedEvent = useMemo(
    () => timelineQuery.data?.events.find((e) => e.id === selectedEventId) ?? null,
    [timelineQuery.data, selectedEventId],
  );

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['desktop-session-overview', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-timeline', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-activity', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-breaks', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-device', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-telemetry', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-dq', sessionId] }),
      qc.invalidateQueries({ queryKey: ['desktop-session-audit', sessionId] }),
    ]);
    toast.success('Session telemetry refreshed.');
  };

  const handleGenerateAndDownloadPdf = async () => {
    try {
      setPdfState({ status: 'GENERATING', message: 'Generating 7-page PDF report...' });
      const created = await desktopFetch<{
        id: string;
        reportRef: string;
        status: string;
        filename: string;
        pageCount: number;
      }>(`/employee/sessions/${sessionId}/reports/pdf`, { method: 'POST' });

      if (created.status !== 'READY') {
        throw new Error(`Report generation status: ${created.status}`);
      }

      const { blob, filename } = await desktopFetchBlob(`/employee/reports/${created.id}/download`);
      triggerBlobDownload(blob, filename ?? created.filename);
      setPdfState({
        status: 'READY',
        message: `${created.reportRef} (${created.pageCount} pages) downloaded`,
      });
      toast.success(`7-page PDF downloaded (${created.reportRef}).`);
      await qc.invalidateQueries({ queryKey: ['desktop-session-overview', sessionId] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'PDF download failed';
      setPdfState({ status: 'FAILED', message: msg });
      toast.error(msg);
    }
  };

  const handleDownloadExistingPdf = async (reportId: string, fallbackName: string) => {
    try {
      const { blob, filename } = await desktopFetchBlob(`/employee/reports/${reportId}/download`);
      triggerBlobDownload(blob, filename ?? fallbackName);
      toast.success('Downloaded PDF report.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed');
    }
  };

  const handleCsvExport = async (type: 'activity' | 'attendance') => {
    try {
      const { blob, filename } = await desktopFetchBlob(`/employee/sessions/${sessionId}/export/${type}`);
      triggerBlobDownload(blob, filename ?? `tekzow-session-${type}.csv`);
      toast.success(`Exported ${type} CSV.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    }
  };

  if (overviewQuery.isLoading) {
    return (
      <Card className="p-6 text-xs text-[var(--text-secondary)]">
        Loading Session Timeline &amp; Breakdown...
      </Card>
    );
  }

  if (overviewQuery.isError || !overview) {
    return (
      <Card className="p-6 space-y-4">
        <ErrorState
          message={
            overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : 'Unable to load session details.'
          }
          onRetry={() => overviewQuery.refetch()}
        />
        <Button variant="secondary" size="sm" onClick={onClose}>
          Back to Sessions
        </Button>
      </Card>
    );
  }

  const activeSec = overview.calculations.activeSeconds;
  const idleSec = overview.calculations.idleSeconds;
  const unclassSec = overview.calculations.unclassifiedSeconds;
  const sumSec = Math.max(1, activeSec + idleSec + unclassSec);
  const activePct = Math.round((activeSec / sumSec) * 100);
  const idlePct = Math.round((idleSec / sumSec) * 100);
  const unclassPct = Math.max(0, 100 - activePct - idlePct);

  const hw = deviceQuery.data?.device?.hardwareInventory;
  const latestTel = deviceQuery.data?.latestTelemetry;
  const dq = dqQuery.data;

  const minuteData = (activityQuery.data?.minuteSeries ?? []).map((m) => ({
    time: fmtTimeOnly(m.timestamp, overview.timezone),
    keys: m.keyboardCount,
    clicks: m.mouseClickCount,
    scrolls: m.mouseScrollCount,
    activeMin: Number((m.activeSeconds / 60).toFixed(2)),
    idleMin: Number((m.idleSeconds / 60).toFixed(2)),
    unclassifiedMin: Number((m.unclassifiedSeconds / 60).toFixed(2)),
  }));

  const telData = (telemetryQuery.data?.samples ?? []).map((s) => ({
    time: fmtTimeOnly(s.timestamp, overview.timezone),
    cpu: s.cpuUsagePct ?? null,
    ram: s.ramUsagePct ?? null,
    battery: s.batteryPercent ?? null,
  }));

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <Card className="p-5 border-cyan-500/25">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[#2563EB] dark:text-blue-300 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sessions
              </button>
              <Badge tone="cyan" className="font-mono">
                {overview.readableRef}
              </Badge>
              <Badge tone={statusTone(overview.status)}>{overview.derivedStatusLabel}</Badge>
              {overview.isOngoing && <Badge tone="amber">LIVE SNAPSHOT</Badge>}
            </div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Session Timeline &amp; Breakdown
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {overview.employee.employeeCode} · {overview.employee.fullName}
              {overview.device ? ` · ${overview.device.deviceName}` : ''} · {overview.sessionDate}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={pdfState.status === 'GENERATING'}
              onClick={handleGenerateAndDownloadPdf}
            >
              <FileText className="h-3.5 w-3.5" />
              {pdfState.status === 'GENERATING' ? 'Generating...' : 'Download Session PDF'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleCsvExport('activity')}>
              <Download className="h-3.5 w-3.5" /> Activity CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleCsvExport('attendance')}>
              <Download className="h-3.5 w-3.5" /> Attendance CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
            <Button variant="ghost" size="sm" onClick={refreshAll}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Esc
            </Button>
          </div>
        </div>

        {pdfState.status !== 'IDLE' && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
            <FileCheck2 className="h-3.5 w-3.5 text-[#2563EB] dark:text-blue-400" />
            <span>
              PDF Status: <strong>{pdfState.status}</strong> — {pdfState.message}
            </span>
          </div>
        )}

        {overview.generatedReports.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {overview.generatedReports.map((rpt) => (
              <button
                key={rpt.id}
                type="button"
                onClick={() => handleDownloadExistingPdf(rpt.id, rpt.filename)}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs hover:border-[#2563EB]/45 cursor-pointer"
              >
                <FileText className="h-3 w-3 text-[#2563EB] dark:text-blue-400" />
                <span className="font-mono">{rpt.reportRef}</span>
                {rpt.isSnapshot && <Badge tone="amber">Snapshot</Badge>}
                <Download className="h-3 w-3 text-[#2563EB] dark:text-blue-400" />
              </button>
            ))}
          </div>
        )}
      </Card>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Card className="p-3.5 text-xs">
          <div className="text-[var(--text-muted)]">Clock In</div>
          <div className="font-semibold mt-1">{fmtTimestamp(overview.clockInAt, overview.timezone)}</div>
        </Card>
        <Card className="p-3.5 text-xs">
          <div className="text-[var(--text-muted)]">Clock Out</div>
          <div className="font-semibold mt-1">
            {overview.clockOutAt ? fmtTimestamp(overview.clockOutAt, overview.timezone) : 'Active (Live)'}
          </div>
        </Card>
        <Card className="p-3.5 text-xs">
          <div className="text-[var(--text-muted)]">Elapsed = Out − In</div>
          <div className="text-base font-mono font-semibold mt-1">{formatSecondsAsClock(elapsedSeconds)}</div>
        </Card>
        <Card className="p-3.5 text-xs">
          <div className="text-[var(--text-muted)]">Net = Elapsed − Break</div>
          <div className="text-base font-mono font-semibold text-[#2563EB] dark:text-blue-300 mt-1">
            {formatSecondsAsClock(netWorkSeconds)}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">
            {overview.calculations.targetCompletionPct}% of{' '}
            {formatMinutesAsHoursMinutes(overview.calculations.dailyTargetMinutes)}
          </div>
        </Card>
        <Card className="p-3.5 text-xs">
          <div className="text-[var(--text-muted)]">Breaks ({overview.aggregates.breaksCount})</div>
          <div className="text-base font-mono font-semibold text-amber-300 mt-1">
            {formatSecondsAsClock(breakSeconds)}
          </div>
        </Card>
        <Card className="p-3.5 text-xs">
          <div className="text-[var(--text-muted)]">Reliability</div>
          <div className="mt-1">
            <Badge tone={statusTone(dq?.reliabilityState ?? 'VERIFIED')}>
              {dq?.reliabilityState ?? 'Checking'}
            </Badge>
          </div>
        </Card>
      </div>

      {/* Classification & Input Breakdown */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Activity Breakdown &amp; Input Counts</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              60-second buckets · {overview.policy.idleThresholdMinutes}m idle threshold · Privacy-safe aggregates
            </p>
          </div>
          <div className="text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded px-3 py-1.5">
            {overview.aggregates.keyboardCount} keys · {overview.aggregates.mouseClickCount} clicks ·{' '}
            {overview.aggregates.mouseScrollCount} scrolls
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden flex">
          <div className="bg-emerald-500" style={{ width: `${activePct}%` }} />
          <div className="bg-amber-400" style={{ width: `${idlePct}%` }} />
          <div className="bg-indigo-400" style={{ width: `${unclassPct}%` }} />
        </div>

        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded border border-emerald-500/20 bg-emerald-500/5 p-2.5 flex justify-between">
            <span className="text-emerald-300 font-medium">Active ({activePct}%)</span>
            <span className="font-mono">{formatSecondsAsClock(activeSec)}</span>
          </div>
          <div className="rounded border border-amber-500/20 bg-amber-500/5 p-2.5 flex justify-between">
            <span className="text-amber-300 font-medium">Idle ({idlePct}%)</span>
            <span className="font-mono">{formatSecondsAsClock(idleSec)}</span>
          </div>
          <div className="rounded border border-indigo-500/20 bg-indigo-500/5 p-2.5 flex justify-between">
            <span className="text-indigo-300 font-medium">Unclassified ({unclassPct}%)</span>
            <span className="font-mono">{formatSecondsAsClock(unclassSec)}</span>
          </div>
        </div>

        {minuteData.length > 0 ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={minuteData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} />
                  <YAxis stroke="#94a3b8" fontSize={10} />
                  <Tooltip />
                  <Bar dataKey="keys" name="Keys" fill="#22d3ee" />
                  <Line type="monotone" dataKey="clicks" name="Clicks" stroke="#34d399" />
                  <Line type="monotone" dataKey="scrolls" name="Scrolls" stroke="#fbbf24" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={minuteData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} />
                  <YAxis stroke="#94a3b8" fontSize={10} />
                  <Tooltip />
                  <Bar dataKey="activeMin" name="Active (m)" stackId="a" fill="#10b981" />
                  <Bar dataKey="idleMin" name="Idle (m)" stackId="a" fill="#f59e0b" />
                  <Bar dataKey="unclassifiedMin" name="Unclassified (m)" stackId="a" fill="#818cf8" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <EmptyState
            title="No minute activity buckets recorded"
            description="Activity graphs populate as 60-second telemetry buckets arrive."
          />
        )}
      </Card>

      {/* Interactive Chronological Timeline */}
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            Interactive Chronological Timeline ({timelineQuery.data?.filteredCount ?? 0} events)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'ATTENDANCE', 'BREAK', 'ACTIVITY', 'SYSTEM', 'AUDIT'] as TimelineCategory[]).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTimelineCategory(cat)}
                  className={`rounded px-2.5 py-1 text-[11px] border cursor-pointer ${
                    timelineCategory === cat
                      ? 'border-cyan-500/60 bg-[#2563EB]/15 text-cyan-200'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  }`}
                >
                  {cat}
                </button>
              ),
            )}
          </div>
        </div>

        {(timelineQuery.data?.events.length ?? 0) === 0 ? (
          <EmptyState title="No matching events" description="Select ALL to view all recorded events." />
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {timelineQuery.data!.events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEventId(ev.id)}
                  className={`w-full text-left rounded border px-3 py-2 text-xs flex items-center justify-between cursor-pointer ${
                    selectedEventId === ev.id
                      ? 'border-cyan-500/60 bg-blue-50 dark:bg-blue-500/10'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Badge tone={statusTone(ev.status)}>{ev.category}</Badge>
                    <span className="truncate font-medium">{ev.title}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                    {fmtTimeOnly(ev.timestamp, overview.timezone)}
                  </span>
                </button>
              ))}
            </div>
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1.5">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Event Inspector</div>
              {selectedEvent ? (
                <>
                  <div className="font-semibold">{selectedEvent.title}</div>
                  <p className="text-[var(--text-secondary)]">{selectedEvent.explanation}</p>
                  <div className="font-mono text-[11px] pt-1 border-t border-[var(--border-subtle)]">
                    <div>Start: {fmtTimestamp(selectedEvent.timestamp, overview.timezone)}</div>
                    <div>Source: {selectedEvent.source}</div>
                  </div>
                </>
              ) : (
                <p className="text-[var(--text-muted)]">Click an event on the timeline to inspect details.</p>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Breaks + Device Hardware */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Coffee className="h-4 w-4 text-amber-400" />
            Breaks ({breaksQuery.data?.totalBreaks ?? 0})
          </h3>
          {(breaksQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No breaks in this session" description="Break intervals appear here when logged." />
          ) : (
            <div className="space-y-2 text-xs">
              {breaksQuery.data!.items.map((b) => (
                <div key={b.id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedBreakId(expandedBreakId === b.id ? null : b.id)}
                    className="w-full flex justify-between cursor-pointer"
                  >
                    <span className="font-mono text-[#2563EB] dark:text-blue-300">{b.reference}</span>
                    <span className="font-mono">{formatSecondsAsClock(b.durationSeconds)}</span>
                  </button>
                  {expandedBreakId === b.id && (
                    <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                      <div>Start: {fmtTimestamp(b.startedAt, overview.timezone)}</div>
                      <div>End: {b.endedAt ? fmtTimestamp(b.endedAt, overview.timezone) : 'Open'}</div>
                      <div>Note: {b.note}</div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3 text-xs">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Laptop className="h-4 w-4 text-[#2563EB] dark:text-blue-400" />
            Workstation &amp; Hardware Telemetry
          </h3>
          {deviceQuery.data?.device ? (
            <div className="grid grid-cols-2 gap-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div>
                <div className="text-[var(--text-muted)]">Machine</div>
                <div className="font-medium">
                  {hw?.hostname ?? deviceQuery.data.device.deviceName} · {hw?.model ?? 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">CPU / RAM</div>
                <div className="font-medium">
                  {hw?.cpuModel ?? 'N/A'} · {hw?.ramTotalMb ? `${Math.round(hw.ramTotalMb / 1024)} GB` : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Battery</div>
                <div className="font-medium flex items-center gap-1">
                  <Battery className="h-3.5 w-3.5 text-emerald-400" />
                  {latestTel?.batteryPercent != null ? `${latestTel.batteryPercent}%` : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Network</div>
                <div className="font-medium flex items-center gap-1">
                  <Wifi className="h-3.5 w-3.5 text-[#2563EB] dark:text-blue-400" />
                  {latestTel?.activeInterface ?? hw?.activeInterface ?? 'Unknown'}
                </div>
              </div>
            </div>
          ) : (
            <EmptyState title="No hardware metadata" description="Device info is unavailable for this session." />
          )}
        </Card>
      </div>

      {/* Telemetry Time Series */}
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#2563EB] dark:text-blue-400" />
            CPU / RAM / Battery Samples ({telemetryQuery.data?.totalRawSamples ?? 0})
          </h3>
          <div className="flex gap-1.5">
            {(['1m', '5m', '15m'] as const).map((iv) => (
              <button
                key={iv}
                type="button"
                onClick={() => setTelemetryInterval(iv)}
                className={`rounded px-2.5 py-1 text-[11px] border cursor-pointer ${
                  telemetryInterval === iv
                    ? 'border-cyan-500/60 bg-[#2563EB]/15 text-cyan-200'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                }`}
              >
                {iv}
              </button>
            ))}
          </div>
        </div>
        {telData.length > 0 ? (
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={telData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} />
                <YAxis stroke="#94a3b8" fontSize={10} domain={[0, 100]} />
                <Tooltip />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#22d3ee" fill="#22d3ee22" />
                <Area type="monotone" dataKey="ram" name="RAM %" stroke="#818cf8" fill="#818cf822" />
                <Area type="monotone" dataKey="battery" name="Battery %" stroke="#10b981" fill="#10b98118" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            title="No telemetry samples"
            description="Hardware utilization samples are never fabricated when not reported."
          />
        )}
      </Card>

      {/* DQ & Audit */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Data Quality ({dq?.monitoringAvailabilityPct ?? 100}% availability)
            </h3>
            <Badge tone={statusTone(dq?.reliabilityState ?? 'VERIFIED')}>
              {dq?.reliabilityState ?? 'VERIFIED'}
            </Badge>
          </div>
          {(dq?.issues.length ?? 0) === 0 ? (
            <div className="flex items-center gap-2 text-emerald-300 bg-emerald-500/5 border border-emerald-500/20 rounded p-2.5">
              <CheckCircle2 className="h-4 w-4" />
              No data quality anomalies recorded.
            </div>
          ) : (
            dq!.issues.map((i) => (
              <div key={i.id} className="rounded border border-amber-500/25 bg-amber-500/5 p-2.5">
                <div className="font-medium text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {i.issueType} ({i.status})
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">{i.description}</p>
              </div>
            ))
          )}
        </Card>

        <Card className="p-5 space-y-2 text-xs">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#2563EB] dark:text-blue-400" />
            Correction &amp; Audit History
          </h3>
          {(auditQuery.data?.corrections.length ?? 0) === 0 &&
          (auditQuery.data?.auditLogs.length ?? 0) === 0 ? (
            <EmptyState title="No corrections or audit entries" description="Original timestamps are intact." />
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {(auditQuery.data?.corrections ?? []).map((c) => (
                <div key={c.id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                  <div className="flex justify-between font-medium">
                    <span>{c.source}</span>
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </div>
                  <p className="text-[var(--text-secondary)]">{c.reason}</p>
                </div>
              ))}
              {(auditQuery.data?.auditLogs ?? []).map((a) => (
                <div key={a.id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 flex justify-between">
                  <span className="font-mono">{a.action}</span>
                  <span className="text-[var(--text-muted)]">{fmtTimestamp(a.createdAt, overview.timezone)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
