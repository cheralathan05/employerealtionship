'use client';

import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Eye,
  GraduationCap,
  Search,
  Users,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  SelectInput,
} from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';

interface SkillRecord {
  id: string;
  skillName: string;
  level: number;
  progress: number;
  startDate: string;
  goal: string | null;
  description: string | null;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  updatedAt: string;
}

interface EmployeeLearningProfile {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    department: string;
    designation: string;
  };
  skills: SkillRecord[];
  completedCount: number;
  ongoingCount: number;
  avgProgress: number;
  lastUpdatedAt: string;
}

interface AdminLearningResponse {
  analytics: {
    totalEmployeesLearning: number;
    totalSkills: number;
    completedSkills: number;
    ongoingSkills: number;
    notStartedSkills: number;
    javaEmployees: number;
    pythonEmployees: number;
    reactEmployees: number;
    topTechnologies: Array<{ skillName: string; employeeCount: number; count: number }>;
    levelDistribution: Array<{ level: number; count: number }>;
  };
  availableSkills: string[];
  departments: string[];
  employeesList: Array<{ id: string; fullName: string; employeeCode: string }>;
  employees: EmployeeLearningProfile[];
}

function formatDate(d: string): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d.slice(0, 10);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function statusTone(status: string): 'emerald' | 'cyan' | 'neutral' {
  if (status === 'COMPLETED') return 'emerald';
  if (status === 'IN_PROGRESS') return 'cyan';
  return 'neutral';
}

function statusLabel(status: string): string {
  if (status === 'COMPLETED') return 'Completed';
  if (status === 'IN_PROGRESS') return 'In Progress';
  return 'Not Started';
}

