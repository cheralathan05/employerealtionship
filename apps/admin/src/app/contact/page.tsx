'use client';

import React, { useState } from 'react';
import { ChevronDown, MailCheck, Shield } from 'lucide-react';
import { ContactInquiryForm } from '@/components/public/ContactInquiryForm';
import { PublicFooter, PublicNavbar } from '@/components/public/PublicChrome';

const FAQS = [
  {
    q: 'How are employee accounts created?',
    a: 'Administrators create employee records and issue single-use onboarding invitations from the Admin Portal. Public admin registration is disabled by security policy.',
  },
  {
    q: 'Does Tekzow record screenshots or typed keystrokes?',
    a: 'No. Tekzow collects aggregate keyboard and mouse interaction counts in 60-second buckets alongside device/OS availability events. Keystrokes, passwords, screenshots, and web history are never captured.',
  },
  {
    q: 'How does offline tracking synchronize?',
    a: 'When a laptop loses internet connectivity during an active work session, the desktop client queues activity buckets on disk and flushes them automatically once the backend API is reachable.',
  },
  {
    q: 'Can employees access administrator data?',
    a: 'No. Backend NestJS guards strictly enforce EMPLOYEE vs ADMIN RBAC roles and ensure employee routes resolve user identity from authenticated session tokens only.',
  },
];

export default function ContactPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicNavbar />

      <main id="walkthrough" className="py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="grid gap-12 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="animate-panel-enter">
              <div className="inline-flex items-center gap-2 rounded border-2 border-[#0a0a0a] bg-[#FEF08A] px-3 py-1 font-pixel text-[10px] uppercase tracking-[0.16em] text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a]">
                Enterprise Inquiries &amp; Walkthroughs
              </div>
              <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                Speak with our platform deployment team.
              </h1>
              <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                Submissions are validated by Zod and persisted directly into our PostgreSQL inquiry
                ledger with a verified reference number.
              </p>

              <div className="mt-8 space-y-3">
                <div className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-4 flex items-start gap-3 shadow-[3px_3px_0_var(--shadow-ink)]">
                  <MailCheck className="h-5 w-5 text-[#7546FF] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      Persisted Reference IDs
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Every submitted walkthrough request returns an immediate INQ-... tracking
                      reference stored in PostgreSQL.
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-4 flex items-start gap-3 shadow-[3px_3px_0_var(--shadow-ink)]">
                  <Shield className="h-5 w-5 text-[#7546FF] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      Existing Employees &amp; Admins
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Already invited to a Tekzow workspace? Use Sign In in the header instead of
                      submitting a new inquiry.
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-10">
                <h2 className="font-pixel text-xl font-bold text-[var(--text-muted)]">FAQ</h2>
                <div className="mt-4 space-y-2.5">
                  {FAQS.map((item, idx) => {
                    const open = openFaq === idx;
                    return (
                      <div
                        key={item.q}
                        className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] shadow-[2px_2px_0_var(--shadow-ink)]"
                      >
                        <button
                          type="button"
                          onClick={() => setOpenFaq(open ? null : idx)}
                          className="w-full flex items-center justify-between gap-4 px-4 py-3.5 text-left text-xs font-bold text-[var(--text-primary)] cursor-pointer"
                        >
                          <span>{item.q}</span>
                          <ChevronDown
                            className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${
                              open ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {open && (
                          <div className="border-t-2 border-[var(--border-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-7 md:p-9 h-fit shadow-[6px_6px_0_var(--shadow-ink)]">
              <h2 className="font-pixel text-xl font-bold uppercase text-[var(--text-primary)]">
                Walkthrough
              </h2>
              <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                All fields marked required are validated server-side before saving.
              </p>
              <div className="mt-6">
                <ContactInquiryForm defaultTopic="Platform Walkthrough" />
              </div>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
