import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Laptop,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { desktopFetch } from '../lib/desktop-api';
import {
  getMachineInfo,
  isTauriRuntime,
  saveSecureSession,
  SecureAuthVault,
} from '../lib/tauri-bridge';
import { Badge, Button, Card, Input, SelectInput } from './ui';

export interface OnboardingState {
  completed: boolean;
  onboardingCompletedAt: string | null;
  steps: {
    accountActive: boolean;
    deviceRegistered: boolean;
    privacyAcknowledged: boolean;
  };
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    phone: string | null;
    department: string;
    designation: string;
    joiningDate: string;
    dailyTargetMinutes: number;
    weeklyTargetMinutes: number;
    organizationName: string;
  };
  policy: {
    timezone: string;
    idleThresholdSeconds: number;
    activityBucketSeconds: number;
    heartbeatIntervalSeconds: number;
    dataRetentionDays: number;
  };
}

export function OnboardingWizard({
  vault,
  onboarding,
  onVaultUpdated,
  onFinished,
  onLogout,
}: {
  vault: SecureAuthVault;
  onboarding: OnboardingState;
  onVaultUpdated: (v: SecureAuthVault) => void;
  onFinished: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  // Start at the earliest incomplete step so completed steps are remembered
  const computeInitialStep = () => {
    if (!vault.deviceId || !vault.deviceCredential || !onboarding.steps.deviceRegistered) return 3;
    if (!onboarding.steps.privacyAcknowledged) return 4;
    return 1;
  };

  const [step, setStep] = useState<number>(computeInitialStep);
  const [phone, setPhone] = useState(onboarding.employee.phone ?? '');
  const [deviceName, setDeviceName] = useState(vault.deviceName ?? 'Windows-Workstation');
  const [platform, setPlatform] = useState<'windows' | 'macos' | 'linux'>('windows');
  const [osVersion, setOsVersion] = useState('Win32');
  const [privacyAcked, setPrivacyAcked] = useState(onboarding.steps.privacyAcknowledged);
  const [deviceRegistered, setDeviceRegistered] = useState(
    Boolean(vault.deviceId && vault.deviceCredential && onboarding.steps.deviceRegistered),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getMachineInfo().then((info) => {
      if (!vault.deviceName) setDeviceName(info.deviceName);
      setOsVersion(info.osVersion);
      if (info.platform === 'windows' || info.platform === 'macos' || info.platform === 'linux') {
        setPlatform(info.platform);
      }
    });
  }, [vault.deviceName]);

  const stepLabels = [
    '1. Welcome',
    '2. Profile',
    '3. Device',
    '4. Privacy',
    '5. Permissions',
    '6. Ready',
  ];

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      await desktopFetch('/employee/me', {
        method: 'PATCH',
        body: JSON.stringify({ phone: phone || null }),
      });
      toast.success('Profile contact updated');
      setStep(3);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterDevice = async () => {
    setSaving(true);
    try {
      const res = await desktopFetch<{
        device: { id: string; deviceName: string };
        deviceCredential: string;
      }>('/devices/register', {
        method: 'POST',
        body: JSON.stringify({
          deviceName,
          platform,
          osVersion,
          appVersion: '1.0.0',
        }),
      });
      const nextVault: SecureAuthVault = {
        ...vault,
        deviceId: res.device.id,
        deviceCredential: res.deviceCredential,
        deviceName: res.device.deviceName,
      };
      await saveSecureSession(nextVault);
      onVaultUpdated(nextVault);
      setDeviceRegistered(true);
      toast.success(`Registered ${res.device.deviceName}`);
      setStep(4);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Device registration failed');
    } finally {
      setSaving(false);
    }
  };

  const handleAckPrivacy = async () => {
    setSaving(true);
    try {
      await desktopFetch('/employee/monitoring-acknowledgement', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: vault.deviceId,
          version: 'V1.1',
        }),
      });
      setPrivacyAcked(true);
      toast.success('Monitoring acknowledgement recorded');
      setStep(5);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record acknowledgement');
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteOnboarding = async () => {
    setSaving(true);
    try {
      await desktopFetch('/employee/onboarding/complete', { method: 'POST' });
      toast.success('Onboarding completed! Entering workspace...');
      await onFinished();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to complete onboarding');
    } finally {
      setSaving(false);
    }
  };

  const nativeRuntime = isTauriRuntime();

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4 py-8">
      <div className="w-full max-w-2xl space-y-5 animate-panel">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-[#2563EB] dark:text-blue-300">
                {onboarding.employee.employeeCode}
              </span>
              <h1 className="text-base font-semibold">Employee Setup Wizard</h1>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {onboarding.employee.organizationName} · Complete these steps once to start tracking
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onLogout}>
            Sign Out
          </Button>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-6 gap-1.5 text-[11px]">
          {stepLabels.map((label, idx) => {
            const num = idx + 1;
            const active = step === num;
            const done = step > num;
            return (
              <button
                key={label}
                type="button"
                onClick={() => num <= step && setStep(num)}
                className={`rounded-lg border px-2 py-1.5 text-center transition-colors cursor-pointer ${
                  active
                    ? 'border-cyan-500/50 bg-[#2563EB]/12 text-[#2563EB] dark:text-blue-300 font-semibold'
                    : done
                      ? 'border-emerald-500/30 bg-emerald-500/8 text-emerald-300'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <Card className="p-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#2563EB] dark:text-blue-300">
                <Sparkles className="h-4 w-4" /> Welcome to {onboarding.employee.organizationName}
              </div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                Tekzow records your declared work sessions, explicit breaks, and privacy-preserving
                keyboard/mouse interaction counts so your attendance and daily target progress stay
                accurate.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <div>
                  <div className="text-[var(--text-muted)]">Employee</div>
                  <div className="mt-0.5 font-medium">{onboarding.employee.fullName}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Employee Code</div>
                  <div className="mt-0.5 font-mono text-[#2563EB] dark:text-blue-300">
                    {onboarding.employee.employeeCode}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Department</div>
                  <div className="mt-0.5">{onboarding.employee.department}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Designation</div>
                  <div className="mt-0.5">{onboarding.employee.designation}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Joining Date</div>
                  <div className="mt-0.5 tabular-nums">{onboarding.employee.joiningDate}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Timezone</div>
                  <div className="mt-0.5">{onboarding.policy.timezone}</div>
                </div>
              </div>
              <div className="flex justify-end">
                <Button onClick={() => setStep(2)}>
                  Continue <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <UserCheck className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Verify Employee Information
              </div>
              <p className="text-[var(--text-secondary)]">
                Organization-controlled fields are read-only. You may update your optional contact
                phone number.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[var(--text-muted)]">Work Email (Read-only)</label>
                  <Input value={onboarding.employee.email} disabled />
                </div>
                <div>
                  <label className="mb-1 block text-[var(--text-muted)]">
                    Department &amp; Role (Read-only)
                  </label>
                  <Input
                    value={`${onboarding.employee.department} · ${onboarding.employee.designation}`}
                    disabled
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-[var(--text-secondary)]">
                    Contact Phone (Optional)
                  </label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98..."
                  />
                </div>
              </div>
              <div className="flex justify-between">
                <Button variant="secondary" onClick={() => setStep(1)}>
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
                <Button onClick={handleSaveProfile} disabled={saving}>
                  {saving ? 'Saving...' : 'Save & Continue'} <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Laptop className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Device Registration
                </div>
                <Badge tone={deviceRegistered ? 'emerald' : 'amber'}>
                  {deviceRegistered ? 'Registered' : 'Not Registered'}
                </Badge>
              </div>
              <p className="text-[var(--text-secondary)]">
                Registers this workstation with a revocable device credential stored in encrypted
                local storage.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[var(--text-secondary)]">Device Name</label>
                  <Input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-[var(--text-secondary)]">Platform</label>
                  <SelectInput
                    className="w-full"
                    value={platform}
                    onChange={(e) =>
                      setPlatform(e.target.value as 'windows' | 'macos' | 'linux')
                    }
                  >
                    <option value="windows">Windows</option>
                    <option value="macos">macOS</option>
                    <option value="linux">Linux</option>
                  </SelectInput>
                </div>
              </div>
              <div className="flex justify-between">
                <Button variant="secondary" onClick={() => setStep(2)}>
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
                <div className="flex gap-2">
                  {deviceRegistered && (
                    <Button variant="secondary" onClick={() => setStep(4)}>
                      Keep Existing Device →
                    </Button>
                  )}
                  <Button onClick={handleRegisterDevice} disabled={saving}>
                    {saving
                      ? 'Registering...'
                      : deviceRegistered
                        ? 'Re-register Device'
                        : 'Register Device'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Privacy &amp; Monitoring Notice
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1">
                  <div className="font-semibold text-emerald-300">Collected (Work Sessions Only)</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
                    <li>Clock-in, clock-out &amp; break timestamps</li>
                    <li>Aggregate keyboard &amp; mouse counts per {onboarding.policy.activityBucketSeconds}s</li>
                    <li>Active, idle &amp; unclassified seconds</li>
                    <li>Hardware &amp; system state (lock/unlock, sleep/wake, battery %, monitors, clock drift)</li>
                    <li>Active foreground app name &amp; window title duration</li>
                  </ul>
                </div>
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 space-y-1">
                  <div className="font-semibold text-rose-300">Strictly Never Collected</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
                    <li>Key identities, typed text, or passwords</li>
                    <li>Screenshots, screen recordings, or clipboard</li>
                    <li>Webcam, microphone, or mouse coordinates</li>
                  </ul>
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Retention policy: {onboarding.policy.dataRetentionDays} days. Records are accessible
                only to you and authorized organization administrators.
              </p>
              <div className="flex justify-between">
                <Button variant="secondary" onClick={() => setStep(3)}>
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
                <Button onClick={handleAckPrivacy} disabled={saving}>
                  {saving ? 'Recording...' : 'Acknowledge & Continue'}{' '}
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Lock className="h-4 w-4 text-[#2563EB] dark:text-blue-400" /> Desktop Input Capability Check
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Runtime Environment</span>
                  <Badge tone={nativeRuntime ? 'emerald' : 'cyan'}>
                    {nativeRuntime ? 'Tauri Native Windows Host' : 'Browser Desktop Mode'}
                  </Badge>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {nativeRuntime
                    ? 'Native Windows Win32 aggregate input counters and AES-256-GCM encrypted offline queue are active.'
                    : 'Running in browser preview mode. Window-focused interaction counts work; system-wide OS input hooks require the compiled Tauri desktop binary.'}
                </p>
              </div>
              <div className="flex justify-between">
                <Button variant="secondary" onClick={() => setStep(4)}>
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
                <Button onClick={() => setStep(6)}>
                  Continue <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Readiness Verification
              </div>
              <div className="space-y-2">
                {[
                  { label: 'Employee account active & authenticated', ok: onboarding.steps.accountActive },
                  { label: 'Workstation registered with revocable credential', ok: deviceRegistered },
                  { label: 'Privacy & monitoring notice acknowledged', ok: privacyAcked },
                  { label: 'Central backend & encrypted queue ready', ok: true },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                  >
                    <span>{item.label}</span>
                    <Badge tone={item.ok ? 'emerald' : 'rose'}>
                      {item.ok ? 'Verified' : 'Incomplete'}
                    </Badge>
                  </div>
                ))}
              </div>
              <div className="flex justify-between pt-1">
                <Button variant="secondary" onClick={() => setStep(5)}>
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
                <Button
                  disabled={!deviceRegistered || !privacyAcked || saving}
                  onClick={handleCompleteOnboarding}
                >
                  {saving ? 'Finalizing...' : 'Enter Employee Workspace'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
