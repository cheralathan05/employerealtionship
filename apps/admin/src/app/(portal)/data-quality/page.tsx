'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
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
  StatCard,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

interface DataQualityIssueRow {
  id: string;
  issueType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  title: string;
  explanation: string;
  recommendedAction: string;
  resolutionNote: string | null;
  detectedAt: string;
  resolvedAt: string | null;
  employee: { id: string; fullName: string; employeeCode: string; department: string } | null;
  session: { id: string; clockInAt: string; status: string } | null;
  resolvedBy: { fullName: string; email: string } | null;
}

export default function DataQualityPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [resolving, setResolving] = useState<DataQualityIssueRow | null>(null);
  const [resolutionStatus, setResolutionStatus] = useState<'ACKNOWLEDGED' | 'RESOLVED'>('RESOLVED');
  const [resolutionNote, setResolutionNote] = useState('');

  const query = useQuery({
    queryKey: ['data-quality-issues', statusFilter, severityFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (severityFilter) params.set('severity', severityFilter);
      const qs = params.toString();
      return apiFetch<{
        items: DataQualityIssueRow[];
        summary: { openCount: number; highCount: number; resolvedCount: number };
      }>(`/data-quality/issues${qs ? `?${qs}` : ''}`);
    },
  });

  const scanMutation = useMutation({
    mutationFn: () => apiFetch<{ createdCount: number }>('/data-quality/scan', { method: 'POST' }),
    onSuccess: (res) => {
      toast.success(`Scan complete (${res.createdCount} new issues detected)`);
      queryClient.invalidateQueries({ queryKey: ['data-quality-issues'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Scan failed'),
  });

  const resolveMutation = useMutation({
    mutationFn: () => {
      if (!resolving) throw new Error('No issue selected');
      return apiFetch(`/data-quality/issues/${resolving.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status: resolutionStatus, resolutionNote }),
      });
    },
    onSuccess: () => {
      toast.success('Data-quality issue updated');
      setResolving(null);
      setResolutionNote('');
      queryClient.invalidateQueries({ queryKey: ['data-quality-issues'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Resolution failed'),
  });

  const severityTone = (sev: DataQualityIssueRow['severity']) =>
    sev === 'HIGH' ? 'rose' : sev === 'MEDIUM' ? 'amber' : 'neutral';

  const statusTone = (st: DataQualityIssueRow['status']) =>
    st === 'RESOLVED' ? 'emerald' : st === 'ACKNOWLEDGED' ? 'cyan' : 'amber';

  return (
    <div className="space-y-5 animate-panel-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-400" /> Data Quality Center
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Investigate incomplete sessions, heartbeat gaps, open-break recoveries, and sync
            failures with full auditability
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="OPEN">Open</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="RESOLVED">Resolved</option>
          </SelectInput>

          <SelectInput value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
            <option value="">All Severities</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </SelectInput>

          <Button
            variant="secondary"
            size="sm"
            disabled={scanMutation.isPending}
            onClick={() => scanMutation.mutate()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {scanMutation.isPending ? 'Scanning...' : 'Run Quality Scan'}
          </Button>
        </div>
      </div>

      {query.data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <StatCard
            label="Open Issues"
            value={query.data.summary.openCount}
            sublabel="Awaiting administrator review"
            accent="amber"
          />
          <StatCard
            label="High Severity"
            value={query.data.summary.highCount}
            sublabel="Unresolved high-priority flags"
            accent="rose"
          />
          <StatCard
            label="Resolved Issues"
            value={query.data.summary.resolvedCount}
            sublabel="Closed with audit note"
            accent="emerald"
          />
        </div>
      )}

      <Card className="overflow-hidden">
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                query.error instanceof ApiError
                  ? query.error.message
                  : 'Failed to load data-quality issues'
              }
              onRetry={() => query.refetch()}
            />
          </div>
        ) : query.isLoading ? (
          <div>
            <SkeletonRow cols={5} />
            <SkeletonRow cols={5} />
          </div>
        ) : (query.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No data-quality issues detected"
              description="Run a scan or check back once desktop sessions and synchronization batches are recorded."
            />
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {query.data?.items.map((issue) => (
              <div
                key={issue.id}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 text-xs hover:bg-[var(--bg-elevated)]/40"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={severityTone(issue.severity)}>{issue.severity}</Badge>
                    <Badge tone={statusTone(issue.status)}>{issue.status}</Badge>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {issue.issueType}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">{issue.title}</span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{issue.explanation}</p>
                  <p className="text-[11px] text-cyan-300/90">
                    Recommended: {issue.recommendedAction}
                  </p>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Detected {formatIstTimestamp(issue.detectedAt)}
                    {issue.employee && (
                      <>
                        {' · '}
                        <Link
                          href={`/employees/${issue.employee.id}`}
                          className="text-cyan-400 hover:underline"
                        >
                          {issue.employee.fullName} ({issue.employee.employeeCode})
                        </Link>
                      </>
                    )}
                    {issue.resolutionNote && (
                      <span className="block mt-1 text-emerald-300">
                        Resolution note: {issue.resolutionNote} (
                        {issue.resolvedBy?.fullName ?? 'Admin'})
                      </span>
                    )}
                  </div>
                </div>

                {issue.status !== 'RESOLVED' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setResolving(issue);
                      setResolutionStatus('RESOLVED');
                      setResolutionNote('');
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(resolving)}
        onClose={() => setResolving(null)}
        title="Resolve Data-Quality Issue"
        description="Resolving logs an audit entry without silently modifying recorded work-session timestamps."
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">New Status</label>
            <SelectInput
              className="w-full"
              value={resolutionStatus}
              onChange={(e) =>
                setResolutionStatus(e.target.value as 'ACKNOWLEDGED' | 'RESOLVED')
              }
            >
              <option value="RESOLVED">Resolved</option>
              <option value="ACKNOWLEDGED">Acknowledged (under review)</option>
            </SelectInput>
          </div>
          <div>
            <label className="mb-1 block text-[var(--text-secondary)]">
              Resolution Note (min 5 characters)
            </label>
            <textarea
              rows={3}
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
              placeholder="Document investigation findings..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setResolving(null)}>
              Cancel
            </Button>
            <Button
              disabled={resolutionNote.trim().length < 5 || resolveMutation.isPending}
              onClick={() => resolveMutation.mutate()}
            >
              {resolveMutation.isPending ? 'Saving...' : 'Save Resolution'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
