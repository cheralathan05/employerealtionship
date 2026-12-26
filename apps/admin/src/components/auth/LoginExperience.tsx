'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema } from '@tekzow/shared';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Laptop,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthSpatialShell } from '@/components/auth/AuthSpatialShell';
import { apiFetch, ApiError } from '@/lib/api';

type LoginFormInput = z.input<typeof loginSchema>;
type LoginFormOutput = z.output<typeof loginSchema>;

interface LoginExperienceProps {
  initialMode?: 'ADMIN' | 'EMPLOYEE';
  lockedMode?: boolean;
}

export function LoginExperience({
  initialMode = 'ADMIN',
  lockedMode = false,
}: LoginExperienceProps) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [portalGuide, setPortalGuide] = useState<'ADMIN' | 'EMPLOYEE'>(initialMode);

  const isEmployee = portalGuide === 'EMPLOYEE';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormInput, unknown, LoginFormOutput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  const onSubmit = async (values: LoginFormOutput) => {
    setServerError(null);
    try {
      const endpoint = isEmployee ? '/auth/employee/login' : '/auth/owner/login';
      const res = await apiFetch<{
        user: {
          id: string;
          role: 'ADMIN' | 'HR_MANAGER' | 'TEAM_MANAGER' | 'EMPLOYEE';
          fullName: string;
          onboardingCompletedAt?: string | null;
        };
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ ...values, portalRole: isEmployee ? 'EMPLOYEE' : 'OWNER' }),
      });
      toast.success(`Signed in as ${res.user.fullName}`);
      const seenKey = `tekzow_story_seen_${res.user.id}`;
      let sessionSeen = false;
      try {
        sessionSeen = window.sessionStorage.getItem(seenKey) === '1';
      } catch {}
      const storyCompleted = Boolean(res.user.onboardingCompletedAt) || sessionSeen;

      if (res.user.role === 'EMPLOYEE') {
        router.replace(storyCompleted ? '/employee' : '/onboarding/employee');
      } else {
        router.replace(storyCompleted ? '/dashboard' : '/onboarding/admin');
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Unable to sign in';
      setServerError(message);
    }
  };

  return (
    <AuthSpatialShell
      mode={portalGuide}
      onModeChange={lockedMode ? undefined : setPortalGuide}
      badge={isEmployee ? 'Employee Portal · Self-Service' : 'Administrator · Strict RBAC'}
    >
      {/* Animated Keyed Container — Smoothly crossfades distinct Admin vs Employee Retro Pixel UI */}
      <div key={portalGuide} className="animate-panel-enter">
        {/* Distinct Role Eyebrow Badge */}
        <div className="mb-3 flex items-center justify-between gap-3">
          <div
            className={`inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 font-semibold tracking-wider text-[9px] uppercase tracking-[0.14em] shadow-sm ${
              isEmployee ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#1A2E05]' : 'bg-amber-50 dark:bg-amber-500/15 text-[var(--text-primary)]'
            }`}
          >
            {isEmployee ? <Laptop className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
            <span>{isEmployee ? 'Employee Portal' : 'Admin Operations'}</span>
          </div>

          {lockedMode && (
            <Link
              href={isEmployee ? '/admin/login' : '/employee/login'}
              className="font-semibold tracking-wider text-[10px] text-[var(--text-secondary)] hover:text-[#2563EB] transition-colors"
            >
              {isEmployee ? 'Admin Portal →' : 'Employee Portal →'}
            </Link>
          )}
        </div>

        {/* Distinct Title & Copy per Portal */}
        <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight leading-[1.12] text-[var(--text-primary)]">
          {isEmployee ? 'Welcome back' : 'Administrator Console'}
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
          {isEmployee
            ? 'Sign in to clock in, manage breaks, and inspect personal session reports.'
            : 'Provisioned administrator credentials only. Public admin signup is disabled.'}
        </p>

        {/* Smooth Retro Pixel Workspace Switcher when on Unified /login */}
        {!lockedMode && (
          <div className="relative mt-3.5 grid grid-cols-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-sm">
            <div
              aria-hidden="true"
              className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-md border border-[var(--border-subtle)] transition-all duration-300 ease-out ${
                isEmployee
                  ? 'translate-x-[calc(100%+4px)] bg-[#16A34A]'
                  : 'translate-x-0 bg-[#2563EB]'
              }`}
            />
            <button
              type="button"
              onClick={() => setPortalGuide('ADMIN')}
              className={`relative z-10 flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                !isEmployee ? 'text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>Admin Workspace</span>
            </button>
            <button
              type="button"
              onClick={() => setPortalGuide('EMPLOYEE')}
              className={`relative z-10 flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                isEmployee ? 'text-[var(--text-primary)] font-bold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Laptop className="h-3.5 w-3.5" />
              <span>Employee Workspace</span>
            </button>
          </div>
        )}

        {/* Portal-Specific Action Box */}
        {isEmployee ? (
          <>
            <Link
              href="/accept-invitation"
              className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 text-xs font-bold text-[var(--text-primary)] shadow-sm transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5"
            >
              <ShieldCheck className="h-4 w-4 text-[var(--text-primary)]" />
              <span>Activate Employee Invitation</span>
            </Link>

            <div className="my-3 flex items-center gap-3">
              <span className="h-0.5 flex-1 bg-[var(--border-subtle)]" />
              <span className="font-semibold tracking-wider text-[9px] uppercase text-[var(--text-muted)]">
                or sign in with work email
              </span>
              <span className="h-0.5 flex-1 bg-[var(--border-subtle)]" />
            </div>
          </>
        ) : (
          <div className="mt-4" />
        )}

        {serverError && (
          <div className="mb-4 rounded-lg border-2 border-rose-700 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900 animate-panel-enter">
            <div>{serverError}</div>
            {(serverError.toLowerCase().includes('inactive') ||
              serverError.toLowerCase().includes('disabled')) && (
              <div className="mt-1 text-[11px]">
                Contact your organization administrator to reactivate your account.
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
          <div>
            <label className="mb-1 block font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              {isEmployee ? 'Work Email' : 'Administrator Email'}
            </label>
            <input
              type="email"
              autoComplete="email"
              placeholder="name@tekzow.com"
              className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
              {...register('email')}
            />
            {errors.email && (
              <p className="mt-1 text-xs font-medium text-rose-600">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••••••"
                className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-3.5 pr-11 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.password.message}</p>
            )}

            <div className="mt-2.5 flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border border-[var(--border-subtle)] accent-[#2563EB]"
                  {...register('rememberMe')}
                />
                <span>Keep signed in (30d)</span>
              </label>
              <Link
                href={`/forgot-password?portal=${isEmployee ? 'employee' : 'owner'}`}
                className="text-xs font-semibold text-[#2563EB] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={`mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] font-semibold tracking-wider text-xs uppercase tracking-wider shadow-sm transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 disabled:opacity-60 cursor-pointer ${
              isEmployee ? 'bg-[#16A34A] text-[var(--text-primary)]' : 'bg-[#2563EB] text-white'
            }`}
          >
            <span>{isSubmitting ? 'Authenticating...' : 'Sign in'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {/* Bottom Portal Footer Difference */}
        {isEmployee ? (
          <div className="mt-3 text-center text-xs text-[var(--text-secondary)]">
            New to Tekzow?{' '}
            <Link
              href="/accept-invitation"
              className="font-bold text-[var(--text-primary)] underline underline-offset-2 hover:text-[#2563EB]"
            >
              Accept an invitation
            </Link>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span>
              Authorized Owner?{' '}
              <Link
                href="/admin/register"
                className="font-bold text-[var(--text-primary)] underline underline-offset-2 hover:text-[#2563EB]"
              >
                Setup Owner Account
              </Link>
            </span>
            <Link
              href="/employee/login"
              className="font-bold text-[var(--text-primary)] underline underline-offset-2 hover:text-[#2563EB]"
            >
              Employee Portal →
            </Link>
          </div>
        )}
      </div>
    </AuthSpatialShell>
  );
}
