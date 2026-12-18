'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createInvitationSchema } from '@tekzow/shared';
import { AlertTriangle, Ban, Eye, MailPlus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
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
import {
  InvitationSuccessBanner,
  SentInvitationNotice,
} from '@/components/workforce/InvitationSuccessBanner';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

interface InvitationRow {
  id: string;
  employeeId?: string | null;
  fullName: string;
  email: string;
  employeeCode: string;
  department: string;
  designation: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
  deliveryStatus?:
    | 'DRAFT'
    | 'PENDING'
    | 'SENT'
    | 'DELIVERED'
    | 'FAILED'
    | 'EXPIRED'
    | 'ACCEPTED'
    | 'CANCELLED';
  deliveryProvider?: string | null;
  deliveryError?: string | null;
  expiresAt: string;
  lastSentAt: string | null;
  createdAt: string;
  invitedBy: { fullName: string };
}

type InviteInput = z.input<typeof createInvitationSchema>;
type InviteOutput = z.output<typeof createInvitationSchema>;

export default function InvitationsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [sentNotice, setSentNotice] = useState<SentInvitationNotice | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['invitations', statusFilter],
    queryFn: () =>
      apiFetch<{
        items: InvitationRow[];
        emailStatus: { configured: boolean; provider: string; details: string };
      }>(statusFilter ? `/invitations?status=${statusFilter}` : '/invitations'),
  });

  const managersQuery = useQuery({
    queryKey: ['invitations-managers'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; fullName: string; employeeCode: string }> }>(
        '/employees?limit=100',
      ),
  });

  const form = useForm<InviteInput, unknown, InviteOutput>({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: {
      dailyTargetMinutes: 480,
      weeklyTargetMinutes: 2400,
      joiningDate: new Date().toISOString().slice(0, 10),
    },
  });

  const openInviteModal = () => {
    setSendError(null);
    setIdempotencyKey(crypto.randomUUID());
    setInviteOpen(true);
  };

  const sendMutation = useMutation({
    mutationFn: (values: InviteOutput) =>
      apiFetch<InvitationRow>('/invitations', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          reportingManagerId: values.reportingManagerId || undefined,
          idempotencyKey,
        }),
      }),
    onSuccess: (created) => {
      toast.success(`Employee invitation sent to ${created.email}`);
      setSendError(null);
      setSentNotice({
        id: created.id,
        employeeId: created.employeeId,
        fullName: created.fullName,
        email: created.email,
        employeeCode: created.employeeCode,
        status: created.status,
        deliveryStatus: created.deliveryStatus ?? 'SENT',
      });
      setInviteOpen(false);
      form.reset({
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
        joiningDate: new Date().toISOString().slice(0, 10),
      });
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Failed to send invitation';
      setSendError(msg);
      toast.error(msg);
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) => apiFetch<InvitationRow>(`/invitations/${id}/resend`, { method: 'POST' }),
    onSuccess: (updated) => {
      toast.success(`Invitation resent to ${updated.email}`);
      setSentNotice({
        id: updated.id,
        employeeId: updated.employeeId,
        fullName: updated.fullName,
        email: updated.email,
        employeeCode: updated.employeeCode,
        status: updated.status,
        deliveryStatus: updated.deliveryStatus ?? 'SENT',
      });
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Resend failed'),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/invitations/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Invitation cancelled');
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Cancel failed'),
  });

  const statusTone = (status: InvitationRow['status']) => {
    if (status === 'ACCEPTED') return 'emerald';
    if (status === 'PENDING') return 'cyan';
    if (status === 'EXPIRED') return 'amber';
    return 'rose';
  };

  const deliveryTone = (deliveryStatus?: InvitationRow['deliveryStatus']) => {
    if (deliveryStatus === 'DELIVERED' || deliveryStatus === 'ACCEPTED' || deliveryStatus === 'SENT') {
      return 'emerald';
    }
    if (deliveryStatus === 'FAILED' || deliveryStatus === 'CANCELLED') return 'rose';
    return 'amber';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <MailPlus className="h-5 w-5 text-cyan-400" /> Employee Invitations
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Send real onboarding invitation links, track delivery status, resend, or cancel
          </p>
        </div>

        <div className="flex items-center gap-2">
          <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="ACCEPTED">Accepted</option>
            <option value="EXPIRED">Expired</option>
            <option value="REVOKED">Cancelled</option>
          </SelectInput>
          <Button onClick={openInviteModal}>
            <MailPlus className="h-4 w-4" /> Invite Employee
          </Button>
        </div>
      </div>

      <InvitationSuccessBanner notice={sentNotice} onDismiss={() => setSentNotice(null)} />

      {query.data && !query.data.emailStatus.configured && (
        <Card className="p-4 border-amber-500/35 bg-amber-500/8 flex items-start gap-3 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-amber-200">Email Provider Not Configured</div>
            <p className="mt-0.5 text-amber-200/80">{query.data.emailStatus.details}</p>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                query.error instanceof ApiError
                  ? query.error.message
                  : 'Failed to load invitations'
              }
              onRetry={() => query.refetch()}
            />
          </div>
        ) : query.isLoading ? (
          <div>
            <SkeletonRow cols={7} />
            <SkeletonRow cols={7} />
          </div>
        ) : (query.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No invitations yet"
              description="Send an invitation to onboard an employee with secure one-time password setup."
              action={
                <Button onClick={openInviteModal}>
                  <MailPlus className="h-4 w-4" /> Invite Employee
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Invitee</th>
                  <th className="px-4 py-3">Role &amp; Dept</th>
                  <th className="px-4 py-3">Invitation</th>
                  <th className="px-4 py-3">Delivery</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {query.data?.items.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[var(--bg-elevated)]/40">
                    <td className="px-4 py-3 font-mono text-cyan-300">{inv.employeeCode}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{inv.fullName}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{inv.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      {inv.designation} · {inv.department}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(inv.status)}>
                        {inv.status === 'REVOKED' ? 'CANCELLED' : inv.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <Badge tone={deliveryTone(inv.deliveryStatus)}>
                          {inv.deliveryStatus ?? 'PENDING'}
                        </Badge>
                        {inv.deliveryError && (
                          <span className="text-[10px] text-rose-400 max-w-[180px] truncate" title={inv.deliveryError}>
                            {inv.deliveryError}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatIstTimestamp(inv.expiresAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {inv.employeeId && (
                          <Link href={`/employees/${inv.employeeId}`}>
                            <Button variant="ghost" size="sm" title="View employee">
                              <Eye className="h-3 w-3" />
                            </Button>
                          </Link>
                        )}
                        {(inv.status === 'PENDING' || inv.status === 'EXPIRED') && (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={resendMutation.isPending}
                              onClick={() => resendMutation.mutate(inv.id)}
                            >
                              <RefreshCw className="h-3 w-3" />{' '}
                              {inv.deliveryStatus === 'FAILED' ? 'Retry' : 'Resend'}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={revokeMutation.isPending}
                              onClick={() => revokeMutation.mutate(inv.id)}
                            >
                              <Ban className="h-3 w-3" /> Cancel
                            </Button>
                          </>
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
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Employee"
        description="Creates an INVITED employee record and sends a real single-use activation email."
      >
        <form
          onSubmit={form.handleSubmit((vals) => {
            setSendError(null);
            sendMutation.mutate(vals);
          })}
          className="space-y-3.5"
        >
          {sendError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300 flex items-center justify-between gap-2">
              <span>{sendError}</span>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={sendMutation.isPending}
              >
                Retry Sending
              </Button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Full Name</label>
              <Input {...form.register('fullName')} placeholder="Ananya Rao" />
              {form.formState.errors.fullName && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {form.formState.errors.fullName.message}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Employee Code
              </label>
              <Input {...form.register('employeeCode')} placeholder="TZ-101" />
              {form.formState.errors.employeeCode && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {form.formState.errors.employeeCode.message}
                </p>
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Official Email (Fixed Account Identity)
            </label>
            <Input {...form.register('email')} type="email" placeholder="ananya@tekzow.com" />
            {form.formState.errors.email && (
              <p className="mt-1 text-[11px] text-rose-400">
                {form.formState.errors.email.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Reporting Manager (optional)
            </label>
            <SelectInput {...form.register('reportingManagerId')} className="w-full">
              <option value="">No reporting manager assigned</option>
              {(managersQuery.data?.items ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName} ({m.employeeCode})
                </option>
              ))}
            </SelectInput>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Joining Date
              </label>
              <Input type="date" {...form.register('joiningDate')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Daily (min)
              </label>
              <Input type="number" {...form.register('dailyTargetMinutes')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Weekly (min)
              </label>
              <Input type="number" {...form.register('weeklyTargetMinutes')} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={sendMutation.isPending}>
              <MailPlus className="h-4 w-4" />
              {sendMutation.isPending ? 'Sending...' : 'Send Invitation'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
