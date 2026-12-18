'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, ClipboardCheck, ShieldCheck, Trophy } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Input, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';

export function PerformanceRankingPanel({
  isManagement,
  view = 'performance',
}: {
  isManagement: boolean;
  view?: 'performance' | 'rankings';
}) {
  const qc = useQueryClient();

  // Framework creation
  const [fwName, setFwName] = useState('');
  const [fwRole, setFwRole] = useState('Software Engineer');
  const [dim1Name, setDim1Name] = useState('Delivery Quality & Reliability');
  const [dim1Wt, setDim1Wt] = useState(60);
  const [dim2Name, setDim2Name] = useState('Collaboration & Communication');
  const [dim2Wt, setDim2Wt] = useState(40);

  // Evaluation creation
  const [evalEmpId, setEvalEmpId] = useState('');
  const [evalFwId, setEvalFwId] = useState('');
  const [evalPeriod, setEvalPeriod] = useState('Q4 2026');
  const [score1, setScore1] = useState(88);
  const [score2, setScore2] = useState(92);
  const [evalInsufficient, setEvalInsufficient] = useState(false);
  const [evalEvidence, setEvalEvidence] = useState('');
  const [evalStrengths, setEvalStrengths] = useState('');
  const [evalImpr, setEvalImpr] = useState('');
  const [disputeByEval, setDisputeByEval] = useState<Record<string, string>>({});

  // Review cycle
  const [revEmpId, setRevEmpId] = useState('');
  const [revType, setRevType] = useState('QUARTERLY');
  const [selfAchById, setSelfAchById] = useState<Record<string, string>>({});
  const [mgrFbById, setMgrFbById] = useState<Record<string, string>>({});
  const [ackDisagreeById, setAckDisagreeById] = useState<Record<string, string>>({});

  // Rankings
  const [rankName, setRankName] = useState('');
  const [rankCategory, setRankCategory] = useState('GOAL_ACHIEVEMENT');
  const [rankVisibility, setRankVisibility] = useState('PRIVATE_INDIVIDUAL');
  const [rankMinEvals, setRankMinEvals] = useState(1);
  const [rankReopenById, setRankReopenById] = useState<Record<string, string>>({});
  const [rankDisputeById, setRankDisputeById] = useState<Record<string, string>>({});

  const employeesQuery = useQuery({
    queryKey: ['wf-employees-list'],
    queryFn: () => apiFetch<{ items?: any[] } | any[]>('/employees'),
    enabled: isManagement,
  });
  const employees: any[] = Array.isArray(employeesQuery.data)
    ? employeesQuery.data
    : (employeesQuery.data?.items ?? []);

  const frameworksQuery = useQuery({
    queryKey: ['wf-frameworks'],
    queryFn: () => apiFetch<any[]>('/workforce/performance/frameworks'),
    enabled: view === 'performance',
  });

  const evalsQuery = useQuery({
    queryKey: ['wf-evaluations'],
    queryFn: () => apiFetch<any[]>('/workforce/performance/evaluations'),
    enabled: view === 'performance',
  });

  const reviewsQuery = useQuery({
    queryKey: ['wf-reviews'],
    queryFn: () => apiFetch<any[]>('/workforce/performance/reviews'),
    enabled: view === 'performance',
  });

  const rankingsQuery = useQuery({
    queryKey: ['wf-rankings'],
    queryFn: () => apiFetch<any[]>('/workforce/rankings'),
    enabled: view === 'rankings',
  });

  const createFwMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/performance/frameworks', {
        method: 'POST',
        body: JSON.stringify({
          name: fwName,
          targetRole: fwRole,
          scoringScaleMax: 100,
          dimensions: [
            { name: dim1Name, weightPct: Number(dim1Wt), minEvidenceRequired: 1 },
            { name: dim2Name, weightPct: Number(dim2Wt), minEvidenceRequired: 1 },
          ],
        }),
      }),
    onSuccess: () => {
      toast.success('Performance framework saved');
      setFwName('');
      qc.invalidateQueries({ queryKey: ['wf-frameworks'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const createEvalMut = useMutation({
    mutationFn: () => {
      const fw = (frameworksQuery.data ?? []).find((f) => f.id === evalFwId);
      const dims = fw?.dimensions ?? [];
      return apiFetch('/workforce/performance/evaluations', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: evalEmpId,
          frameworkId: evalFwId,
          periodLabel: evalPeriod,
          isInsufficientData: evalInsufficient,
          dimensionScores: dims.map((d: any, idx: number) => ({
            dimensionId: d.id,
            name: d.name,
            weightPct: d.weightPct,
            score: idx === 0 ? Number(score1) : Number(score2),
          })),
          evidenceSummary: evalEvidence,
          strengths: evalStrengths || null,
          improvementAreas: evalImpr || null,
          publishNow: true,
        }),
      });
    },
    onSuccess: () => {
      toast.success('Performance evaluation published');
      setEvalEvidence('');
      qc.invalidateQueries({ queryKey: ['wf-evaluations'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const disputeEvalMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/workforce/performance/evaluations/${id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      toast.success('Review request sent to management');
      qc.invalidateQueries({ queryKey: ['wf-evaluations'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const createReviewMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/performance/reviews', {
        method: 'POST',
        body: JSON.stringify({ employeeId: revEmpId, reviewType: revType }),
      }),
    onSuccess: () => {
      toast.success('Review cycle opened for employee');
      qc.invalidateQueries({ queryKey: ['wf-reviews'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const selfReviewMut = useMutation({
    mutationFn: ({ id, achievements }: { id: string; achievements: string }) =>
      apiFetch(`/workforce/performance/reviews/${id}/self-assessment`, {
        method: 'POST',
        body: JSON.stringify({ achievements }),
      }),
    onSuccess: () => {
      toast.success('Self-assessment submitted for manager review');
      qc.invalidateQueries({ queryKey: ['wf-reviews'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const mgrReviewMut = useMutation({
    mutationFn: ({ id, feedback }: { id: string; feedback: string }) =>
      apiFetch(`/workforce/performance/reviews/${id}/manager-review`, {
        method: 'POST',
        body: JSON.stringify({ feedback, publishNow: true }),
      }),
    onSuccess: () => {
      toast.success('Manager review published');
      qc.invalidateQueries({ queryKey: ['wf-reviews'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const ackReviewMut = useMutation({
    mutationFn: ({ id, disagreementNote }: { id: string; disagreementNote?: string }) =>
      apiFetch(`/workforce/performance/reviews/${id}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({ disagreementNote: disagreementNote || null }),
      }),
    onSuccess: () => {
      toast.success('Review receipt acknowledged');
      qc.invalidateQueries({ queryKey: ['wf-reviews'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const createRankMut = useMutation({
    mutationFn: () => {
      const today = new Date().toISOString().slice(0, 10);
      return apiFetch('/workforce/rankings', {
        method: 'POST',
        body: JSON.stringify({
          name: rankName,
          category: rankCategory,
          visibility: rankVisibility,
          periodStart: today,
          periodEnd: today,
          minEvaluationsRequired: Number(rankMinEvals),
        }),
      });
    },
    onSuccess: () => {
      toast.success('Ranking preview generated from verified criteria');
      setRankName('');
      qc.invalidateQueries({ queryKey: ['wf-rankings'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const rankActionMut = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'APPROVE' | 'PUBLISH' | 'REOPEN'; reason?: string }) =>
      apiFetch(`/workforce/rankings/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      }),
    onSuccess: () => {
      toast.success('Ranking status updated');
      qc.invalidateQueries({ queryKey: ['wf-rankings'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const rankReviewReqMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/workforce/rankings/${id}/review-request`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      toast.success('Ranking review request sent');
      qc.invalidateQueries({ queryKey: ['wf-rankings'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  if (view === 'rankings') {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3 rounded-xl border-2 border-[#0a0a0a] bg-[#FEF08A] p-4 text-xs font-semibold text-[#0a0a0a] shadow-[3px_3px_0_#0a0a0a]">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <span>
            Fairness Guarantee: Keyboard counts, mouse counts, idle time, and hours online are NEVER
            used to calculate employee scores or rankings. Insufficient-evidence employees show as{' '}
            <strong>NOT YET RATED</strong>.
          </span>
        </div>

        {isManagement && (
          <Card
            title="Generate Transparent Ranking Leaderboard"
            subtitle="Reproducible category rankings from approved goals, evaluations & recognitions"
            action={<Trophy className="h-4 w-4 text-[#7546FF]" />}
          >
            <div className="grid gap-3 md:grid-cols-4">
              <Input
                placeholder="Leaderboard Title (e.g. Q4 Engineering)"
                value={rankName}
                onChange={(e) => setRankName(e.target.value)}
              />
              <SelectInput value={rankCategory} onChange={(e) => setRankCategory(e.target.value)}>
                {[
                  'GOAL_ACHIEVEMENT',
                  'QUALITY',
                  'COLLABORATION',
                  'LEARNING_DEVELOPMENT',
                  'RELIABILITY',
                  'TEAM_ACHIEVEMENT',
                  'OVERALL',
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectInput>
              <SelectInput
                value={rankVisibility}
                onChange={(e) => setRankVisibility(e.target.value)}
              >
                <option value="PRIVATE_INDIVIDUAL">Private Individual Default</option>
                <option value="TEAM_SUMMARY">Team Summary</option>
                <option value="ORG_PUBLISHED">Org Leaderboard</option>
              </SelectInput>
              <Input
                type="number"
                placeholder="Min Evaluations Required"
                value={String(rankMinEvals)}
                onChange={(e) => setRankMinEvals(Number(e.target.value))}
              />
            </div>
            <div className="mt-4">
              <Button
                size="sm"
                loading={createRankMut.isPending}
                disabled={rankName.trim().length < 3}
                onClick={() => createRankMut.mutate()}
              >
                Preview Ranking Snapshot
              </Button>
            </div>
          </Card>
        )}

        {(rankingsQuery.data ?? []).length === 0 ? (
          <EmptyState
            title="No published rankings yet"
            description="Rankings appear here once previewed, approved, and published."
          />
        ) : (
          <div className="space-y-5">
            {(rankingsQuery.data ?? []).map((p) => (
              <Card
                key={p.id}
                title={p.name}
                subtitle={`Category: ${p.category} · Visibility: ${p.visibility}`}
                action={
                  <div className="flex items-center gap-2">
                    <Badge tone={p.status === 'PUBLISHED' ? 'emerald' : 'amber'}>
                      {p.status}
                    </Badge>
                    {isManagement && p.status === 'PREVIEW' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => rankActionMut.mutate({ id: p.id, action: 'APPROVE' })}
                      >
                        Approve
                      </Button>
                    )}
                    {isManagement && p.status !== 'PUBLISHED' && (
                      <Button
                        size="sm"
                        onClick={() => rankActionMut.mutate({ id: p.id, action: 'PUBLISH' })}
                      >
                        Publish
                      </Button>
                    )}
                  </div>
                }
              >
                <div className="space-y-2.5">
                  {(p.entries ?? []).map((entry: any) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded border border-[#0a0a0a] bg-[#FEF08A] px-2 py-0.5 font-pixel text-[10px] font-bold text-[#0a0a0a]">
                            {entry.isNotYetRated ? 'NOT YET RATED' : `#${entry.rankPosition}`}
                          </span>
                          <span className="font-bold text-[var(--text-primary)]">
                            {entry.employee?.fullName} ({entry.employee?.employeeCode})
                          </span>
                          {entry.rankMovement !== null && entry.rankMovement !== 0 && (
                            <Badge tone={entry.rankMovement > 0 ? 'emerald' : 'amber'}>
                              {entry.rankMovement > 0 ? `↑ +${entry.rankMovement}` : `↓ ${entry.rankMovement}`}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">{entry.explanation}</p>
                      </div>
                      <div className="font-pixel text-sm font-bold text-[#7546FF]">
                        {entry.score !== null ? `${entry.score}` : 'N/A'}
                      </div>
                    </div>
                  ))}
                </div>

                {isManagement && p.status === 'PUBLISHED' && (
                  <div className="mt-4 flex gap-2 border-t border-[var(--border-subtle)] pt-3">
                    <Input
                      placeholder="Correction reason to reopen this ranking..."
                      value={rankReopenById[p.id] ?? ''}
                      onChange={(e) =>
                        setRankReopenById((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={(rankReopenById[p.id] ?? '').trim().length < 5}
                      onClick={() =>
                        rankActionMut.mutate({
                          id: p.id,
                          action: 'REOPEN',
                          reason: rankReopenById[p.id],
                        })
                      }
                    >
                      Reopen
                    </Button>
                  </div>
                )}

                {!isManagement && p.status === 'PUBLISHED' && (
                  <div className="mt-4 flex gap-2 border-t border-[var(--border-subtle)] pt-3">
                    <Input
                      placeholder="Disagree or need clarification on your ranking? Request review..."
                      value={rankDisputeById[p.id] ?? ''}
                      onChange={(e) =>
                        setRankDisputeById((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      disabled={(rankDisputeById[p.id] ?? '').trim().length < 8}
                      onClick={() =>
                        rankReviewReqMut.mutate({
                          id: p.id,
                          reason: rankDisputeById[p.id],
                        })
                      }
                    >
                      Request Review
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 rounded-xl border-2 border-[#0a0a0a] bg-[#DCE8B2] p-4 text-xs font-semibold text-[#1A2E05] shadow-[3px_3px_0_#0a0a0a]">
        <Award className="h-5 w-5 shrink-0" />
        <span>
          Role-Specific Performance Model: Evaluations use weighted domain criteria and documented
          evidence — never automated from device telemetry or hours online.
        </span>
      </div>

      {isManagement && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Create Framework */}
          <Card title="1. Configure Performance Framework" subtitle="Role-specific weighted dimensions (total 100%)">
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder="Framework Name (e.g. Engineering Rubric)"
                  value={fwName}
                  onChange={(e) => setFwName(e.target.value)}
                />
                <Input
                  placeholder="Target Role"
                  value={fwRole}
                  onChange={(e) => setFwRole(e.target.value)}
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_90px]">
                <Input value={dim1Name} onChange={(e) => setDim1Name(e.target.value)} />
                <Input
                  type="number"
                  value={String(dim1Wt)}
                  onChange={(e) => setDim1Wt(Number(e.target.value))}
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_90px]">
                <Input value={dim2Name} onChange={(e) => setDim2Name(e.target.value)} />
                <Input
                  type="number"
                  value={String(dim2Wt)}
                  onChange={(e) => setDim2Wt(Number(e.target.value))}
                />
              </div>
              <Button
                size="sm"
                loading={createFwMut.isPending}
                disabled={fwName.trim().length < 3}
                onClick={() => createFwMut.mutate()}
              >
                Create Framework
              </Button>
            </div>
          </Card>

          {/* Record Evaluation */}
          <Card title="2. Publish Evidence-Based Evaluation" subtitle="Explainable dimension scores or Insufficient Data">
            <div className="space-y-2.5">
              <div className="grid gap-2 sm:grid-cols-3">
                <SelectInput value={evalEmpId} onChange={(e) => setEvalEmpId(e.target.value)}>
                  <option value="">Employee...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput value={evalFwId} onChange={(e) => setEvalFwId(e.target.value)}>
                  <option value="">Framework...</option>
                  {(frameworksQuery.data ?? []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.targetRole})
                    </option>
                  ))}
                </SelectInput>
                <Input value={evalPeriod} onChange={(e) => setEvalPeriod(e.target.value)} />
              </div>

              <div className="grid gap-2 sm:grid-cols-3 items-center">
                <Input
                  type="number"
                  placeholder="Dim 1 Score"
                  value={String(score1)}
                  onChange={(e) => setScore1(Number(e.target.value))}
                />
                <Input
                  type="number"
                  placeholder="Dim 2 Score"
                  value={String(score2)}
                  onChange={(e) => setScore2(Number(e.target.value))}
                />
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evalInsufficient}
                    onChange={(e) => setEvalInsufficient(e.target.checked)}
                  />
                  <span>Insufficient Data</span>
                </label>
              </div>
              <Input
                placeholder="Supporting Evidence Summary (required)"
                value={evalEvidence}
                onChange={(e) => setEvalEvidence(e.target.value)}
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder="Strengths"
                  value={evalStrengths}
                  onChange={(e) => setEvalStrengths(e.target.value)}
                />
                <Input
                  placeholder="Improvement Areas"
                  value={evalImpr}
                  onChange={(e) => setEvalImpr(e.target.value)}
                />
              </div>
              <Button
                size="sm"
                loading={createEvalMut.isPending}
                disabled={!evalEmpId || !evalFwId || evalEvidence.trim().length < 5}
                onClick={() => createEvalMut.mutate()}
              >
                Publish Evaluation
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Evaluations History */}
      <Card
        title="Performance Evaluations & Score Breakdown"
        subtitle="Employees can inspect exact criterion weights and request reviews"
        action={<ClipboardCheck className="h-4 w-4 text-[#7546FF]" />}
      >
        {(evalsQuery.data ?? []).length === 0 ? (
          <EmptyState title="No evaluations recorded yet" description="Published role-criteria evaluations appear here." />
        ) : (
          <div className="space-y-3">
            {(evalsQuery.data ?? []).map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-[var(--text-primary)]">
                      {ev.employee?.fullName} — {ev.periodLabel} ({ev.framework?.name})
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Reviewer: {ev.reviewerName ?? 'Management'} · Evidence: {ev.evidenceSummary}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={ev.status === 'DISPUTED' ? 'danger' : 'emerald'}>
                      {ev.status}
                    </Badge>
                    <span className="rounded border-2 border-[#0a0a0a] bg-[#FEF08A] px-2.5 py-0.5 font-pixel text-xs font-bold text-[#0a0a0a]">
                      {ev.isInsufficientData
                        ? 'INSUFFICIENT DATA'
                        : `${ev.overallScore} / ${ev.framework?.scoringScaleMax ?? 100}`}
                    </span>
                  </div>
                </div>

                {Array.isArray(ev.dimensionScores) && (
                  <div className="flex flex-wrap gap-2">
                    {ev.dimensionScores.map((d: any) => (
                      <span
                        key={d.dimensionId}
                        className="rounded border border-[var(--border-ink)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px]"
                      >
                        <strong>{d.name}</strong> ({d.weightPct}%): {d.score}
                      </span>
                    ))}
                  </div>
                )}

                {!isManagement && (
                  <div className="flex gap-2 pt-1">
                    <Input
                      placeholder="Question score calculation or request evaluation review..."
                      value={disputeByEval[ev.id] ?? ''}
                      onChange={(e) =>
                        setDisputeByEval((p) => ({ ...p, [ev.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={(disputeByEval[ev.id] ?? '').trim().length < 8}
                      onClick={() =>
                        disputeEvalMut.mutate({ id: ev.id, reason: disputeByEval[ev.id] })
                      }
                    >
                      Request Review
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Structured Review Cycles */}
      <Card
        title="Collaborative Performance Reviews"
        subtitle="Self-Assessment -> Manager Feedback -> Employee Acknowledgement (optional disagreement)"
        action={<CheckCircle2 className="h-4 w-4 text-[#7546FF]" />}
      >
        {isManagement && (
          <div className="flex flex-wrap gap-2 mb-4 pb-4 border-b border-[var(--border-subtle)]">
            <SelectInput
              value={revEmpId}
              onChange={(e) => setRevEmpId(e.target.value)}
              className="max-w-[240px]"
            >
              <option value="">Open Review For Employee...</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              value={revType}
              onChange={(e) => setRevType(e.target.value)}
              className="max-w-[180px]"
            >
              {['MONTHLY', 'QUARTERLY', 'ANNUAL', 'PROJECT', 'DEVELOPMENT'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </SelectInput>
            <Button
              size="sm"
              disabled={!revEmpId}
              loading={createReviewMut.isPending}
              onClick={() => createReviewMut.mutate()}
            >
              Start Review Cycle
            </Button>
          </div>
        )}

        {(reviewsQuery.data ?? []).length === 0 ? (
          <EmptyState title="No review cycles active" description="Opened quarterly/monthly reviews appear here." />
        ) : (
          <div className="space-y-3">
            {(reviewsQuery.data ?? []).map((rv) => (
              <div
                key={rv.id}
                className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-4 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm">
                    {rv.employee?.fullName} — {rv.reviewType} Review
                  </div>
                  <Badge tone={rv.status === 'PUBLISHED' ? 'emerald' : 'amber'}>{rv.status}</Badge>
                </div>

                {rv.selfAssessment?.achievements && (
                  <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <strong>Self-Assessment:</strong> {rv.selfAssessment.achievements}
                  </div>
                )}

                {rv.managerEvaluation?.feedback && (
                  <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <strong>Manager Feedback:</strong> {rv.managerEvaluation.feedback}
                  </div>
                )}

                {!isManagement && rv.status === 'EMPLOYEE_SELF_REVIEW' && (
                  <div className="flex gap-2">
                    <Input
                      placeholder="Summarize your achievements and support needed..."
                      value={selfAchById[rv.id] ?? ''}
                      onChange={(e) =>
                        setSelfAchById((p) => ({ ...p, [rv.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      disabled={(selfAchById[rv.id] ?? '').trim().length < 5}
                      onClick={() =>
                        selfReviewMut.mutate({ id: rv.id, achievements: selfAchById[rv.id] })
                      }
                    >
                      Submit Self-Review
                    </Button>
                  </div>
                )}

                {isManagement && rv.status !== 'PUBLISHED' && (
                  <div className="flex gap-2">
                    <Input
                      placeholder="Enter evidence-based manager feedback..."
                      value={mgrFbById[rv.id] ?? ''}
                      onChange={(e) =>
                        setMgrFbById((p) => ({ ...p, [rv.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      disabled={(mgrFbById[rv.id] ?? '').trim().length < 5}
                      onClick={() =>
                        mgrReviewMut.mutate({ id: rv.id, feedback: mgrFbById[rv.id] })
                      }
                    >
                      Publish Feedback
                    </Button>
                  </div>
                )}

                {!isManagement && rv.status === 'PUBLISHED' && !rv.employeeAcknowledgedAt && (
                  <div className="flex gap-2">
                    <Input
                      placeholder="Optional disagreement/response note (acknowledging does not force agreement)"
                      value={ackDisagreeById[rv.id] ?? ''}
                      onChange={(e) =>
                        setAckDisagreeById((p) => ({ ...p, [rv.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        ackReviewMut.mutate({
                          id: rv.id,
                          disagreementNote: ackDisagreeById[rv.id],
                        })
                      }
                    >
                      Acknowledge Receipt
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
