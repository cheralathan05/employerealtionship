'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createEmployeeSchema, createInvitationSchema } from '@tekzow/shared';
import {
  ArrowUpDown,
  Ban,
  Eye,
  MailPlus,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  UserCheck,
  UserX,
} from 'lucide-react';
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
import { formatMinutes } from '@/lib/format';

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  department: string;
  designation: string;
  joiningDate: string;
  dailyTargetMinutes: number;
  weeklyTargetMinutes: number;
  status: 'ACTIVE' | 'INACTIVE' | 'INVITED';
  invitations?: Array<{
    id: string;
    status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
    deliveryStatus?: string;
  }>;
  devices: Array<{ id: string; deviceName: string; isActive: boolean }>;
  workSessions: Array<{ id: string; status: string }>;
}

type CreateEmpInput = z.input<typeof createEmployeeSchema>;
type CreateEmpOutput = z.output<typeof createEmployeeSchema>;
type InviteEmpInput = z.input<typeof createInvitationSchema>;
type InviteEmpOutput = z.output<typeof createInvitationSchema>;
const editEmployeeSchema = createEmployeeSchema.omit({ initialPassword: true });
type EditEmpInput = z.input<typeof editEmployeeSchema>;
type EditEmpOutput = z.output<typeof editEmployeeSchema>;

