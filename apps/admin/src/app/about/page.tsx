'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Database, Layers, Terminal } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

export default function AboutPage() {
  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicNavbar />

      <main className="py-16 md:py-20">
        <div className="mx-auto max-w-5xl px-5 sm:px-8">
          <div className="animate-panel-enter">
            <div className="inline-flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-3 py-1 font-semibold tracking-wider text-[10px] uppercase tracking-[0.16em] text-[var(--text-primary)] shadow-sm">
              About Tekzow · SRS V1.0 Architecture
            </div>
            <h1 className="mt-4 font-display text-4xl md:text-5xl font-bold tracking-tight text-[var(--text-primary)]">
              One unified source of truth for distributed workforce operations.
            </h1>
            <p className="mt-5 text-sm leading-relaxed text-[var(--text-secondary)]">
              Tekzow eliminates fragmented spreadsheets, unverified browser timers, and opaque
              productivity scoring by uniting an employee Windows desktop client, a centralised
              NestJS backend, and a single PostgreSQL ledger.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              {
                icon: Terminal,
                title: 'Tauri 2 & Rust Agent',
                desc: 'Native Windows 10/11 integration capturing aggregate input buckets, OS display/lock state, power events, and resilient offline queues.',
              },
              {
                icon: Layers,
                title: 'Next.js Monolithic Portals',
                desc: 'Role-isolated Administrator Operations Portal and Employee Self-Service Portal sharing strict typed contracts from @tekzow/shared.',
              },
              {
                icon: Database,
                title: 'NestJS + Prisma + PostgreSQL',
                desc: 'Single transactional database enforcing foreign keys, organisation timezone midnight rollups (Asia/Kolkata default), and audit logs.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm"
                >
                  <Icon className="h-5 w-5 text-[#2563EB]" />
                  <h2 className="mt-4 font-display text-lg font-bold text-[var(--text-primary)]">
                    {item.title}
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="mt-12 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 shadow-sm">
            <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
              Engineering Commitments in V1.0
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2 text-xs text-[var(--text-secondary)] leading-relaxed">
              <p>
                • <strong className="text-[var(--text-primary)]">No AI Productivity Scores:</strong>{' '}
                Raw interaction counts reflect computer presence during declared sessions without
                algorithmic judgement.
              </p>
              <p>
                • <strong className="text-[var(--text-primary)]">Zero Client Clock Trust:</strong>{' '}
                Session clock-in and clock-out times are anchored on server UTC timestamps.
              </p>
              <p>
                • <strong className="text-[var(--text-primary)]">Honest Unclassified Gaps:</strong>{' '}
                Computer sleep, shutdowns, or monitoring errors classify strictly as Unclassified.
              </p>
              <p>
                • <strong className="text-[var(--text-primary)]">Invitation-Only Access:</strong>{' '}
                Public administrator self-registration is blocked; administrators invite and
                provision employee accounts.
              </p>
            </div>
            <div className="mt-6">
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[#2563EB] underline underline-offset-4"
              >
                Contact the Tekzow Architecture Team <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
