'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarDays, List } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useDateRange } from '@/components/admin-shell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  SelectInput,
  SkeletonRow,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimeOnly, formatMinutes } from '@/lib/format';

interface AttendanceRecord {
  id: string;
  date: string;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  firstClockInAt: string | null;
  lastClockOutAt: string | null;
  sessionsCount: number;
  breaksCount: number;
  totalMinutes: number;
  breakMinutes: number;
  netWorkMinutes: number;
  activeMinutes: number;
  idleMinutes: number;
  targetMinutes: number;
  targetCompletionPct: number;
  attendanceState: 'PRESENT' | 'PARTIAL' | 'INCOMPLETE';
  hasDataQualityWarning: boolean;
}

export default function AttendancePage() {
  const { from, to } = useDateRange();
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [department, setDepartment] = useState('');
  const [employeeId, setEmployeeId] = useState('');

  const query = useQuery({
    queryKey: ['attendance', from, to, department, employeeId],
    queryFn: () => {
      const params = new URLSearchParams({ from, to });
      if (department) params.set('department', department);
      if (employeeId) params.set('employeeId', employeeId);
      return apiFetch<{
        records: AttendanceRecord[];
        employees: Array<{ id: string; fullName: string; employeeCode: string; department: string }>;
      }>(`/attendance?${params.toString()}`);
    },
  });

  const records = query.data?.records ?? [];
  const employees = query.data?.employees ?? [];
  const departments = Array.from(new Set(employees.map((e) => e.department))).sort();

  // Group records by date for calendar view
  const byDate = records.reduce<Record<string, AttendanceRecord[]>>((acc, rec) => {
    (acc[rec.date] ||= []).push(rec);
    return acc;
  }, {});

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Attendance</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Clock-in/out records, breaks, and daily target progress · {from} to {to}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SelectInput value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </SelectInput>

          <SelectInput value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">All Employees</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName} ({e.employeeCode})
              </option>
            ))}
          </SelectInput>

          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <Button
              variant={view === 'list' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setView('list')}
            >
              <List className="h-3.5 w-3.5" /> List
            </Button>
            <Button
              variant={view === 'calendar' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setView('calendar')}
            >
              <CalendarDays className="h-3.5 w-3.5" /> Calendar
            </Button>
          </div>
        </div>
      </div>

      {query.isError ? (
        <ErrorState
          message={
            query.error instanceof ApiError ? query.error.message : 'Failed to load attendance'
          }
          onRetry={() => query.refetch()}
        />
      ) : query.isLoading ? (
        <Card>
          <SkeletonRow cols={6} />
          <SkeletonRow cols={6} />
        </Card>
      ) : records.length === 0 ? (
        <EmptyState
          title="No attendance records in range"
          description="Attendance entries are generated automatically from recorded work sessions."
        />
      ) : view === 'list' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">First In / Last Out</th>
                  <th className="px-4 py-3">Net Work</th>
                  <th className="px-4 py-3">Breaks</th>
                  <th className="px-4 py-3">Active / Idle</th>
                  <th className="px-4 py-3">Target %</th>
                  <th className="px-4 py-3">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--bg-elevated)]/40">
                    <td className="px-4 py-3 font-mono">{r.date}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/employees/${r.employeeId}`}
                        className="font-medium hover:text-cyan-300"
                      >
                        {r.fullName}
                      </Link>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {r.employeeCode} · {r.department}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatIstTimeOnly(r.firstClockInAt)} → {formatIstTimeOnly(r.lastClockOutAt)}
                    </td>
                    <td className="px-4 py-3 tabular-nums font-medium">
                      {formatMinutes(r.netWorkMinutes)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatMinutes(r.breakMinutes)} ({r.breaksCount})
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className="text-emerald-300">{formatMinutes(r.activeMinutes)}</span> /{' '}
                      <span className="text-amber-300">{formatMinutes(r.idleMinutes)}</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{r.targetCompletionPct}%</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          r.attendanceState === 'PRESENT'
                            ? 'emerald'
                            : r.attendanceState === 'PARTIAL'
                              ? 'amber'
                              : 'rose'
                        }
                      >
                        {r.attendanceState}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Object.entries(byDate)
            .sort((a, b) => b[0].localeCompare(a[0]))
            .map(([date, dayRecords]) => (
              <Card key={date} className="p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                  <span className="font-mono text-xs font-semibold text-cyan-300">{date}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {dayRecords.length} records
                  </span>
                </div>
                <div className="space-y-2">
                  {dayRecords.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-lg bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-medium">{r.fullName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {formatMinutes(r.netWorkMinutes)} net
                        </div>
                      </div>
                      <Badge
                        tone={
                          r.attendanceState === 'PRESENT'
                            ? 'emerald'
                            : r.attendanceState === 'PARTIAL'
                              ? 'amber'
                              : 'rose'
                        }
                      >
                        {r.targetCompletionPct}%
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
        </div>
      )}
    </div>
  );
}
