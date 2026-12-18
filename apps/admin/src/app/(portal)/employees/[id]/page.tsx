'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Clock,
  Coffee,
  Laptop,
  ShieldCheck,
  Target,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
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
import { formatIstTimestamp, formatMinutes, formatSeconds } from '@/lib/format';

interface EmployeeDetailResponse {
  personalInfo: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    phone: string | null;
    monitoringAcknowledgedAt: string | null;
  };
  employmentInfo: {
    department: string;
    designation: string;
    joiningDate: string;
    status: string;
    dailyTargetMinutes: number;
    weeklyTargetMinutes: number;
    accountActive: boolean;
    lastLoginAt: string | null;
  };
  attendanceHistory: Array<{
    id: string;
    summaryDate: string;
    totalMinutes: number;
    breakMinutes: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    targetMinutes: number;
  }>;
  workSessions: Array<{
    id: string;
    clockInAt: string;
    clockOutAt: string | null;
    totalSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    status: string;
    dataQualityFlags: string[];
    device: { deviceName: string; platform: string } | null;
  }>;
  breakHistory: Array<{
    id: string;
    startedAt: string;
    endedAt: string | null;
    durationSeconds: number;
    note: string | null;
    recoveryClosed: boolean;
  }>;
  workingHourAnalytics: {
    todayNetMinutes: number;
    weekNetMinutes: number;
    monthNetMinutes: number;
    monthActiveMinutes: number;
    monthIdleMinutes: number;
    monthBreakMinutes: number;
  };
  activeIdleTimeline: Array<{
    id: string;
    recordedAt: string;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    keyboardCount: number;
    mouseClickCount: number;
  }>;
  devices: Array<{
    id: string;
    deviceName: string;
    platform: string;
    osVersion: string | null;
    lastSeenAt: string | null;
    isActive: boolean;
  }>;
  targetCompletion: {
    dailyTargetMinutes: number;
    todayNetMinutes: number;
    dailyCompletionPct: number;
    weeklyTargetMinutes: number;
    weekNetMinutes: number;
    weeklyCompletionPct: number;
  };
  dataQualityWarnings: Array<{
    sessionId: string;
    clockInAt: string;
    status: string;
    flags: string[];
  }>;
  invitations: Array<{
    id: string;
    status: string;
    expiresAt: string;
    acceptedAt: string | null;
    createdAt: string;
  }>;
  correctionRequests: Array<{
    id: string;
    status: string;
    reason: string;
    createdAt: string;
  }>;
}

