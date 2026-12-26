'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck2, CalendarPlus, Clock, CheckCircle2, XCircle } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Input, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';

const LEAVE_TYPE_OPTIONS = [
  { value: 'PERSONAL', label: 'Personal Leave' },
  { value: 'SICK', label: 'Sick Leave' },
  { value: 'CASUAL', label: 'Casual Leave' },
  { value: 'EARNED', label: 'Earned Leave' },
  { value: 'EMERGENCY', label: 'Emergency Leave' },
  { value: 'UNPAID', label: 'Unpaid Leave' },
  { value: 'OTHER', label: 'Other Leave' },
] as const;

export interface MyLeaveItem {
  id: string;
  leaveType: string;
  leaveTypeLabel: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  source: 'EMPLOYEE_REQUEST' | 'ADMIN_ASSIGNED';
  startDate: string;
  endDate: string;
  daysCount: number;
  reason: string;
  adminRemarks: string | null;
  rejectionReason: string | null;
  attachmentUrl: string | null;
  createdAt: string;
}

export interface MyHolidayItem {
  id: string;
  name: string;
  date: string;
  description: string | null;
  scope: string;
  departments: string[];
  isCancelled: boolean;
}

export interface MyLeavesResponse {
  todayKey: string;
  todayHoliday?: MyHolidayItem | null;
  todayLeave: MyLeaveItem | null;
  todayAttendanceStatus?: 'HOLIDAY' | 'LEAVE' | 'PRESENT' | 'ABSENT' | 'UPCOMING';
  todayAttendanceMessage?: string;
  summary: {
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    approvedDaysThisYear: number;
  };
  items: MyLeaveItem[];
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatReadableDate(dateStr: string): string {
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function calcDays(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00.000Z`).getTime();
  const e = new Date(`${end}T00:00:00.000Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.floor((e - s) / 86_400_000) + 1;
}

function statusTone(status: string): 'emerald' | 'amber' | 'rose' | 'neutral' {
  if (status === 'APPROVED') return 'emerald';
  if (status === 'PENDING') return 'amber';
  if (status === 'REJECTED') return 'rose';
  return 'neutral';
}

/**
 * Prominent banner shown on the Employee Dashboard when today is a declared company holiday.
 */
export function CompanyHolidayTodayBanner({ holiday }: { holiday: MyHolidayItem }) {
  return (
    <Card className="p-4 border-violet-500/40 bg-violet-500/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/20 text-violet-400 shrink-0">
            <CalendarCheck2 className="h-5 w-5" />
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                Today is a declared company holiday.
              </span>
              <Badge tone="cyan">Attendance Status: HOLIDAY</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--text-secondary)]">
              <span>
                <strong>Holiday:</strong> {holiday.name}
              </span>
              <span>
                <strong>Date:</strong> {formatReadableDate(holiday.date)}
              </span>
            </div>
            {holiday.description && (
              <div className="text-[var(--text-secondary)]">{holiday.description}</div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * Prominent banner shown on the Employee Dashboard when today is an approved leave day.
 */
export function ApprovedLeaveTodayBanner({ leave }: { leave: MyLeaveItem }) {
  return (
    <Card className="p-4 border-cyan-500/40 bg-cyan-500/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 shrink-0">
            <CalendarCheck2 className="h-5 w-5" />
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                Today is your approved leave day.
              </span>
              <Badge tone="emerald">Leave Approved</Badge>
              <Badge tone="cyan">Attendance Status: LEAVE</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--text-secondary)]">
              <span>
                <strong>Leave Date:</strong>{' '}
                {leave.startDate === leave.endDate
                  ? formatReadableDate(leave.startDate)
                  : `${formatReadableDate(leave.startDate)} – ${formatReadableDate(leave.endDate)}`}
              </span>
              <span>
                <strong>Leave Type:</strong> {leave.leaveTypeLabel}
              </span>
              <span>
                <strong>Status:</strong> Approved (
                {leave.source === 'ADMIN_ASSIGNED' ? 'Admin Assigned' : 'Requested'})
              </span>
            </div>
            {leave.adminRemarks && (
              <div className="text-[var(--text-secondary)]">
                <strong>Admin Remarks:</strong> {leave.adminRemarks}
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * Dedicated "My Leaves" tab for the Employee Portal.
 */
export function EmployeeLeavesPanel() {
  const queryClient = useQueryClient();
  const [leaveType, setLeaveType] = useState('PERSONAL');
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [reason, setReason] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');

  const leavesQuery = useQuery({
    queryKey: ['employee-my-leaves'],
    queryFn: () => apiFetch<MyLeavesResponse>('/leave/my'),
    refetchInterval: 20_000,
  });

  const daysCount = useMemo(() => calcDays(startDate, endDate), [startDate, endDate]);

  const applyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/leave/apply', {
        method: 'POST',
        body: JSON.stringify({
          leaveType,
          startDate,
          endDate,
          reason,
          attachmentUrl: attachmentUrl.trim() || null,
        }),
      }),
    onSuccess: () => {
      toast.success('Leave application submitted (Pending approval)');
      setReason('');
      setAttachmentUrl('');
      void queryClient.invalidateQueries({ queryKey: ['employee-my-leaves'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-leave-requests'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to submit leave request');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/leave/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Leave request cancelled');
      void queryClient.invalidateQueries({ queryKey: ['employee-my-leaves'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-leave-requests'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to cancel request');
    },
  });

  const data = leavesQuery.data;

  return (
    <div className="space-y-4">
      {data?.todayLeave && <ApprovedLeaveTodayBanner leave={data.todayLeave} />}

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Pending Requests</div>
          <div className="mt-1 text-2xl font-extrabold text-amber-500 tabular-nums">
            {data?.summary.pendingCount ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Approved Requests</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-500 tabular-nums">
            {data?.summary.approvedCount ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Rejected Requests</div>
          <div className="mt-1 text-2xl font-extrabold text-rose-500 tabular-nums">
            {data?.summary.rejectedCount ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Approved Days (Year)</div>
          <div className="mt-1 text-2xl font-extrabold text-cyan-400 tabular-nums">
            {data?.summary.approvedDaysThisYear ?? 0}
          </div>
        </Card>
      </div>

      {/* Apply for Leave Form */}
      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <CalendarPlus className="h-4 w-4 text-[#2563EB]" />
            Apply for Leave
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Submit a leave request for admin review. You will be notified immediately once decided.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Leave Type
            </label>
            <SelectInput value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
              {LEAVE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </SelectInput>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Start Date
            </label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) setEndDate(e.target.value);
              }}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              End Date
            </label>
            <Input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Number of Days
            </label>
            <div className="flex h-9 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 font-semibold text-[var(--text-primary)] tabular-nums">
              {daysCount} {daysCount === 1 ? 'day' : 'days'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Reason for Leave *
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain the reason for your leave..."
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Supporting Document Link (optional)
            </label>
            <Input
              value={attachmentUrl}
              onChange={(e) => setAttachmentUrl(e.target.value)}
              placeholder="https://... (optional medical note or document link)"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            loading={applyMutation.isPending}
            disabled={daysCount <= 0 || reason.trim().length < 3}
            onClick={() => applyMutation.mutate()}
          >
            Submit Leave Application
          </Button>
        </div>
      </Card>

      {/* Application History */}
      <Card className="p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">My Leave History</h3>
        {(data?.items?.length ?? 0) === 0 ? (
          <EmptyState
            title="No leave applications yet"
            description="Submitted leave requests and admin-assigned leaves will appear here."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="bg-[var(--bg-canvas)]/70">
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2.5 pl-4 pr-3">Leave Type</th>
                  <th className="py-2.5 px-3">Dates &amp; Days</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3">Reason / Remarks</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(data?.items ?? []).map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-canvas)]/60">
                    <td className="py-3 pl-4 pr-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      {item.leaveTypeLabel}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                      <div>
                        {formatReadableDate(item.startDate)}
                        {item.startDate !== item.endDate
                          ? ` – ${formatReadableDate(item.endDate)}`
                          : ''}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {item.daysCount} {item.daysCount === 1 ? 'day' : 'days'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <Badge tone={item.source === 'ADMIN_ASSIGNED' ? 'cyan' : 'neutral'}>
                        {item.source === 'ADMIN_ASSIGNED' ? 'Admin Assigned' : 'Requested'}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 max-w-[260px]">
                      <div className="text-[var(--text-primary)] truncate" title={item.reason}>
                        {item.reason}
                      </div>
                      {item.adminRemarks && (
                        <div className="text-[11px] text-emerald-500 truncate">
                          Remarks: {item.adminRemarks}
                        </div>
                      )}
                      {item.rejectionReason && (
                        <div className="text-[11px] text-rose-500 truncate">
                          Rejected: {item.rejectionReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <Badge tone={statusTone(item.status)}>
                        {item.status === 'APPROVED' && <CheckCircle2 className="h-3 w-3 mr-1" />}
                        {item.status === 'PENDING' && <Clock className="h-3 w-3 mr-1" />}
                        {item.status === 'REJECTED' && <XCircle className="h-3 w-3 mr-1" />}
                        {item.status}
                      </Badge>
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      {item.status === 'PENDING' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={cancelMutation.isPending}
                          onClick={() => cancelMutation.mutate(item.id)}
                        >
                          Cancel
                        </Button>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
