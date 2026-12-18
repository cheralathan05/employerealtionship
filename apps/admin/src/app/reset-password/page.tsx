'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { passwordPolicySchema } from '@tekzow/shared';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthSpatialShell } from '@/components/auth/AuthSpatialShell';
import { PasswordStrengthMeter } from '@/components/auth/PasswordStrengthMeter';
import { apiFetch, ApiError } from '@/lib/api';

const resetFormSchema = z
  .object({
    newPassword: passwordPolicySchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type ResetForm = z.infer<typeof resetFormSchema>;

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const urlPortal = searchParams.get('portal')?.toLowerCase();
  const portalRole =
    urlPortal === 'employee' ? 'EMPLOYEE' : urlPortal === 'owner' ? 'OWNER' : undefined;

  const [donePath, setDonePath] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetForm>({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  const passwordVal = watch('newPassword') ?? '';
  const confirmVal = watch('confirmPassword') ?? '';

  const onSubmit = async (values: ResetForm) => {
    setServerError(null);
    try {
      const res = await apiFetch<{ loginPath?: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token,
          newPassword: values.newPassword,
          ...(portalRole ? { portalRole } : {}),
        }),
      });
      setDonePath(res.loginPath ?? (portalRole === 'EMPLOYEE' ? '/employee/login' : '/admin/login'));
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to reset password');
    }
  };

  return (
    <AuthSpatialShell
      mode={portalRole === 'EMPLOYEE' ? 'EMPLOYEE' : 'ADMIN'}
      badge="Password Recovery"
    >
      <div className="animate-panel-enter">
        <h1 className="font-display text-[26px] font-bold tracking-tight text-[var(--text-primary)]">
          {donePath ? 'Password Updated' : 'Choose a new password'}
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {donePath
            ? 'All active sessions have been signed out and a confirmation email was dispatched.'
            : 'Existing browser & desktop sessions will sign out automatically on update.'}
        </p>

        {!token ? (
          <div className="mt-5 rounded-lg border-2 border-rose-700 bg-rose-500/15 p-4 text-xs font-medium text-rose-700 dark:text-rose-200">
            Missing reset token. Please open the link sent to your email.
          </div>
        ) : donePath ? (
          <div className="mt-6 space-y-5 animate-panel-enter">
            <div className="flex items-center gap-2.5 rounded-lg border-2 border-emerald-700 bg-emerald-500/15 p-4 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Your password has been updated securely. Please sign in with your new password.</span>
            </div>
            <Link
              href={donePath}
              className={`flex h-11 w-full items-center justify-center gap-2 rounded-lg border-2 border-[#0a0a0a] font-pixel text-xs uppercase tracking-wider shadow-[4px_4px_0_#0a0a0a] ${
                donePath === '/employee/login'
                  ? 'bg-[#8BAC0F] text-[#0a0a0a]'
                  : 'bg-[#7546FF] text-white'
              }`}
            >
              <span>Continue to Sign in</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-3.5">
            {serverError && (
              <div className="rounded-lg border-2 border-rose-700 bg-rose-500/15 p-3.5 text-xs font-medium text-rose-700 dark:text-rose-200">
                {serverError}
              </div>
            )}
            <div>
              <label className="mb-1 block font-pixel text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="12+ characters or passphrase"
                  className="h-10 w-full rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] pl-3.5 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-[2px_2px_0_var(--shadow-ink)] focus:outline-none focus:ring-2 focus:ring-[#7546FF]/40"
                  {...register('newPassword')}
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
              {errors.newPassword && (
                <p className="mt-1 text-xs font-medium text-rose-600">
                  {errors.newPassword.message}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block font-pixel text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="••••••••••••"
                  className="h-10 w-full rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] pl-3.5 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-[2px_2px_0_var(--shadow-ink)] focus:outline-none focus:ring-2 focus:ring-[#7546FF]/40"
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
              className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg border-2 border-[#0a0a0a] bg-[#7546FF] font-pixel text-xs uppercase tracking-wider text-white shadow-[4px_4px_0_#0a0a0a] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>{isSubmitting ? 'Updating...' : 'Reset password'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}
      </div>
    </AuthSpatialShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)]" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