export default function EmployeesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<EmployeeRow | null>(null);
  const [sentNotice, setSentNotice] = useState<SentInvitationNotice | null>(null);

  const query = useQuery({
    queryKey: ['employees', search, statusFilter, departmentFilter, sortBy, sortOrder, page],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        sortBy,
        sortOrder,
      });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (departmentFilter) params.set('department', departmentFilter);
      return apiFetch<{
        items: EmployeeRow[];
        total: number;
        page: number;
        totalPages: number;
        departments: string[];
      }>(`/employees?${params.toString()}`);
    },
  });

  const createForm = useForm<CreateEmpInput, unknown, CreateEmpOutput>({
    resolver: zodResolver(createEmployeeSchema),
    defaultValues: {
      dailyTargetMinutes: 480,
      weeklyTargetMinutes: 2400,
      joiningDate: new Date().toISOString().slice(0, 10),
    },
  });

  const inviteForm = useForm<InviteEmpInput, unknown, InviteEmpOutput>({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: {
      dailyTargetMinutes: 480,
      weeklyTargetMinutes: 2400,
      joiningDate: new Date().toISOString().slice(0, 10),
    },
  });

  const editForm = useForm<EditEmpInput, unknown, EditEmpOutput>({
    resolver: zodResolver(editEmployeeSchema),
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateEmpOutput) =>
      apiFetch('/employees', { method: 'POST', body: JSON.stringify(values) }),
    onSuccess: () => {
      toast.success('Employee created');
      setCreateOpen(false);
      createForm.reset({
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
        joiningDate: new Date().toISOString().slice(0, 10),
      });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to create employee'),
  });

  const inviteMutation = useMutation({
    mutationFn: (values: InviteEmpOutput) =>
      apiFetch<SentInvitationNotice>('/invitations', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          reportingManagerId: values.reportingManagerId || undefined,
        }),
      }),
    onSuccess: (created) => {
      toast.success(`Invitation email sent to ${created.email}`);
      setSentNotice(created);
      setInviteOpen(false);
      inviteForm.reset({
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
        joiningDate: new Date().toISOString().slice(0, 10),
      });
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Failed to send invitation'),
  });

  const empResendMutation = useMutation({
    mutationFn: (empId: string) =>
      apiFetch<SentInvitationNotice>(`/employees/${empId}/resend-invitation`, { method: 'POST' }),
    onSuccess: (res) => {
      toast.success(`Invitation resent to ${res.email}`);
      setSentNotice(res);
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Resend failed'),
  });

  const empCancelInviteMutation = useMutation({
    mutationFn: (empId: string) =>
      apiFetch(`/employees/${empId}/cancel-invitation`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Invitation cancelled');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Cancel failed'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: EditEmpOutput }) =>
      apiFetch(`/employees/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    onSuccess: () => {
      toast.success('Employee updated');
      setEditingEmployee(null);
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Update failed'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'INACTIVE' }) =>
      apiFetch(`/employees/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      toast.success('Employee status updated');
      setStatusTarget(null);
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Status update failed'),
  });

  const toggleSort = (field: string) => {
    if (sortBy === field) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Employees</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Provision accounts, assign working targets, and inspect device bindings
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setInviteOpen(true)}>
            <MailPlus className="h-4 w-4 text-cyan-400" />
            Invite Employee
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Employee
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <InvitationSuccessBanner notice={sentNotice} onDismiss={() => setSentNotice(null)} />

      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, code, email, or designation..."
            className="pl-8"
          />
        </div>
        <SelectInput
          value={departmentFilter}
          onChange={(e) => {
            setDepartmentFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Departments</option>
          {(query.data?.departments ?? []).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INVITED">Invited</option>
          <option value="INACTIVE">Inactive</option>
        </SelectInput>
      </Card>

      {/* Employees Table */}
      <Card className="overflow-hidden">
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={
                query.error instanceof ApiError
                  ? query.error.message
                  : 'Failed to load employees'
              }
              onRetry={() => query.refetch()}
            />
          </div>
        ) : query.isLoading ? (
          <div>
            <SkeletonRow cols={6} />
            <SkeletonRow cols={6} />
            <SkeletonRow cols={6} />
          </div>
        ) : (query.data?.items.length ?? 0) === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No employees found"
              description="Invite an employee via email or create an employee record directly to get started."
              action={
                <Button onClick={() => setInviteOpen(true)}>
                  <MailPlus className="h-4 w-4" />
                  Invite Employee
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('employeeCode')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Code <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('fullName')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Employee <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('department')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Department <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Targets (Daily / Weekly)</th>
                    <th className="px-4 py-3">Devices</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {query.data?.items.map((emp) => (
                    <tr key={emp.id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-cyan-300">{emp.employeeCode}</td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/employees/${emp.id}`}
                          className="font-medium text-[var(--text-primary)] hover:text-cyan-300"
                        >
                          {emp.fullName}
                        </Link>
                        <div className="text-[11px] text-[var(--text-muted)]">{emp.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div>{emp.department}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{emp.designation}</div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatMinutes(emp.dailyTargetMinutes)} /{' '}
                        {formatMinutes(emp.weeklyTargetMinutes)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {emp.devices.filter((d) => d.isActive).length} active
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            tone={
                              emp.status === 'ACTIVE'
                                ? 'emerald'
                                : emp.status === 'INVITED'
                                  ? 'cyan'
                                  : 'rose'
                            }
                          >
                            {emp.status}
                          </Badge>
                          {emp.invitations?.[0] && emp.status === 'INVITED' && (
                            <Badge
                              tone={
                                emp.invitations[0].deliveryStatus === 'SENT'
                                  ? 'emerald'
                                  : emp.invitations[0].deliveryStatus === 'FAILED'
                                    ? 'rose'
                                    : 'amber'
                              }
                            >
                              {emp.invitations[0].deliveryStatus ?? emp.invitations[0].status}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {emp.status === 'INVITED' && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Resend invitation email"
                                disabled={empResendMutation.isPending}
                                onClick={() => empResendMutation.mutate(emp.id)}
                              >
                                <RefreshCw className="h-3.5 w-3.5 text-cyan-400" />
                              </Button>
                              {emp.invitations?.[0]?.status === 'PENDING' && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Cancel pending invitation"
                                  disabled={empCancelInviteMutation.isPending}
                                  onClick={() => empCancelInviteMutation.mutate(emp.id)}
                                >
                                  <Ban className="h-3.5 w-3.5 text-amber-400" />
                                </Button>
                              )}
                            </>
                          )}
                          <Link href={`/employees/${emp.id}`}>
                            <Button variant="ghost" size="sm" title="View profile">
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Edit employee"
                            onClick={() => {
                              setEditingEmployee(emp);
                              editForm.reset({
                                fullName: emp.fullName,
                                email: emp.email,
                                employeeCode: emp.employeeCode,
                                phone: emp.phone ?? '',
                                department: emp.department,
                                designation: emp.designation,
                                joiningDate: emp.joiningDate.slice(0, 10),
                                dailyTargetMinutes: emp.dailyTargetMinutes,
                                weeklyTargetMinutes: emp.weeklyTargetMinutes,
                              });
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            title={emp.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            onClick={() => setStatusTarget(emp)}
                          >
                            <Power
                              className={
                                emp.status === 'ACTIVE'
                                  ? 'h-3.5 w-3.5 text-rose-400'
                                  : 'h-3.5 w-3.5 text-emerald-400'
                              }
                            />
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
                Page {query.data?.page} of {query.data?.totalPages} ({query.data?.total} employees)
              </span>
              <div className="flex items-center gap-2">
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

      {/* Invite Employee Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Employee"
        description="Sends a secure, expiring onboarding email so the employee can set their own password."
      >
        <form
          onSubmit={inviteForm.handleSubmit((vals) => inviteMutation.mutate(vals))}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Full Name</label>
              <Input {...inviteForm.register('fullName')} placeholder="Ananya Rao" />
              {inviteForm.formState.errors.fullName && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {inviteForm.formState.errors.fullName.message}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Employee Code</label>
              <Input {...inviteForm.register('employeeCode')} placeholder="TZ-101" />
              {inviteForm.formState.errors.employeeCode && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {inviteForm.formState.errors.employeeCode.message}
                </p>
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">Work Email</label>
            <Input {...inviteForm.register('email')} type="email" placeholder="ananya@tekzow.com" />
            {inviteForm.formState.errors.email && (
              <p className="mt-1 text-[11px] text-rose-400">
                {inviteForm.formState.errors.email.message}
              </p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Joining Date</label>
              <Input type="date" {...inviteForm.register('joiningDate')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Daily (min)</label>
              <Input type="number" {...inviteForm.register('dailyTargetMinutes')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Weekly (min)</label>
              <Input type="number" {...inviteForm.register('weeklyTargetMinutes')} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={inviteMutation.isPending}>
              <MailPlus className="h-4 w-4" />
              {inviteMutation.isPending ? 'Sending...' : 'Send Invitation'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Direct Create Employee Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Employee"
        description="Create an employee profile directly with optional initial login credentials."
      >
        <form
          onSubmit={createForm.handleSubmit((vals) => createMutation.mutate(vals))}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Full Name</label>
              <Input {...createForm.register('fullName')} placeholder="Rohan Mehta" />
              {createForm.formState.errors.fullName && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {createForm.formState.errors.fullName.message}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Employee Code</label>
              <Input {...createForm.register('employeeCode')} placeholder="TZ-102" />
              {createForm.formState.errors.employeeCode && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {createForm.formState.errors.employeeCode.message}
                </p>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Work Email</label>
              <Input {...createForm.register('email')} type="email" />
              {createForm.formState.errors.email && (
                <p className="mt-1 text-[11px] text-rose-400">
                  {createForm.formState.errors.email.message}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Phone (optional)</label>
              <Input {...createForm.register('phone')} placeholder="+91 98..." />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Joining Date</label>
              <Input type="date" {...createForm.register('joiningDate')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Daily (min)</label>
              <Input type="number" {...createForm.register('dailyTargetMinutes')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Weekly (min)</label>
              <Input type="number" {...createForm.register('weeklyTargetMinutes')} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Initial Password (optional — if omitted, use Invite flow)
            </label>
            <Input type="password" {...createForm.register('initialPassword')} />
            {createForm.formState.errors.initialPassword && (
              <p className="mt-1 text-[11px] text-rose-400">
                {createForm.formState.errors.initialPassword.message}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create Employee'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Employee Modal */}
      <Modal
        open={Boolean(editingEmployee)}
        onClose={() => setEditingEmployee(null)}
        title={`Edit ${editingEmployee?.fullName ?? 'Employee'}`}
      >
        <form
          onSubmit={editForm.handleSubmit((vals) =>
            editingEmployee && updateMutation.mutate({ id: editingEmployee.id, data: vals }),
          )}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Full Name</label>
              <Input {...editForm.register('fullName')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Employee Code</label>
              <Input {...editForm.register('employeeCode')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Email</label>
              <Input type="email" {...editForm.register('email')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Phone</label>
              <Input {...editForm.register('phone')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Department</label>
              <Input {...editForm.register('department')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Designation</label>
              <Input {...editForm.register('designation')} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Joining Date</label>
              <Input type="date" {...editForm.register('joiningDate')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Daily (min)</label>
              <Input type="number" {...editForm.register('dailyTargetMinutes')} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Weekly (min)</label>
              <Input type="number" {...editForm.register('weeklyTargetMinutes')} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditingEmployee(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation Modal */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title={
          statusTarget?.status === 'ACTIVE' ? 'Deactivate Employee' : 'Activate Employee'
        }
        description={
          statusTarget?.status === 'ACTIVE'
            ? 'Deactivating blocks sign-in and prevents starting new tracking sessions immediately.'
            : 'Activating restores sign-in and tracking eligibility for this employee.'
        }
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setStatusTarget(null)}>
            Cancel
          </Button>
          <Button
            variant={statusTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
            disabled={statusMutation.isPending}
            onClick={() =>
              statusTarget &&
              statusMutation.mutate({
                id: statusTarget.id,
                status: statusTarget.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
              })
            }
          >
            {statusTarget?.status === 'ACTIVE' ? (
              <>
                <UserX className="h-4 w-4" /> Deactivate
              </>
            ) : (
              <>
                <UserCheck className="h-4 w-4" /> Activate
              </>
            )}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
