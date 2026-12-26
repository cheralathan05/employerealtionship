'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck2,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Eye,
  Search,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  SelectInput,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';

type SubTab = 'requests' | 'assign' | 'manual';

export const LEAVE_TYPE_OPTIONS = [
  { value: 'PERSONAL', label: 'Personal Leave' },
  { value: 'SICK', label: 'Sick Leave' },
  { value: 'CASUAL', label: 'Casual Leave' },
  { value: 'EARNED', label: 'Earned Leave' },
  { value: 'EMERGENCY', label: 'Emergency Leave' },
  { value: 'COMPANY_GRANTED', label: 'Company Granted Leave' },
  { value: 'UNPAID', label: 'Unpaid Leave' },
  { value: 'OTHER', label: 'Other Leave' },
] as const;

interface LeaveRequestItem {
  id: string;
  employeeId: string;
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
  reviewedAt: string | null;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    department: string;
    designation: string;
  };
}

interface ManualAttendanceRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  date: string;
  status: string;
  source: 'APPROVED_LEAVE' | 'ADMIN_OVERRIDE' | 'AUTO_TRACKED' | 'UNMARKED';
  remarks: string | null;
  leaveType: string | null;
  leaveSource: string | null;
  netWorkMinutes: number;
  activeMinutes: number;
  idleMinutes: number;
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(base: string, days: number): string {
  const dt = new Date(`${base}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function formatReadableDate(dateStr: string): string {
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function statusBadgeTone(status: string): 'emerald' | 'amber' | 'rose' | 'cyan' | 'neutral' {
  switch (status) {
    case 'APPROVED':
    case 'PRESENT':
      return 'emerald';
    case 'PENDING':
    case 'HALF_DAY':
      return 'amber';
    case 'REJECTED':
    case 'ABSENT':
      return 'rose';
    case 'LEAVE':
    case 'HOLIDAY':
      return 'cyan';
    default:
      return 'neutral';
  }
}

export function AdminLeaveAndManualPanel() {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<SubTab>('requests');

  // Leave Requests state
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [reviewItem, setReviewItem] = useState<LeaveRequestItem | null>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  // Assign Leave state
  const [assignSelectedIds, setAssignSelectedIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignStart, setAssignStart] = useState(todayIso());
  const [assignEnd, setAssignEnd] = useState(todayIso());
  const [assignType, setAssignType] = useState('COMPANY_GRANTED');
  const [assignReason, setAssignReason] = useState('');
  const [assignRemarks, setAssignRemarks] = useState('');

  // Manual Attendance state
  const [attFrom, setAttFrom] = useState(todayIso());
  const [attTo, setAttTo] = useState(todayIso());
  const [attDept, setAttDept] = useState('ALL');
  const [attEmployeeId, setAttEmployeeId] = useState('');
  const [attStatus, setAttStatus] = useState('ALL');
  const [markingRow, setMarkingRow] = useState<ManualAttendanceRow | null>(null);
  const [markStatus, setMarkStatus] = useState('PRESENT');
  const [markRemarks, setMarkRemarks] = useState('');

  const requestsQuery = useQuery({
    queryKey: ['admin-leave-requests', statusFilter, sourceFilter, deptFilter, searchTerm],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (sourceFilter !== 'ALL') qs.set('source', sourceFilter);
      if (deptFilter !== 'ALL') qs.set('department', deptFilter);
      if (searchTerm.trim()) qs.set('search', searchTerm.trim());
      const suffix = qs.toString();
      return apiFetch<{
        summary: {
          total: number;
          pending: number;
          approved: number;
          rejected: number;
          adminAssigned: number;
        };
        items: LeaveRequestItem[];
      }>(suffix ? `/leave/requests?${suffix}` : '/leave/requests');
    },
    refetchInterval: 5_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const employeesQuery = useQuery({
    queryKey: ['admin-leave-employees'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          employeeCode: string;
          fullName: string;
          department: string;
          designation: string;
        }>
      >('/employees?limit=200').then((res) =>
        Array.isArray(res) ? res : ((res as unknown as { items?: typeof res }).items ?? []),
      ),
  });

  const manualQuery = useQuery({
    queryKey: ['admin-manual-attendance', attFrom, attTo, attDept, attEmployeeId, attStatus],
    queryFn: () => {
      const qs = new URLSearchParams({ from: attFrom, to: attTo });
      if (attDept !== 'ALL') qs.set('department', attDept);
      if (attEmployeeId) qs.set('employeeId', attEmployeeId);
      if (attStatus !== 'ALL') qs.set('status', attStatus);
      return apiFetch<{
        from: string;
        to: string;
        todayKey: string;
        rows: ManualAttendanceRow[];
      }>(`/leave/attendance?${qs.toString()}`);
    },
    enabled: subTab === 'manual',
  });

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const e of employeesQuery.data ?? []) {
      if (e.department) set.add(e.department);
    }
    return Array.from(set).sort();
  }, [employeesQuery.data]);

  const filteredAssignEmployees = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return (employeesQuery.data ?? []).filter((e) => {
      if (!q) return true;
      return `${e.fullName} ${e.employeeCode} ${e.department}`.toLowerCase().includes(q);
    });
  }, [employeesQuery.data, assignSearch]);

  const decideMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      decision: 'APPROVE' | 'REJECT';
      adminRemarks?: string;
      rejectionReason?: string;
    }) =>
      apiFetch(`/leave/requests/${payload.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: payload.decision,
          adminRemarks: payload.adminRemarks || null,
          rejectionReason: payload.rejectionReason || null,
        }),
      }),
    onSuccess: (_data, vars) => {
      toast.success(
        vars.decision === 'APPROVE'
          ? 'Leave approved & attendance marked as LEAVE'
          : 'Leave request rejected',
      );
      setReviewItem(null);
      setDecisionRemarks('');
      setRejectionReason('');
      void queryClient.invalidateQueries({ queryKey: ['admin-leave-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-manual-attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-live'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update leave request');
    },
  });

  const assignMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ assignedCount: number }>('/leave/assign', {
        method: 'POST',
        body: JSON.stringify({
          employeeIds: assignSelectedIds,
          startDate: assignStart,
          endDate: assignEnd,
          leaveType: assignType,
          reason: assignReason,
          adminRemarks: assignRemarks || null,
        }),
      }),
    onSuccess: (res) => {
      toast.success(
        `Leave assigned to ${res.assignedCount} employee${res.assignedCount === 1 ? '' : 's'} & attendance marked as LEAVE`,
      );
      setAssignSelectedIds([]);
      setAssignReason('');
      setAssignRemarks('');
      void queryClient.invalidateQueries({ queryKey: ['admin-leave-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-manual-attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-live'] });
      setSubTab('requests');
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to assign leave');
    },
  });

  const markMutation = useMutation({
    mutationFn: (payload: {
      employeeId: string;
      date: string;
      status: string;
      remarks?: string;
      force?: boolean;
    }) =>
      apiFetch('/leave/attendance/mark', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success('Attendance updated successfully');
      setMarkingRow(null);
      setMarkRemarks('');
      void queryClient.invalidateQueries({ queryKey: ['admin-manual-attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-live'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to mark attendance');
    },
  });

  const toggleEmployee = (id: string) => {
    setAssignSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const summary = requestsQuery.data?.summary ?? {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    adminAssigned: 0,
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'requests'
                ? 'bg-[#2563EB] text-white'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            Leave Requests
            {summary.pending > 0 && (
              <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {summary.pending}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('assign')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'assign'
                ? 'bg-[#2563EB] text-white'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Assign Leave
          </button>
          <button
            type="button"
            onClick={() => setSubTab('manual')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'manual'
                ? 'bg-[#2563EB] text-white'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Manual Attendance
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge tone="amber">Pending: {summary.pending}</Badge>
          <Badge tone="emerald">Approved: {summary.approved}</Badge>
          <Badge tone="cyan">Admin Assigned: {summary.adminAssigned}</Badge>
          <Badge tone="rose">Rejected: {summary.rejected}</Badge>
        </div>
      </div>

      {/* 1. LEAVE REQUESTS */}
      {subTab === 'requests' && (
        <Card className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search employee or reason..."
                className="pl-8"
              />
            </div>
            <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
            </SelectInput>
            <SelectInput value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
              <option value="ALL">All Sources</option>
              <option value="EMPLOYEE_REQUEST">Employee Requested</option>
              <option value="ADMIN_ASSIGNED">Admin Assigned</option>
            </SelectInput>
            <SelectInput value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </SelectInput>
          </div>

          {requestsQuery.isError ? (
            <EmptyState
              title="Unable to load leave requests"
              description={
                requestsQuery.error instanceof ApiError
                  ? requestsQuery.error.message
                  : 'Check your connection or refresh the page.'
              }
            />
          ) : requestsQuery.isLoading ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              Loading leave requests...
            </div>
          ) : (requestsQuery.data?.items?.length ?? 0) === 0 ? (
            <EmptyState
              title="No leave records found"
              description="Employee leave requests and admin-assigned leaves will appear here."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[920px] text-left text-xs">
                <thead className="bg-[var(--bg-canvas)]/70">
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <th className="py-2.5 pl-4 pr-3">Employee</th>
                    <th className="py-2.5 px-3">Leave Type &amp; Source</th>
                    <th className="py-2.5 px-3">Dates &amp; Days</th>
                    <th className="py-2.5 px-3">Reason</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {(requestsQuery.data?.items ?? []).map((item) => (
                    <tr key={item.id} className="hover:bg-[var(--bg-canvas)]/60">
                      <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {item.employee.fullName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {item.employee.employeeCode} · {item.employee.department}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--text-primary)]">
                          {item.leaveTypeLabel}
                        </div>
                        <div className="mt-0.5">
                          <Badge
                            tone={item.source === 'ADMIN_ASSIGNED' ? 'cyan' : 'neutral'}
                          >
                            {item.source === 'ADMIN_ASSIGNED'
                              ? 'Admin Assigned'
                              : 'Employee Requested'}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                        <div className="font-medium text-[var(--text-primary)]">
                          {formatReadableDate(item.startDate)}
                          {item.startDate !== item.endDate
                            ? ` – ${formatReadableDate(item.endDate)}`
                            : ''}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {item.daysCount} {item.daysCount === 1 ? 'day' : 'days'}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[220px]">
                        <div className="truncate text-[var(--text-primary)]" title={item.reason}>
                          {item.reason}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          Applied {formatReadableDate(item.createdAt)}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <Badge tone={statusBadgeTone(item.status)}>{item.status}</Badge>
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReviewItem(item);
                              setDecisionRemarks(item.adminRemarks ?? '');
                              setRejectionReason(item.rejectionReason ?? '');
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" /> Review
                          </Button>
                          {item.status === 'PENDING' && (
                            <>
                              <Button
                                size="sm"
                                disabled={decideMutation.isPending}
                                onClick={() =>
                                  decideMutation.mutate({ id: item.id, decision: 'APPROVE' })
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={decideMutation.isPending}
                                onClick={() => {
                                  setReviewItem(item);
                                  setRejectionReason('');
                                }}
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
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
      )}

      {/* 2. ASSIGN LEAVE (SINGLE OR MULTIPLE EMPLOYEES) */}
      {subTab === 'assign' && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <CalendarPlus className="h-4 w-4 text-[#2563EB]" />
                Assign Leave Directly
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Assigned leave is immediately approved, marks attendance as LEAVE, and notifies
                selected employees.
              </p>
            </div>
            <Badge tone="cyan">
              <Users className="h-3 w-3 mr-1" />
              {assignSelectedIds.length} selected
            </Badge>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Employee multi-selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  Select Employee(s)
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setAssignSelectedIds(filteredAssignEmployees.map((e) => e.id))
                    }
                    className="text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignSelectedIds([])}
                    className="text-[var(--text-muted)] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <Input
                value={assignSearch}
                onChange={(e) => setAssignSearch(e.target.value)}
                placeholder="Filter employees by name, code, or department..."
              />
              <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                {filteredAssignEmployees.map((emp) => {
                  const checked = assignSelectedIds.includes(emp.id);
                  return (
                    <label
                      key={emp.id}
                      className={`flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-[var(--bg-canvas)] ${
                        checked ? 'bg-[#2563EB]/5' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEmployee(emp.id)}
                        className="h-4 w-4 rounded accent-[#2563EB]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[var(--text-primary)] truncate">
                          {emp.fullName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {emp.employeeCode} · {emp.department}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Leave details form */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Start Date
                  </label>
                  <Input
                    type="date"
                    value={assignStart}
                    onChange={(e) => {
                      setAssignStart(e.target.value);
                      if (e.target.value > assignEnd) setAssignEnd(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    End Date
                  </label>
                  <Input
                    type="date"
                    value={assignEnd}
                    min={assignStart}
                    onChange={(e) => setAssignEnd(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Leave Type
                </label>
                <SelectInput value={assignType} onChange={(e) => setAssignType(e.target.value)}>
                  {LEAVE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Reason / Description *
                </label>
                <Input
                  value={assignReason}
                  onChange={(e) => setAssignReason(e.target.value)}
                  placeholder="e.g., Management-approved leave"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Optional Remarks
                </label>
                <Input
                  value={assignRemarks}
                  onChange={(e) => setAssignRemarks(e.target.value)}
                  placeholder="Shown to the employee on their dashboard"
                />
              </div>
              <div className="pt-1 flex justify-end">
                <Button
                  loading={assignMutation.isPending}
                  disabled={assignSelectedIds.length === 0 || assignReason.trim().length < 3}
                  onClick={() => assignMutation.mutate()}
                >
                  <CalendarCheck2 className="h-4 w-4" />
                  Confirm &amp; Assign Leave
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 3. MANUAL ATTENDANCE */}
      {subTab === 'manual' && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const t = todayIso();
                  setAttFrom(t);
                  setAttTo(t);
                }}
              >
                Today
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const t = todayIso();
                  setAttFrom(addDaysIso(t, -6));
                  setAttTo(t);
                }}
              >
                Last 7 Days
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const t = todayIso();
                  setAttFrom(`${t.slice(0, 8)}01`);
                  setAttTo(t);
                }}
              >
                This Month
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <Input type="date" value={attFrom} onChange={(e) => setAttFrom(e.target.value)} />
            <Input
              type="date"
              value={attTo}
              min={attFrom}
              onChange={(e) => setAttTo(e.target.value)}
            />
            <SelectInput
              value={attEmployeeId}
              onChange={(e) => setAttEmployeeId(e.target.value)}
            >
              <option value="">All Employees</option>
              {(employeesQuery.data ?? []).map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.employeeCode})
                </option>
              ))}
            </SelectInput>
            <SelectInput value={attDept} onChange={(e) => setAttDept(e.target.value)}>
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </SelectInput>
            <SelectInput value={attStatus} onChange={(e) => setAttStatus(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="LEAVE">Leave</option>
              <option value="HALF_DAY">Half Day</option>
              <option value="HOLIDAY">Holiday</option>
            </SelectInput>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-[var(--bg-canvas)]/70">
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2.5 pl-4 pr-3">Date</th>
                  <th className="py-2.5 px-3">Employee</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3">Remarks</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(manualQuery.data?.rows ?? []).map((row) => (
                  <tr
                    key={`${row.employeeId}-${row.date}`}
                    className="hover:bg-[var(--bg-canvas)]/60"
                  >
                    <td className="py-2.5 pl-4 pr-3 whitespace-nowrap tabular-nums">
                      {formatReadableDate(row.date)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-medium text-[var(--text-primary)]">
                        {row.fullName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {row.employeeCode} · {row.department}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Badge tone={statusBadgeTone(row.status)}>
                        {row.status.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-[var(--text-secondary)]">
                      {row.source === 'APPROVED_LEAVE'
                        ? row.leaveSource === 'ADMIN_ASSIGNED'
                          ? 'Admin Assigned Leave'
                          : 'Approved Leave'
                        : row.source === 'ADMIN_OVERRIDE'
                          ? 'Manual Mark'
                          : row.source === 'AUTO_TRACKED'
                            ? 'Tracked Session'
                            : 'Unmarked'}
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px] truncate text-[var(--text-secondary)]">
                      {row.remarks || '—'}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setMarkingRow(row);
                          setMarkStatus(
                            ['PRESENT', 'ABSENT', 'LEAVE', 'HALF_DAY', 'HOLIDAY'].includes(
                              row.status,
                            )
                              ? row.status
                              : 'PRESENT',
                          );
                          setMarkRemarks(row.remarks ?? '');
                        }}
                      >
                        Mark / Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Review / Approve / Reject Modal */}
      <Modal
        open={Boolean(reviewItem)}
        onClose={() => setReviewItem(null)}
        title={reviewItem ? `Leave Request — ${reviewItem.employee.fullName}` : 'Leave Request'}
        description={
          reviewItem
            ? `${reviewItem.employee.employeeCode} · ${reviewItem.employee.department} · ${reviewItem.leaveTypeLabel}`
            : undefined
        }
      >
        {reviewItem && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Dates</div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {formatReadableDate(reviewItem.startDate)}
                  {reviewItem.startDate !== reviewItem.endDate
                    ? ` – ${formatReadableDate(reviewItem.endDate)}`
                    : ''}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Duration</div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {reviewItem.daysCount} {reviewItem.daysCount === 1 ? 'day' : 'days'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Source</div>
                <div className="font-semibold">
                  {reviewItem.source === 'ADMIN_ASSIGNED'
                    ? 'Admin Assigned Leave'
                    : 'Employee Requested Leave'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Status</div>
                <Badge tone={statusBadgeTone(reviewItem.status)}>{reviewItem.status}</Badge>
              </div>
            </div>

            <div>
              <div className="mb-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                Reason
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[var(--text-primary)]">
                {reviewItem.reason}
              </div>
            </div>

            {reviewItem.attachmentUrl && (
              <div>
                <div className="mb-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                  Supporting Document
                </div>
                <a
                  href={reviewItem.attachmentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#2563EB] hover:underline break-all"
                >
                  {reviewItem.attachmentUrl}
                </a>
              </div>
            )}

            {reviewItem.status === 'PENDING' ? (
              <>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    Admin Remarks (optional — visible to employee on approval)
                  </label>
                  <Input
                    value={decisionRemarks}
                    onChange={(e) => setDecisionRemarks(e.target.value)}
                    placeholder="e.g., Approved. Enjoy your time off."
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    Rejection Reason (used when rejecting)
                  </label>
                  <Input
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="e.g., Critical release deadline on this date"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="secondary" onClick={() => setReviewItem(null)}>
                    Close
                  </Button>
                  <Button
                    variant="danger"
                    loading={decideMutation.isPending}
                    onClick={() =>
                      decideMutation.mutate({
                        id: reviewItem.id,
                        decision: 'REJECT',
                        adminRemarks: decisionRemarks,
                        rejectionReason,
                      })
                    }
                  >
                    <XCircle className="h-4 w-4" /> Reject
                  </Button>
                  <Button
                    loading={decideMutation.isPending}
                    onClick={() =>
                      decideMutation.mutate({
                        id: reviewItem.id,
                        decision: 'APPROVE',
                        adminRemarks: decisionRemarks,
                      })
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" /> Approve
                  </Button>
                </div>
              </>
            ) : (
              <>
                {reviewItem.adminRemarks && (
                  <div className="text-[var(--text-secondary)]">
                    <strong>Admin Remarks:</strong> {reviewItem.adminRemarks}
                  </div>
                )}
                {reviewItem.rejectionReason && (
                  <div className="text-rose-500">
                    <strong>Rejection Reason:</strong> {reviewItem.rejectionReason}
                  </div>
                )}
                <div className="flex justify-end pt-2">
                  <Button variant="secondary" onClick={() => setReviewItem(null)}>
                    Close
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Mark / Edit Attendance Modal */}
      <Modal
        open={Boolean(markingRow)}
        onClose={() => setMarkingRow(null)}
        title={markingRow ? `Mark Attendance — ${markingRow.fullName}` : 'Mark Attendance'}
        description={markingRow ? `${markingRow.employeeCode} · ${formatReadableDate(markingRow.date)}` : undefined}
      >
        {markingRow && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                Attendance Status
              </label>
              <SelectInput value={markStatus} onChange={(e) => setMarkStatus(e.target.value)}>
                <option value="PRESENT">Present</option>
                <option value="ABSENT">Absent</option>
                <option value="LEAVE">Leave</option>
                <option value="HALF_DAY">Half Day</option>
                <option value="HOLIDAY">Holiday</option>
              </SelectInput>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                Remarks (optional)
              </label>
              <Input
                value={markRemarks}
                onChange={(e) => setMarkRemarks(e.target.value)}
                placeholder="e.g., Marked manually by HR"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setMarkingRow(null)}>
                Cancel
              </Button>
              <Button
                loading={markMutation.isPending}
                onClick={() =>
                  markMutation.mutate({
                    employeeId: markingRow.employeeId,
                    date: markingRow.date,
                    status: markStatus,
                    remarks: markRemarks,
                  })
                }
              >
                Save Attendance
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
