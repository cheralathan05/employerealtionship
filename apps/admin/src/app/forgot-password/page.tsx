'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema } from '@tekzow/shared';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Laptop, Mail } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthSpatialShell } from '@/components/auth/AuthSpatialShell';
import { apiFetch, ApiError } from '@/lib/api';

type ForgotFormInput = z.input<typeof forgotPasswordSchema>;
type ForgotFormOutput = z.output<typeof forgotPasswordSchema>;

function ForgotPasswordInner() {
  const searchParams = useSearchParams();
  const initialPortal =
    searchParams.get('portal')?.toLowerCase() === 'employee' ? 'EMPLOYEE' : 'OWNER';

  const [portalRole, setPortalRole] = useState<'OWNER' | 'EMPLOYEE'>(initialPortal);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get('portal')?.toLowerCase() === 'employee') {
      setPortalRole('EMPLOYEE');
    } else if (searchParams.get('portal')?.toLowerCase() === 'owner') {
      setPortalRole('OWNER');
    }
  }, [searchParams]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotFormInput, unknown, ForgotFormOutput>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const isEmployee = portalRole === 'EMPLOYEE';

  const onSubmit = async (values: ForgotFormOutput) => {
    setErrorMessage(null);
    setSentMessage(null);
    try {
      const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: values.email, portalRole }),
      });
      setSentMessage(res.message);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Unable to send reset email');
    }
  };

  return (
    <AuthSpatialShell
      mode={isEmployee ? 'EMPLOYEE' : 'ADMIN'}
      onModeChange={(m) => setPortalRole(m === 'EMPLOYEE' ? 'EMPLOYEE' : 'OWNER')}
      badge={isEmployee ? 'Employee Recovery · 1h Token' : 'Owner Recovery · 1h Token'}
    >
      <div className="animate-panel-enter">
        <Link
          href={isEmployee ? '/employee/login' : '/admin/login'}
          className="inline-flex items-center gap-1.5 font-pixel text-[10px] uppercase text-[var(--text-secondary)] hover:text-[#7546FF] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to{' '}
          {isEmployee ? 'Employee Login' : 'Owner Login'}
        </Link>

        <h1 className="mt-4 font-display text-[26px] font-bold tracking-tight text-[var(--text-primary)]">
          Forgot Your Password?
        </h1>
        <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
          Enter the email address associated with your Tekzow account. We&apos;ll send you a secure
          link to reset your password.
        </p>

        {/* Role Selector for Password Recovery */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-1">
          <button
            type="button"
            onClick={() => setPortalRole('OWNER')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              !isEmployee
                ? 'border border-[#0a0a0a] bg-[#7546FF] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Owner Account</span>
          </button>
          <button
            type="button"
            onClick={() => setPortalRole('EMPLOYEE')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              isEmployee
                ? 'border border-[#0a0a0a] bg-[#8BAC0F] text-[#0a0a0a] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Laptop className="h-3.5 w-3.5" />
            <span>Employee Account</span>
          </button>
        </div>

        {errorMessage && (
          <div className="mt-4 rounded-lg border-2 border-rose-700 bg-rose-500/15 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-200">
            {errorMessage}
          </div>
        )}

        {sentMessage ? (
          <div className="mt-5 rounded-lg border-2 border-emerald-700 bg-emerald-500/15 p-4 space-y-3 animate-panel-enter">
            <div className="flex items-start gap-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{sentMessage}</span>
            </div>
            <Link
              href={isEmployee ? '/employee/login' : '/admin/login'}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)] underline"
            >
              <span>Return to {isEmployee ? 'Employee' : 'Owner'} Sign In</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
            <div>
              <label className="mb-1.5 block font-pixel text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                Email Address
              </label>
              <input
                type="email"
                placeholder="name@tekzow.com"
                className="h-11 w-full rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-[2px_2px_0_var(--shadow-ink)] focus:outline-none focus:ring-2 focus:ring-[#7546FF]/40"
                {...register('email')}
              />
              {errors.email && (
                <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.email.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className={`flex h-11 w-full items-center justify-center gap-2 rounded-lg border-2 border-[#0a0a0a] font-pixel text-xs uppercase tracking-wider shadow-[4px_4px_0_#0a0a0a] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer ${
                isEmployee ? 'bg-[#8BAC0F] text-[#0a0a0a]' : 'bg-[#7546FF] text-white'
              }`}
            >
              <Mail className="h-4 w-4" />
              <span>{isSubmitting ? 'Sending...' : 'Send Reset Link'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}
      </div>
    </AuthSpatialShell>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)]" />}>
      <ForgotPasswordInner />
    </Suspense>
  );
}
