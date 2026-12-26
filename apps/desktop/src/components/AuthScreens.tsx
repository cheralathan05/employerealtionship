import { AuthUser, passwordPolicySchema } from '@tekzow/shared';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Server,
  ShieldCheck,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { DEFAULT_API_BASE, desktopFetch, normalizeDesktopApiBase } from '../lib/desktop-api';
import { saveSecureSession, SecureAuthVault } from '../lib/tauri-bridge';
import { Badge, Button, Card, Input } from './ui';

type AuthMode = 'login' | 'forgot' | 'reset' | 'invite';

export function AuthScreens({
  initialApiBase,
  existingDevice,
  onAuthenticated,
}: {
  initialApiBase?: string;
  existingDevice?: {
    deviceId: string | null;
    deviceCredential: string | null;
    deviceName: string | null;
  };
  onAuthenticated: (vault: SecureAuthVault, user: AuthUser) => Promise<void>;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [apiBaseUrl, setApiBaseUrl] = useState(initialApiBase || DEFAULT_API_BASE);
  const [showServerConfig, setShowServerConfig] = useState(false);

  // Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Reset password fields
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Invite acceptance fields
  const [inviteInput, setInviteInput] = useState('');
  const [inviteInfo, setInviteInfo] = useState<{
    organizationName: string;
    fullName: string;
    email: string;
    employeeCode: string;
    department: string;
    designation: string;
  } | null>(null);
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteConfirm, setInviteConfirm] = useState('');

  const cleanBase = normalizeDesktopApiBase(apiBaseUrl);

  const extractToken = (raw: string): string => {
    const trimmed = raw.trim();
    const match = trimmed.match(/token=([a-f0-9]+)/i);
    return match ? match[1] : trimmed;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await desktopFetch<{
        user: AuthUser;
        accessToken: string;
        refreshToken: string;
      }>('/auth/login', {
        method: 'POST',
        apiBaseUrl: cleanBase,
        body: JSON.stringify({ email, password, rememberMe }),
      });

      if (res.user.role !== 'EMPLOYEE') {
        throw new Error('This desktop portal is restricted to employee accounts.');
      }

      const nextVault: SecureAuthVault = {
        apiBaseUrl: cleanBase,
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        deviceId: existingDevice?.deviceId ?? null,
        deviceCredential: existingDevice?.deviceCredential ?? null,
        deviceName: existingDevice?.deviceName ?? null,
      };
      await saveSecureSession(nextVault);
      await onAuthenticated(nextVault, res.user);
      toast.success(`Signed in as ${res.user.fullName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await desktopFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        apiBaseUrl: cleanBase,
        body: JSON.stringify({ email }),
      });
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request password reset');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match');
      return;
    }
    const parsed = passwordPolicySchema.safeParse(newPassword);
    if (!parsed.success) {
      setError(parsed.error.errors[0]?.message ?? 'Password does not meet policy');
      return;
    }
    setLoading(true);
    try {
      await desktopFetch('/auth/reset-password', {
        method: 'POST',
        apiBaseUrl: cleanBase,
        body: JSON.stringify({ token: extractToken(resetToken), newPassword }),
      });
      toast.success('Password reset successfully. Sign in with your new password.');
      setMode('login');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyInvite = async () => {
    setError(null);
    setLoading(true);
    try {
      const token = extractToken(inviteInput);
      const info = await desktopFetch<{
        organizationName: string;
        fullName: string;
        email: string;
        employeeCode: string;
        department: string;
        designation: string;
      }>(`/invitations/verify?token=${encodeURIComponent(token)}`, {
        apiBaseUrl: cleanBase,
      });
      setInviteInfo(info);
    } catch (err) {
      setInviteInfo(null);
      setError(err instanceof Error ? err.message : 'Invalid or expired invitation');
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (invitePassword !== inviteConfirm) {
      setError('Passwords do not match');
      return;
    }
    const parsed = passwordPolicySchema.safeParse(invitePassword);
    if (!parsed.success) {
      setError(parsed.error.errors[0]?.message ?? 'Password does not meet policy');
      return;
    }
    setLoading(true);
    try {
      const token = extractToken(inviteInput);
      await desktopFetch('/invitations/accept', {
        method: 'POST',
        apiBaseUrl: cleanBase,
        body: JSON.stringify({
          token,
          password: invitePassword,
          confirmPassword: inviteConfirm,
        }),
      });
      toast.success('Account activated! You can now sign in.');
      if (inviteInfo?.email) setEmail(inviteInfo.email);
      setInviteInfo(null);
      setInviteInput('');
      setInvitePassword('');
      setInviteConfirm('');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4 py-10 relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          background:
            'radial-gradient(600px circle at 50% 0%, rgba(34,211,238,0.16), transparent 70%)',
        }}
      />
      <div className="w-full max-w-[430px] relative z-10 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/35 bg-blue-50 dark:bg-blue-500/10 font-mono text-sm font-bold text-[#2563EB] dark:text-blue-300">
              TZ
            </div>
            <div>
              <h1 className="text-base font-semibold text-[var(--text-primary)]">
                Tekzow Employee Desktop
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Time, Attendance &amp; Privacy-Safe Activity Portal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowServerConfig((v) => !v)}
            className="rounded-lg border border-[var(--border-subtle)] p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            title="Configure Backend Endpoint"
          >
            <Server className="h-3.5 w-3.5" />
          </button>
        </div>

        <Card className="p-6 space-y-4">
          {showServerConfig && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1.5">
              <label className="block text-[11px] text-[var(--text-secondary)]">
                Backend API Endpoint
              </label>
              <Input
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                aria-label="Backend API Endpoint"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold">Sign In</h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Use your provisioned Tekzow employee credentials.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Work Email
                </label>
                <Input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="employee@tekzow.com"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs text-[var(--text-secondary)]">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setMode('forgot');
                    }}
                    className="text-[11px] text-[#2563EB] dark:text-blue-400 hover:text-[#2563EB] dark:text-blue-300 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="accent-cyan-500"
                />
                Keep me signed in on this workstation (30 days)
              </label>
              <Button type="submit" size="lg" className="w-full" disabled={loading}>
                <Lock className="h-4 w-4" />
                {loading ? 'Signing in...' : 'Sign In'}
              </Button>
              <div className="border-t border-[var(--border-subtle)] pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('invite');
                  }}
                  className="text-xs text-[#2563EB] dark:text-blue-400 hover:text-[#2563EB] dark:text-blue-300 cursor-pointer"
                >
                  Have an invitation link or token? Activate account →
                </button>
              </div>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-3.5">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
              </button>
              <h2 className="text-sm font-semibold">Forgot Password</h2>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Work Email</label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="employee@tekzow.com"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                <Mail className="h-3.5 w-3.5" />
                {loading ? 'Sending...' : 'Send Reset Link'}
              </Button>
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className="text-[11px] text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Already have a reset token? Enter it here
                </button>
              </div>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleReset} className="space-y-3.5">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
              </button>
              <h2 className="text-sm font-semibold">Reset Password</h2>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Reset Token or Link
                </label>
                <Input
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset token or URL"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  New Password
                </label>
                <Input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Confirm Password
                </label>
                <Input
                  type="password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                <KeyRound className="h-3.5 w-3.5" />
                {loading ? 'Updating...' : 'Reset Password'}
              </Button>
            </form>
          )}

          {mode === 'invite' && (
            <div className="space-y-3.5">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
              </button>
              <h2 className="text-sm font-semibold">Activate Employee Invitation</h2>
              <div className="flex gap-2">
                <Input
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="Paste invitation URL or token..."
                />
                <Button type="button" variant="secondary" onClick={handleVerifyInvite} disabled={loading}>
                  Verify
                </Button>
              </div>
              {inviteInfo && (
                <form onSubmit={handleAcceptInvite} className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{inviteInfo.organizationName}</span>
                      <Badge tone="cyan">{inviteInfo.employeeCode}</Badge>
                    </div>
                    <div className="text-[var(--text-secondary)]">
                      {inviteInfo.fullName} · {inviteInfo.designation} ({inviteInfo.department})
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{inviteInfo.email}</div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Create Password
                    </label>
                    <Input
                      type="password"
                      required
                      value={invitePassword}
                      onChange={(e) => setInvitePassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower, number, symbol"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Confirm Password
                    </label>
                    <Input
                      type="password"
                      required
                      value={inviteConfirm}
                      onChange={(e) => setInviteConfirm(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {loading ? 'Activating...' : 'Accept Invitation & Activate'}
                  </Button>
                </form>
              )}
            </div>
          )}
        </Card>

        <div className="flex items-center justify-center gap-2 text-[11px] text-[var(--text-muted)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#2563EB] dark:text-blue-400" />
          <span>Encrypted local vault · Argon2id · Strict Employee RBAC</span>
        </div>
      </div>
    </div>
  );
}
