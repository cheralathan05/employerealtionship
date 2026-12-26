'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Banknote, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Input, SelectInput } from '@/components/ui/primitives';
import { BonusPayoutWorkspace } from './BonusPayoutWorkspace';
import { apiFetch, ApiError } from '@/lib/api';

export function RewardsRecognitionPanel({
  isManagement,
  view = 'bonuses',
}: {
  isManagement: boolean;
  view?: 'bonuses' | 'recognition';
}) {
  const qc = useQueryClient();

  // Bonuses state
  const [progName, setProgName] = useState('');
  const [progCategory, setProgCategory] = useState('PERFORMANCE');
  const [progCurrency, setProgCurrency] = useState('INR');
  const [progBudgetMajor, setProgBudgetMajor] = useState(50000);
  const [progPeriod, setProgPeriod] = useState('Q4 2026');
  const [progCriteria, setProgCriteria] = useState('Verified project delivery and quality reviews');

  const [propProgId, setPropProgId] = useState('');
  const [propEmpId, setPropEmpId] = useState('');
  const [propAmountMajor, setPropAmountMajor] = useState(10000);
  const [propJust, setPropJust] = useState('');
  const [rejectReasonById, setRejectReasonById] = useState<Record<string, string>>({});
  const [payRefById, setPayRefById] = useState<Record<string, string>>({});
  const [clarifyById, setClarifyById] = useState<Record<string, string>>({});

  // Recognition state
  const [recEmpId, setRecEmpId] = useState('');
  const [recCat, setRecCat] = useState('EXCELLENT_DELIVERY');
  const [recTitle, setRecTitle] = useState('');
  const [recMsg, setRecMsg] = useState('');
  const [recEvidence, setRecEvidence] = useState('');

  const employeesQuery = useQuery({
    queryKey: ['wf-employees-list'],
    queryFn: () => apiFetch<{ items?: any[] } | any[]>('/employees'),
    enabled: isManagement,
  });
  const employees: any[] = Array.isArray(employeesQuery.data)
    ? employeesQuery.data
    : (employeesQuery.data?.items ?? []);

  const programmesQuery = useQuery({
    queryKey: ['wf-bonus-programmes'],
    queryFn: () => apiFetch<any[]>('/workforce/bonuses/programmes'),
    enabled: view === 'bonuses',
  });

  const decisionsQuery = useQuery({
    queryKey: ['wf-bonus-decisions'],
    queryFn: () => apiFetch<any[]>('/workforce/bonuses/decisions'),
    enabled: view === 'bonuses',
  });

  const recQuery = useQuery({
    queryKey: ['wf-recognitions'],
    queryFn: () => apiFetch<{ recognitions: any[]; badges: any[] }>('/workforce/recognitions'),
    enabled: view === 'recognition',
  });

  const createProgMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/bonuses/programmes', {
        method: 'POST',
        body: JSON.stringify({
          name: progName,
          category: progCategory,
          currency: progCurrency,
          budgetLimitCents: Math.round(Number(progBudgetMajor) * 100),
          evaluationPeriod: progPeriod,
          eligibilityCriteria: progCriteria,
        }),
      }),
    onSuccess: () => {
      toast.success('Bonus programme created');
      setProgName('');
      qc.invalidateQueries({ queryKey: ['wf-bonus-programmes'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const proposeBonusMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/bonuses/decisions', {
        method: 'POST',
        body: JSON.stringify({
          programmeId: propProgId,
          employeeId: propEmpId,
          amountCents: Math.round(Number(propAmountMajor) * 100),
          justification: propJust,
        }),
      }),
    onSuccess: () => {
      toast.success('Bonus proposal created');
      setPropJust('');
      qc.invalidateQueries({ queryKey: ['wf-bonus-decisions'] });
      qc.invalidateQueries({ queryKey: ['wf-bonus-programmes'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const actBonusMut = useMutation({
    mutationFn: ({
      id,
      action,
      rejectionReason,
      paymentReference,
    }: {
      id: string;
      action: 'SUBMIT_REVIEW' | 'APPROVE' | 'REJECT' | 'PUBLISH' | 'CANCEL' | 'MARK_PAID';
      rejectionReason?: string;
      paymentReference?: string;
    }) =>
      apiFetch(`/workforce/bonuses/decisions/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, rejectionReason, paymentReference }),
      }),
    onSuccess: () => {
      toast.success('Bonus decision updated');
      qc.invalidateQueries({ queryKey: ['wf-bonus-decisions'] });
      qc.invalidateQueries({ queryKey: ['wf-bonus-programmes'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const clarifyBonusMut = useMutation({
    mutationFn: ({ id, question }: { id: string; question: string }) =>
      apiFetch(`/workforce/bonuses/decisions/${id}/clarify`, {
        method: 'POST',
        body: JSON.stringify({ question }),
      }),
    onSuccess: () => {
      toast.success('Clarification request sent');
      qc.invalidateQueries({ queryKey: ['wf-bonus-decisions'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const createRecMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/recognitions', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmployeeId: recEmpId,
          category: recCat,
          title: recTitle,
          message: recMsg,
          evidence: recEvidence || null,
          isPublic: true,
          publishImmediately: isManagement,
        }),
      }),
    onSuccess: () => {
      toast.success(isManagement ? 'Recognition published' : 'Recognition nomination sent for approval');
      setRecTitle('');
      setRecMsg('');
      setRecEvidence('');
      qc.invalidateQueries({ queryKey: ['wf-recognitions'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const pubRecMut = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) =>
      apiFetch(`/workforce/recognitions/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      }),
    onSuccess: () => {
      toast.success('Recognition nomination updated');
      qc.invalidateQueries({ queryKey: ['wf-recognitions'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  if (view === 'recognition') {
    return (
      <div className="space-y-6">
        <Card
          title="Recognition & Achievements Hub"
          subtitle="Meaningful contribution awards & verified milestone badges (never fake awards)"
          action={<Sparkles className="h-4 w-4 text-[#2563EB]" />}
        >
          {employees.length > 0 && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3 mb-5">
              <div className="font-semibold tracking-wider text-[10px] uppercase text-[#2563EB]">
                {isManagement ? 'Award & Publish Employee Recognition' : 'Nominate a Colleague'}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <SelectInput value={recEmpId} onChange={(e) => setRecEmpId(e.target.value)}>
                  <option value="">Select Employee...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.employeeCode})
                    </option>
                  ))}
                </SelectInput>
                <SelectInput value={recCat} onChange={(e) => setRecCat(e.target.value)}>
                  {[
                    'EXCELLENT_DELIVERY',
                    'QUALITY_CONTRIBUTION',
                    'TEAM_SUPPORT',
                    'KNOWLEDGE_SHARING',
                    'INNOVATION',
                    'CUSTOMER_APPRECIATION',
                    'LEARNING_ACHIEVEMENT',
                    'PROCESS_IMPROVEMENT',
                    'MENTORSHIP',
                    'CONSISTENT_GOALS',
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectInput>
                <Input
                  placeholder="Award Title"
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                />
              </div>
              <Input
                placeholder="Explain the contribution and impact..."
                value={recMsg}
                onChange={(e) => setRecMsg(e.target.value)}
              />
              <Input
                placeholder="Supporting evidence / deliverable reference (optional)"
                value={recEvidence}
                onChange={(e) => setRecEvidence(e.target.value)}
              />
              <Button
                size="sm"
                loading={createRecMut.isPending}
                disabled={!recEmpId || recTitle.trim().length < 3 || recMsg.trim().length < 8}
                onClick={() => createRecMut.mutate()}
              >
                {isManagement ? 'Publish Recognition' : 'Submit Peer Nomination'}
              </Button>
            </div>
          )}

          {/* Badges */}
          {(recQuery.data?.badges ?? []).length > 0 && (
            <div className="mb-5">
              <div className="font-semibold tracking-wider text-[10px] uppercase text-[#2563EB] mb-2">
                Verified Achievement Badges
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(recQuery.data?.badges ?? []).map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 p-3 text-[var(--text-primary)] shadow-xs"
                  >
                    <div className="flex items-center gap-2 font-semibold tracking-wider text-[10px] font-bold">
                      <Award className="h-4 w-4" /> {b.title}
                    </div>
                    <div className="mt-1 text-xs font-medium">{b.description}</div>
                    <div className="mt-1 font-mono text-[10px] opacity-80">
                      Recipient: {b.employee?.fullName} · Source: {b.sourceRecordType}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(recQuery.data?.recognitions ?? []).length === 0 ? (
            <EmptyState
              title="No published recognitions yet"
              description="Approved recognitions and peer awards appear here."
            />
          ) : (
            <div className="space-y-3">
              {(recQuery.data?.recognitions ?? []).map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge tone={r.status === 'PUBLISHED' ? 'emerald' : 'amber'}>{r.status}</Badge>
                      <span className="font-mono text-[10px] font-bold text-[#2563EB]">
                        {r.category}
                      </span>
                    </div>
                    <h4 className="mt-1 font-bold text-sm text-[var(--text-primary)]">
                      {r.title} — {r.recipient?.fullName}
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">{r.message}</p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      Nominated by: {r.nominatedByName ?? 'Colleague'}
                      {r.evidence ? ` · Evidence: ${r.evidence}` : ''}
                    </p>
                  </div>

                  {isManagement && r.status === 'NOMINATED' && (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => pubRecMut.mutate({ id: r.id, approve: true })}>
                        Approve &amp; Publish
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => pubRecMut.mutate({ id: r.id, approve: false })}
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
    );
  }

  if (view === 'bonuses') {
    return <BonusPayoutWorkspace isManagement={isManagement} />;
  }

  return (
    <div className="space-y-6">
      {isManagement && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="1. Create Bonus Programme" subtitle="Controlled budget ceiling & currency enforcement">
            <div className="space-y-2.5">
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder="Programme Name"
                  value={progName}
                  onChange={(e) => setProgName(e.target.value)}
                />
                <SelectInput value={progCategory} onChange={(e) => setProgCategory(e.target.value)}>
                  {[
                    'PERFORMANCE',
                    'GOAL_ACHIEVEMENT',
                    'QUALITY_RECOGNITION',
                    'INNOVATION',
                    'TEAM_ACHIEVEMENT',
                    'LEARNING_CERT',
                    'SPECIAL_RECOGNITION',
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectInput>
                <Input
                  placeholder="Currency (INR, USD)"
                  value={progCurrency}
                  onChange={(e) => setProgCurrency(e.target.value)}
                />
                <Input
                  type="number"
                  placeholder="Budget Limit"
                  value={String(progBudgetMajor)}
                  onChange={(e) => setProgBudgetMajor(Number(e.target.value))}
                />
              </div>
              <Input
                placeholder="Evaluation Period"
                value={progPeriod}
                onChange={(e) => setProgPeriod(e.target.value)}
              />
              <Input
                placeholder="Eligibility Criteria"
                value={progCriteria}
                onChange={(e) => setProgCriteria(e.target.value)}
              />
              <Button
                size="sm"
                loading={createProgMut.isPending}
                disabled={progName.trim().length < 3}
                onClick={() => createProgMut.mutate()}
              >
                Launch Bonus Programme
              </Button>
            </div>
          </Card>

          <Card title="2. Propose Bonus Award" subtitle="Checks programme budget & prevents duplicate awards">
            <div className="space-y-2.5">
              <SelectInput value={propProgId} onChange={(e) => setPropProgId(e.target.value)}>
                <option value="">Select Bonus Programme...</option>
                {(programmesQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Remaining: {p.currency} {(p.remainingCents / 100).toLocaleString()})
                  </option>
                ))}
              </SelectInput>
              <div className="grid gap-2 sm:grid-cols-2">
                <SelectInput value={propEmpId} onChange={(e) => setPropEmpId(e.target.value)}>
                  <option value="">Select Eligible Employee...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.employeeCode})
                    </option>
                  ))}
                </SelectInput>
                <Input
                  type="number"
                  placeholder="Award Amount"
                  value={String(propAmountMajor)}
                  onChange={(e) => setPropAmountMajor(Number(e.target.value))}
                />
              </div>
              <Input
                placeholder="Justification & supporting evidence reference..."
                value={propJust}
                onChange={(e) => setPropJust(e.target.value)}
              />
              <Button
                size="sm"
                loading={proposeBonusMut.isPending}
                disabled={!propProgId || !propEmpId || propJust.trim().length < 8}
                onClick={() => proposeBonusMut.mutate()}
              >
                Create Bonus Proposal
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Programmes Budget Summary */}
      <Card
        title="Active Bonus Programmes & Budgets"
        subtitle="Real budget allocation vs approved/committed payouts"
        action={<Banknote className="h-4 w-4 text-[#2563EB]" />}
      >
        {(programmesQuery.data ?? []).length === 0 ? (
          <EmptyState title="No bonus programmes created" description="Approved reward programmes appear here." />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {(programmesQuery.data ?? []).map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-xs"
              >
                <div className="flex items-center justify-between font-bold text-sm">
                  <span>{p.name}</span>
                  <Badge tone="cyan">{p.evaluationPeriod}</Badge>
                </div>
                <div className="mt-1 text-[var(--text-secondary)]">{p.eligibilityCriteria}</div>
                <div className="mt-2 font-mono font-bold text-[#2563EB]">
                  Budget: {p.currency} {(p.budgetLimitCents / 100).toLocaleString()} · Remaining:{' '}
                  {p.currency} {(p.remainingCents / 100).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Bonus Decisions Pipeline */}
      <Card
        title={isManagement ? 'Bonus Financial Approval Queue' : 'My Bonus & Reward Decisions'}
        subtitle="Controlled multi-stage lifecycle (Proposed -> Approved -> Published -> Verified Paid)"
      >
        {(decisionsQuery.data ?? []).length === 0 ? (
          <EmptyState
            title="No bonus decisions visible"
            description="Only officially published and verified bonus records appear for employees."
          />
        ) : (
          <div className="space-y-3">
            {(decisionsQuery.data ?? []).map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-[var(--text-primary)]">
                      {d.employee?.fullName} — {d.programme?.name}
                    </div>
                    <div className="text-[var(--text-secondary)]">{d.justification}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={d.status === 'REJECTED' ? 'danger' : d.status === 'PAID' || d.status === 'PUBLISHED' ? 'emerald' : 'amber'}>
                      {d.status}
                    </Badge>
                    <span className="rounded border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-2.5 py-0.5 font-semibold tracking-wider text-xs font-bold text-[var(--text-primary)]">
                      {d.currency} {(d.amountCents / 100).toLocaleString()}
                    </span>
                  </div>
                </div>

                {d.rejectionReason && (
                  <div className="text-rose-700 font-medium">
                    Rejection Reason: {d.rejectionReason}
                  </div>
                )}
                {d.paymentReference && (
                  <div className="text-emerald-700 font-mono font-bold">
                    Verified Payment Ref: {d.paymentReference}
                  </div>
                )}

                {isManagement && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {d.status === 'PROPOSED' && (
                      <Button
                        size="sm"
                        onClick={() => actBonusMut.mutate({ id: d.id, action: 'APPROVE' })}
                      >
                        Approve
                      </Button>
                    )}
                    {d.status === 'APPROVED' && (
                      <Button
                        size="sm"
                        onClick={() => actBonusMut.mutate({ id: d.id, action: 'PUBLISH' })}
                      >
                        Publish to Employee
                      </Button>
                    )}
                    {(d.status === 'PROPOSED' || d.status === 'UNDER_REVIEW') && (
                      <div className="flex gap-1.5">
                        <Input
                          placeholder="Rejection reason..."
                          value={rejectReasonById[d.id] ?? ''}
                          onChange={(e) =>
                            setRejectReasonById((p) => ({ ...p, [d.id]: e.target.value }))
                          }
                          className="h-8 max-w-[180px]"
                        />
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={(rejectReasonById[d.id] ?? '').trim().length < 5}
                          onClick={() =>
                            actBonusMut.mutate({
                              id: d.id,
                              action: 'REJECT',
                              rejectionReason: rejectReasonById[d.id],
                            })
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                    {(d.status === 'APPROVED' || d.status === 'PUBLISHED') && (
                      <div className="flex gap-1.5">
                        <Input
                          placeholder="Payroll / Payment Ref..."
                          value={payRefById[d.id] ?? ''}
                          onChange={(e) =>
                            setPayRefById((p) => ({ ...p, [d.id]: e.target.value }))
                          }
                          className="h-8 max-w-[180px]"
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={(payRefById[d.id] ?? '').trim().length < 3}
                          onClick={() =>
                            actBonusMut.mutate({
                              id: d.id,
                              action: 'MARK_PAID',
                              paymentReference: payRefById[d.id],
                            })
                          }
                        >
                          Confirm Paid
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {!isManagement && (
                  <div className="flex gap-2 pt-1">
                    <Input
                      placeholder="Need clarification on this bonus decision? Ask management..."
                      value={clarifyById[d.id] ?? ''}
                      onChange={(e) =>
                        setClarifyById((p) => ({ ...p, [d.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={(clarifyById[d.id] ?? '').trim().length < 5}
                      onClick={() =>
                        clarifyBonusMut.mutate({ id: d.id, question: clarifyById[d.id] })
                      }
                    >
                      Ask Clarification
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
