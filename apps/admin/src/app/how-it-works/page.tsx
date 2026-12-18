'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

const STEPS = [
  {
    step: '01',
    actor: 'Administrator',
    title: 'Create Employee Account',
    detail:
      'Admin creates the employee record in PostgreSQL with employee code, department, designation, and daily/weekly work-hour targets.',
  },
  {
    step: '02',
    actor: 'Backend API',
    title: 'Issue Signed Invitation',
    detail:
      'NestJS generates a time-limited single-use invitation token stored hashed in PostgreSQL and exposes a secure onboarding URL.',
  },
  {
    step: '03',
    actor: 'Employee',
    title: 'Accept Invitation & Activate',
    detail:
      'Employee sets their account password via /accept-invitation. Passwords are hashed with Argon2id; admin signup is strictly disabled.',
  },
  {
    step: '04',
    actor: 'Desktop & Web',
    title: 'Authenticate Session',
    detail:
      'Employee signs in with email and password. Web sessions use HTTP-only SameSite cookies; Tauri desktop uses bound tokens.',
  },
  {
    step: '05',
    actor: 'Windows Desktop',
    title: 'Register Authorised Device',
    detail:
      'Device hardware inventory (hostname, Windows build, CPU, RAM, displays) is registered and issued a cryptographic X-Device-Credential.',
  },
  {
    step: '06',
    actor: 'Employee',
    title: 'Review & Acknowledge Privacy Notice',
    detail:
      'Onboarding requires explicit acknowledgement of Tekzow SRS V1.0 collection boundaries before work-session tracking activates.',
  },
  {
    step: '07',
    actor: 'Employee',
    title: 'Clock In to Work Session',
    detail:
      'PostgreSQL opens an authoritative WorkSession row anchored in UTC. Duplicate concurrent open sessions are rejected server-side.',
  },
  {
    step: '08',
    actor: 'Rust / Native Agent',
    title: 'Collect Aggregate Activity & Telemetry',
    detail:
      'Windows RawInput counts interaction volume in 60-second buckets alongside battery, display lock/sleep, and network events.',
  },
  {
    step: '09',
    actor: 'Sync Engine',
    title: 'Synchronise Online & Offline Queues',
    detail:
      'Heartbeats sync every 30 seconds; offline buckets queue locally on disk and reconcile idempotently on reconnect.',
  },
  {
    step: '10',
    actor: 'Admin & Employee',
    title: 'Access Role-Isolated Reports & PDFs',
    detail:
      'Employees inspect personal attendance and 7-page session PDFs; Administrators monitor organisation totals and audit logs.',
  },
];

export default function HowItWorksPage() {
  const [selected, setSelected] = useState(0);
  const current = STEPS[selected];

  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicNavbar />

      <main className="py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="animate-panel-enter max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded border-2 border-[#0a0a0a] bg-[#FEF08A] px-3 py-1 font-pixel text-[10px] uppercase tracking-[0.16em] text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a]">
              Operational Lifecycle · 10-Stage Flow
            </div>
            <h1 className="mt-4 font-display text-4xl md:text-5xl font-bold tracking-tight text-[var(--text-primary)]">
              From administrator invitation to verified daily totals.
            </h1>
            <p className="mt-4 text-sm text-[var(--text-secondary)] leading-relaxed">
              Inspect every stage of the Tekzow lifecycle across the web administration portal,
              Tauri desktop agent, and PostgreSQL core.
            </p>
          </div>

          <div className="mt-12 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-2.5">
              {STEPS.map((item, idx) => {
                const active = idx === selected;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => setSelected(idx)}
                    className={`w-full flex items-center justify-between gap-4 rounded-lg border-2 px-5 py-3.5 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#0a0a0a] bg-[#FEF08A] text-[#0a0a0a] shadow-[3px_3px_0_#0a0a0a]'
                        : 'border-[var(--border-ink)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <span className="font-pixel text-[10px] text-[#7546FF]">{item.step}</span>
                      <span className="text-xs font-bold">{item.title}</span>
                    </div>
                    <span className="rounded border border-[var(--border-ink)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-primary)]">
                      {item.actor}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="lg:sticky lg:top-28 h-fit rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-8 relative overflow-hidden shadow-[6px_6px_0_var(--shadow-ink)]">
              <div className="pointer-events-none select-none absolute right-4 top-2 font-pixel text-7xl text-[var(--border-subtle)] opacity-45">
                {current.step}
              </div>
              <div className="font-pixel text-[10px] uppercase tracking-[0.18em] text-[#7546FF]">
                Stage {current.step} · {current.actor}
              </div>
              <h2 className="mt-3 font-display text-3xl font-bold text-[var(--text-primary)]">
                {current.title}
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                {current.detail}
              </p>

              <div className="mt-6 flex items-center gap-2 text-xs text-emerald-700 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>Persisted in central PostgreSQL ledger</span>
              </div>

              <div className="mt-8 flex items-center justify-between border-t-2 border-[var(--border-subtle)] pt-5">
                <button
                  type="button"
                  disabled={selected === 0}
                  onClick={() => setSelected((s) => Math.max(0, s - 1))}
                  className="rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] px-4 py-2 font-pixel text-[10px] uppercase text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  Previous Step
                </button>
                {selected < STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setSelected((s) => Math.min(STEPS.length - 1, s + 1))}
                    className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#0a0a0a] bg-[#7546FF] px-5 py-2 font-pixel text-[10px] uppercase text-white shadow-[3px_3px_0_#0a0a0a] cursor-pointer"
                  >
                    Next Step <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#0a0a0a] bg-[#7546FF] px-5 py-2 font-pixel text-[10px] uppercase text-white shadow-[3px_3px_0_#0a0a0a]"
                  >
                    Sign In to Portal <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
