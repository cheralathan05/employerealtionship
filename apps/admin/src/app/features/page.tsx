'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Clock,
  Coffee,
  Cpu,
  FileBarChart2,
  Laptop,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

type AudienceFilter = 'ALL' | 'ADMIN' | 'EMPLOYEE' | 'SYSTEM';

interface FeatureItem {
  id: string;
  audience: Exclude<AudienceFilter, 'ALL'>;
  icon: React.ElementType;
  title: string;
  subtitle: string;
  details: string[];
  routeHint: string;
}

const FEATURES: FeatureItem[] = [
  {
    id: 'attendance',
    audience: 'EMPLOYEE',
    icon: Clock,
    title: 'Authoritative Attendance State Machine',
    subtitle: 'Single-source UTC session persistence with organisation-local midnight rollups.',
    details: [
      'Server-stamped clock-in and clock-out via NestJS & PostgreSQL transactions',
      'Guards against duplicate open sessions across devices or rapid re-submissions',
      'Net working calculation: Elapsed − Completed Break Durations',
    ],
    routeHint: '/employee/attendance · /admin/attendance',
  },
  {
    id: 'breaks',
    audience: 'EMPLOYEE',
    icon: Coffee,
    title: 'Explicit Break Tracking',
    subtitle: 'Multiple completed breaks per session with interruption recovery.',
    details: [
      'Start and end breaks only while clocked into an active work session',
      'Single open break enforcement per session with audit trail timestamps',
      'Unfinished breaks flagged cleanly for correction review when interrupted',
    ],
    routeHint: '/employee/sessions',
  },
  {
    id: 'activity',
    audience: 'SYSTEM',
    icon: Activity,
    title: 'Privacy-First 60s Activity Aggregation',
    subtitle: 'Counts interaction volume in 60-second buckets without recording private content.',
    details: [
      'Keyboard key presses & mouse click/scroll counts via native Windows RawInput',
      'Active / Idle (5 min default threshold) / Unclassified state classification',
      'Missing telemetry or sleep classified strictly as Unclassified — never fake zero',
    ],
    routeHint: '/employee/activity · /admin/activity',
  },
  {
    id: 'hardware',
    audience: 'SYSTEM',
    icon: Laptop,
    title: 'Windows Hardware & Session Telemetry',
    subtitle: 'Live battery, display sleep/lock, network status, and multi-monitor detection.',
    details: [
      'Native WMI/Win32 session lock, unlock, display sleep, and power transitions',
      'RAM, CPU, OS version, and connected monitor count per registered device',
      'Encrypted offline telemetry queue with automatic retry on reconnect',
    ],
    routeHint: '/employee/devices · /admin/devices',
  },
  {
    id: 'monitoring',
    audience: 'ADMIN',
    icon: Users,
    title: 'Live Workforce Presence & WebSocket Feed',
    subtitle: 'Real-time visibility into active sessions, breaks, and device heartbeat health.',
    details: [
      'Authorised WebSocket room broadcasts for Clock-In, Break, Clock-Out, Heartbeat',
      'Zero raw keystrokes or screen previews — strict organisational status only',
      'Instant drill-down into employee work session detail & timeline',
    ],
    routeHint: '/admin/monitoring',
  },
  {
    id: 'reports',
    audience: 'ADMIN',
    icon: FileBarChart2,
    title: 'Daily, Weekly, Monthly & 7-Page PDF Reports',
    subtitle: 'Auditable CSV exports and verified 7-page session intelligence PDFs.',
    details: [
      'Unified AttendanceCalculationService shared across UI, API, CSV, and PDF exports',
      'Employee personal daily/weekly/monthly reports filtered strictly to owner ID',
      'Admin organisation rollups and data-quality gap analysis',
    ],
    routeHint: '/admin/reports · /employee/reports',
  },
  {
    id: 'rbac',
    audience: 'ADMIN',
    icon: ShieldCheck,
    title: 'Strict Server-Side RBAC & Device Credentials',
    subtitle: 'Argon2id authentication, HTTP-only SameSite cookies, and per-device secrets.',
    details: [
      'Strict separation between Admin Portal and Employee Self-Service routes',
      'Public admin signup prohibited; employee onboarding via signed invitations',
      'Non-destructive Audit Logs recording administrative mutations and revocations',
    ],
    routeHint: '/admin/audit-logs · /admin/settings',
  },
  {
    id: 'corrections',
    audience: 'EMPLOYEE',
    icon: Cpu,
    title: 'Session Timeline & Correction Requests',
    subtitle: 'Chronological session event drawer with audited adjustment workflows.',
    details: [
      'Clickable session timeline correlating attendance, breaks, and OS telemetry',
      'Employees submit correction requests directly from interrupted sessions',
      'Admins review, approve, or reject with transparent audit attribution',
    ],
    routeHint: '/employee/sessions · /admin/sessions',
  },
];

export default function FeaturesPage() {
  const [filter, setFilter] = useState<AudienceFilter>('ALL');

  const visible = FEATURES.filter((f) => filter === 'ALL' || f.audience === filter);

  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicNavbar />

      <main className="py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="animate-panel-enter max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-3 py-1 font-semibold tracking-wider text-[10px] uppercase tracking-[0.16em] text-[var(--text-primary)] shadow-sm">
              Platform Capabilities · SRS V1.0
            </div>
            <h1 className="mt-4 font-display text-4xl md:text-5xl font-bold tracking-tight text-[var(--text-primary)]">
              Engineered subsystems from desktop hook to PostgreSQL ledger.
            </h1>
            <p className="mt-4 text-sm text-[var(--text-secondary)] leading-relaxed">
              Every feature in Tekzow maps directly to a persistent PostgreSQL model,
              server-validated API contract, and native Windows telemetry collector.
            </p>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-2.5 border-b-2 border-[var(--border-subtle)] pb-6">
            {(['ALL', 'ADMIN', 'EMPLOYEE', 'SYSTEM'] as AudienceFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-lg border border-[var(--border-subtle)] px-5 py-2 font-semibold tracking-wider text-[10px] uppercase transition-all cursor-pointer ${
                  filter === key
                    ? 'bg-[#2563EB] text-white shadow-sm'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)]'
                }`}
              >
                {key === 'ALL'
                  ? 'All Capabilities (8)'
                  : key === 'ADMIN'
                    ? 'Admin Portal'
                    : key === 'EMPLOYEE'
                      ? 'Employee Portal'
                      : 'Windows Telemetry Engine'}
              </button>
            ))}
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {visible.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 shadow-sm transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] text-white shadow-sm">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-2.5 py-0.5 font-semibold tracking-wider text-[9px] uppercase text-[var(--text-primary)]">
                      {feat.audience}
                    </span>
                  </div>
                  <h2 className="mt-5 font-display text-xl font-bold text-[var(--text-primary)]">
                    {feat.title}
                  </h2>
                  <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{feat.subtitle}</p>
                  <ul className="mt-4 space-y-2 border-t-2 border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-primary)]">
                    {feat.details.map((line) => (
                      <li key={line} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#2563EB]" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 font-mono text-[11px] font-bold text-[#2563EB]">
                    Routes: {feat.routeHint}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-14 flex flex-wrap items-center justify-between gap-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 shadow-sm">
            <div>
              <h3 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                Ready to inspect the end-to-end flow?
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Trace how an administrator invitation flows into verified laptop tracking.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link
                href="/how-it-works"
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)]"
              >
                How It Works <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] px-6 font-semibold tracking-wider text-[10px] uppercase text-white shadow-sm"
              >
                Sign In
              </Link>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
