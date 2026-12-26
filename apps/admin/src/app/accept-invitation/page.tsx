'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { passwordPolicySchema } from '@tekzow/shared';
import { ArrowRight, Building2, CheckCircle2, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthSpatialShell } from '@/components/auth/AuthSpatialShell';
import { PasswordStrengthMeter } from '@/components/auth/PasswordStrengthMeter';
import { Badge } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatMinutes } from '@/lib/format';

interface InvitationVerifyInfo {
  organizationName: string;
  fullName: string;
  email: string;
  employeeCode: string;
  department: string;
  designation: string;
  joiningDate: string;
  dailyTargetMinutes: number;
  weeklyTargetMinutes: number;
  expiresAt: string;
}

const formSchema = z
  .object({
    password: passwordPolicySchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type FormValues = z.infer<typeof formSchema>;

function AcceptInvitationInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [accepted, setAccepted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const verifyQuery = useQuery({
    queryKey: ['invitation-verify', token],
    queryFn: () =>
      apiFetch<InvitationVerifyInfo>(`/invitations/validate?token=${encodeURIComponent(token)}`),
    enabled: token.length >= 20,
    retry: false,
  });

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const passwordVal = watch('password') ?? '';
  const confirmVal = watch('confirmPassword') ?? '';

  const onSubmit = async (values: FormValues) => {
    setSubmitError(null);
    try {
      await apiFetch('/invitations/activate', {
        method: 'POST',
        body: JSON.stringify({
          token,
          password: values.password,
          confirmPassword: values.confirmPassword,
        }),
      });
      setAccepted(true);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Unable to activate employee account');
    }
  };

  return (
    <AuthSpatialShell mode="EMPLOYEE" badge="Signed Invitation Activation">
      <div className="animate-panel-enter">
        {!accepted && (
          <>
            <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)]">
              Welcome to Tekzow
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Your organization has invited you. Complete your account setup to get started.
            </p>
          </>
        )}

        <div className="mt-4">
          {!token ? (
            <div className="rounded-lg border-2 border-rose-700 bg-rose-500/10 p-4 text-xs space-y-2">
              <div className="font-semibold text-rose-700 dark:text-rose-200">
                Invitation token is missing
              </div>
              <p className="text-[var(--text-secondary)]">
                Open the activation link from your Tekzow invitation email or contact your organization
                administrator to resend a fresh invitation.
              </p>
              <Link href="/employee/login" className="inline-block font-bold underline">
                Go to Employee Login →
              </Link>
            </div>
          ) : verifyQuery.isLoading ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 text-xs font-medium text-[var(--text-secondary)]">
              Validating invitation token...
            </div>
          ) : verifyQuery.isError ? (
            <div className="rounded-lg border-2 border-amber-700 bg-amber-500/10 p-4 text-xs space-y-2.5">
              <div className="font-semibold text-amber-800 dark:text-amber-200">
                Invitation Unavailable or Expired
              </div>
              <p className="text-[var(--text-secondary)]">
                {verifyQuery.error instanceof ApiError
                  ? verifyQuery.error.message
                  : 'Invitation link is invalid or has expired.'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Please contact your organization administrator to request a new invitation link.
              </p>
              <Link
                href="/employee/login"
                className="inline-flex items-center gap-1.5 font-bold text-[var(--text-primary)] underline"
              >
                <span>Return to Employee Login</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : accepted ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-4 animate-panel-enter">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">
                  Your Employee Account Is Ready!
                </h1>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Your Tekzow account has been successfully activated. You can now securely access your
                employee workspace.
              </p>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1.5">
                <div>
                  <span className="text-[var(--text-muted)]">Employee:</span>{' '}
                  <strong className="text-[var(--text-primary)]">{verifyQuery.data?.fullName}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Registered Email:</span>{' '}
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {verifyQuery.data?.email}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Organization:</span>{' '}
                  <strong className="text-[var(--text-primary)]">
                    {verifyQuery.data?.organizationName}
                  </strong>
                </div>
              </div>
              <Link
                href="/employee/login"
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#16A34A] font-semibold tracking-wider text-xs uppercase tracking-wider text-[var(--text-primary)] shadow-sm transition-all hover:-translate-x-0.5 hover:-translate-y-0.5"
              >
                <span>Continue to Employee Login</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#2563EB]" />
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {verifyQuery.data?.organizationName}
                  </span>
                </div>
                <Badge tone="cyan">Invitation Valid</Badge>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
                <div>
                  <div className="text-[var(--text-muted)]">Employee Name</div>
                  <div className="mt-0.5 font-semibold text-[var(--text-primary)]">
                    {verifyQuery.data?.fullName}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Employee ID</div>
                  <div className="mt-0.5 font-mono font-bold text-[#2563EB]">
                    {verifyQuery.data?.employeeCode}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Role &amp; Dept</div>
                  <div className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                    {verifyQuery.data?.designation} · {verifyQuery.data?.department}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Daily / Weekly</div>
                  <div className="mt-0.5 tabular-nums font-semibold text-[var(--text-primary)]">
                    {formatMinutes(verifyQuery.data?.dailyTargetMinutes ?? 480)} /{' '}
                    {formatMinutes(verifyQuery.data?.weeklyTargetMinutes ?? 2400)}
                  </div>
                </div>
              </div>

              {/* Strictly Immutable Invited Email Identity */}
              <div>
                <label className="mb-1 flex items-center justify-between font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                  <span>Registered Email</span>
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <Lock className="h-3 w-3" /> Locked Identity
                  </span>
                </label>
                <div className="relative">
                  <input
                    type="email"
                    value={verifyQuery.data?.email ?? ''}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className="h-10 w-full cursor-not-allowed rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] pl-3.5 pr-9 font-mono text-xs font-semibold text-[var(--text-primary)] opacity-90"
                  />
                  <Lock className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  This email address was assigned by your organization and cannot be changed during
                  account activation.
                </p>
              </div>

              {submitError && (
                <div className="rounded-lg border-2 border-rose-700 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
                  {submitError}
                </div>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
                <div>
                  <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Create Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="12+ characters or passphrase"
                      className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-3.5 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#8BAC0F]"
                      {...register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1 text-xs font-medium text-rose-600">
                      {errors.password.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="••••••••••••"
                      className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-3.5 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#8BAC0F]"
                      {...register('confirmPassword')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.confirmPassword && (
                    <p className="mt-1 text-xs font-medium text-rose-600">
                      {errors.confirmPassword.message}
                    </p>
                  )}
                </div>

                <PasswordStrengthMeter password={passwordVal} confirmPassword={confirmVal} />

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#16A34A] font-semibold tracking-wider text-xs uppercase tracking-wider text-[var(--text-primary)] shadow-sm transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{isSubmitting ? 'Activating Account...' : 'Activate My Account'}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </AuthSpatialShell>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={<div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)]" />}>
      <AcceptInvitationInner />
    </Suspense>
  );
}
