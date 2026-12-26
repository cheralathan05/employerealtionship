'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BONUS_CATEGORIES,
  BONUS_CATEGORY_LABELS,
  BonusCategoryCode,
  WS_EVENTS,
} from '@tekzow/shared';
import {
  AlertTriangle,
  Award,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Mail,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Modal, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError, createRealtimeSocket } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

type PaymentStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED';
type EmailStatus = 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED';

interface AdminBonusOverview {
  providerStatus: {
    payment: {
      configured: boolean;
      provider: 'stripe' | 'razorpay' | 'unconfigured';
      mode: 'live' | 'test' | 'unconfigured';
      webhookConfigured: boolean;
      details: string;
    };
    email: {
      configured: boolean;
      provider: 'resend' | 'smtp' | 'unconfigured';
      from: string;
      details: string;
    };
  };
  timezone: string;
  currentMonth: string;
  summary: {
    totalPaidCents: number;
    monthlyPaidCents: number;
    paidCount: number;
    processingCount: number;
    failedCount: number;
    failedEmailsCount: number;
  };
  employees: Array<{
    id: string;
    fullName: string;
    employeeCode: string;
    email: string;
    department: string;
    designation: string;
    lifetimeBonusCents: number;
    monthlyBonusCents: number;
    paidBonusesCount: number;
  }>;
  transactions: Array<{
    id: string;
    batchId: string;
    transactionCode: string;
    category: BonusCategoryCode;
    reason: string | null;
    amountCents: number;
    currency: string;
    paymentStatus: PaymentStatus;
    paymentProvider: string;
    providerTransactionId: string | null;
    providerStatus: string | null;
    checkoutUrl: string | null;
    failureReason: string | null;
    emailStatus: EmailStatus;
    emailMessageId: string | null;
    emailError: string | null;
    emailSentAt: string | null;
    paidAt: string | null;
    createdAt: string;
    employee: {
      id: string;
      fullName: string;
      employeeCode: string;
      email: string;
      department: string;
    };
    batch?: {
      id: string;
      providerSessionId: string | null;
      checkoutUrl: string | null;
      status: PaymentStatus;
    };
  }>;
  emailLogs: Array<{
    id: string;
    transactionId: string;
    recipientEmail: string;
    subject: string;
    status: EmailStatus;
    provider: string | null;
    providerMessageId: string | null;
    errorMessage: string | null;
    sentAt: string | null;
    createdAt: string;
    employee: { id: string; fullName: string; employeeCode: string };
    transaction: {
      id: string;
      transactionCode: string;
      category: BonusCategoryCode;
      amountCents: number;
      currency: string;
    };
  }>;
}

interface EmployeeBonusSummary {
  timezone: string;
  currentMonth: string;
  totalBonusesCount: number;
  lifetimeBonusCents: number;
  monthlyBonusCents: number;
  latestBonus: {
    id: string;
    transactionCode: string;
    category: BonusCategoryCode;
    reason: string | null;
    amountCents: number;
    currency: string;
    paymentStatus: PaymentStatus;
    paymentProvider: string;
    providerTransactionId: string | null;
    emailStatus: EmailStatus;
    paidAt: string | null;
    createdAt: string;
  } | null;
  currency: string;
  transactions: Array<{
    id: string;
    transactionCode: string;
    category: BonusCategoryCode;
    reason: string | null;
    amountCents: number;
    currency: string;
    paymentStatus: PaymentStatus;
    paymentProvider: string;
    providerTransactionId: string | null;
    emailStatus: EmailStatus;
    paidAt: string | null;
    createdAt: string;
  }>;
}

