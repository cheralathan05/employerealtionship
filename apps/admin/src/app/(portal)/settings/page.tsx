'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OrganizationSettingsDto } from '@tekzow/shared';
import { Save, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ActiveSessionsPanel } from '@/components/auth/ActiveSessionsPanel';
import {
  Button,
  Card,
  ErrorState,
  Input,
  SelectInput,
  SkeletonRow,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Partial<OrganizationSettingsDto>>({});

  const query = useQuery({
    queryKey: ['organization-settings'],
    queryFn: () => apiFetch<OrganizationSettingsDto>('/organization/settings'),
  });

  useEffect(() => {
    if (query.data) {
      setForm(query.data);
    }
  }, [query.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<OrganizationSettingsDto>('/organization/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          organizationName: form.organizationName,
          timezone: form.timezone,
          defaultDailyTargetMinutes: Number(form.defaultDailyTargetMinutes),
          defaultWeeklyTargetMinutes: Number(form.defaultWeeklyTargetMinutes),
          idleThresholdSeconds: Number(form.idleThresholdSeconds),
          activityBucketSeconds: Number(form.activityBucketSeconds),
          heartbeatIntervalSeconds: Number(form.heartbeatIntervalSeconds),
          dataRetentionDays: Number(form.dataRetentionDays),
          openBreakRecoveryPolicy: form.openBreakRecoveryPolicy,
          notifyOnSyncFailure: Boolean(form.notifyOnSyncFailure),
          notifyOnIncompleteSession: Boolean(form.notifyOnIncompleteSession),
          notifyOnDeviceDisconnect: Boolean(form.notifyOnDeviceDisconnect),
        }),
      }),
    onSuccess: (updated) => {
      setForm(updated);
      toast.success('Organization settings saved');
      queryClient.invalidateQueries({ queryKey: ['organization-settings'] });
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Save failed'),
  });

  if (query.isError) {
    return (
      <ErrorState
        message={query.error instanceof ApiError ? query.error.message : 'Failed to load settings'}
        onRetry={() => query.refetch()}
      />
    );
  }

  if (query.isLoading) {
    return (
      <Card>
        <SkeletonRow cols={3} />
        <SkeletonRow cols={3} />
      </Card>
    );
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Settings className="h-5 w-5 text-cyan-400" /> Organization Settings
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Configure Tekzow SRS V1.0 defaults, tracking intervals, retention, and recovery rules
          </p>
        </div>
        <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
          <Save className="h-4 w-4" />
          {saveMutation.isPending ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>

      <Card className="p-5 space-y-5 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Organization Name</label>
            <Input
              value={form.organizationName ?? ''}
              onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">Display Timezone</label>
            <SelectInput
              className="w-full"
              value={form.timezone ?? 'Asia/Kolkata'}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            >
              <option value="Asia/Kolkata">Asia/Kolkata (IST, Default)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York</option>
              <option value="Europe/London">Europe/London</option>
              <option value="Asia/Singapore">Asia/Singapore</option>
            </SelectInput>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Daily Target (min)
            </label>
            <Input
              type="number"
              value={form.defaultDailyTargetMinutes ?? 480}
              onChange={(e) =>
                setForm({ ...form, defaultDailyTargetMinutes: Number(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Weekly Target (min)
            </label>
            <Input
              type="number"
              value={form.defaultWeeklyTargetMinutes ?? 2400}
              onChange={(e) =>
                setForm({ ...form, defaultWeeklyTargetMinutes: Number(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Idle Threshold (sec)
            </label>
            <Input
              type="number"
              min={15}
              max={3600}
              value={form.idleThresholdSeconds ?? 300}
              onChange={(e) => setForm({ ...form, idleThresholdSeconds: Number(e.target.value) })}
            />
            <span className="mt-1 block text-[10px] text-[var(--text-muted)]">
              Active -&gt; Idle trigger after 15–3600s inactivity (syncs live to portals &amp; rankings).
            </span>
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Activity Bucket (sec)
            </label>
            <Input
              type="number"
              value={form.activityBucketSeconds ?? 60}
              onChange={(e) =>
                setForm({ ...form, activityBucketSeconds: Number(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Heartbeat Interval (sec)
            </label>
            <Input
              type="number"
              value={form.heartbeatIntervalSeconds ?? 30}
              onChange={(e) =>
                setForm({ ...form, heartbeatIntervalSeconds: Number(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Data Retention (days)
            </label>
            <Input
              type="number"
              value={form.dataRetentionDays ?? 365}
              onChange={(e) => setForm({ ...form, dataRetentionDays: Number(e.target.value) })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Open Break Recovery Policy
            </label>
            <SelectInput
              className="w-full"
              value={form.openBreakRecoveryPolicy ?? 'CLOSE_AT_CLOCK_OUT'}
              onChange={(e) =>
                setForm({
                  ...form,
                  openBreakRecoveryPolicy: e.target.value as OrganizationSettingsDto['openBreakRecoveryPolicy'],
                })
              }
            >
              <option value="CLOSE_AT_CLOCK_OUT">Close at Clock Out</option>
              <option value="CLOSE_AT_LAST_HEARTBEAT">Close at Last Heartbeat</option>
            </SelectInput>
          </div>
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2.5">
          <div className="font-semibold text-[var(--text-primary)]">Notification Preferences</div>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.notifyOnSyncFailure)}
              onChange={(e) => setForm({ ...form, notifyOnSyncFailure: e.target.checked })}
              className="accent-cyan-500"
            />
            Notify administrators when offline synchronization batches fail
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.notifyOnIncompleteSession)}
              onChange={(e) => setForm({ ...form, notifyOnIncompleteSession: e.target.checked })}
              className="accent-cyan-500"
            />
            Notify administrators when an open break is recovered on clock-out
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.notifyOnDeviceDisconnect)}
              onChange={(e) => setForm({ ...form, notifyOnDeviceDisconnect: e.target.checked })}
              className="accent-cyan-500"
            />
            Notify administrators on unexpected device disconnects
          </label>
        </div>
      </Card>

      <ActiveSessionsPanel />
    </div>
  );
}
