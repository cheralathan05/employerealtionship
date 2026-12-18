'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useDateRange } from '@/components/admin-shell';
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
  SkeletonRow,
  StatCard,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

interface AnalyticsResponse {
  period: 'daily' | 'weekly' | 'monthly';
  series: Array<{
    label: string;
    netWorkHours: number;
    activeHours: number;
    idleHours: number;
    targetHours: number;
    keyboardCount: number;
    mouseClickCount: number;
    completionPct: number;
  }>;
  departmentComparison: Array<{
    department: string;
    employeesCount: number;
    netWorkHours: number;
    activeHours: number;
    idleHours: number;
    completionPct: number;
  }>;
  targetDistribution: {
    above100: number;
    from80To99: number;
    from50To79: number;
    below50: number;
  };
  employeeConsistency: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    department: string;
    daysPresent: number;
    netWorkHours: number;
    completionPct: number;
  }>;
}

interface DataQualityResponse {
  flaggedSessions: Array<{
    id: string;
    clockInAt: string;
    status: string;
    dataQualityFlags: string[];
    employee: { fullName: string; employeeCode: string; department: string };
  }>;
  failedBatches: Array<{
    id: string;
    batchId: string;
    errorMessage: string | null;
    receivedAt: string;
    employee: { fullName: string; employeeCode: string };
  }>;
  openStaleSessions: Array<{
    id: string;
    clockInAt: string;
    lastHeartbeatAt: string | null;
    employee: { fullName: string; employeeCode: string };
  }>;
  summary: {
    flaggedSessionsCount: number;
    failedBatchesCount: number;
    staleOpenSessionsCount: number;
  };
}

export default function AnalyticsPage() {
  const { from, to } = useDateRange();
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const analyticsQuery = useQuery({
    queryKey: ['analytics', period, from, to],
    queryFn: () =>
      apiFetch<AnalyticsResponse>(`/analytics/${period}?from=${from}&to=${to}`),
  });

  const qualityQuery = useQuery({
    queryKey: ['data-quality-center'],
    queryFn: () => apiFetch<DataQualityResponse>('/dashboard/data-quality'),
  });

  const data = analyticsQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Activity className="h-5 w-5 text-cyan-400" /> Activity Analytics &amp; Data Quality
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Verified time trends, department comparisons, and actionable data-quality warnings (no
            automated productivity scores)
          </p>
        </div>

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

      {analyticsQuery.isError ? (
        <ErrorState
          message={
            analyticsQuery.error instanceof ApiError
              ? analyticsQuery.error.message
              : 'Failed to load analytics'
          }
          onRetry={() => analyticsQuery.refetch()}
        />
      ) : analyticsQuery.isLoading || !data ? (
        <Card>
          <SkeletonRow cols={4} />
          <SkeletonRow cols={4} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="Target >= 100%"
              value={data.targetDistribution.above100}
              sublabel="Employees meeting full target"
              accent="emerald"
            />
            <StatCard
              label="Target 80–99%"
              value={data.targetDistribution.from80To99}
              sublabel="On track"
              accent="cyan"
            />
            <StatCard
              label="Target 50–79%"
              value={data.targetDistribution.from50To79}
              sublabel="Partial completion"
              accent="amber"
            />
            <StatCard
              label="Target < 50%"
              value={data.targetDistribution.below50}
              sublabel="Low recorded hours"
              accent="rose"
            />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold mb-1">
                    {period.charAt(0).toUpperCase() + period.slice(1)} Active vs Idle Hours
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Aggregated from verified daily summary rows
                  </p>
                </div>
                <ChartLegendPills
                  items={[
                    { label: 'Active (h)', color: '#22c55e' },
                    { label: 'Idle (h)', color: '#f59e0b' },
                  ]}
                />
              </div>
              {data.series.length === 0 ? (
                <EmptyState
                  title="No analytics data"
                  description="No summary records exist for the selected period."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.series} barGap={6} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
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
                        name="Active (h)"
                        fill="url(#tkzActiveGrad)"
                        stroke="#0a0a0a"
                        strokeWidth={1.5}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                        minPointSize={3}
                      />
                      <Bar
                        dataKey="idleHours"
                        name="Idle (h)"
                        fill="url(#tkzIdleGrad)"
                        stroke="#0a0a0a"
                        strokeWidth={1.5}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                        minPointSize={3}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="text-sm font-semibold mb-1">Department Comparison</h2>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                Net working hours &amp; target completion by department
              </p>
              {data.departmentComparison.length === 0 ? (
                <EmptyState
                  title="No department data"
                  description="Department breakdowns appear once employee summaries are recorded."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2">Department</th>
                        <th className="py-2">Employees</th>
                        <th className="py-2">Net Hours</th>
                        <th className="py-2">Active Hours</th>
                        <th className="py-2">Target %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {data.departmentComparison.map((d) => (
                        <tr key={d.department}>
                          <td className="py-2.5 font-medium">{d.department}</td>
                          <td className="py-2.5 tabular-nums">{d.employeesCount}</td>
                          <td className="py-2.5 tabular-nums">{d.netWorkHours}h</td>
                          <td className="py-2.5 tabular-nums text-emerald-300">
                            {d.activeHours}h
                          </td>
                          <td className="py-2.5 tabular-nums">{d.completionPct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* Intelligent Data-Quality Center */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              Intelligent Data-Quality Center
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Flags missing heartbeats, open-break recoveries, unclassified intervals, and sync
              failures without fabricating data
            </p>
          </div>
          {qualityQuery.data && (
            <div className="flex gap-2">
              <Badge tone="amber">
                {qualityQuery.data.summary.flaggedSessionsCount} flagged sessions
              </Badge>
              <Badge tone={qualityQuery.data.summary.failedBatchesCount > 0 ? 'rose' : 'neutral'}>
                {qualityQuery.data.summary.failedBatchesCount} failed batches
              </Badge>
            </div>
          )}
        </div>

        {qualityQuery.data &&
        qualityQuery.data.flaggedSessions.length === 0 &&
        qualityQuery.data.failedBatches.length === 0 &&
        qualityQuery.data.openStaleSessions.length === 0 ? (
          <EmptyState
            title="All tracking telemetry is clean"
            description="No incomplete sessions, heartbeat gaps, or synchronization errors detected."
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {(qualityQuery.data?.flaggedSessions ?? []).slice(0, 10).map((s) => (
              <div
                key={s.id}
                className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    {s.employee.fullName} ({s.employee.employeeCode})
                  </span>
                  <Badge tone="amber">{s.status}</Badge>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  Started: {formatIstTimestamp(s.clockInAt)}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {s.dataQualityFlags.map((flag) => (
                    <span
                      key={flag}
                      className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
                    >
                      {flag}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