function formatMoney(cents: number, currency = 'INR'): string {
  const upper = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat(upper === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${upper} ${(cents / 100).toFixed(2)}`;
  }
}

function paymentStatusTone(status: PaymentStatus): 'emerald' | 'amber' | 'cyan' | 'danger' | 'neutral' {
  if (status === 'PAID') return 'emerald';
  if (status === 'PROCESSING') return 'cyan';
  if (status === 'PENDING') return 'amber';
  if (status === 'FAILED') return 'danger';
  return 'neutral';
}

function emailStatusTone(status: EmailStatus): 'emerald' | 'amber' | 'danger' | 'neutral' {
  if (status === 'DELIVERED' || status === 'SENT') return 'emerald';
  if (status === 'PENDING') return 'amber';
  if (status === 'FAILED') return 'danger';
  return 'neutral';
}

export function BonusPayoutWorkspace({ isManagement }: { isManagement: boolean }) {
  const qc = useQueryClient();

  // Admin state
  const [searchEmp, setSearchEmp] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [amountMajorById, setAmountMajorById] = useState<Record<string, string>>({});
  const [bulkAmountMajor, setBulkAmountMajor] = useState('5000');
  const [category, setCategory] = useState<BonusCategoryCode>('PERFORMANCE_BONUS');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [reason, setReason] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState('');
  const [activeCheckout, setActiveCheckout] = useState<{
    batchId: string;
    checkoutUrl: string;
    totalFormatted: string;
    recipientCount: number;
  } | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'ALL' | PaymentStatus>('ALL');

  const adminQuery = useQuery({
    queryKey: ['admin-bonus-overview'],
    queryFn: () => apiFetch<AdminBonusOverview>('/workforce/bonuses/overview'),
    enabled: isManagement,
  });

  const employeeQuery = useQuery({
    queryKey: ['emp-bonus-summary'],
    queryFn: () => apiFetch<EmployeeBonusSummary>('/workforce/bonuses/my-summary'),
    enabled: !isManagement,
  });

  // Real-time WebSocket sync for instant Admin + Employee updates on payment confirmation
  useEffect(() => {
    const socket = createRealtimeSocket();
    const handler = (payload: any) => {
      if (isManagement) {
        qc.invalidateQueries({ queryKey: ['admin-bonus-overview'] });
      } else {
        qc.invalidateQueries({ queryKey: ['emp-bonus-summary'] });
        if (payload?.status === 'PAID') {
          toast.success('New bonus payment confirmed! Balance updated.');
        }
      }
    };
    socket.on(WS_EVENTS.BONUS_UPDATED, handler);
    return () => {
      socket.off(WS_EVENTS.BONUS_UPDATED, handler);
      socket.disconnect();
    };
  }, [isManagement, qc]);

  const verifyBatchMut = useMutation({
    mutationFn: (batchId: string) =>
      apiFetch<any>(`/workforce/bonuses/payouts/${batchId}/verify`, { method: 'POST' }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin-bonus-overview'] });
      if (res?.confirmed) {
        setActiveCheckout(null);
        toast.success('Payment verified by provider! Bonus balances & notification emails dispatched.');
      } else if (res?.status === 'FAILED') {
        toast.error(res?.failureReason || 'Payment failed at provider.');
      } else {
        toast.info('Payment still awaiting completion at payment provider.');
      }
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Verification failed'),
  });

  // Auto-verify checkout if returned from Stripe/Razorpay redirect URL (?verifyBatch=...)
  useEffect(() => {
    if (!isManagement || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const verifyBatchId = params.get('verifyBatch');
    if (verifyBatchId) {
      verifyBatchMut.mutate(verifyBatchId);
      const url = new URL(window.location.href);
      url.searchParams.delete('verifyBatch');
      url.searchParams.delete('status');
      window.history.replaceState({}, '', url.toString());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManagement]);

  const sendPayoutMut = useMutation({
    mutationFn: () => {
      const recipients = selectedIds.map((empId) => ({
        employeeId: empId,
        amountCents: Math.round(Number(amountMajorById[empId] || 0) * 100),
      }));
      return apiFetch<any>('/workforce/bonuses/payouts', {
        method: 'POST',
        body: JSON.stringify({
          category,
          reason: reason.trim() || null,
          currency,
          idempotencyKey: pendingIdempotencyKey || undefined,
          recipients,
        }),
      });
    },
    onSuccess: (res) => {
      setConfirmOpen(false);
      qc.invalidateQueries({ queryKey: ['admin-bonus-overview'] });
      if (res?.confirmed) {
        setActiveCheckout(null);
        toast.success('Bonus confirmed & paid! Employee balances and email notifications updated.');
      } else if (res?.checkoutUrl && res?.batch?.id) {
        setActiveCheckout({
          batchId: res.batch.id,
          checkoutUrl: res.checkoutUrl,
          totalFormatted: formatMoney(res.batch.totalAmountCents, res.batch.currency),
          recipientCount: res.batch.recipientCount,
        });
        toast.success('Payment session initialized. Complete checkout at provider to confirm PAID.');
      } else {
        toast.success('Bonus payout initiated.');
      }
      setSelectedIds([]);
      setReason('');
    },
    onError: (err) => {
      setConfirmOpen(false);
      qc.invalidateQueries({ queryKey: ['admin-bonus-overview'] });
      toast.error(err instanceof ApiError ? err.message : 'Bonus payout initiation failed');
    },
  });

  const resendEmailMut = useMutation({
    mutationFn: (transactionId: string) =>
      apiFetch(`/workforce/bonuses/transactions/${transactionId}/resend-email`, { method: 'POST' }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['admin-bonus-overview'] });
      if (res?.sent) {
        toast.success('Bonus notification email resent successfully.');
      } else {
        toast.error(res?.errorMessage || 'Email resend failed.');
      }
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to resend email'),
  });

  // ---------------------------------------------------------------------------
  // EMPLOYEE PORTAL — MY BONUSES VIEW
  // ---------------------------------------------------------------------------
  if (!isManagement) {
    if (employeeQuery.isLoading) {
      return (
        <Card className="p-6 text-xs text-[var(--text-secondary)]">
          Loading your verified bonus balance &amp; transaction history...
        </Card>
      );
    }
    if (employeeQuery.isError || !employeeQuery.data) {
      const detail =
        employeeQuery.error instanceof ApiError
          ? `${employeeQuery.error.message} (HTTP ${employeeQuery.error.status})`
          : 'Unable to load your bonus records';
      return (
        <ErrorState
          message={detail}
          onRetry={() => employeeQuery.refetch()}
        />
      );
    }

    const empData = employeeQuery.data;
    const latest = empData.latestBonus;

    return (
      <div className="space-y-6 animate-panel-enter">
        {/* Top 4 KPI Cards — Black & White + Subtle Gold */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="h-1 w-full rounded bg-[#D4AF37] mb-3" />
            <div className="flex items-center justify-between text-[11px] font-mono uppercase text-[var(--text-muted)]">
              <span>Total Bonuses Received</span>
              <Award className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {empData.totalBonusesCount}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Confirmed provider payouts</div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="h-1 w-full rounded bg-[#0a0a0a] mb-3" />
            <div className="flex items-center justify-between text-[11px] font-mono uppercase text-[var(--text-muted)]">
              <span>Latest Bonus Received</span>
              <Sparkles className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {latest ? formatMoney(latest.amountCents, latest.currency) : formatMoney(0, empData.currency)}
            </div>
            <div className="text-xs text-[var(--text-secondary)] truncate">
              {latest
                ? `${BONUS_CATEGORY_LABELS[latest.category] ?? latest.category}`
                : 'No confirmed payout yet'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="h-1 w-full rounded bg-[#D4AF37] mb-3" />
            <div className="flex items-center justify-between text-[11px] font-mono uppercase text-[var(--text-muted)]">
              <span>Monthly Bonus Total</span>
              <Calendar className="h-4 w-4 text-[var(--text-primary)]" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatMoney(empData.monthlyBonusCents, empData.currency)}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Month {empData.currentMonth}</div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-500/10 p-4 text-slate-900 dark:text-white shadow-xs">
            <div className="h-1 w-full rounded bg-[#D4AF37] mb-3" />
            <div className="flex items-center justify-between text-[11px] font-mono uppercase text-[#D4AF37]">
              <span>Lifetime Bonus Total</span>
              <Banknote className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-white">
              {formatMoney(empData.lifetimeBonusCents, empData.currency)}
            </div>
            <div className="text-xs text-zinc-300">All-time confirmed balance</div>
          </div>
        </div>

        {/* Highlighted Bonus Notification Card */}
        {latest && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-500/10 p-5 text-slate-900 dark:text-white shadow-xs transition-all">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 rounded border border-[#D4AF37] bg-[#D4AF37]/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#FACC15]">
                  <Sparkles className="h-3 w-3" /> Latest Confirmed Bonus Notification
                </div>
                <h3 className="font-display text-xl font-bold text-white">
                  {BONUS_CATEGORY_LABELS[latest.category] ?? latest.category}
                </h3>
                <p className="text-xs text-zinc-300">
                  {latest.reason || 'Confirmed reward payout credited via verified payment gateway.'}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-[11px] text-zinc-400">
                  <span>TXN: {latest.transactionCode}</span>
                  <span>·</span>
                  <span>Paid: {formatIstTimestamp(latest.paidAt ?? latest.createdAt)}</span>
                  <span>·</span>
                  <span className="text-emerald-400 font-bold">PAID</span>
                </div>
              </div>
              <div className="rounded-xl border-2 border-[#D4AF37] bg-[#141414] px-5 py-3 text-right">
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#D4AF37]">
                  Amount Credited
                </div>
                <div className="font-display text-3xl font-extrabold tabular-nums text-white">
                  {formatMoney(latest.amountCents, latest.currency)}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Individual Bonus Transaction History */}
        <Card
          title="My Bonus Transaction History"
          subtitle="Real-time verified payouts and payment statuses"
          action={<Badge tone="amber">MY BONUSES</Badge>}
        >
          {empData.transactions.length === 0 ? (
            <EmptyState
              title="No bonus payouts recorded yet"
              description="Confirmed bonuses sent by your administrator appear here automatically in real time."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b-2 border-[var(--border-subtle)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 pr-3">Date</th>
                    <th className="py-2.5 pr-3">Category</th>
                    <th className="py-2.5 pr-3">Reason</th>
                    <th className="py-2.5 pr-3">Transaction ID</th>
                    <th className="py-2.5 pr-3">Amount</th>
                    <th className="py-2.5">Payment Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {empData.transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                      <td className="py-3 pr-3 whitespace-nowrap font-mono text-[11px]">
                        {formatIstTimestamp(tx.paidAt ?? tx.createdAt)}
                      </td>
                      <td className="py-3 pr-3 font-semibold">
                        {BONUS_CATEGORY_LABELS[tx.category] ?? tx.category}
                      </td>
                      <td className="py-3 pr-3 text-[var(--text-secondary)] max-w-xs">
                        {tx.reason || '—'}
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px]">
                        <div>{tx.transactionCode}</div>
                        {tx.providerTransactionId && (
                          <div className="text-[10px] text-[var(--text-muted)]">
                            {tx.providerTransactionId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3 font-mono font-bold tabular-nums">
                        {formatMoney(tx.amountCents, tx.currency)}
                      </td>
                      <td className="py-3">
                        <Badge tone={paymentStatusTone(tx.paymentStatus)}>{tx.paymentStatus}</Badge>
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

  // ---------------------------------------------------------------------------
  // ADMIN PORTAL — BONUS MANAGEMENT, MULTI-SELECT PAYOUT & EMAIL LOGS
  // ---------------------------------------------------------------------------
  const overview = adminQuery.data;
  const employees = overview?.employees ?? [];
  const filteredEmployees = useMemo(() => {
    const q = searchEmp.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q),
    );
  }, [employees, searchEmp]);

  const toggleEmployee = (empId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(empId)) return prev.filter((id) => id !== empId);
      setAmountMajorById((amt) =>
        amt[empId] !== undefined ? amt : { ...amt, [empId]: bulkAmountMajor || '5000' },
      );
      return [...prev, empId];
    });
  };

  const applyBulkAmount = () => {
    const clean = String(Math.max(1, Number(bulkAmountMajor) || 0));
    setAmountMajorById((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) {
        next[id] = clean;
      }
      return next;
    });
  };

  const totalSelectedCents = useMemo(() => {
    return selectedIds.reduce((sum, id) => {
      const val = Number(amountMajorById[id] || 0);
      return sum + (Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0);
    }, 0);
  }, [selectedIds, amountMajorById]);

  const allSelectedAmountsValid =
    selectedIds.length > 0 &&
    selectedIds.every((id) => {
      const val = Number(amountMajorById[id]);
      return Number.isFinite(val) && val >= 1;
    });

  const filteredTransactions = useMemo(() => {
    const list = overview?.transactions ?? [];
    const q = historySearch.trim().toLowerCase();
    return list.filter((tx) => {
      if (historyFilter !== 'ALL' && tx.paymentStatus !== historyFilter) return false;
      if (!q) return true;
      return (
        tx.employee.fullName.toLowerCase().includes(q) ||
        tx.employee.employeeCode.toLowerCase().includes(q) ||
        tx.transactionCode.toLowerCase().includes(q) ||
        (tx.reason || '').toLowerCase().includes(q)
      );
    });
  }, [overview?.transactions, historyFilter, historySearch]);

  const selectedEmployeeDetails = selectedIds
    .map((id) => {
      const emp = employees.find((e) => e.id === id);
      if (!emp) return null;
      return {
        ...emp,
        amountCents: Math.round(Number(amountMajorById[id] || 0) * 100),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  return (
    <div className="space-y-6 animate-panel-enter">
      {/* Provider & Email Connection Status Bar */}
      {overview && (
        <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 px-4 py-3 text-slate-900 dark:text-white shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Payment Provider:{' '}
              {overview.providerStatus.payment.configured
                ? overview.providerStatus.payment.details
                : 'Direct Send (No Payment Gateway)'}
            </span>
            <span className="text-[var(--border-strong)]">|</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
              <Mail className="h-3.5 w-3.5 text-amber-600" />
              Email: {overview.providerStatus.email.details}
            </span>
          </div>
        </div>
      )}

      {/* Direct bonus mode: no external payment gateway checkout banner */}

      {/* Top 4 Admin Summary Cards */}
      {overview && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
              <span>Lifetime Paid Bonuses</span>
              <Banknote className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatMoney(overview.summary.totalPaidCents, currency)}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">{overview.summary.paidCount} confirmed payouts</div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
              <span>This Month ({overview.currentMonth})</span>
              <Calendar className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatMoney(overview.summary.monthlyPaidCents, currency)}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Confirmed monthly disbursements</div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
              <span>Processing / Failed</span>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {overview.summary.processingCount} / {overview.summary.failedCount}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Awaiting confirmation or failed</div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase text-[var(--text-muted)]">
              <span>Email Alerts Failed</span>
              <Mail className="h-4 w-4 text-rose-500" />
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {overview.summary.failedEmailsCount}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">Retryable in history below</div>
          </div>
        </div>
      )}

      {/* Multi-Employee Bonus Composer */}
      <Card
        title="Send Employee Bonuses"
        subtitle="Select one or multiple employees, assign custom amounts, confirm payout, and dispatch verified email notifications"
        action={<Badge tone="emerald">DIRECT SEND</Badge>}
      >
        {adminQuery.isLoading ? (
          <div className="text-xs text-[var(--text-secondary)]">Loading employee directory...</div>
        ) : adminQuery.isError ? (
          <ErrorState message="Unable to load bonus console" onRetry={() => adminQuery.refetch()} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Multi-Select Employees + Individual Custom Amount */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <Input
                    value={searchEmp}
                    onChange={(e) => setSearchEmp(e.target.value)}
                    placeholder="Search employees by name, code, or email..."
                    className="pl-9"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const ids = filteredEmployees.map((e) => e.id);
                      setSelectedIds(ids);
                      setAmountMajorById((prev) => {
                        const next = { ...prev };
                        for (const id of ids) {
                          if (!next[id]) next[id] = bulkAmountMajor || '5000';
                        }
                        return next;
                      });
                    }}
                  >
                    Select All ({filteredEmployees.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds([])}
                  >
                    Clear
                  </Button>
                </div>
              </div>

              {/* Bulk Amount Helper */}
              {selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#D4AF37] bg-amber-50/70 dark:bg-amber-500/10 p-2.5 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {selectedIds.length} selected · Quick fill amount:
                  </span>
                  <Input
                    type="number"
                    min={1}
                    value={bulkAmountMajor}
                    onChange={(e) => setBulkAmountMajor(e.target.value)}
                    className="w-28 h-8"
                  />
                  <Button type="button" size="sm" variant="secondary" onClick={applyBulkAmount}>
                    Apply to All Selected
                  </Button>
                </div>
              )}

              <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                {filteredEmployees.length === 0 ? (
                  <EmptyState
                    title="No active employees found"
                    description="Invite or activate employees before sending bonuses."
                  />
                ) : (
                  filteredEmployees.map((emp) => {
                    const checked = selectedIds.includes(emp.id);
                    return (
                      <div
                        key={emp.id}
                        className={`rounded-lg border-2 p-3 flex flex-wrap items-center justify-between gap-3 transition-all ${
                          checked
                            ? 'border-[#D4AF37] bg-[#0a0a0a] text-white shadow-xs'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer min-w-[200px] flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEmployee(emp.id)}
                            className="h-4 w-4 accent-[#D4AF37]"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-xs truncate">
                              {emp.fullName} <span className="font-mono opacity-75">({emp.employeeCode})</span>
                            </div>
                            <div className={`text-[11px] truncate ${checked ? 'text-zinc-300' : 'text-[var(--text-muted)]'}`}>
                              Monthly: {formatMoney(emp.monthlyBonusCents, currency)} · Lifetime:{' '}
                              {formatMoney(emp.lifetimeBonusCents, currency)}
                            </div>
                          </div>
                        </label>

                        {checked && (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[#D4AF37] font-bold">
                              {currency}
                            </span>
                            <Input
                              type="number"
                              min={1}
                              step="0.01"
                              aria-label={`Bonus amount for ${emp.fullName}`}
                              value={amountMajorById[emp.id] ?? ''}
                              onChange={(e) =>
                                setAmountMajorById((prev) => ({ ...prev, [emp.id]: e.target.value }))
                              }
                              className="w-28 h-8 bg-white text-[var(--text-primary)] border-[#D4AF37]"
                              placeholder="Amount"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Category, Currency, Reason & Review Trigger */}
            <div className="lg:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3.5 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    Bonus Configuration
                  </div>
                  <Users className="h-4 w-4 text-[#D4AF37]" />
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                      Bonus Category
                    </label>
                    <SelectInput
                      value={category}
                      onChange={(e) => setCategory(e.target.value as BonusCategoryCode)}
                      className="w-full"
                    >
                      {BONUS_CATEGORIES.map((code) => (
                        <option key={code} value={code}>
                          {BONUS_CATEGORY_LABELS[code]}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                      Currency
                    </label>
                    <SelectInput
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')}
                      className="w-full"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                    </SelectInput>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    Bonus Amount ({currency})
                  </label>
                  <Input
                    type="number"
                    min={1}
                    step="0.01"
                    value={bulkAmountMajor}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBulkAmountMajor(val);
                      if (selectedIds.length > 0) {
                        setAmountMajorById((prev) => {
                          const next = { ...prev };
                          for (const id of selectedIds) {
                            next[id] = val;
                          }
                          return next;
                        });
                      }
                    }}
                    placeholder="e.g., 5000"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    Reason / Description (optional)
                  </label>
                  <Input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g., Q4 delivery milestone or festival appreciation"
                  />
                </div>

                <div className="rounded-lg border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 p-3.5 text-slate-900 dark:text-white space-y-1">
                  <div className="flex items-center justify-between text-xs text-zinc-300">
                    <span>Selected Employees</span>
                    <span className="font-mono font-bold text-white">{selectedIds.length}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-bold pt-1 border-t border-zinc-800">
                    <span className="text-[#D4AF37]">Total Payout</span>
                    <span className="font-mono text-lg text-white">
                      {formatMoney(totalSelectedCents, currency)}
                    </span>
                  </div>
                </div>
              </div>

              {selectedIds.length === 0 && (
                <p className="text-[11px] text-[var(--text-muted)] text-center">
                  Select at least one employee on the left to enable sending.
                </p>
              )}

              <Button
                type="button"
                disabled={!allSelectedAmountsValid || sendPayoutMut.isPending}
                onClick={() => {
                  const key =
                    typeof crypto !== 'undefined' && crypto.randomUUID
                      ? `payout-${crypto.randomUUID()}`
                      : `payout-${Date.now()}-${Math.random().toString(16).slice(2)}`;
                  setPendingIdempotencyKey(key);
                  setConfirmOpen(true);
                }}
                className="w-full bg-[#0a0a0a] text-white border-[#D4AF37] hover:bg-[#18181b]"
              >
                <Send className="h-4 w-4 text-[#D4AF37]" />
                Send Bonus ({selectedIds.length})
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Complete Bonus Transaction History */}
      <Card
        title="Bonus Transaction History & Email Delivery"
        subtitle="Audit trail of every payout, payment provider status, and email delivery status"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search employee or TXN ID..."
              className="h-8 w-48"
            />
            <SelectInput
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value as 'ALL' | PaymentStatus)}
              className="h-8"
            >
              <option value="ALL">All Statuses</option>
              <option value="PAID">Paid</option>
              <option value="PROCESSING">Processing</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
            </SelectInput>
          </div>
        }
      >
        {filteredTransactions.length === 0 ? (
          <EmptyState
            title="No bonus transactions yet"
            description="Every initiated, confirmed, or failed bonus transaction is logged here with full provider and email audit details."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b-2 border-[var(--border-subtle)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Employee</th>
                  <th className="py-2.5 pr-3">Category &amp; Reason</th>
                  <th className="py-2.5 pr-3">Amount</th>
                  <th className="py-2.5 pr-3">Payment Status</th>
                  <th className="py-2.5 pr-3">Email Status</th>
                  <th className="py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                    <td className="py-3 pr-3 whitespace-nowrap font-mono text-[11px]">
                      <div>{formatIstTimestamp(tx.paidAt ?? tx.createdAt)}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{tx.transactionCode}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-semibold">{tx.employee.fullName}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{tx.employee.email}</div>
                    </td>
                    <td className="py-3 pr-3 max-w-xs">
                      <div className="font-medium">{BONUS_CATEGORY_LABELS[tx.category] ?? tx.category}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {tx.reason || '—'}
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-mono font-bold tabular-nums">
                      {formatMoney(tx.amountCents, tx.currency)}
                    </td>
                    <td className="py-3 pr-3">
                      <Badge tone={paymentStatusTone(tx.paymentStatus)}>{tx.paymentStatus}</Badge>
                      {tx.failureReason && (
                        <div className="mt-1 text-[10px] text-rose-500 max-w-[200px] truncate" title={tx.failureReason}>
                          {tx.failureReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <Badge tone={emailStatusTone(tx.emailStatus)}>{tx.emailStatus}</Badge>
                      {tx.emailError && (
                        <div className="mt-1 text-[10px] text-rose-500 max-w-[180px] truncate" title={tx.emailError}>
                          {tx.emailError}
                        </div>
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {tx.paymentStatus === 'PROCESSING' && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={verifyBatchMut.isPending}
                              onClick={() => verifyBatchMut.mutate(tx.batchId)}
                            >
                              <RefreshCw className="h-3 w-3" /> Verify
                            </Button>
                            {tx.checkoutUrl && (
                              <a
                                href={tx.checkoutUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold hover:bg-amber-50 hover:text-amber-900"
                              >
                                <ExternalLink className="h-3 w-3" /> Pay
                              </a>
                            )}
                          </>
                        )}
                        {tx.paymentStatus === 'PAID' && tx.emailStatus === 'FAILED' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={resendEmailMut.isPending}
                            onClick={() => resendEmailMut.mutate(tx.id)}
                          >
                            <Mail className="h-3 w-3" /> Resend Email
                          </Button>
                        )}
                        {tx.paymentStatus === 'PAID' &&
                          (tx.emailStatus === 'SENT' || tx.emailStatus === 'DELIVERED') && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                            </span>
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

      {/* Email Notification History */}
      {(overview?.emailLogs?.length ?? 0) > 0 && (
        <Card
          title="Bonus Email Notification History"
          subtitle="Complete audit log of dispatched bonus confirmation emails"
          action={<Mail className="h-4 w-4 text-[#D4AF37]" />}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b-2 border-[var(--border-subtle)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Recipient</th>
                  <th className="py-2 pr-3">Subject</th>
                  <th className="py-2 pr-3">Transaction</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {overview!.emailLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap">
                      {formatIstTimestamp(log.sentAt ?? log.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-semibold">{log.employee.fullName}</span> ·{' '}
                      <span className="text-[var(--text-muted)]">{log.recipientEmail}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--text-secondary)]">{log.subject}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {log.transaction.transactionCode}
                    </td>
                    <td className="py-2.5">
                      <Badge tone={emailStatusTone(log.status)}>{log.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Confirmation Modal Before Sending */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm Bonus Payout Batch"
        description="Verify recipients, custom bonus amounts, and category before confirming this bonus payout."
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-lg border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 p-3.5 text-slate-900 dark:text-white space-y-1">
            <div className="flex justify-between">
              <span className="text-zinc-400">Category</span>
              <span className="font-bold text-[#D4AF37]">{BONUS_CATEGORY_LABELS[category]}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Reason</span>
              <span>{reason.trim() || '—'}</span>
            </div>
            <div className="flex justify-between border-t border-zinc-800 pt-1.5 mt-1.5 text-sm font-bold">
              <span>Total Payout ({selectedEmployeeDetails.length} recipients)</span>
              <span className="font-mono text-[#D4AF37]">
                {formatMoney(totalSelectedCents, currency)}
              </span>
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto space-y-1.5">
            {selectedEmployeeDetails.map((emp) => (
              <div
                key={emp.id}
                className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
              >
                <div>
                  <div className="font-semibold">{emp.fullName}</div>
                  <div className="text-[10px] text-[var(--text-muted)]">{emp.email}</div>
                </div>
                <span className="font-mono font-bold">
                  {formatMoney(emp.amountCents, currency)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Direct Send Mode: Clicking confirm immediately sends this bonus to the selected employee(s), updates their bonus balance, and dispatches notification emails. No external payment gateway is used.
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={sendPayoutMut.isPending}
              onClick={() => sendPayoutMut.mutate()}
              className="bg-[#0a0a0a] text-white border-[#D4AF37]"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#D4AF37]" /> Confirm &amp; Send Bonus
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
