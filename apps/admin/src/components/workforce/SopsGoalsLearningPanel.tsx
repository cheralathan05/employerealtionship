'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, FileCheck2, GraduationCap, Lightbulb, Target } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Input, SelectInput } from '@/components/ui/primitives';
import { GoalManagementWorkspace } from './GoalManagementWorkspace';
import { apiFetch, ApiError } from '@/lib/api';

export function SopsGoalsLearningPanel({
  isManagement,
  view = 'sops',
}: {
  isManagement: boolean;
  view?: 'sops' | 'goals' | 'learning' | 'insights';
}) {
  const qc = useQueryClient();

  // SOP state
  const [sopCode, setSopCode] = useState('');
  const [sopTitle, setSopTitle] = useState('');
  const [sopCat, setSopCat] = useState('SECURITY');
  const [sopInstr, setSopInstr] = useState('');
  const [sopStepsText, setSopStepsText] = useState('Read guidelines carefully\nVerify local setup');
  const [newVerBySop, setNewVerBySop] = useState<Record<string, { summary: string; instr: string }>>({});

  // Goal state
  const [goalEmpId, setGoalEmpId] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [goalCrit, setGoalCrit] = useState('');
  const [goalTargetDate, setGoalTargetDate] = useState(
    new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
  );
  const [goalMilestonesText, setGoalMilestonesText] = useState('Initial spec\nFinal delivery');
  const [progressByGoal, setProgressByGoal] = useState<Record<string, { pct: number; note: string }>>({});
  const [mgrCommentByGoal, setMgrCommentByGoal] = useState<Record<string, string>>({});

  // Learning state
  const [skillName, setSkillName] = useState('');
  const [skillCat, setSkillCat] = useState('Engineering');
  const [skillLvl, setSkillLvl] = useState(3);
  const [learnEmpId, setLearnEmpId] = useState('');
  const [learnTitle, setLearnTitle] = useState('');
  const [learnProvider, setLearnProvider] = useState('');
  const [evidenceByPlan, setEvidenceByPlan] = useState<Record<string, string>>({});

  const employeesQuery = useQuery({
    queryKey: ['wf-employees-list'],
    queryFn: () => apiFetch<{ items?: any[] } | any[]>('/employees'),
    enabled: isManagement,
  });
  const employees: any[] = Array.isArray(employeesQuery.data)
    ? employeesQuery.data
    : (employeesQuery.data?.items ?? []);

  const sopsQuery = useQuery({
    queryKey: ['wf-sops'],
    queryFn: () => apiFetch<any[]>('/workforce/sops'),
    enabled: view === 'sops',
  });

  const goalsQuery = useQuery({
    queryKey: ['wf-goals'],
    queryFn: () => apiFetch<any[]>('/workforce/goals'),
    enabled: view === 'goals',
  });

  const learningQuery = useQuery({
    queryKey: ['wf-learning'],
    queryFn: () => apiFetch<{ skills: any[]; plans: any[] }>('/workforce/learning'),
    enabled: view === 'learning',
  });

  const insightsQuery = useQuery({
    queryKey: ['wf-insights'],
    queryFn: () => apiFetch<any[]>('/workforce/insights'),
    enabled: view === 'insights' && isManagement,
  });

  const createSopMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/sops', {
        method: 'POST',
        body: JSON.stringify({
          code: sopCode,
          title: sopTitle,
          category: sopCat,
          instructions: sopInstr,
          steps: sopStepsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          requiresAcknowledgement: true,
        }),
      }),
    onSuccess: () => {
      toast.success('SOP v1 published');
      setSopCode('');
      setSopTitle('');
      setSopInstr('');
      qc.invalidateQueries({ queryKey: ['wf-sops'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const newSopVerMut = useMutation({
    mutationFn: ({ id, instructions, steps, changeSummary }: any) =>
      apiFetch(`/workforce/sops/${id}/versions`, {
        method: 'POST',
        body: JSON.stringify({ instructions, steps, changeSummary }),
      }),
    onSuccess: () => {
      toast.success('New SOP version published; prior acknowledgements preserved');
      qc.invalidateQueries({ queryKey: ['wf-sops'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const ackSopMut = useMutation({
    mutationFn: ({ id, steps }: { id: string; steps: string[] }) =>
      apiFetch(`/workforce/sops/${id}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({ completedSteps: steps }),
      }),
    onSuccess: () => {
      toast.success('SOP acknowledgement recorded');
      qc.invalidateQueries({ queryKey: ['wf-sops'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const createGoalMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/goals', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: isManagement ? goalEmpId || undefined : undefined,
          title: goalTitle,
          description: goalDesc,
          priority: 'MEDIUM',
          successCriteria: goalCrit,
          requiresApproval: true,
          startDate: new Date().toISOString().slice(0, 10),
          targetDate: goalTargetDate,
          milestones: goalMilestonesText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      }),
    onSuccess: () => {
      toast.success('Goal created');
      setGoalTitle('');
      setGoalDesc('');
      setGoalCrit('');
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const updateGoalProgMut = useMutation({
    mutationFn: ({ id, progressPct, evidenceNote, status }: any) =>
      apiFetch(`/workforce/goals/${id}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ progressPct, evidenceNote, status }),
      }),
    onSuccess: () => {
      toast.success('Goal progress saved');
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const reviewGoalMut = useMutation({
    mutationFn: ({ id, decision, managerComment }: any) =>
      apiFetch(`/workforce/goals/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, managerComment }),
      }),
    onSuccess: () => {
      toast.success('Goal review recorded');
      qc.invalidateQueries({ queryKey: ['wf-goals'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const toggleMilestoneMut = useMutation({
    mutationFn: ({ id, isCompleted }: { id: string; isCompleted: boolean }) =>
      apiFetch(`/workforce/goals/milestones/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wf-goals'] }),
  });

  const upsertSkillMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/learning/skills', {
        method: 'POST',
        body: JSON.stringify({
          name: skillName,
          category: skillCat,
          currentLevel: Number(skillLvl),
          targetLevel: 5,
        }),
      }),
    onSuccess: () => {
      toast.success('Skill profile saved');
      setSkillName('');
      qc.invalidateQueries({ queryKey: ['wf-learning'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const createPlanMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/learning/plans', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: isManagement ? learnEmpId || undefined : undefined,
          title: learnTitle,
          provider: learnProvider || null,
          planType: 'COURSE',
        }),
      }),
    onSuccess: () => {
      toast.success('Learning plan added');
      setLearnTitle('');
      setLearnProvider('');
      qc.invalidateQueries({ queryKey: ['wf-learning'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const submitLearnEvMut = useMutation({
    mutationFn: ({ id, evidenceNote }: { id: string; evidenceNote: string }) =>
      apiFetch(`/workforce/learning/plans/${id}/evidence`, {
        method: 'POST',
        body: JSON.stringify({ evidenceNote }),
      }),
    onSuccess: () => {
      toast.success('Evidence submitted for verification');
      qc.invalidateQueries({ queryKey: ['wf-learning'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const verifyLearnMut = useMutation({
    mutationFn: ({ id, approved }: { id: string; approved: boolean }) =>
      apiFetch(`/workforce/learning/plans/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ approved }),
      }),
    onSuccess: () => {
      toast.success('Learning verification recorded');
      qc.invalidateQueries({ queryKey: ['wf-learning'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  if (view === 'insights') {
    return (
      <Card
        title="Workforce Advisory Insights & Early Warnings"
        subtitle="Factual PostgreSQL health & workflow alerts — zero automated disciplinary judgements"
        action={<Lightbulb className="h-4 w-4 text-[#7546FF]" />}
      >
        {(insightsQuery.data ?? []).length === 0 ? (
          <EmptyState
            title="All workflows healthy"
            description="No pending bottlenecks, escalated requests, or monitoring quality issues detected."
          />
        ) : (
          <div className="space-y-3">
            {(insightsQuery.data ?? []).map((ins) => (
              <div
                key={ins.id}
                className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-4 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-sm text-[var(--text-primary)]">{ins.title}</div>
                  <div className="flex items-center gap-2">
                    <Badge tone={ins.severity === 'ATTENTION' ? 'danger' : 'amber'}>
                      {ins.severity} ({ins.affectedCount})
                    </Badge>
                    <Badge tone="cyan">ADVISORY ONLY</Badge>
                  </div>
                </div>
                <p className="text-[var(--text-primary)]">
                  <strong>What happened:</strong> {ins.whatHappened}
                </p>
                <p className="text-[var(--text-secondary)]">
                  <strong>Why it matters:</strong> {ins.whyItMatters}
                </p>
                <p className="text-[#7546FF] font-semibold">
                  Suggested Next Action: {ins.suggestedNextAction}
                </p>
                <p className="text-[10px] font-mono text-[var(--text-muted)]">{ins.policyNote}</p>
              </div>
            ))}
          </div>
        )}
      </Card>
    );
  }

  if (view === 'learning') {
    return (
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Skill Matrix" subtitle="Track role competencies & target levels">
            <div className="flex flex-wrap gap-2 mb-4">
              <Input
                placeholder="Skill (e.g. Rust, PostgreSQL)"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                className="max-w-[200px]"
              />
              <Input
                placeholder="Category"
                value={skillCat}
                onChange={(e) => setSkillCat(e.target.value)}
                className="max-w-[140px]"
              />
              <Input
                type="number"
                min={1}
                max={5}
                value={String(skillLvl)}
                onChange={(e) => setSkillLvl(Number(e.target.value))}
                className="max-w-[80px]"
              />
              <Button
                size="sm"
                disabled={skillName.trim().length < 2}
                loading={upsertSkillMut.isPending}
                onClick={() => upsertSkillMut.mutate()}
              >
                Save Skill
              </Button>
            </div>
            {(learningQuery.data?.skills ?? []).length === 0 ? (
              <EmptyState title="No skills tracked yet" description="Add skills above to build your profile." />
            ) : (
              <div className="space-y-2">
                {(learningQuery.data?.skills ?? []).map((sk) => (
                  <div
                    key={sk.id}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-ink)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{sk.name}</strong> ({sk.category}) — {sk.employee?.fullName}
                    </span>
                    <Badge tone={sk.verifiedAt ? 'emerald' : 'cyan'}>
                      Lvl {sk.currentLevel}/{sk.targetLevel}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Learning Plans & Evidence Verification"
            subtitle="External certifications mark VERIFIED only after evidence review"
            action={<GraduationCap className="h-4 w-4 text-[#7546FF]" />}
          >
            <div className="space-y-2 mb-4 pb-4 border-b border-[var(--border-subtle)]">
              <div className="grid gap-2 sm:grid-cols-2">
                {isManagement && (
                  <SelectInput value={learnEmpId} onChange={(e) => setLearnEmpId(e.target.value)}>
                    <option value="">Assign to Employee...</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName}
                      </option>
                    ))}
                  </SelectInput>
                )}
                <Input
                  placeholder="Course / Certification Title"
                  value={learnTitle}
                  onChange={(e) => setLearnTitle(e.target.value)}
                />
                <Input
                  placeholder="Provider (e.g. AWS, Coursera)"
                  value={learnProvider}
                  onChange={(e) => setLearnProvider(e.target.value)}
                />
              </div>
              <Button
                size="sm"
                disabled={learnTitle.trim().length < 3 || (isManagement && !learnEmpId)}
                loading={createPlanMut.isPending}
                onClick={() => createPlanMut.mutate()}
              >
                Create Learning Plan
              </Button>
            </div>

            {(learningQuery.data?.plans ?? []).length === 0 ? (
              <EmptyState title="No learning plans assigned" description="Assigned courses and training records appear here." />
            ) : (
              <div className="space-y-3">
                {(learningQuery.data?.plans ?? []).map((p) => (
                  <div
                    key={p.id}
                    className="rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div className="font-bold">
                        {p.title} {p.provider ? `(${p.provider})` : ''} — {p.employee?.fullName}
                      </div>
                      <Badge tone={p.status === 'VERIFIED' ? 'emerald' : 'amber'}>{p.status}</Badge>
                    </div>
                    {p.evidenceNote && (
                      <div className="text-[var(--text-secondary)]">Evidence: {p.evidenceNote}</div>
                    )}
                    {!isManagement && p.status !== 'VERIFIED' && (
                      <div className="flex gap-2">
                        <Input
                          placeholder="Paste certificate URL or completion summary..."
                          value={evidenceByPlan[p.id] ?? ''}
                          onChange={(e) =>
                            setEvidenceByPlan((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />
                        <Button
                          size="sm"
                          disabled={(evidenceByPlan[p.id] ?? '').trim().length < 5}
                          onClick={() =>
                            submitLearnEvMut.mutate({ id: p.id, evidenceNote: evidenceByPlan[p.id] })
                          }
                        >
                          Submit Evidence
                        </Button>
                      </div>
                    )}
                    {isManagement && p.status === 'PENDING_VERIFICATION' && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => verifyLearnMut.mutate({ id: p.id, approved: true })}
                        >
                          Verify Completion
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => verifyLearnMut.mutate({ id: p.id, approved: false })}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  if (view === 'goals') {
    return <GoalManagementWorkspace isManagement={isManagement} />;
  }

  // SOPs View
  return (
    <div className="space-y-6">
      <Card
        title="Versioned Standard Operating Procedures (SOPs)"
        subtitle="New policy versions preserve every prior acknowledgement for audit history"
        action={<BookOpen className="h-4 w-4 text-[#7546FF]" />}
      >
        {isManagement && (
          <div className="rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-4 space-y-3 mb-5">
            <div className="font-pixel text-[10px] uppercase text-[#7546FF]">
              Publish New SOP Document (v1)
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                placeholder="SOP Code (e.g. SOP-SEC-01)"
                value={sopCode}
                onChange={(e) => setSopCode(e.target.value)}
              />
              <Input
                placeholder="SOP Title"
                value={sopTitle}
                onChange={(e) => setSopTitle(e.target.value)}
              />
              <Input
                placeholder="Category"
                value={sopCat}
                onChange={(e) => setSopCat(e.target.value)}
              />
            </div>
            <Input
              placeholder="Policy instructions & operational standards..."
              value={sopInstr}
              onChange={(e) => setSopInstr(e.target.value)}
            />
            <Input
              placeholder="Required steps (one per line)"
              value={sopStepsText}
              onChange={(e) => setSopStepsText(e.target.value)}
            />
            <Button
              size="sm"
              loading={createSopMut.isPending}
              disabled={sopCode.trim().length < 2 || sopTitle.trim().length < 3 || sopInstr.trim().length < 10}
              onClick={() => createSopMut.mutate()}
            >
              Publish SOP v1
            </Button>
          </div>
        )}

        {(sopsQuery.data ?? []).length === 0 ? (
          <EmptyState title="No SOPs published yet" description="Published policies and acknowledgement checklists appear here." />
        ) : (
          <div className="space-y-4">
            {(sopsQuery.data ?? []).map((sop) => {
              const latest = sop.versions?.[0];
              const ackCount = (sop.acknowledgements ?? []).filter(
                (a: any) => a.versionNum === sop.currentVersionNum,
              ).length;
              const employeeAckedCurrent = (sop.acknowledgements ?? []).some(
                (a: any) => a.versionNum === sop.currentVersionNum,
              );

              return (
                <div
                  key={sop.id}
                  className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-4 space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="cyan">{sop.code}</Badge>
                        <Badge tone="emerald">v{sop.currentVersionNum}</Badge>
                        <span className="font-mono text-[10px] font-bold">{sop.category}</span>
                      </div>
                      <h4 className="mt-1 font-bold text-sm">{sop.title}</h4>
                    </div>
                    <div className="font-mono font-bold text-[#7546FF]">
                      {isManagement
                        ? `${ackCount} Acknowledgements on v${sop.currentVersionNum} (${sop.acknowledgements?.length ?? 0} total)`
                        : employeeAckedCurrent
                          ? `Acknowledged v${sop.currentVersionNum}`
                          : `Action Required (v${sop.currentVersionNum})`}
                    </div>
                  </div>

                  {latest && (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1.5">
                      <p>{latest.instructions}</p>
                      {Array.isArray(latest.steps) && (
                        <ul className="list-disc pl-4 text-[var(--text-secondary)]">
                          {latest.steps.map((st: string) => (
                            <li key={st}>{st}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {!isManagement && !employeeAckedCurrent && latest && (
                    <Button
                      size="sm"
                      loading={ackSopMut.isPending}
                      onClick={() =>
                        ackSopMut.mutate({
                          id: sop.id,
                          steps: Array.isArray(latest.steps) ? latest.steps : [],
                        })
                      }
                    >
                      <FileCheck2 className="h-3.5 w-3.5" /> Acknowledge SOP v{sop.currentVersionNum}
                    </Button>
                  )}

                  {isManagement && (
                    <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                      <Input
                        placeholder="Change summary for next version..."
                        value={newVerBySop[sop.id]?.summary ?? ''}
                        onChange={(e) =>
                          setNewVerBySop((p) => ({
                            ...p,
                            [sop.id]: {
                              summary: e.target.value,
                              instr: p[sop.id]?.instr ?? latest?.instructions ?? '',
                            },
                          }))
                        }
                        className="max-w-[220px]"
                      />
                      <Input
                        placeholder="Updated instructions..."
                        value={newVerBySop[sop.id]?.instr ?? ''}
                        onChange={(e) =>
                          setNewVerBySop((p) => ({
                            ...p,
                            [sop.id]: {
                              summary: p[sop.id]?.summary ?? '',
                              instr: e.target.value,
                            },
                          }))
                        }
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={
                          (newVerBySop[sop.id]?.summary ?? '').trim().length < 3 ||
                          (newVerBySop[sop.id]?.instr ?? '').trim().length < 10
                        }
                        onClick={() =>
                          newSopVerMut.mutate({
                            id: sop.id,
                            instructions: newVerBySop[sop.id]?.instr,
                            steps: Array.isArray(latest?.steps) ? latest.steps : ['Confirm reading'],
                            changeSummary: newVerBySop[sop.id]?.summary,
                          })
                        }
                      >
                        Publish v{sop.currentVersionNum + 1}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
