'use client';

import { evaluatePasswordPolicy } from '@tekzow/shared';
import { Check, Circle } from 'lucide-react';
import React from 'react';

interface PasswordStrengthMeterProps {
  password: string;
  confirmPassword?: string;
}

export function PasswordStrengthMeter({
  password,
  confirmPassword,
}: PasswordStrengthMeterProps) {
  const status = evaluatePasswordPolicy(password);
  const barColors = ['bg-rose-500', 'bg-amber-500', 'bg-cyan-500', 'bg-[#16A34A]'];
  const strengthLabels = ['Too weak', 'Weak', 'Good', 'Strong', 'Enterprise Strong'];
  const activeColor = barColors[Math.max(0, status.score - 1)] ?? 'bg-rose-500';
  const showMatch = confirmPassword !== undefined && confirmPassword.length > 0;
  const matches = showMatch && password === confirmPassword;

  return (
    <div className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-[11px]">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold tracking-wider text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
          Password Strength
        </span>
        <span className="font-semibold text-[var(--text-primary)]">
          {password.length === 0 ? 'Enter 12+ chars' : strengthLabels[status.score]}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1.5 mb-2">
        {[1, 2, 3, 4].map((level) => (
          <div
            key={level}
            className={`h-1.5 rounded-sm border border-[var(--border-subtle)]/40 transition-colors ${
              status.score >= level ? activeColor : 'bg-[var(--bg-canvas)]'
            }`}
          />
        ))}
      </div>
      <ul className="space-y-1 text-[var(--text-secondary)]">
        <RequirementRow met={status.minLength} label="At least 12 characters (long passphrases supported)" />
        <RequirementRow
          met={status.hasComplexity}
          label="Upper/lower, number & symbol (or 16+ char passphrase)"
        />
        <RequirementRow met={password.length > 0 && status.notCommon} label="Not a commonly compromised password" />
        {showMatch && <RequirementRow met={matches} label="Confirmation password matches" />}
      </ul>
    </div>
  );
}

function RequirementRow({ met, label }: { met: boolean; label: string }) {
  return (
    <li className={`flex items-center gap-1.5 ${met ? 'text-emerald-700 dark:text-emerald-300 font-medium' : ''}`}>
      {met ? (
        <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Circle className="h-2.5 w-2.5 shrink-0 text-[var(--text-muted)]" />
      )}
      <span>{label}</span>
    </li>
  );
}
