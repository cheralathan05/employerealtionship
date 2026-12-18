'use client';

import React from 'react';
import Link from 'next/link';
import { Check, LockKeyhole, ShieldAlert, X } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

const COLLECTED = [
  'Authorised work session timestamps (Clock-In, Break Start/End, Clock-Out)',
  'Aggregate keyboard interaction count per 60-second bucket during active work sessions',
  'Aggregate mouse click & scroll interaction count per 60-second bucket',
  'Active / Idle (5-min threshold) / Unclassified telemetry classifications',
  'Windows screen lock, display sleep, laptop suspend/resume, and multi-monitor count',
  'Laptop battery percentage, AC charging state, network status, RAM/CPU inventory snapshot',
];

const PROHIBITED = [
  'Typed characters, raw keystrokes, passwords, or key sequences',
  'Desktop screenshots or continuous screen recordings',
  'Clipboard contents, browser URLs, tabs, or page contents',
  'Private messages, emails, documents, or application inputs',
  'Mouse screen coordinates, cursor paths, or pixel heatmaps',
  'Webcam frames, microphone audio, or background tracking off-shift',
];

export default function SecurityPage() {
  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicNavbar />

      <main className="py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="animate-panel-enter max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded border-2 border-[#0a0a0a] bg-[#FEF08A] px-3 py-1 font-pixel text-[10px] uppercase tracking-[0.16em] text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a]">
              Security &amp; Privacy Architecture
            </div>
            <h1 className="mt-4 font-display text-4xl md:text-5xl font-bold tracking-tight text-[var(--text-primary)]">
              Explicit telemetry boundaries enforced in native Rust and NestJS.
            </h1>
            <p className="mt-4 text-sm text-[var(--text-secondary)] leading-relaxed">
              Tekzow measures declared work-session accountability without invasive surveillance.
              Privacy constraints are built directly into the native Windows collector, Zod
              contracts, and PostgreSQL schema.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <div className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-7 shadow-[4px_4px_0_var(--shadow-ink)]">
              <div className="flex items-center gap-2 text-emerald-700 font-pixel text-[10px] uppercase tracking-wider font-bold">
                <Check className="h-4 w-4" /> Collected During Work Sessions
              </div>
              <ul className="mt-5 space-y-3 text-xs text-[var(--text-primary)]">
                {COLLECTED.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border-2 border-rose-700 bg-[var(--bg-surface)] p-7 shadow-[4px_4px_0_var(--shadow-ink)]">
              <div className="flex items-center gap-2 text-rose-700 font-pixel text-[10px] uppercase tracking-wider font-bold">
                <ShieldAlert className="h-4 w-4" /> Strictly Prohibited (Never Collected)
              </div>
              <ul className="mt-5 space-y-3 text-xs text-[var(--text-primary)]">
                {PROHIBITED.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {[
              {
                title: 'Argon2id & Cookie Sessions',
                body: 'Passwords are hashed with Argon2id. Web browsers authenticate using HTTP-only, SameSite cookies rather than exposing tokens in localStorage.',
              },
              {
                title: 'Server-Authorised RBAC',
                body: 'Every NestJS controller enforces strict JwtAuthGuard and RolesGuard verification. Employee APIs derive identity exclusively from authenticated sessions.',
              },
              {
                title: 'Non-Destructive Audit Logs',
                body: 'Every account invitation, device revocation, status update, setting change, and correction approval writes an immutable audit trail entry in PostgreSQL.',
              },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-6 shadow-[4px_4px_0_var(--shadow-ink)]"
              >
                <LockKeyhole className="h-5 w-5 text-[#7546FF]" />
                <h3 className="mt-4 font-display text-lg font-bold text-[var(--text-primary)]">
                  {card.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {card.body}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-6 py-5 shadow-[3px_3px_0_var(--shadow-ink)]">
            <div className="text-xs text-[var(--text-secondary)]">
              Inspect complete legal retention terms and monitoring disclosure documentation:
            </div>
            <div className="flex items-center gap-4">
              <Link
                href="/privacy"
                className="text-xs font-bold text-[#7546FF] underline underline-offset-4"
              >
                Privacy Notice
              </Link>
              <Link
                href="/terms"
                className="text-xs font-bold text-[#7546FF] underline underline-offset-4"
              >
                Terms of Use
              </Link>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
