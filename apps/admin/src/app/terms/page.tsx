'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

export default function TermsPage() {
  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicNavbar />

      <main className="mx-auto max-w-3xl px-6 py-12 animate-panel-enter">
        <Link
          href="/login"
          className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
        </Link>

        <div className="mt-6 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
          <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-3">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
              <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#FACC15]" />
              <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
            </div>
            <span className="font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
              LEGAL://TERMS.MD
            </span>
          </div>

          <div className="p-6 sm:p-10">
            <p className="font-semibold tracking-wider text-[10px] uppercase tracking-[0.18em] text-[#2563EB]">
              Terms &amp; Governance
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
              Terms of Service
            </h1>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Last updated December 17, 2026 · Tekzow SRS V1.0
            </p>

            <p className="mt-6 text-sm leading-7 text-[var(--text-secondary)]">
              These terms govern organizational access to the Tekzow Virtual Employee Time &amp;
              Activity Tracking Platform across web administration portals and approved desktop
              workstation agents.
            </p>

            <div className="mt-8 space-y-6 text-sm leading-7 text-[var(--text-secondary)]">
              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  1. Provisioned Access &amp; Account Integrity
                </h2>
                <p className="mt-2">
                  Administrator accounts are provisioned solely through authorized organization
                  controls. Employees onboard strictly through signed, time-limited single-use
                  invitations issued by an organization administrator. Account credentials are
                  personal and protected with Argon2id password hashing and HTTP-only session
                  tokens.
                </p>
              </section>

              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  2. Authorized Session Tracking Boundaries
                </h2>
                <p className="mt-2">
                  Activity telemetry operates only during explicitly declared work sessions
                  initiated via Clock-In and concludes at Clock-Out or active break intervals.
                  Systems never record typed keystrokes, passwords, desktop screenshots, clipboard
                  content, webcam frames, or microphone audio.
                </p>
              </section>

              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  3. Auditability &amp; Attendance Corrections
                </h2>
                <p className="mt-2">
                  All attendance timestamps are recorded authoritatively in PostgreSQL using backend
                  UTC time and displayed in organization local time (default Asia/Kolkata). Historical
                  records are never silently mutated; adjustments execute strictly through logged
                  correction review workflows.
                </p>
              </section>

              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  4. Related Policies
                </h2>
                <p className="mt-2">
                  Review our{' '}
                  <Link
                    href="/privacy"
                    className="font-semibold text-[#2563EB] underline underline-offset-4"
                  >
                    Privacy Policy
                  </Link>{' '}
                  and{' '}
                  <Link
                    href="/security"
                    className="font-semibold text-[#2563EB] underline underline-offset-4"
                  >
                    Security Architecture
                  </Link>{' '}
                  or{' '}
                  <Link
                    href="/contact"
                    className="font-semibold text-[#2563EB] underline underline-offset-4"
                  >
                    contact operations support
                  </Link>
                  .
                </p>
              </section>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
