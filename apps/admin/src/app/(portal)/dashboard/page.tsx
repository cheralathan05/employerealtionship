'use client';

import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Radio,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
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
  Card,
  EmptyState,
  ErrorState,
  SelectInput,
  SkeletonRow,
  StatCard,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatMinutes } from '@/lib/format';

interface OverviewResponse {
  kpis: {
    totalEmployees: number;
    activeEmployees: number;
    inactiveEmployees: number;
    currentlyWorking: number;
    currentlyOnBreak: number;
    currentlyIdle: number;
    notClockedIn: number;
    disconnectedDevices: number;
    employeesRequiringReview: number;
    openIssuesCount: number;
    totalNetWorkMinutes: number;
    totalActiveMinutes: number;
    totalIdleMinutes: number;
    totalUnclassifiedMinutes: number;
    totalBreakMinutes: number;
    averageWorkingMinutes: number;
    targetCompletionPct: number;
  };
  onboarding: {
    organizationConfigured: boolean;
    hasEmployees: boolean;
    hasInvitations: boolean;
    hasRegisteredDevices: boolean;
    hasRecordedSessions: boolean;
  };
  charts: {
    dailySeries: Array<{
      date: string;
      netWorkHours: number;
      activeHours: number;
      idleHours: number;
      breakHours: number;
      targetHours: number;
    }>;
  };
  departments: string[];
  timezone: string;
  range: { from: string; to: string };
}

export default function DashboardOverviewPage() {
  const { from, to } = useDateRange();
  const [department, setDepartment] = useState('');
  const [employeeId, setEmployeeId] = useState('');

  const employeesQuery = useQuery({
    queryKey: ['employees-filter-list'],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; fullName: string; employeeCode: string; department: string }>;
      }>('/employees?limit=100'),
  });

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', from, to, department, employeeId],
    queryFn: () => {
      const params = new URLSearchParams({ from, to });
      if (department) params.set('department', department);
      if (employeeId) params.set('employeeId', employeeId);
      return apiFetch<OverviewResponse>(`/dashboard/overview?${params.toString()}`);
    },
    refetchInterval: 45_000,
  });

  const kpis = overviewQuery.data?.kpis;
  const onboarding = overviewQuery.data?.onboarding;
  const dailySeries = overviewQuery.data?.charts.dailySeries ?? [];

  const onboardingSteps = onboarding
    ? [
        {
          label: 'Organization configured',
          done: onboarding.organizationConfigured,
          href: '/settings',
        },
        {
          label: 'Invite or add employees',
          done: onboarding.hasEmployees || onboarding.hasInvitations,
          href: '/invitations',
        },
        {
          label: 'Register workstation',
          done: onboarding.hasRegisteredDevices,
          href: '/devices',
        },
        {
          label: 'Record first session',
          done: onboarding.hasRecordedSessions,
          href: '/sessions',
        },
      ]
    : [];
  const onboardingDoneCount = onboardingSteps.filter((s) => s.done).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Workforce Overview</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Essential live metrics · {from} to {to} ({overviewQuery.data?.timezone ?? 'Asia/Kolkata'})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SelectInput
            aria-label="Filter by department"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <option value="">All Departments</option>
            {(overviewQuery.data?.departments ?? []).map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </SelectInput>

          <SelectInput
            aria-label="Filter by employee"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
          >
            <option value="">All Employees</option>
            {(employeesQuery.data?.items ?? []).map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.employeeCode})
              </option>
            ))}
          </SelectInput>
        </div>
      </div>

      {overviewQuery.isError ? (
        <ErrorState
          message={
            overviewQuery.error instanceof ApiError
              ? overviewQuery.error.message
              : 'Failed to load dashboard overview'
          }
          onRetry={() => overviewQuery.refetch()}
        />
      ) : overviewQuery.isLoading || !kpis ? (
        <Card className="overflow-hidden">
          <SkeletonRow cols={4} />
          <SkeletonRow cols={4} />
        </Card>
      ) : (
        <>
          {onboardingSteps.length > 0 && onboardingDoneCount < onboardingSteps.length && (
            <Card className="p-3.5 border-cyan-500/25 bg-cyan-500/5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-cyan-500">
                  Setup Checklist ({onboardingDoneCount}/{onboardingSteps.length})
                </span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                {onboardingSteps.map((step) => (
                  <Link
                    key={step.label}
                    href={step.href}
                    className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 hover:border-cyan-500/40"
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        step.done ? 'bg-emerald-400' : 'bg-slate-600'
                      }`}
                    />
                    <span className={step.done ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}>
                      {step.label}
                    </span>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {/* 4 Essential Workforce KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="Total Employees"
              value={kpis.totalEmployees}
              sublabel={`${kpis.activeEmployees} active · ${kpis.notClockedIn} signed out`}
              icon={<Users className="h-4 w-4" />}
              accent="neutral"
              href="/employees"
            />
            <StatCard
              label="Working Right Now"
              value={kpis.currentlyWorking}
              sublabel={`${kpis.currentlyOnBreak} break · ${kpis.currentlyIdle} idle`}
              icon={<Radio className="h-4 w-4 text-emerald-400" />}
              accent="emerald"
              href="/monitoring"
            />
            <StatCard
              label="Net Working Hours"
              value={formatMinutes(kpis.totalNetWorkMinutes)}
              sublabel={`${formatMinutes(kpis.totalActiveMinutes)} active · ${formatMinutes(kpis.totalIdleMinutes)} idle`}
              icon={<Clock className="h-4 w-4 text-cyan-400" />}
              accent="cyan"
              href="/sessions"
            />
            <StatCard
              label="Target Completion"
              value={`${kpis.targetCompletionPct}%`}
              sublabel={
                kpis.openIssuesCount > 0
                  ? `${kpis.openIssuesCount} review alerts`
                  : `Avg ${formatMinutes(kpis.averageWorkingMinutes)} / emp`
              }
              icon={<CheckCircle2 className="h-4 w-4 text-cyan-400" />}
              accent={kpis.openIssuesCount > 0 ? 'amber' : 'cyan'}
              href="/reports"
            />
          </div>

          {/* 2 Primary Overview Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Net Working Hours vs Target</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Daily net hours compared with assigned targets
                  </p>
                </div>
                <ChartLegendPills
                  items={[
                    { label: 'Net Work', color: '#06b6d4' },
                    { label: 'Target', color: '#7546FF' },
                  ]}
                />
              </div>
              {dailySeries.length === 0 ? (
                <EmptyState
                  title="No working-hour records"
                  description="Records appear once employees clock in and complete work sessions."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <ChartGradients />
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="date" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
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
                        stroke="#7546FF"
                        strokeWidth={2.5}
                        strokeDasharray="5 4"
                        dot={{ r: 3, fill: '#7546FF', stroke: '#0a0a0a', strokeWidth: 1 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Active vs Idle vs Break Time</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Classified time breakdown without overlapping seconds
                  </p>
                </div>
                <ChartLegendPills
                  items={[
                    { label: 'Active', color: '#22c55e' },
                    { label: 'Idle', color: '#f59e0b' },
                    { label: 'Break', color: '#64748b' },
                  ]}
                />
              </div>
              {dailySeries.length === 0 ? (
                <EmptyState
                  title="No classified intervals"
                  description="Active, idle, and break totals appear once sessions are recorded."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <ChartGradients />
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="date" axisLine={false} tickLine={false} tick={CHART_AXIS_TICK} />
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
                        dataKey="breakHours"
                        stackId="a"
                        name="Break (h)"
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
        </>
      )}
    </div>
  );
}