export default function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['employee-detail', id],
    queryFn: () => apiFetch<EmployeeDetailResponse>(`/employees/${id}`),
  });

  const hwQuery = useQuery({
    queryKey: ['employee-hardware', id],
    queryFn: () =>
      apiFetch<{
        devices: Array<{
          id: string;
          deviceName: string;
          platform: string;
          batteryPercent: number | null;
          isCharging: boolean | null;
          powerStatus: string | null;
          monitorCount: number;
          lastActiveApp: string | null;
          hardwareInventory: {
            hostname: string;
            manufacturer: string | null;
            model: string | null;
            windowsEdition: string | null;
            windowsVersion: string | null;
            cpuModel: string | null;
            logicalProcessors: number;
            ramTotalMb: number | null;
          } | null;
          telemetryRecords: Array<{
            cpuUsagePct: number | null;
            ramUsagePct: number | null;
            batteryPercent: number | null;
            collectedAt: string;
          }>;
          capabilities: Array<{ capability: string; status: string }>;
        }>;
      }>(`/admin/employees/${id}/hardware`),
  });

  const revokeDeviceMutation = useMutation({
    mutationFn: (deviceId: string) =>
      apiFetch(`/devices/${deviceId}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Device revoked');
      queryClient.invalidateQueries({ queryKey: ['employee-detail', id] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Revoke failed'),
  });

  if (detailQuery.isLoading) {
    return (
      <Card>
        <SkeletonRow cols={4} />
        <SkeletonRow cols={4} />
        <SkeletonRow cols={4} />
      </Card>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        message={
          detailQuery.error instanceof ApiError
            ? detailQuery.error.message
            : 'Unable to load employee profile'
        }
        onRetry={() => detailQuery.refetch()}
      />
    );
  }

  const d = detailQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/employees">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold">{d.personalInfo.fullName}</h1>
              <span className="font-mono text-xs text-cyan-300">
                {d.personalInfo.employeeCode}
              </span>
              <Badge tone={d.employmentInfo.status === 'ACTIVE' ? 'emerald' : 'rose'}>
                {d.employmentInfo.status}
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {d.employmentInfo.designation} · {d.employmentInfo.department} ·{' '}
              {d.personalInfo.email}
            </p>
          </div>
        </div>
      </div>

      {/* Section 6 & 9: Working Hour Analytics & Target Completion */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Today Net Work"
          value={formatMinutes(d.workingHourAnalytics.todayNetMinutes)}
          sublabel={`${d.targetCompletion.dailyCompletionPct}% of ${formatMinutes(d.targetCompletion.dailyTargetMinutes)} target`}
          icon={<Clock className="h-4 w-4 text-cyan-400" />}
          accent="cyan"
        />
        <StatCard
          label="7-Day Net Work"
          value={formatMinutes(d.workingHourAnalytics.weekNetMinutes)}
          sublabel={`${d.targetCompletion.weeklyCompletionPct}% of ${formatMinutes(d.targetCompletion.weeklyTargetMinutes)} weekly`}
          icon={<Target className="h-4 w-4 text-emerald-400" />}
          accent="emerald"
        />
        <StatCard
          label="30-Day Active / Idle"
          value={formatMinutes(d.workingHourAnalytics.monthActiveMinutes)}
          sublabel={`Idle: ${formatMinutes(d.workingHourAnalytics.monthIdleMinutes)} · Break: ${formatMinutes(d.workingHourAnalytics.monthBreakMinutes)}`}
          accent="neutral"
        />
        <StatCard
          label="Data Quality Flags"
          value={d.dataQualityWarnings.length}
          sublabel={
            d.dataQualityWarnings.length > 0 ? 'Requires review' : 'All sessions clean'
          }
          icon={<AlertTriangle className="h-4 w-4 text-amber-400" />}
          accent={d.dataQualityWarnings.length > 0 ? 'amber' : 'emerald'}
        />
      </div>

      {/* Section 1 & 2: Personal + Employment Information */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <User className="h-4 w-4 text-cyan-400" /> Personal Information
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[var(--text-muted)]">Full Name</div>
              <div className="mt-0.5 font-medium">{d.personalInfo.fullName}</div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Email</div>
              <div className="mt-0.5">{d.personalInfo.email}</div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Phone</div>
              <div className="mt-0.5">{d.personalInfo.phone ?? '—'}</div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Monitoring Notice</div>
              <div className="mt-0.5 flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                {d.personalInfo.monitoringAcknowledgedAt
                  ? formatIstTimestamp(d.personalInfo.monitoringAcknowledgedAt)
                  : 'Pending first clock-in'}
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Calendar className="h-4 w-4 text-cyan-400" /> Employment Information
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[var(--text-muted)]">Department &amp; Role</div>
              <div className="mt-0.5 font-medium">
                {d.employmentInfo.department} · {d.employmentInfo.designation}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Joining Date</div>
              <div className="mt-0.5 tabular-nums">
                {d.employmentInfo.joiningDate.slice(0, 10)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Daily / Weekly Target</div>
              <div className="mt-0.5 tabular-nums">
                {formatMinutes(d.employmentInfo.dailyTargetMinutes)} /{' '}
                {formatMinutes(d.employmentInfo.weeklyTargetMinutes)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Last Sign In</div>
              <div className="mt-0.5">{formatIstTimestamp(d.employmentInfo.lastLoginAt)}</div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Invitation Status</div>
              <div className="mt-0.5">
                {d.invitations.length > 0 ? (
                  <Badge tone={d.invitations[0].status === 'ACCEPTED' ? 'emerald' : 'cyan'}>
                    {d.invitations[0].status}
                  </Badge>
                ) : (
                  <span>Direct Provisioning</span>
                )}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Section 7: Active / Idle Timeline */}
      <Card className="p-5">
        <h2 className="text-sm font-semibold mb-1">Active vs Idle Bucket Timeline</h2>
        <p className="text-xs text-[var(--text-secondary)] mb-4">
          Recent 60-second privacy-preserving interaction buckets (seconds)
        </p>
        {d.activeIdleTimeline.length === 0 ? (
          <EmptyState
            title="No activity buckets recorded"
            description="Activity timeline populates once the employee runs desktop tracking during a work session."
          />
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={d.activeIdleTimeline.map((b) => ({
                  time: formatIstTimestamp(b.recordedAt),
                  activeSeconds: b.activeSeconds,
                  idleSeconds: b.idleSeconds,
                }))}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e2736" />
                <XAxis dataKey="time" hide />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0d1118',
                    border: '1px solid #2c384e',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="activeSeconds"
                  name="Active (s)"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.2}
                />
                <Area
                  type="monotone"
                  dataKey="idleSeconds"
                  name="Idle (s)"
                  stroke="#f59e0b"
                  fill="#f59e0b"
                  fillOpacity={0.15}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* Section 8 & 10: Devices & Data Quality Warnings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Laptop className="h-4 w-4 text-cyan-400" /> Registered Devices
          </div>
          {d.devices.length === 0 ? (
            <EmptyState
              title="No devices registered"
              description="Devices appear here once the employee signs into the Tekzow Desktop App."
            />
          ) : (
            <div className="space-y-2.5">
              {d.devices.map((dev) => (
                <div
                  key={dev.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium">{dev.deviceName}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {dev.platform} {dev.osVersion ?? ''} · Last seen:{' '}
                      {formatIstTimestamp(dev.lastSeenAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={dev.isActive ? 'emerald' : 'rose'}>
                      {dev.isActive ? 'Active' : 'Revoked'}
                    </Badge>
                    {dev.isActive && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => revokeDeviceMutation.mutate(dev.id)}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-400" /> Data-Quality Warnings
          </div>
          {d.dataQualityWarnings.length === 0 ? (
            <EmptyState
              title="No warnings detected"
              description="No heartbeat gaps, interrupted sessions, or open-break recoveries flagged."
            />
          ) : (
            <div className="space-y-2">
              {d.dataQualityWarnings.map((w) => (
                <div
                  key={w.sessionId}
                  className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{formatIstTimestamp(w.clockInAt)}</span>
                    <Badge tone="amber">{w.status}</Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {w.flags.map((f) => (
                      <span key={f} className="font-mono text-[10px] text-amber-300">
                        {f}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Section 3, 4, 5: Attendance, Work Sessions & Breaks */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Recent Work Sessions</h2>
          {d.workSessions.length === 0 ? (
            <EmptyState
              title="No work sessions"
              description="Sessions will appear here once the employee clocks in."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2">Clock In</th>
                    <th className="py-2">Net</th>
                    <th className="py-2">Break</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {d.workSessions.slice(0, 10).map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 tabular-nums">{formatIstTimestamp(s.clockInAt)}</td>
                      <td className="py-2 tabular-nums font-mono">
                        {formatSeconds(s.netWorkSeconds)}
                      </td>
                      <td className="py-2 tabular-nums">{formatSeconds(s.breakSeconds)}</td>
                      <td className="py-2">
                        <Badge tone={s.status === 'COMPLETED' ? 'emerald' : 'cyan'}>
                          {s.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Coffee className="h-4 w-4 text-amber-400" /> Break &amp; Attendance History
          </div>
          {d.attendanceHistory.length === 0 && d.breakHistory.length === 0 ? (
            <EmptyState
              title="No attendance or break logs"
              description="Daily summaries and break logs will appear here after the first completed day."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2">Date</th>
                    <th className="py-2">Net Work</th>
                    <th className="py-2">Active</th>
                    <th className="py-2">Idle</th>
                    <th className="py-2">Break</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {d.attendanceHistory.slice(0, 10).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 font-mono">{a.summaryDate.slice(0, 10)}</td>
                      <td className="py-2 tabular-nums">{formatMinutes(a.netWorkMinutes)}</td>
                      <td className="py-2 tabular-nums text-emerald-300">
                        {formatMinutes(a.activeMinutes)}
                      </td>
                      <td className="py-2 tabular-nums text-amber-300">
                        {formatMinutes(a.idleMinutes)}
                      </td>
                      <td className="py-2 tabular-nums">{formatMinutes(a.breakMinutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Section 13: Employee Correction Requests */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Laptop className="h-4 w-4 text-cyan-400" /> Registered Hardware &amp; Telemetry
        </div>
        {(hwQuery.data?.devices.length ?? 0) === 0 ? (
          <EmptyState
            title="No hardware telemetry yet"
            description="Hardware inventory and diagnostics appear after device registration."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {hwQuery.data?.devices.map((dev) => {
              const latest = dev.telemetryRecords[0];
              return (
                <div
                  key={dev.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1.5"
                >
                  <div className="font-semibold flex items-center justify-between">
                    <span>{dev.deviceName}</span>
                    <span className="font-mono text-[11px] text-cyan-300">{dev.platform}</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Model:{' '}
                    {dev.hardwareInventory?.manufacturer
                      ? `${dev.hardwareInventory.manufacturer} ${dev.hardwareInventory.model ?? ''}`
                      : dev.hardwareInventory?.hostname ?? '—'}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    CPU: {latest?.cpuUsagePct ?? 'N/A'}% · RAM: {latest?.ramUsagePct ?? 'N/A'}% ·
                    Monitors: {dev.monitorCount} · App: {dev.lastActiveApp ?? '—'}
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {dev.capabilities.slice(0, 6).map((c) => (
                      <Badge
                        key={c.capability}
                        tone={c.status === 'available' || c.status === 'collecting' ? 'emerald' : 'neutral'}
                      >
                        {c.capability}:{c.status}
                      </Badge>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Section 13: Employee Correction Requests */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Correction Requests</h2>
        {d.correctionRequests.length === 0 ? (
          <EmptyState
            title="No correction requests"
            description="Employee-submitted time correction requests and admin review decisions appear here."
          />
        ) : (
          <div className="space-y-2 text-xs">
            {d.correctionRequests.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
              >
                <div>
                  <span className="font-medium text-[var(--text-primary)]">{c.reason}</span>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {formatIstTimestamp(c.createdAt)}
                  </div>
                </div>
                <Badge tone={c.status === 'APPLIED' ? 'emerald' : c.status === 'PENDING' ? 'amber' : 'rose'}>
                  {c.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