export function AdminLearningCenterPanel() {
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('ALL');
  const [employeeId, setEmployeeId] = useState('');
  const [skill, setSkill] = useState('ALL');
  const [level, setLevel] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [sort, setSort] = useState('recent');
  const [selectedProfile, setSelectedProfile] = useState<EmployeeLearningProfile | null>(null);

  const query = useQuery({
    queryKey: ['admin-learning-dashboard', search, department, employeeId, skill, level, status, sort],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (department !== 'ALL') qs.set('department', department);
      if (employeeId) qs.set('employeeId', employeeId);
      if (skill !== 'ALL') qs.set('skill', skill);
      if (level !== 'ALL') qs.set('level', level);
      if (status !== 'ALL') qs.set('status', status);
      if (sort) qs.set('sort', sort);
      return apiFetch<AdminLearningResponse>(`/learning/admin?${qs.toString()}`);
    },
    refetchInterval: 20_000,
  });

  const analytics = query.data?.analytics;
  const maxLevelCount = Math.max(
    1,
    ...(analytics?.levelDistribution ?? []).map((l) => l.count),
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[#2563EB]" />
            Learning Center
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Live employee-submitted technologies, skill levels (1–5), progress, and learning analytics.
          </p>
        </div>
      </div>

      {/* Analytics KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Employees Learning</div>
          <div className="mt-1 text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
            {analytics?.totalEmployeesLearning ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Total Skills</div>
          <div className="mt-1 text-xl font-extrabold text-[#2563EB] tabular-nums">
            {analytics?.totalSkills ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Ongoing</div>
          <div className="mt-1 text-xl font-extrabold text-cyan-500 tabular-nums">
            {analytics?.ongoingSkills ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Completed</div>
          <div className="mt-1 text-xl font-extrabold text-emerald-500 tabular-nums">
            {analytics?.completedSkills ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Java</div>
          <div className="mt-1 text-xl font-extrabold text-amber-500 tabular-nums">
            {analytics?.javaEmployees ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Python</div>
          <div className="mt-1 text-xl font-extrabold text-blue-500 tabular-nums">
            {analytics?.pythonEmployees ?? 0}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">React</div>
          <div className="mt-1 text-xl font-extrabold text-cyan-400 tabular-nums">
            {analytics?.reactEmployees ?? 0}
          </div>
        </Card>
      </div>

      {/* Popular Technologies + Level Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <Card className="p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
            Most Popular Technologies
          </h2>
          {(analytics?.topTechnologies?.length ?? 0) === 0 ? (
            <div className="text-[var(--text-muted)]">No skills submitted yet.</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {analytics?.topTechnologies.map((tech) => (
                <button
                  key={tech.skillName}
                  type="button"
                  onClick={() => setSkill(tech.skillName.toLowerCase())}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[#2563EB] cursor-pointer"
                >
                  <span>{tech.skillName}</span>
                  <span className="rounded-full bg-[#2563EB]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#2563EB] tabular-nums">
                    {tech.employeeCount}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
            Level-Wise Distribution (1–5)
          </h2>
          <div className="space-y-1.5">
            {(analytics?.levelDistribution ?? []).map((item) => (
              <div key={item.level} className="flex items-center gap-2.5">
                <span className="w-14 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                  Level {item.level}
                </span>
                <div className="flex-1 h-2.5 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#2563EB]"
                    style={{ width: `${Math.round((item.count / maxLevelCount) * 100)}%` }}
                  />
                </div>
                <span className="w-8 text-right font-mono text-[11px] font-bold tabular-nums text-[var(--text-primary)]">
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="relative md:col-span-2 lg:col-span-1">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee or skill..."
              className="pl-8"
            />
          </div>
          <SelectInput value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">All Employees</option>
            {(query.data?.employeesList ?? []).map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.employeeCode})
              </option>
            ))}
          </SelectInput>
          <SelectInput value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="ALL">All Departments</option>
            {(query.data?.departments ?? []).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </SelectInput>
          <SelectInput value={skill} onChange={(e) => setSkill(e.target.value)}>
            <option value="ALL">All Technologies</option>
            {(query.data?.availableSkills ?? []).map((s) => (
              <option key={s} value={s.toLowerCase()}>
                {s}
              </option>
            ))}
          </SelectInput>
          <SelectInput value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="ALL">All Levels</option>
            {[1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={String(l)}>
                Level {l}
              </option>
            ))}
          </SelectInput>
          <div className="flex gap-2">
            <SelectInput value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="NOT_STARTED">Not Started</option>
            </SelectInput>
            <SelectInput value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">Recent</option>
              <option value="skills">Most Skills</option>
              <option value="progress">Progress</option>
            </SelectInput>
          </div>
        </div>

        {/* Employee-wise table */}
        {(query.data?.employees?.length ?? 0) === 0 ? (
          <EmptyState
            title="No learning records found"
            description="When employees add skills in My Learning (e.g., Java Level 2, Python Level 1), they will appear here automatically."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="bg-[var(--bg-canvas)]/70">
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2.5 pl-4 pr-3">Employee</th>
                  <th className="py-2.5 px-3">Technologies &amp; Levels</th>
                  <th className="py-2.5 px-3">Avg Progress</th>
                  <th className="py-2.5 px-3">Status Summary</th>
                  <th className="py-2.5 px-3">Last Updated</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(query.data?.employees ?? []).map((profile) => (
                  <tr
                    key={profile.employee.id}
                    onClick={() => setSelectedProfile(profile)}
                    className="cursor-pointer hover:bg-[var(--bg-canvas)]/60"
                  >
                    <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {profile.employee.fullName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {profile.employee.employeeCode} · {profile.employee.department} ·{' '}
                        {profile.employee.designation}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1.5">
                        {profile.skills.map((sk) => (
                          <span
                            key={sk.id}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            <span>{sk.skillName}</span>
                            <span className="font-mono text-[10px] font-bold text-[#2563EB]">
                              L{sk.level}
                            </span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-2 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#2563EB]"
                            style={{ width: `${profile.avgProgress}%` }}
                          />
                        </div>
                        <span className="font-semibold tabular-nums">{profile.avgProgress}%</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 text-[11px]">
                        <Badge tone="cyan">{profile.ongoingCount} ongoing</Badge>
                        <Badge tone="emerald">{profile.completedCount} done</Badge>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-[11px] text-[var(--text-secondary)]">
                      {formatDate(profile.lastUpdatedAt)}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedProfile(profile);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Individual Employee Learning Profile Modal */}
      <Modal
        open={Boolean(selectedProfile)}
        onClose={() => setSelectedProfile(null)}
        title={
          selectedProfile
            ? `${selectedProfile.employee.fullName} — Learning Profile`
            : 'Learning Profile'
        }
        description={
          selectedProfile
            ? `${selectedProfile.employee.employeeCode} · ${selectedProfile.employee.department} · ${selectedProfile.employee.designation}`
            : undefined
        }
      >
        {selectedProfile && (
          <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Total Skills</div>
                <div className="text-lg font-extrabold tabular-nums">
                  {selectedProfile.skills.length}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Avg Progress</div>
                <div className="text-lg font-extrabold text-[#2563EB] tabular-nums">
                  {selectedProfile.avgProgress}%
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Completed</div>
                <div className="text-lg font-extrabold text-emerald-500 tabular-nums">
                  {selectedProfile.completedCount}
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {selectedProfile.skills.map((sk) => (
                <div
                  key={sk.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {sk.skillName}
                      </span>
                      <Badge tone="cyan">Level {sk.level}</Badge>
                      <Badge tone={statusTone(sk.status)}>
                        {sk.status === 'COMPLETED' && <CheckCircle2 className="h-3 w-3 mr-1" />}
                        {sk.status === 'IN_PROGRESS' && <Clock className="h-3 w-3 mr-1" />}
                        {statusLabel(sk.status)}
                      </Badge>
                    </div>
                    <span className="font-mono font-bold tabular-nums">{sk.progress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        sk.status === 'COMPLETED' ? 'bg-emerald-500' : 'bg-[#2563EB]'
                      }`}
                      style={{ width: `${sk.progress}%` }}
                    />
                  </div>
                  {sk.goal && (
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      <strong>Goal:</strong> {sk.goal}
                    </div>
                  )}
                  {sk.description && (
                    <div className="text-[11px] text-[var(--text-muted)]">{sk.description}</div>
                  )}
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                    <span>Started: {formatDate(sk.startDate)}</span>
                    <span>Last updated: {formatDate(sk.updatedAt)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <Button variant="secondary" onClick={() => setSelectedProfile(null)}>
                <Users className="h-3.5 w-3.5 mr-1" /> Close Profile
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
