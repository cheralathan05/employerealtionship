'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Eye, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useDateRange } from '@/components/admin-shell';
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
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp, formatSeconds } from '@/lib/format';

interface WorkSessionRow {
  id: string;
  clockInAt: string;
  clockOutAt: string | null;
  totalSeconds: number;
  breakSeconds: number;
  netWorkSeconds: number;
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  status: string;
  hasDataQualityWarning: boolean;
  dataQualityFlags: string[];
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: string;
  };
  device: { id: string; deviceName: string; platform: string } | null;
  breaks: Array<{
    id: string;
    startedAt: string;
    endedAt: string | null;
    durationSeconds: number;
    recoveryClosed: boolean;
  }>;
  corrections: Array<{
    id: string;
    reason: string;
    status: string;
    createdAt: string;
  }>;
}

export default function SessionsPage() {
  const { from, to } = useDateRange();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<WorkSessionRow | null>(null);
  const [corrClockIn, setCorrClockIn] = useState('');
  const [corrClockOut, setCorrClockOut] = useState('');
  const [corrBreakMin, setCorrBreakMin] = useState('0');
  const [corrReason, setCorrReason] = useState('');

  const sessionsQuery = useQuery({
    queryKey: ['sessions', from, to, statusFilter, page],
    queryFn: () => {
      const params = new URLSearchParams({ from, to, page: String(page), limit: '15' });
      if (statusFilter) params.set('status', statusFilter);
      return apiFetch<{
        items: WorkSessionRow[];
        total: number;
        page: number;
        totalPages: number;
      }>(`/sessions?${params.toString()}`);
    },
  });

  const requestsQuery = useQuery({
    queryKey: ['correction-requests'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          status: string;
          reason: string;
          createdAt: string;
          session: {
            id: string;
            clockInAt: string;
            employee: { fullName: string; employeeCode: string };
          };
        }>
      >('/sessions/correction-requests'),
  });

  const detailQuery = useQuery({
    queryKey: ['session-detail', detailId],
    queryFn: () => apiFetch<WorkSessionRow & { activityEvents: Array<{ id: string; recordedAt: string; keyboardCount: number; mouseClickCount: number; activeSeconds: number; idleSeconds: number }> }>(`/sessions/${detailId}`),
    enabled: Boolean(detailId),
  });

  const correctionMutation = useMutation({
    mutationFn: () => {
      if (!correcting) throw new Error('No session selected');
      return apiFetch(`/sessions/${correcting.id}/correction`, {
        method: 'POST',
        body: JSON.stringify({
          clockInAt: new Date(corrClockIn).toISOString(),
          clockOutAt: corrClockOut ? new Date(corrClockOut).toISOString() : null,
          breakMinutes: Number(corrBreakMin),
          reason: corrReason,
        }),
      });
    },
    onSuccess: () => {
      toast.success('Session corrected & audit trail preserved');
      setCorrecting(null);
      setCorrReason('');
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Failed to apply correction'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVE' | 'REJECT' }) =>
      apiFetch(`/sessions/correction-requests/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      toast.success('Correction request reviewed');
      queryClient.invalidateQueries({ queryKey: ['correction-requests'] });
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Review failed'),
  });

  const openCorrectionModal = (s: WorkSessionRow) => {
    setCorrecting(s);
    const toLocalInput = (iso: string | null) =>
      iso ? new Date(iso).toISOString().slice(0, 16) : '';
    setCorrClockIn(toLocalInput(s.clockInAt));
    setCorrClockOut(toLocalInput(s.clockOutAt));
    setCorrBreakMin(String(Math.floor(s.breakSeconds / 60)));
    setCorrReason('');
  };

  const pendingRequests = (requestsQuery.data ?? []).filter((r) => r.status === 'PENDING');

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Clock className="h-5 w-5 text-cyan-400" /> Work Sessions
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Inspect session timelines, break intervals, and apply reason-audited corrections
          </p>
        </div>

        <SelectInput
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Session Statuses</option>
          <option value="WORKING">Working</option>
          <option value="ON_BREAK">On Break</option>
          <option value="COMPLETED">Completed</option>
          <option value="INTERRUPTED">Interrupted</option>
        </SelectInput>
      </div>

      {pendingRequests.length > 0 && (
        <Card className="p-4 border-amber-500/30 bg-amber-500/5 space-y-2.5">
          <div className="text-xs font-semibold text-amber-300">
            Pending Employee Correction Requests ({pendingRequests.length})
          </div>
          {pendingRequests.map((req) => (
            <div
              key={req.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
            >
              <div>
                <span className="font-medium">{req.session.employee.fullName}</span>{' '}
                <span className="font-mono text-cyan-300">
                  ({req.session.employee.employeeCode})
                </span>{' '}
                · {req.reason}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  onClick={() => reviewMutation.mutate({ id: req.id, decision: 'APPROVE' })}
                >
                  <Check className="h-3.5 w-3.5" /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => reviewMutation.mutate({ id: req.id, decision: 'REJECT' })}
                >
                  <X className="h-3.5 w-3.5" /> Reject
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      <Card className="overflow-hidden">
        {sessionsQuery.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                sessionsQuery.error instanceof ApiError
                  ? sessionsQuery.error.message
                  : 'Failed to load sessions'
              }
              onRetry={() => sessionsQuery.refetch()}
            />
          </div>
        ) : sessionsQuery.isLoading ? (
          <div>
            <SkeletonRow cols={7} />
            <SkeletonRow cols={7} />
          </div>
        ) : (sessionsQuery.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No work sessions found"
              description="No sessions match the selected date range and status."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Device</th>
                    <th className="px-4 py-3">Clock In → Out</th>
                    <th className="px-4 py-3">Elapsed / Break / Net</th>
                    <th className="px-4 py-3">Active / Idle / Uncl.</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sessionsQuery.data?.items.map((s) => (
                    <tr key={s.id} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="px-4 py-3">
                        <div className="font-medium">{s.employee.fullName}</div>
                        <div className="font-mono text-[11px] text-cyan-300">
                          {s.employee.employeeCode}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {s.device?.deviceName ?? '—'}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <div>{formatIstTimestamp(s.clockInAt)}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          → {s.clockOutAt ? formatIstTimestamp(s.clockOutAt) : 'Open session'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {formatSeconds(s.totalSeconds)} / {formatSeconds(s.breakSeconds)} /{' '}
                        <span className="text-cyan-300">{formatSeconds(s.netWorkSeconds)}</span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        <span className="text-emerald-300">{formatSeconds(s.activeSeconds)}</span> /{' '}
                        <span className="text-amber-300">{formatSeconds(s.idleSeconds)}</span> /{' '}
                        <span className="text-[var(--text-muted)]">
                          {formatSeconds(s.unclassifiedSeconds)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            s.status === 'COMPLETED'
                              ? 'emerald'
                              : s.status === 'INTERRUPTED'
                                ? 'rose'
                                : 'cyan'
                          }
                        >
                          {s.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setDetailId(s.id)}>
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => openCorrectionModal(s)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
              <span>
                Page {sessionsQuery.data?.page} of {sessionsQuery.data?.totalPages} (
                {sessionsQuery.data?.total} sessions)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= (sessionsQuery.data?.totalPages ?? 1)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Session Timeline Modal */}
      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title="Session Timeline & Audit History"
        maxWidth="max-w-2xl"
      >
        {detailQuery.isLoading ? (
          <div className="text-xs text-[var(--text-secondary)]">Loading timeline...</div>
        ) : detailQuery.data ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div>
                <span className="text-[var(--text-muted)]">Session ID</span>
                <div className="font-mono mt-0.5">{detailQuery.data.id}</div>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Employee</span>
                <div className="font-medium mt-0.5">
                  {detailQuery.data.employee.fullName} ({detailQuery.data.employee.employeeCode})
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-semibold mb-2">Breaks ({detailQuery.data.breaks.length})</h3>
              {detailQuery.data.breaks.length === 0 ? (
                <p className="text-[var(--text-muted)]">No breaks recorded.</p>
              ) : (
                <div className="space-y-1.5">
                  {detailQuery.data.breaks.map((b) => (
                    <div
                      key={b.id}
                      className="flex justify-between rounded border border-[var(--border-subtle)] px-3 py-1.5"
                    >
                      <span>
                        {formatIstTimestamp(b.startedAt)} →{' '}
                        {b.endedAt ? formatIstTimestamp(b.endedAt) : 'Open'}
                      </span>
                      <span className="font-mono">{formatSeconds(b.durationSeconds)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="font-semibold mb-2">
                Correction History ({detailQuery.data.corrections.length})
              </h3>
              {detailQuery.data.corrections.length === 0 ? (
                <p className="text-[var(--text-muted)]">No manual corrections applied.</p>
              ) : (
                <div className="space-y-1.5">
                  {detailQuery.data.corrections.map((c) => (
                    <div
                      key={c.id}
                      className="rounded border border-[var(--border-subtle)] px-3 py-2"
                    >
                      <div className="flex justify-between">
                        <Badge tone="cyan">{c.status}</Badge>
                        <span className="text-[var(--text-muted)]">
                          {formatIstTimestamp(c.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-[var(--text-secondary)]">{c.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Reason-Required Session Correction Modal */}
      <Modal
        open={Boolean(correcting)}
        onClose={() => setCorrecting(null)}
        title="Apply Audited Session Correction"
        description="Original timestamps and break totals are preserved immutably in session_corrections and audit_logs."
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Corrected Clock In (UTC input)
            </label>
            <Input
              type="datetime-local"
              value={corrClockIn}
              onChange={(e) => setCorrClockIn(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Corrected Clock Out (UTC input, leave empty if open)
            </label>
            <Input
              type="datetime-local"
              value={corrClockOut}
              onChange={(e) => setCorrClockOut(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Total Break Duration (minutes)
            </label>
            <Input
              type="number"
              min={0}
              value={corrBreakMin}
              onChange={(e) => setCorrBreakMin(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Reason for Correction (mandatory, min 10 chars)
            </label>
            <textarea
              rows={3}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Explain why this record is being corrected..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs focus:border-cyan-500/70 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCorrecting(null)}>
              Cancel
            </Button>
            <Button
              disabled={corrReason.trim().length < 10 || correctionMutation.isPending}
              onClick={() => correctionMutation.mutate()}
            >
              {correctionMutation.isPending ? 'Saving...' : 'Apply Correction'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
