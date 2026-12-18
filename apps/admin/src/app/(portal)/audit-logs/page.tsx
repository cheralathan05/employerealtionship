'use client';

import { useQuery } from '@tanstack/react-query';
import { Search, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  SelectInput,
  SkeletonRow,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

interface AuditRow {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  details: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
  actorUser: { id: string; fullName: string; email: string; role: string } | null;
}

export default function AuditLogsPage() {
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['audit-logs', search, entityType, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (search.trim()) params.set('search', search.trim());
      if (entityType) params.set('entityType', entityType);
      return apiFetch<{
        items: AuditRow[];
        total: number;
        page: number;
        totalPages: number;
      }>(`/audit-logs?${params.toString()}`);
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-cyan-400" /> Audit Logs
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Immutable security and operational audit trail across logins, employees, invitations,
          devices, corrections, reports, and settings
        </p>
      </div>

      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by action or actor name/email..."
            className="pl-8"
          />
        </div>
        <SelectInput
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Entities</option>
          <option value="user">User / Auth</option>
          <option value="employee">Employee</option>
          <option value="invitation">Invitation</option>
          <option value="device">Device</option>
          <option value="work_session">Work Session</option>
          <option value="report">Report</option>
          <option value="organization_settings">Settings</option>
        </SelectInput>
      </Card>

      <Card className="overflow-hidden">
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                query.error instanceof ApiError ? query.error.message : 'Failed to load audit logs'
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
              title="No audit events match"
              description="Audit entries are recorded automatically for every privileged operation."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {query.data?.items.map((row) => (
                    <tr key={row.id} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                        {formatIstTimestamp(row.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        {row.actorUser ? (
                          <div>
                            <div className="font-medium">{row.actorUser.fullName}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {row.actorUser.email}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)]">System</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="cyan">{row.action}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                        {row.entityType ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-muted)] max-w-md truncate">
                        {JSON.stringify(row.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
              <span>
                Page {query.data?.page} of {query.data?.totalPages} ({query.data?.total} records)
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
                  disabled={page >= (query.data?.totalPages ?? 1)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
