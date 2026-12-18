'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMinutesAsHoursMinutes, formatSecondsAsClock } from '@tekzow/shared';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Battery,
  CheckCircle2,
  Clock,
  Coffee,
  Cpu,
  Download,
  FileCheck2,
  FileText,
  HardDrive,
  Laptop,
  Monitor,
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
import {
  CHART_AXIS_TICK,
  CHART_CURSOR_STYLE,
  CHART_GRID_PROPS,
  ChartGradients,
  ChartTooltip,
} from '@/components/ui/chart-theme';
import { Badge, Button, Card, EmptyState, ErrorState } from '@/components/ui/primitives';
import { apiFetch, apiFetchBlob } from '@/lib/api';
import { formatIstTimeOnly, formatIstTimestamp } from '@/lib/format';

export type TimelineCategory =
  | 'ALL'
  | 'ATTENDANCE'
  | 'BREAK'
  | 'ACTIVITY'
  | 'SYSTEM'
  | 'SYNC'
  | 'AUDIT';

export interface SessionOverviewResponse {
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

export interface TimelineEventItem {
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
  details?: Record<string, unknown>;
}

interface TimelineResponse {
  sessionId: string;
  totalCount: number;
  filteredCount: number;
  events: TimelineEventItem[];
}

interface SessionActivityResponse {
  sessionId: string;
  deviceName: string | null;
  collectionAvailable: boolean;
  monitoringGapsCount: number;
  keyboard: {
    totalCount: number;
    firstInteractionAt: string | null;
    lastInteractionAt: string | null;
  };
  mouse: {
    clickCount: number;
    scrollCount: number;
    movementCount: number;
    firstInteractionAt: string | null;
    lastInteractionAt: string | null;
  };
  durations: {
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    elapsedSeconds: number;
  };
  minuteSeries: Array<{
    timestamp: string;
    keyboardCount: number;
    mouseClickCount: number;
    mouseScrollCount: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    isDeviceLocked: boolean;
    permissionLost: boolean;
    batteryPercent: number | null;
    monitorCount: number | null;
  }>;
  hourlyBreakdown: Array<{
    hourLabel: string;
    keyboardCount: number;
    mouseClicks: number;
    mouseScrolls: number;
    activeMinutes: number;
    idleMinutes: number;
    unclassifiedMinutes: number;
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
    index: number;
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
    appVersion: string | null;
    status: string;
    registeredAt: string;
    lastSyncAt: string | null;
    lastSeenAt: string | null;
    lastHeartbeatAt: string | null;
    lastClockDriftMs: number | null;
    powerStatus: string | null;
    batteryPercent: number | null;
    monitorCount: number | null;
    systemUptimeSeconds: number | null;
    permissionState: string | null;
    hardwareInventory: {
      hostname: string | null;
      manufacturer: string | null;
      model: string | null;
      windowsEdition: string | null;
      windowsVersion: string | null;
      windowsBuild: string | null;
      architecture: string | null;
      cpuManufacturer: string | null;
      cpuModel: string | null;
      cpuCores: number | null;
      logicalProcessors: number | null;
      ramTotalMb: number | null;
      displayCount: number | null;
      primaryResolution: string | null;
      refreshRateHz: number | null;
      batteryPresent: boolean | null;
      activeInterface: string | null;
      appVersion: string | null;
      source: string | null;
    } | null;
    capabilities: Array<{
      capability: string;
      status: string;
      detail: string | null;
      checkedAt: string;
    }>;
  } | null;
  latestTelemetry: {
    collectedAt: string;
    cpuUsagePct: number | null;
    ramTotalMb: number | null;
    ramAvailableMb: number | null;
    ramUsedMb: number | null;
    ramUsagePct: number | null;
    batteryPresent: boolean | null;
    batteryPercent: number | null;
    isCharging: boolean | null;
    acConnected: boolean | null;
    powerStatus: string | null;
    displayCount: number | null;
    primaryResolution: string | null;
    networkConnected: boolean | null;
    internetReachable: boolean | null;
    activeInterface: string | null;
    connectionType: string | null;
    backendLatencyMs: number | null;
    clockDriftMs: number | null;
    activeAppName: string | null;
    status: string;
    source: string;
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
    ramUsedMb: number | null;
    ramTotalMb: number | null;
    batteryPercent: number | null;
    isCharging: boolean | null;
    powerStatus: string | null;
    networkConnected: boolean | null;
    internetReachable: boolean | null;
    backendLatencyMs: number | null;
    clockDriftMs: number | null;
    displayCount: number | null;
    isScreenLocked: boolean | null;
    isDisplaySleeping: boolean | null;
    activeAppName: string | null;
    status: string;
  }>;
}

interface SessionDataQualityResponse {
  sessionId: string;
  reliabilityState: string;
  elapsedSeconds: number;
  classifiedSeconds: number;
  unclassifiedSeconds: number;
  monitoringAvailabilityPct: number;
  missingTelemetryIntervals: number;
  failedSyncCount: number;
  lastCollectionAt: string | null;
  lastServerAckAt: string | null;
  flags: string[];
  issues: Array<{
    id: string;
    issueType: string;
    severity: string;
    status: string;
    description: string;
    detectedAt: string;
    resolvedAt: string | null;
    resolutionNote: string | null;
  }>;
  correctionStatus: string;
}

interface SessionAuditResponse {
  sessionId: string;
  corrections: Array<{
    id: string;
    source: 'REQUEST' | 'ADMIN_CORRECTION';
    requestType?: string;
    status: string;
    reason: string;
    reviewerNote?: string | null;
    originalClockInAt: string;
    originalClockOutAt: string | null;
    requestedClockInAt?: string | null;
    requestedClockOutAt?: string | null;
    correctedClockInAt?: string | null;
    correctedClockOutAt?: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    createdAt: string;
    metadata: Record<string, unknown> | null;
  }>;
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

export function SessionDetailExperience({
  sessionId,
  onClose,
  closeLabel = 'Esc',
  backLabel = 'Back to Sessions',
  onRequestCorrection,
}: {
  sessionId: string;
  onClose?: () => void;
  closeLabel?: string;
  backLabel?: string;
  onRequestCorrection?: (sessionId: string) => void;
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
      if (e.key === 'Escape' && onClose) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const overviewQuery = useQuery({
    queryKey: ['emp-session-overview', sessionId],
    queryFn: () => apiFetch<SessionOverviewResponse>(`/employee/sessions/${sessionId}`),
    refetchInterval: (q) => (q.state.data?.isOngoing ? 15_000 : false),
  });

  const isOngoing = overviewQuery.data?.isOngoing ?? false;

  useEffect(() => {
    if (!isOngoing) return;
    const id = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isOngoing]);

  const timelineQuery = useQuery({
    queryKey: ['emp-session-timeline', sessionId, timelineCategory],
    queryFn: () =>
      apiFetch<TimelineResponse>(
        `/employee/sessions/${sessionId}/timeline${timelineCategory === 'ALL' ? '' : `?category=${timelineCategory}`}`,
      ),
    refetchInterval: isOngoing ? 15_000 : false,
  });

  const activityQuery = useQuery({
    queryKey: ['emp-session-activity', sessionId],
    queryFn: () => apiFetch<SessionActivityResponse>(`/employee/sessions/${sessionId}/activity`),
    refetchInterval: isOngoing ? 15_000 : false,
  });

  const breaksQuery = useQuery({
    queryKey: ['emp-session-breaks', sessionId],
    queryFn: () => apiFetch<SessionBreaksResponse>(`/employee/sessions/${sessionId}/breaks`),
    refetchInterval: isOngoing ? 15_000 : false,
  });

  const deviceQuery = useQuery({
    queryKey: ['emp-session-device', sessionId],
    queryFn: () => apiFetch<SessionDeviceResponse>(`/employee/sessions/${sessionId}/device`),
    refetchInterval: isOngoing ? 30_000 : false,
  });

  const telemetryQuery = useQuery({
    queryKey: ['emp-session-telemetry', sessionId, telemetryInterval],
    queryFn: () =>
      apiFetch<SessionTelemetryResponse>(
        `/employee/sessions/${sessionId}/telemetry?interval=${telemetryInterval}`,
      ),
    refetchInterval: isOngoing ? 30_000 : false,
  });

  const dataQualityQuery = useQuery({
    queryKey: ['emp-session-dq', sessionId],
    queryFn: () => apiFetch<SessionDataQualityResponse>(`/employee/sessions/${sessionId}/data-quality`),
    refetchInterval: isOngoing ? 30_000 : false,
  });

  const auditQuery = useQuery({
    queryKey: ['emp-session-audit', sessionId],
    queryFn: () => apiFetch<SessionAuditResponse>(`/employee/sessions/${sessionId}/audit`),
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
      qc.invalidateQueries({ queryKey: ['emp-session-overview', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-timeline', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-activity', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-breaks', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-device', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-telemetry', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-dq', sessionId] }),
      qc.invalidateQueries({ queryKey: ['emp-session-audit', sessionId] }),
    ]);
    toast.success('Session telemetry refreshed from PostgreSQL.');
  };

  const handleGenerateAndDownloadPdf = async () => {
    try {
      setPdfState({ status: 'GENERATING', message: 'Compiling 7-page PDF report...' });
      const created = await apiFetch<{
        id: string;
        reportRef: string;
        status: string;
        filename: string;
        pageCount: number;
      }>(`/employee/sessions/${sessionId}/reports/pdf`, { method: 'POST' });

      if (created.status !== 'READY') {
        throw new Error(`Report generation returned status ${created.status}`);
      }

      const { blob, filename } = await apiFetchBlob(`/employee/reports/${created.id}/download`);
      triggerBlobDownload(blob, filename ?? created.filename);
      setPdfState({
        status: 'READY',
        message: `${created.reportRef} (${created.pageCount} pages) downloaded`,
      });
      toast.success(`7-page Session PDF ready (${created.reportRef}).`);
      await qc.invalidateQueries({ queryKey: ['emp-session-overview', sessionId] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'PDF generation failed';
      setPdfState({ status: 'FAILED', message: msg });
      toast.error(msg);
    }
  };

  const handleDownloadExistingPdf = async (reportId: string, fallbackName: string) => {
    try {
      const { blob, filename } = await apiFetchBlob(`/employee/reports/${reportId}/download`);
      triggerBlobDownload(blob, filename ?? fallbackName);
      toast.success('Downloaded persisted PDF report.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed');
    }
  };

  const handleCsvExport = async (type: 'activity' | 'attendance') => {
    try {
      const { blob, filename } = await apiFetchBlob(`/employee/sessions/${sessionId}/export/${type}`);
      triggerBlobDownload(blob, filename ?? `tekzow-session-${type}.csv`);
      toast.success(`Exported ${type} CSV.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'CSV export failed');
    }
  };

  if (overviewQuery.isLoading) {
    return (
      <Card className="p-6 space-y-4">
        <div className="h-6 w-64 rounded bg-slate-800 animate-pulse" />
        <div className="grid gap-3 md:grid-cols-3">
          <div className="h-20 rounded bg-slate-900 animate-pulse" />
          <div className="h-20 rounded bg-slate-900 animate-pulse" />
          <div className="h-20 rounded bg-slate-900 animate-pulse" />
        </div>
        <div className="h-56 rounded bg-slate-900 animate-pulse" />
      </Card>
    );
  }

  if (overviewQuery.isError || !overview) {
    return (
      <Card className="p-6">
        <ErrorState
          message={
            overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : 'Unable to load session details.'
          }
          onRetry={() => overviewQuery.refetch()}
        />
        {onClose && (
          <div className="mt-4">
            <Button variant="secondary" size="sm" onClick={onClose}>
              {backLabel}
            </Button>
          </div>
        )}
      </Card>
    );
  }

  const activeSec = overview.calculations.activeSeconds;
  const idleSec = overview.calculations.idleSeconds;
  const unclassSec = overview.calculations.unclassifiedSeconds;
  const classifiedSum = Math.max(1, activeSec + idleSec + unclassSec);
  const activePct = Math.round((activeSec / classifiedSum) * 100);
  const idlePct = Math.round((idleSec / classifiedSum) * 100);
  const unclassPct = Math.max(0, 100 - activePct - idlePct);

  const hw = deviceQuery.data?.device?.hardwareInventory;
  const latestTel = deviceQuery.data?.latestTelemetry;
  const dq = dataQualityQuery.data;

  const minuteChartData = (activityQuery.data?.minuteSeries ?? []).map((m) => ({
    time: formatIstTimeOnly(m.timestamp, overview.timezone),
    keys: m.keyboardCount,
    clicks: m.mouseClickCount,
    scrolls: m.mouseScrollCount,
    activeMin: Number((m.activeSeconds / 60).toFixed(2)),
    idleMin: Number((m.idleSeconds / 60).toFixed(2)),
    unclassifiedMin: Number((m.unclassifiedSeconds / 60).toFixed(2)),
  }));

  const telemetryChartData = (telemetryQuery.data?.samples ?? []).map((s) => ({
    time: formatIstTimeOnly(s.timestamp, overview.timezone),
    cpu: s.cpuUsagePct ?? null,
    ram: s.ramUsagePct ?? null,
    battery: s.batteryPercent ?? null,
    latency: s.backendLatencyMs ?? null,
  }));

  return (
    <div className="space-y-5 print:space-y-3" data-testid="session-detail-experience">
      {/* Header & Primary Action Bar */}
      <Card className="p-5 border-cyan-500/25 bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-cyan-300 print:hidden cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {backLabel}
                </button>
              )}
              <Badge tone="cyan" className="font-mono">
                {overview.readableRef}
              </Badge>
              <Badge tone={statusTone(overview.status)}>{overview.derivedStatusLabel}</Badge>
              {overview.isOngoing && (
                <Badge tone="amber">LIVE SNAPSHOT</Badge>
              )}
              <Badge tone="neutral">{overview.timezone}</Badge>
            </div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              Session Timeline &amp; Breakdown
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {overview.employee.employeeCode} · {overview.employee.fullName}
              {overview.employee.department ? ` · ${overview.employee.department}` : ''}
              {overview.device ? ` · Device: ${overview.device.deviceName}` : ''} · Date:{' '}
              {overview.sessionDate}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="primary"
              size="sm"
              disabled={pdfState.status === 'GENERATING'}
              onClick={handleGenerateAndDownloadPdf}
            >
              <FileText className="h-3.5 w-3.5" />
              {pdfState.status === 'GENERATING' ? 'Generating PDF...' : 'Download Session PDF'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleCsvExport('activity')}>
              <Download className="h-3.5 w-3.5" />
              Activity CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleCsvExport('attendance')}>
              <Download className="h-3.5 w-3.5" />
              Attendance CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print Report
            </Button>
            {onRequestCorrection && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRequestCorrection(overview.sessionId)}
              >
                Correction
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={refreshAll} title="Refresh telemetry">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            {onClose && (
              <Button variant="ghost" size="sm" onClick={onClose}>
                {closeLabel}
              </Button>
            )}
          </div>
        </div>

        {pdfState.status !== 'IDLE' && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs print:hidden">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <FileCheck2 className="h-3.5 w-3.5 text-cyan-400" />
              PDF Export Status: <strong className="text-[var(--text-primary)]">{pdfState.status}</strong> —{' '}
              {pdfState.message}
            </span>
          </div>
        )}

        {/* Persisted PDF Report History */}
        {overview.generatedReports.length > 0 && (
          <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Persisted 7-Page Session PDF Reports ({overview.generatedReports.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {overview.generatedReports.map((rpt) => (
                <button
                  key={rpt.id}
                  type="button"
                  onClick={() => handleDownloadExistingPdf(rpt.id, rpt.filename)}
                  className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs hover:border-cyan-500/45 transition-colors cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-cyan-400" />
                  <span className="font-mono text-[11px] text-[var(--text-primary)]">{rpt.reportRef}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {rpt.pageCount ?? 7}p · {rpt.byteLength ? `${Math.round(rpt.byteLength / 1024)} KB` : '—'}
                  </span>
                  {rpt.isSnapshot && <Badge tone="amber">Snapshot</Badge>}
                  <Download className="h-3 w-3 text-cyan-400" />
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Primary KPI Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Card className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">Clock In</div>
          <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {formatIstTimestamp(overview.clockInAt, overview.timezone)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">Authoritative UTC timestamp</div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">Clock Out</div>
          <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {overview.clockOutAt ? formatIstTimestamp(overview.clockOutAt, overview.timezone) : 'Active (Live)'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Last heartbeat: {overview.lastHeartbeatAt ? formatIstTimeOnly(overview.lastHeartbeatAt) : 'N/A'}
          </div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">Elapsed = Out − In</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-[var(--text-primary)]">
            {formatSecondsAsClock(elapsedSeconds)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">Gross wall duration</div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">Net = Elapsed − Break</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-cyan-300">
            {formatSecondsAsClock(netWorkSeconds)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Target {formatMinutesAsHoursMinutes(overview.calculations.dailyTargetMinutes)} (
            {overview.calculations.targetCompletionPct}%)
          </div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">Breaks ({overview.aggregates.breaksCount})</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-amber-300">
            {formatSecondsAsClock(breakSeconds)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">Explicit break intervals</div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">Reliability State</div>
          <div className="pt-0.5">
            <Badge tone={statusTone(dq?.reliabilityState ?? 'VERIFIED')}>
              {dq?.reliabilityState ?? 'Checking'}
            </Badge>
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Availability: {dq?.monitoringAvailabilityPct ?? 100}%
          </div>
        </Card>
      </div>

      {/* Interaction Aggregates + Proportional Duration Bar */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Activity Classification &amp; Input Aggregates
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Aggregate counts only (60s buckets · {overview.policy.idleThresholdMinutes}m idle threshold · No keystrokes or coordinates captured)
            </p>
          </div>
          <div className="text-xs font-mono text-[var(--text-primary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-md px-3 py-1.5">
            {overview.aggregates.keyboardCount} keys · {overview.aggregates.mouseClickCount} clicks ·{' '}
            {overview.aggregates.mouseScrollCount} scrolls
          </div>
        </div>

        <div className="space-y-2">
          <div className="h-3 w-full rounded-full bg-slate-800 overflow-hidden flex">
            <div
              className="bg-emerald-500 transition-all"
              style={{ width: `${activePct}%` }}
              title={`Active ${activePct}%`}
            />
            <div
              className="bg-amber-400 transition-all"
              style={{ width: `${idlePct}%` }}
              title={`Idle ${idlePct}%`}
            />
            <div
              className="bg-indigo-400 transition-all"
              style={{ width: `${unclassPct}%` }}
              title={`Unclassified ${unclassPct}%`}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between font-medium text-emerald-300">
                <span>Active ({activePct}%)</span>
                <span className="font-mono">{formatSecondsAsClock(activeSec)}</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Qualifying keyboard/mouse interaction detected while monitoring operational.
              </p>
            </div>
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
              <div className="flex items-center justify-between font-medium text-amber-300">
                <span>Idle ({idlePct}%)</span>
                <span className="font-mono">{formatSecondsAsClock(idleSec)}</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                No qualifying input past idle threshold while monitoring stayed connected.
              </p>
            </div>
            <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3">
              <div className="flex items-center justify-between font-medium text-indigo-300">
                <span>Unclassified ({unclassPct}%)</span>
                <span className="font-mono">{formatSecondsAsClock(unclassSec)}</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Sleep, lock, permission unavailable, or sync gaps (never penalized as Idle).
              </p>
            </div>
          </div>
        </div>

        {/* Activity Charts */}
        {minuteChartData.length > 0 ? (
          <div className="grid gap-4 lg:grid-cols-2 pt-2">
            <div>
              <p className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                Keyboard, Mouse Clicks &amp; Scrolls per Minute
              </p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={minuteChartData} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
                    <ChartGradients />
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="time" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
                    <YAxis axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
                    <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip />} />
                    <Bar
                      dataKey="keys"
                      name="Keys"
                      fill="url(#tkzCyanGrad)"
                      stroke="#0a0a0a"
                      strokeWidth={1.25}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={32}
                    />
                    <Line type="monotone" dataKey="clicks" name="Clicks" stroke="#22c55e" strokeWidth={2.5} dot={false} />
                    <Line type="monotone" dataKey="scrolls" name="Scrolls" stroke="#f59e0b" strokeWidth={2.5} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                Active vs Idle vs Unclassified Intervals (min)
              </p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={minuteChartData} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
                    <ChartGradients />
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="time" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
                    <YAxis axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} tickFormatter={(v) => `${v}m`} />
                    <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip unit="m" />} />
                    <Bar dataKey="activeMin" name="Active (m)" stackId="a" fill="url(#tkzActiveGrad)" stroke="#0a0a0a" strokeWidth={1} />
                    <Bar dataKey="idleMin" name="Idle (m)" stackId="a" fill="url(#tkzIdleGrad)" stroke="#0a0a0a" strokeWidth={1} />
                    <Bar
                      dataKey="unclassifiedMin"
                      name="Unclassified (m)"
                      stackId="a"
                      fill="url(#tkzWorkGrad)"
                      stroke="#0a0a0a"
                      strokeWidth={1}
                      radius={[5, 5, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState
            title="No activity buckets recorded yet"
            description="When the desktop tracker records 60-second input buckets during this session, charts render here automatically."
          />
        )}

        {/* First/Last interaction + Disclosed Apps */}
        <div className="grid gap-3 md:grid-cols-3 text-xs pt-1">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[var(--text-muted)]">First Qualifying Interaction</div>
            <div className="font-medium text-[var(--text-primary)] mt-1">
              {activityQuery.data?.keyboard.firstInteractionAt
                ? formatIstTimestamp(activityQuery.data.keyboard.firstInteractionAt, overview.timezone)
                : 'No interaction recorded'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[var(--text-muted)]">Last Qualifying Interaction</div>
            <div className="font-medium text-[var(--text-primary)] mt-1">
              {activityQuery.data?.keyboard.lastInteractionAt
                ? formatIstTimestamp(activityQuery.data.keyboard.lastInteractionAt, overview.timezone)
                : 'No interaction recorded'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[var(--text-muted)]">Disclosed Foreground Apps</div>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {(activityQuery.data?.topApps ?? []).length > 0 ? (
                activityQuery.data!.topApps.slice(0, 4).map((app) => (
                  <Badge key={app.appName} tone="neutral">
                    {app.appName} ({Math.round(app.seconds / 60)}m)
                  </Badge>
                ))
              ) : (
                <span className="text-[var(--text-muted)]">None disclosed in this session</span>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Interactive Chronological Timeline */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Interactive Chronological Session Timeline ({timelineQuery.data?.filteredCount ?? 0} of{' '}
              {timelineQuery.data?.totalCount ?? 0} events)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Click any event or segment below to inspect timestamps, source, and classification explanation.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 print:hidden">
            {(['ALL', 'ATTENDANCE', 'BREAK', 'ACTIVITY', 'SYSTEM', 'AUDIT'] as TimelineCategory[]).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTimelineCategory(cat)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors cursor-pointer ${
                    timelineCategory === cat
                      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat}
                </button>
              ),
            )}
          </div>
        </div>

        {(timelineQuery.data?.events.length ?? 0) === 0 ? (
          <EmptyState
            title="No timeline events match this filter"
            description="Switch category to ALL to view clock-in, activity buckets, breaks, and Windows system events."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 max-h-80 overflow-y-auto space-y-1.5 pr-1">
              {timelineQuery.data!.events.map((ev) => {
                const isSelected = ev.id === selectedEventId;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEventId(ev.id)}
                    className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'border-cyan-500/60 bg-cyan-500/10'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Badge tone={statusTone(ev.status)}>{ev.category}</Badge>
                      <span className="font-medium text-[var(--text-primary)] truncate">{ev.title}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-[11px] font-mono text-[var(--text-muted)]">
                      {ev.durationSeconds != null && <span>{ev.durationSeconds}s</span>}
                      <span>{formatIstTimeOnly(ev.timestamp, overview.timezone)}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium">
                Selected Timeline Inspector
              </div>
              {selectedEvent ? (
                <>
                  <div className="font-semibold text-sm text-[var(--text-primary)]">{selectedEvent.title}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="cyan">{selectedEvent.category}</Badge>
                    <Badge tone={statusTone(selectedEvent.status)}>{selectedEvent.status}</Badge>
                  </div>
                  <p className="text-[var(--text-secondary)]">{selectedEvent.explanation}</p>
                  <div className="space-y-1 pt-2 border-t border-[var(--border-subtle)] text-[11px] font-mono">
                    <div>Start: {formatIstTimestamp(selectedEvent.timestamp, overview.timezone)}</div>
                    {selectedEvent.endTimestamp && (
                      <div>End: {formatIstTimestamp(selectedEvent.endTimestamp, overview.timezone)}</div>
                    )}
                    {selectedEvent.durationSeconds != null && (
                      <div>Duration: {formatSecondsAsClock(selectedEvent.durationSeconds)}</div>
                    )}
                    <div>Source: {selectedEvent.source}</div>
                  </div>
                </>
              ) : (
                <p className="text-[var(--text-muted)]">
                  Select any event on the timeline to inspect its start/end timestamps, source module, and classification rationale.
                </p>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Breaks + Device Hardware & System Telemetry */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Break Details */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Coffee className="h-4 w-4 text-amber-400" />
              Break History ({breaksQuery.data?.totalBreaks ?? 0})
            </h3>
            <span className="text-xs font-mono text-[var(--text-secondary)]">
              Total {formatSecondsAsClock(breaksQuery.data?.totalBreakSeconds ?? 0)} · Avg{' '}
              {formatSecondsAsClock(breaksQuery.data?.averageCompletedBreakSeconds ?? 0)}
            </span>
          </div>

          {(breaksQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              title="No breaks taken in this session"
              description="Breaks started and ended during this session are listed here with exact timestamps."
            />
          ) : (
            <div className="space-y-2">
              {breaksQuery.data!.items.map((b) => {
                const open = expandedBreakId === b.id;
                return (
                  <div
                    key={b.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedBreakId(open ? null : b.id)}
                      className="w-full flex items-center justify-between text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                        <span className="font-mono text-[11px] text-cyan-300">{b.reference}</span>
                        <Badge tone={statusTone(b.status)}>{b.status}</Badge>
                        {b.recoveryClosed && <Badge tone="amber">Recovery Closed</Badge>}
                      </span>
                      <span className="font-mono text-[var(--text-secondary)]">
                        {formatSecondsAsClock(b.durationSeconds)}
                      </span>
                    </button>
                    {open && (
                      <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-1 text-[11px] text-[var(--text-secondary)]">
                        <div>Start: {formatIstTimestamp(b.startedAt, overview.timezone)}</div>
                        <div>
                          End: {b.endedAt ? formatIstTimestamp(b.endedAt, overview.timezone) : 'Still on break'}
                        </div>
                        <div>Note: {b.note}</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Device & Hardware Inventory */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Laptop className="h-4 w-4 text-cyan-400" />
              Workstation Hardware &amp; Capabilities
            </h3>
            {deviceQuery.data?.device && (
              <Badge tone={deviceQuery.data.device.status === 'ACTIVE' ? 'emerald' : 'rose'}>
                {deviceQuery.data.device.status}
              </Badge>
            )}
          </div>

          {!deviceQuery.data?.device ? (
            <EmptyState
              title="No device metadata linked"
              description="This session has no workstation record attached."
            />
          ) : (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <div>
                  <span className="text-[var(--text-muted)]">Hostname / Model</span>
                  <div className="font-medium text-[var(--text-primary)]">
                    {hw?.hostname ?? deviceQuery.data.device.deviceName} ·{' '}
                    {hw?.model ?? hw?.manufacturer ?? 'Hardware pending'}
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Operating System</span>
                  <div className="font-medium text-[var(--text-primary)]">
                    {hw?.windowsEdition ?? deviceQuery.data.device.osVersion ?? deviceQuery.data.device.platform}
                    {hw?.windowsBuild ? ` (${hw.windowsBuild})` : ''}
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">CPU &amp; Logical Cores</span>
                  <div className="font-medium text-[var(--text-primary)]">
                    {hw?.cpuModel ?? 'Unavailable'}
                    {hw?.logicalProcessors ? ` (${hw.logicalProcessors} threads)` : ''}
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Memory / Displays</span>
                  <div className="font-medium text-[var(--text-primary)]">
                    {hw?.ramTotalMb ? `${Math.round(hw.ramTotalMb / 1024)} GB RAM` : 'N/A'} ·{' '}
                    {hw?.displayCount ?? deviceQuery.data.device.monitorCount ?? 'N/A'} display(s){' '}
                    {hw?.primaryResolution ? `(${hw.primaryResolution})` : ''}
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Latest Battery / Power</span>
                  <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Battery className="h-3.5 w-3.5 text-emerald-400" />
                    {latestTel?.batteryPercent != null
                      ? `${latestTel.batteryPercent}% (${latestTel.powerStatus ?? (latestTel.isCharging ? 'Charging' : 'Battery')})`
                      : deviceQuery.data.device.powerStatus ?? 'Not available'}
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Network &amp; Backend Sync</span>
                  <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Wifi className="h-3.5 w-3.5 text-cyan-400" />
                    {latestTel?.activeInterface ?? hw?.activeInterface ?? 'Unknown'} ·{' '}
                    {latestTel?.backendLatencyMs != null ? `${latestTel.backendLatencyMs}ms RTT` : 'N/A'}
                  </div>
                </div>
              </div>

              {deviceQuery.data.device.capabilities.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {deviceQuery.data.device.capabilities.map((c) => (
                    <Badge
                      key={c.capability}
                      tone={c.status === 'collecting' || c.status === 'available' ? 'emerald' : 'amber'}
                    >
                      {c.capability}: {c.status}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* System Performance Telemetry Over Time */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Cpu className="h-4 w-4 text-cyan-400" />
              System Telemetry History ({telemetryQuery.data?.totalRawSamples ?? 0} samples ·{' '}
              {telemetryQuery.data?.gapsCount ?? 0} sampling gaps)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              CPU utilization, memory load, and battery percentage from the physical workstation (missing intervals remain null, never interpolated).
            </p>
          </div>
          <div className="flex items-center gap-1.5 print:hidden">
            {(['1m', '5m', '15m'] as const).map((iv) => (
              <button
                key={iv}
                type="button"
                onClick={() => setTelemetryInterval(iv)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium border cursor-pointer ${
                  telemetryInterval === iv
                    ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                }`}
              >
                {iv}
              </button>
            ))}
          </div>
        </div>

        {telemetryChartData.length > 0 ? (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={telemetryChartData} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis dataKey="time" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={CHART_AXIS_TICK}
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip cursor={CHART_CURSOR_STYLE} content={<ChartTooltip unit="%" />} />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#06b6d4" strokeWidth={2} fill="#06b6d430" />
                <Area type="monotone" dataKey="ram" name="RAM %" stroke="#7546FF" strokeWidth={2} fill="#7546FF28" />
                <Area type="monotone" dataKey="battery" name="Battery %" stroke="#22c55e" strokeWidth={2} fill="#22c55e24" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            title="No telemetry samples recorded during this session"
            description="Telemetry sampling intervals are never fabricated when the native agent has not reported CPU/RAM/battery snapshots."
          />
        )}
      </Card>
    </div>
  );
}
