'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, Laptop, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { formatIstTimestamp } from '@/lib/format';

interface DeviceRow {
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
  isScreenLocked?: boolean;
  lastActiveApp?: string | null;
  isActive: boolean;
  revokedAt: string | null;
  createdAt: string;
  employee: {
    id: string;
    fullName: string;
    employeeCode: string;
    department: string;
  };
}

export default function DevicesPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<DeviceRow | null>(null);
  const [inspectTarget, setInspectTarget] = useState<DeviceRow | null>(null);

  const healthQuery = useQuery({
    queryKey: ['admin-device-health', inspectTarget?.id],
    enabled: Boolean(inspectTarget),
    queryFn: () =>
      apiFetch<{
        inventory: Record<string, any> | null;
        latestTelemetry: Record<string, any> | null;
        capabilities: Array<{ capability: string; status: string; detail: string | null }>;
        recentEvents: Array<{ id: string; eventType: string; source: string; occurredAt: string }>;
      }>(`/devices/${inspectTarget!.id}/health`),
  });

  const query = useQuery({
    queryKey: ['devices', statusFilter],
    queryFn: () =>
      apiFetch<DeviceRow[]>(
        statusFilter ? `/devices?status=${statusFilter}` : '/devices',
      ),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/devices/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Device revoked and credentials invalidated');
      setRevokeTarget(null);
      queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Revoke failed'),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Laptop className="h-5 w-5 text-cyan-400" /> Devices
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Manage registered employee desktop devices and revoke lost or untrusted credentials
          </p>
        </div>

        <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Devices</option>
          <option value="active">Active</option>
          <option value="revoked">Revoked</option>
        </SelectInput>
      </div>

      <Card className="overflow-hidden">
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={query.error instanceof ApiError ? query.error.message : 'Failed to load devices'}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : query.isLoading ? (
          <div>
            <SkeletonRow cols={6} />
            <SkeletonRow cols={6} />
          </div>
        ) : (query.data?.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No registered devices"
              description="Devices appear automatically when employees sign into the Tekzow Desktop App."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Device Name</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Platform &amp; Hardware</th>
                  <th className="px-4 py-3">Last Seen</th>
                  <th className="px-4 py-3">Last Sync</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {query.data?.map((dev) => (
                  <tr key={dev.id} className="hover:bg-[var(--bg-elevated)]/40">
                    <td className="px-4 py-3 font-medium">{dev.deviceName}</td>
                    <td className="px-4 py-3">
                      <div>{dev.employee.fullName}</div>
                      <div className="font-mono text-[11px] text-cyan-300">
                        {dev.employee.employeeCode}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        {dev.platform} {dev.osVersion ?? ''}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {dev.monitorCount ?? 1} display(s)
                        {dev.batteryPercent !== null && dev.batteryPercent !== undefined
                          ? ` · ${dev.batteryPercent}% (${dev.isCharging ? 'AC' : 'Bat'})`
                          : ''}
                        {dev.isScreenLocked ? ' · Locked' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatIstTimestamp(dev.lastSeenAt)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatIstTimestamp(dev.lastSyncAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={dev.isActive ? 'emerald' : 'rose'}>
                        {dev.isActive ? 'Active' : 'Revoked'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setInspectTarget(dev)}
                        >
                          <Cpu className="h-3.5 w-3.5" /> Hardware
                        </Button>
                        {dev.isActive ? (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => setRevokeTarget(dev)}
                          >
                            <ShieldOff className="h-3.5 w-3.5" /> Revoke
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[var(--text-muted)] self-center">
                            Revoked {formatIstTimestamp(dev.revokedAt)}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Revoke Device Credentials"
        description={`Revoking "${revokeTarget?.deviceName}" immediately blocks further tracking or activity submissions from this device.`}
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setRevokeTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={revokeMutation.isPending}
            onClick={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
          >
            {revokeMutation.isPending ? 'Revoking...' : 'Confirm Revoke'}
          </Button>
        </div>
      </Modal>

      <Modal
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={`Hardware & Telemetry — ${inspectTarget?.deviceName ?? ''}`}
        description="Verified inventory, live resource telemetry, system events, and integration capabilities"
      >
        {healthQuery.isLoading ? (
          <div className="py-4 text-xs text-[var(--text-secondary)]">Loading hardware diagnostics...</div>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div>
                <div className="text-[var(--text-muted)]">Hardware</div>
                <div className="font-medium">
                  {healthQuery.data?.inventory?.manufacturer
                    ? `${healthQuery.data.inventory.manufacturer} ${healthQuery.data.inventory.model ?? ''}`
                    : healthQuery.data?.inventory?.hostname ?? inspectTarget?.deviceName}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">OS / CPU</div>
                <div className="font-medium">
                  {healthQuery.data?.inventory?.windowsEdition ?? inspectTarget?.platform}{' '}
                  {healthQuery.data?.inventory?.cpuModel ?? ''}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">CPU / RAM Usage</div>
                <div className="font-mono">
                  {healthQuery.data?.latestTelemetry?.cpuUsagePct ?? 'N/A'}% CPU ·{' '}
                  {healthQuery.data?.latestTelemetry?.ramUsagePct ?? 'N/A'}% RAM
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Power / Monitors</div>
                <div>
                  {healthQuery.data?.latestTelemetry?.batteryPercent !== null &&
                  healthQuery.data?.latestTelemetry?.batteryPercent !== undefined
                    ? `${healthQuery.data.latestTelemetry.batteryPercent}%`
                    : healthQuery.data?.latestTelemetry?.powerStatus ?? 'AC'}{' '}
                  · {healthQuery.data?.latestTelemetry?.displayCount ?? inspectTarget?.monitorCount ?? 1}{' '}
                  display(s)
                </div>
              </div>
            </div>

            {(healthQuery.data?.capabilities?.length ?? 0) > 0 && (
              <div>
                <div className="font-semibold mb-1.5">Capabilities</div>
                <div className="flex flex-wrap gap-1.5">
                  {healthQuery.data?.capabilities.map((c) => (
                    <Badge
                      key={c.capability}
                      tone={c.status === 'available' || c.status === 'collecting' ? 'emerald' : 'neutral'}
                    >
                      {c.capability}: {c.status}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {(healthQuery.data?.recentEvents?.length ?? 0) > 0 && (
              <div>
                <div className="font-semibold mb-1.5">Recent System Events</div>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {healthQuery.data?.recentEvents.slice(0, 8).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex justify-between rounded border border-[var(--border-subtle)] px-2.5 py-1"
                    >
                      <span className="font-mono">{ev.eventType}</span>
                      <span className="text-[var(--text-muted)]">
                        {formatIstTimestamp(ev.occurredAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
