'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

export default function PrivacyPage() {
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
              LEGAL://PRIVACY.MD
            </span>
          </div>

          <div className="p-6 sm:p-10">
            <p className="font-semibold tracking-wider text-[10px] uppercase tracking-[0.18em] text-[#2563EB]">
              Privacy &amp; Telemetry Policy
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
              Privacy Policy
            </h1>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Effective December 17, 2026 · Privacy-Safe Aggregate Telemetry
            </p>

            <div className="mt-8 space-y-6 text-sm leading-7 text-[var(--text-secondary)]">
              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  What Tekzow Records
                </h2>
                <p className="mt-2">
                  During clocked-in work sessions only, the Tekzow Windows collector measures
                  aggregate keyboard press counts, aggregate mouse click and scroll wheel counts
                  in 60-second buckets, Active / Idle / Unclassified intervals, break state, and
                  hardware health (CPU/RAM load, battery state, display lock, network status).
                </p>
              </section>

              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Strictly Prohibited Data
                </h2>
                <p className="mt-2">
                  Tekzow never captures or transmits typed characters, passwords, key sequences,
                  screenshots, screen video recordings, cursor coordinates or trails, clipboard
                  history, browser tab DOM contents, personal messages, or webcam/microphone input.
                </p>
              </section>

              <section>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Role-Isolated Storage &amp; Ownership
                </h2>
                <p className="mt-2">
                  Records persist in a single centralized PostgreSQL ledger. Employees may inspect
                  all of their own attendance sessions, timeline telemetry, hardware readings, and
                  PDF exports through /employee/* without exposure to other employees&apos; private
                  telemetry.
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
