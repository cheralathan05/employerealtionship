'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ownerRegisterSchema } from '@tekzow/shared';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthSpatialShell } from '@/components/auth/AuthSpatialShell';
import { PasswordStrengthMeter } from '@/components/auth/PasswordStrengthMeter';
import { apiFetch, ApiError } from '@/lib/api';

type OwnerRegisterInput = z.input<typeof ownerRegisterSchema>;
type OwnerRegisterOutput = z.output<typeof ownerRegisterSchema>;

function OwnerRegisterInner() {
  const router = useRouter();

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdOwner, setCreatedOwner] = useState<{
    fullName: string;
    email: string;
    organizationName: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<OwnerRegisterInput, unknown, OwnerRegisterOutput>({
    resolver: zodResolver(ownerRegisterSchema),
    defaultValues: {
      fullName: '',
      organizationName: '',
      email: '',
      password: '',
      confirmPassword: '',
      acceptTerms: true,
    },
  });

  const passwordVal = watch('password') ?? '';
  const confirmVal = watch('confirmPassword') ?? '';

  const onSubmit = async (values: OwnerRegisterOutput) => {
    setServerError(null);
    try {
      const res = await apiFetch<{
        user: {
          fullName: string;
          email: string;
          organizationName: string;
          role: string;
        };
      }>('/auth/owner/register', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast.success(`Owner account created for ${res.user.organizationName}`);
      setCreatedOwner({
        fullName: res.user.fullName,
        email: res.user.email,
        organizationName: res.user.organizationName,
      });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to register Owner account');
    }
  };

  return (
    <AuthSpatialShell mode="ADMIN" badge="Authorized Owner Setup">
      <div className="animate-panel-enter">
        <div className="mb-3 flex items-center justify-between gap-2">
          <Link
            href="/admin/login"
            className="inline-flex items-center gap-1.5 font-semibold tracking-wider text-[10px] uppercase text-[var(--text-secondary)] hover:text-[#2563EB] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Owner Login
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 font-semibold tracking-wider text-[9px] uppercase text-[var(--text-primary)] shadow-sm">
            <Building2 className="h-3 w-3" /> Owner Setup
          </span>
        </div>

        {createdOwner ? (
          <div className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 animate-panel-enter">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">
                Owner Account Created
              </h1>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Welcome, <strong className="text-[var(--text-primary)]">{createdOwner.fullName}</strong>.
              Your Owner session for{' '}
              <strong className="text-[var(--text-primary)]">{createdOwner.organizationName}</strong> is
              active and verified.
            </p>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1">
              <div>
                <span className="text-[var(--text-muted)]">Official Email:</span>{' '}
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {createdOwner.email}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Role Assigned:</span>{' '}
                <span className="font-mono font-bold text-[#2563EB]">ADMIN (Owner)</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => router.replace('/onboarding/admin')}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] font-semibold tracking-wider text-xs uppercase tracking-wider text-white shadow-sm transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 cursor-pointer"
            >
              <span>Continue to Owner Onboarding</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Create Owner Account
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Register your organization and administrator workspace to manage Tekzow.
            </p>

            {serverError && (
              <div className="mt-3 rounded-lg border-2 border-rose-700 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
                {serverError}
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="mt-3.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Full Name
                  </label>
                  <input
                    type="text"
                    placeholder="Arjun Nair"
                    className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                    {...register('fullName')}
                  />
                  {errors.fullName && (
                    <p className="mt-0.5 text-[11px] text-rose-600">{errors.fullName.message}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Organization Name
                  </label>
                  <input
                    type="text"
                    placeholder="Tekzow Labs"
                    className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                    {...register('organizationName')}
                  />
                  {errors.organizationName && (
                    <p className="mt-0.5 text-[11px] text-rose-600">
                      {errors.organizationName.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                  Official Email
                </label>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="owner@company.com"
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                  {...register('email')}
                />
                {errors.email && (
                  <p className="mt-0.5 text-[11px] text-rose-600">{errors.email.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="12+ characters"
                      className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-3 pr-9 text-xs text-[var(--text-primary)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                      {...register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter password"
                      className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-3 pr-9 text-xs text-[var(--text-primary)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                      {...register('confirmPassword')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                    >
                      {showConfirm ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {(errors.password || errors.confirmPassword) && (
                <p className="text-[11px] font-medium text-rose-600">
                  {errors.password?.message || errors.confirmPassword?.message}
                </p>
              )}

              <PasswordStrengthMeter password={passwordVal} confirmPassword={confirmVal} />

              <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  className="mt-0.5 h-3.5 w-3.5 rounded border border-[var(--border-subtle)] accent-[#2563EB]"
                  {...register('acceptTerms')}
                />
                <span>
                  I agree to Tekzow&apos;s{' '}
                  <Link href="/terms" className="underline hover:text-[#2563EB]">
                    Terms
                  </Link>{' '}
                  &amp;{' '}
                  <Link href="/privacy" className="underline hover:text-[#2563EB]">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
              {errors.acceptTerms && (
                <p className="text-[11px] text-rose-600">{errors.acceptTerms.message}</p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] font-semibold tracking-wider text-xs uppercase tracking-wider text-white shadow-sm transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{isSubmitting ? 'Creating Owner Account...' : 'Create Owner Account'}</span>
              </button>
            </form>
          </>
        )}
      </div>
    </AuthSpatialShell>
  );
}

export default function OwnerRegisterPage() {
  return (
    <Suspense fallback={<div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)]" />}>
      <OwnerRegisterInner />
    </Suspense>
  );
}
