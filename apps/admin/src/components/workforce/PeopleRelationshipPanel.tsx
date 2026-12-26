'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TeamRankingEntryDto } from '@tekzow/shared';
import { Award, Clock, Users } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Input, Modal } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatSeconds } from '@/lib/format';

interface EmployeeOption {
  id: string;
  fullName: string;
  employeeCode: string;
}

interface LiveTeamsResponse {
  teamLeaderboard?: TeamRankingEntryDto[];
  myTeamEntry?: TeamRankingEntryDto | null;
}

export function PeopleRelationshipPanel({ isManagement }: { isManagement: boolean }) {
  const qc = useQueryClient();

  const [teamName, setTeamName] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);

  const [editingTeam, setEditingTeam] = useState<any | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [editMemberIds, setEditMemberIds] = useState<string[]>([]);

  const teamsQuery = useQuery({
    queryKey: ['wf-teams'],
    queryFn: () => apiFetch<any[]>('/workforce/teams'),
  });

  const liveRankingsQuery = useQuery({
    queryKey: ['smart-ranking-live', 'daily', ''],
    queryFn: () => apiFetch<LiveTeamsResponse>('/workforce/rankings/live?period=daily'),
    refetchInterval: 30_000,
  });

  const employeesQuery = useQuery({
    queryKey: ['wf-employees-list'],
    queryFn: () => apiFetch<{ items?: EmployeeOption[] } | EmployeeOption[]>('/employees'),
    enabled: isManagement,
  });

  const myRelationshipQuery = useQuery({
    queryKey: ['wf-relationship', 'me'],
    queryFn: () => apiFetch<any>('/workforce/my-relationship'),
    enabled: !isManagement,
  });

  const employees: EmployeeOption[] = Array.isArray(employeesQuery.data)
    ? employeesQuery.data
    : (employeesQuery.data?.items ?? []);

  const teamStatsMap = useMemo(() => {
    const map = new Map<string, TeamRankingEntryDto>();
    for (const entry of liveRankingsQuery.data?.teamLeaderboard ?? []) {
      map.set(entry.teamId, entry);
    }
    return map;
  }, [liveRankingsQuery.data]);

  const createTeamMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/teams', {
        method: 'POST',
        body: JSON.stringify({
          name: teamName.trim(),
          memberEmployeeIds: selectedMemberIds,
        }),
      }),
    onSuccess: () => {
      toast.success('Team created with assigned members');
      setTeamName('');
      setSelectedMemberIds([]);
      qc.invalidateQueries({ queryKey: ['wf-teams'] });
      qc.invalidateQueries({ queryKey: ['smart-ranking-live'] });
      qc.invalidateQueries({ queryKey: ['wf-employees-list'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const updateTeamMembersMut = useMutation({
    mutationFn: () =>
      apiFetch(`/workforce/teams/${editingTeam.id}/members`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editTeamName.trim(),
          memberEmployeeIds: editMemberIds,
        }),
      }),
    onSuccess: () => {
      toast.success('Team roster updated');
      setEditingTeam(null);
      qc.invalidateQueries({ queryKey: ['wf-teams'] });
      qc.invalidateQueries({ queryKey: ['smart-ranking-live'] });
      qc.invalidateQueries({ queryKey: ['wf-relationship'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const toggleCreateMember = (empId: string) => {
    setSelectedMemberIds((prev) => {
      if (prev.includes(empId)) return prev.filter((id) => id !== empId);
      if (prev.length >= 4) {
        toast.error('Maximum 4 employees allowed per team');
        return prev;
      }
      return [...prev, empId];
    });
  };

  const toggleEditMember = (empId: string) => {
    setEditMemberIds((prev) => {
      if (prev.includes(empId)) return prev.filter((id) => id !== empId);
      if (prev.length >= 4) {
        toast.error('Maximum 4 employees allowed per team');
        return prev;
      }
      return [...prev, empId];
    });
  };

  const myTeam = liveRankingsQuery.data?.myTeamEntry ?? null;
  const profile = myRelationshipQuery.data?.employee;

  if (!isManagement) {
    return (
      <Card
        title="My Team & Combined Score"
        subtitle="Combined active working time and score across your assigned team"
        action={<Badge tone="cyan">TEAM</Badge>}
      >
        {myTeam ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Team Name</div>
                <div className="mt-1 text-base font-bold text-[var(--text-primary)]">{myTeam.teamName}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Combined Score</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">
                  {myTeam.productivityScore}/100
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Team Active Time</div>
                <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
                  {formatSeconds(myTeam.combinedActiveSeconds)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Team Rank</div>
                <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
                  #{myTeam.rank}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {myTeam.members.map((m) => (
                <span
                  key={m.employeeId}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                >
                  {m.fullName} · {formatSeconds(m.activeSeconds)} active
                </span>
              ))}
            </div>
          </div>
        ) : profile?.teamRef ? (
          <div className="space-y-3">
            <div className="text-base font-bold text-[var(--text-primary)]">{profile.teamRef.name}</div>
            <div className="flex flex-wrap gap-2">
              {(profile.teamRef.members ?? []).map((m: any) => (
                <span
                  key={m.id}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium"
                >
                  {m.fullName} ({m.employeeCode})
                </span>
              ))}
            </div>
          </div>
        ) : (
          <EmptyState
            title="Not assigned to a team yet"
            description="Your administrator can combine 2–4 employees into a team."
          />
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card
        title="Teams & Combined Scores"
        subtitle="Combine 2–4 employees under a team name to track combined active time and score"
        action={<Badge tone="cyan">TEAMS</Badge>}
      >
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold tracking-wider text-[10px] uppercase text-[#2563EB]">
              <Users className="h-4 w-4" /> Create Team (2–4 Employees)
            </div>
            <Badge tone={selectedMemberIds.length >= 2 && selectedMemberIds.length <= 4 ? 'emerald' : 'amber'}>
              {selectedMemberIds.length}/4 Selected
            </Badge>
          </div>

          <Input
            placeholder="Team Name (e.g. Team Alpha)"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
          />

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              Select 2 to 4 Employees to Combine:
            </div>
            {employees.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">No employees available yet.</p>
            ) : (
              <div className="grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                {employees.map((emp) => {
                  const checked = selectedMemberIds.includes(emp.id);
                  return (
                    <label
                      key={emp.id}
                      className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#2563EB] bg-[#2563EB]/15 font-medium text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCreateMember(emp.id)}
                        className="accent-[#2563EB]"
                      />
                      <span className="truncate">
                        {emp.fullName} ({emp.employeeCode})
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <Button
            size="sm"
            loading={createTeamMut.isPending}
            disabled={
              teamName.trim().length < 2 ||
              selectedMemberIds.length < 2 ||
              selectedMemberIds.length > 4
            }
            onClick={() => createTeamMut.mutate()}
          >
            Create Team ({selectedMemberIds.length} Members)
          </Button>
        </div>
      </Card>

      <Card
        title="Active Teams & Combined Scores"
        subtitle="Real-time combined active time and productivity score per team"
        action={<Award className="h-4 w-4 text-[#2563EB]" />}
      >
        {(teamsQuery.data ?? []).length === 0 ? (
          <EmptyState
            title="No teams configured yet"
            description="Create a team above by entering a team name and choosing 2–4 employees."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {(teamsQuery.data ?? []).map((t) => {
              const stats = teamStatsMap.get(t.id);
              return (
                <div
                  key={t.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {stats && <Badge tone="amber">#{stats.rank}</Badge>}
                      <div className="font-bold text-base text-[var(--text-primary)]">{t.name}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="cyan">{t.members?.length ?? 0} Members</Badge>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingTeam(t);
                          setEditTeamName(t.name);
                          setEditMemberIds((t.members ?? []).map((m: any) => m.id));
                        }}
                      >
                        Edit Roster
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                      <div className="text-[10px] text-[var(--text-muted)]">Combined Score</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                        {stats ? `${stats.productivityScore}/100` : '—'}
                      </div>
                    </div>
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                      <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                        <Clock className="h-3 w-3" /> Team Active
                      </div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
                        {stats ? formatSeconds(stats.combinedActiveSeconds) : '0m'}
                      </div>
                    </div>
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                      <div className="text-[10px] text-[var(--text-muted)]">Task Completion</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
                        {stats ? `${stats.taskCompletionPct}%` : '0%'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {stats
                      ? stats.members.map((m) => (
                          <span
                            key={m.employeeId}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            {m.fullName} · {formatSeconds(m.activeSeconds)}
                          </span>
                        ))
                      : (t.members ?? []).map((m: any) => (
                          <span
                            key={m.id}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            {m.fullName} ({m.employeeCode})
                          </span>
                        ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(editingTeam)}
        onClose={() => setEditingTeam(null)}
        title={editingTeam ? `Edit Team: ${editingTeam.name}` : 'Edit Team'}
        description="Rename team or assign between 2 and 4 employees."
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Team Name</label>
            <Input
              value={editTeamName}
              onChange={(e) => setEditTeamName(e.target.value)}
              placeholder="Custom team name"
            />
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-medium">Assigned Employees (2–4)</span>
              <Badge tone={editMemberIds.length >= 2 && editMemberIds.length <= 4 ? 'emerald' : 'amber'}>
                {editMemberIds.length}/4 Selected
              </Badge>
            </div>
            <div className="grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {employees.map((emp) => {
                const checked = editMemberIds.includes(emp.id);
                return (
                  <label
                    key={emp.id}
                    className={`flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer ${
                      checked
                        ? 'border-[#2563EB] bg-[#2563EB]/15 font-medium'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEditMember(emp.id)}
                      className="accent-[#2563EB]"
                    />
                    <span className="truncate">
                      {emp.fullName} ({emp.employeeCode})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setEditingTeam(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={updateTeamMembersMut.isPending}
              disabled={editTeamName.trim().length < 2 || editMemberIds.length < 2 || editMemberIds.length > 4}
              onClick={() => updateTeamMembersMut.mutate()}
            >
              Save Team Roster
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
