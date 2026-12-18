'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LiveEmployeeStatusDto, WS_EVENTS } from '@tekzow/shared';
import { Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  SelectInput,
  SkeletonRow,
} from '@/components/ui/primitives';
import { apiFetch, ApiError, createRealtimeSocket } from '@/lib/api';
import { AdminActivityMatrixPanel } from '@/components/workforce/AdminActivityMatrixPanel';
import { formatIstTimeOnly, formatSeconds } from '@/lib/format';

function LiveMonitoringInner() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialStateFilter = searchParams.get('filter') ?? '';
  const [wsConnected, setWsConnected] = useState(false);
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [stateFilter, setStateFilter] = useState(initialStateFilter);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const liveQuery = useQuery({
    queryKey: ['live-monitoring'],
    queryFn: () =>
      apiFetch<{
        employees: LiveEmployeeStatusDto[];
        heartbeatIntervalSeconds: number;
        serverNow: string;
      }>('/dashboard/live'),
    refetchInterval: 30_000,
  });

  // Live 1-second local tick for active elapsed clocks
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Connect authenticated WebSocket for instant updates
  useEffect(() => {
    const socket = createRealtimeSocket();

    socket.on('connect', () => setWsConnected(true));
    socket.on('disconnect', () => setWsConnected(false));

    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['live-monitoring'] });
    };

    Object.values(WS_EVENTS).forEach((evt) => {
      socket.on(evt, refresh);
    });
    socket.on(WS_EVENTS.SETTINGS_CHANGED, refresh);

    return () => {
      socket.disconnect();
    };
  }, [queryClient]);

  const employees = liveQuery.data?.employees ?? [];
  const departments = Array.from(new Set(employees.map((e) => e.department))).sort();
  const filtered = employees.filter((e) => {
    if (departmentFilter && e.department !== departmentFilter) return false;
    if (stateFilter === 'working' && e.sessionStatus !== 'WORKING') return false;
    if (stateFilter === 'idle' && e.activeClassification !== 'IDLE') return false;
    if (stateFilter === 'on_break' && e.sessionStatus !== 'ON_BREAK') return false;
    if (
      stateFilter === 'disconnected' &&
      e.connectionState !== 'DISCONNECTED' &&
      e.connectionState !== 'OFFLINE'
    ) {
      return false;
    }
    return true;
  });

  const connectionTone = (state: LiveEmployeeStatusDto['connectionState']) => {
    if (state === 'CONNECTED') return 'emerald';
    if (state === 'SYNC_PENDING') return 'cyan';
    if (state === 'STALE') return 'amber';
    if (state === 'DISCONNECTED') return 'rose';
    return 'neutral';
  };

  const classificationTone = (c: LiveEmployeeStatusDto['activeClassification']) => {
    if (c === 'ACTIVE') return 'emerald';
    if (c === 'IDLE') return 'amber';
    if (c === 'BREAK') return 'indigo';
    if (c === 'UNCLASSIFIED') return 'rose';
    return 'neutral';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Radio className="h-5 w-5 text-cyan-400" /> Live Workforce Monitoring
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Real-time session status, heartbeat freshness, and device sync state (device online
            status is kept separate from attendance)
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Badge tone={wsConnected ? 'emerald' : 'amber'}>
            {wsConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {wsConnected ? 'WebSocket Live' : 'Polling Fallback'}
          </Badge>

          <Badge tone="neutral">
            Threshold: {employees[0]?.idleThresholdSeconds ?? 300}s
          </Badge>

          <SelectInput value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="">All States</option>
            <option value="working">Working</option>
            <option value="idle">Idle (Threshold Exceeded)</option>
            <option value="on_break">On Break</option>
            <option value="disconnected">Disconnected / Offline</option>
          </SelectInput>

          <SelectInput
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </SelectInput>

          <Button variant="secondary" size="sm" onClick={() => liveQuery.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        {liveQuery.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                liveQuery.error instanceof ApiError
                  ? liveQuery.error.message
                  : 'Failed to load live monitoring'
              }
              onRetry={() => liveQuery.refetch()}
            />
          </div>
        ) : liveQuery.isLoading ? (
          <div>
            <SkeletonRow cols={7} />
            <SkeletonRow cols={7} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No active employees"
              description="Invite or activate employees to monitor their declared work sessions in real time."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Session Status</th>
                  <th className="px-4 py-3">Clock In</th>
                  <th className="px-4 py-3">Elapsed</th>
                  <th className="px-4 py-3">Activity State</th>
                  <th className="px-4 py-3">Heartbeat</th>
                  <th className="px-4 py-3">Device &amp; Sync</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((emp) => {
                  const liveElapsed =
                    emp.clockInAt && emp.sessionStatus
                      ? Math.max(
                          emp.elapsedSeconds,
                          Math.floor((nowMs - new Date(emp.clockInAt).getTime()) / 1000),
                        )
                      : 0;
                  return (
                    <tr key={emp.employeeId} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="px-4 py-3">
                        <Link
                          href={`/employees/${emp.employeeId}`}
                          className="font-medium text-[var(--text-primary)] hover:text-cyan-300"
                        >
                          {emp.fullName}
                        </Link>
                        <div className="font-mono text-[11px] text-cyan-300">
                          {emp.employeeCode}
                        </div>
                      </td>
                      <td className="px-4 py-3">{emp.department}</td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            emp.sessionStatus === 'WORKING'
                              ? 'emerald'
                              : emp.sessionStatus === 'ON_BREAK'
                                ? 'amber'
                                : 'neutral'
                          }
                        >
                          {emp.sessionStatus ?? 'NOT CLOCKED IN'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatIstTimeOnly(emp.clockInAt)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {emp.sessionId ? formatSeconds(liveElapsed) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={classificationTone(emp.activeClassification)}>
                          {emp.activeClassification.replace('_', ' ')}
                        </Badge>
                        {emp.sessionId &&
                          emp.secondsSinceLastInput !== null &&
                          emp.secondsSinceLastInput !== undefined && (
                            <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                              {emp.secondsSinceLastInput}s / {emp.idleThresholdSeconds ?? 300}s threshold
                            </div>
                          )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatIstTimeOnly(emp.latestHeartbeatAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Badge tone={connectionTone(emp.connectionState)}>
                            {emp.connectionState}
                          </Badge>
                          {emp.syncPendingCount > 0 && (
                            <span className="text-[11px] text-cyan-300 tabular-nums">
                              ({emp.syncPendingCount} pending)
                            </span>
                          )}
                        </div>
                        {emp.deviceName && (
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {emp.deviceName}
                            {emp.batteryPercent !== null && emp.batteryPercent !== undefined
                              ? ` · ${emp.batteryPercent}%${emp.isCharging ? ' ⚡' : ''}`
                              : ''}
                            {(emp.monitorCount ?? 1) > 1 ? ` · ${emp.monitorCount} displays` : ''}
                            {emp.isScreenLocked ? ' · Locked' : ''}
                          </div>
                        )}
                        {emp.lastActiveApp && (
                          <div className="text-[10px] text-[var(--text-muted)] truncate max-w-52">
                            App: {emp.lastActiveApp}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AdminActivityMatrixPanel />
    </div>
  );
}

export default function LiveMonitoringPage() {
  return (
    <Suspense fallback={<Card><SkeletonRow cols={6} /></Card>}>
      <LiveMonitoringInner />
    </Suspense>
  );
}
