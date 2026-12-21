'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Globe, LogIn, Mail, Menu, ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React, { useState } from 'react';
import { apiFetch } from '@/lib/api';

const NAV_LINKS = [
  { href: '/', code: '01', label: 'Home' },
  { href: '/features', code: '02', label: 'Features' },
  { href: '/how-it-works', code: '03', label: 'How It Works' },
  { href: '/security', code: '04', label: 'Security' },
  { href: '/about', code: '05', label: 'About' },
  { href: '/contact', code: '06', label: 'Contact' },
];

export function PublicNavbar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const meQuery = useQuery({
    queryKey: ['public-auth-check'],
    queryFn: () =>
      apiFetch<{ authenticated: boolean; user: { role: 'ADMIN' | 'EMPLOYEE'; fullName: string } | null }>(
        '/auth/session',
        { skipAuthRefresh: true },
      ),
    retry: false,
    staleTime: 30_000,
  });

  const portalHref =
    meQuery.data?.user?.role === 'ADMIN'
      ? '/dashboard'
      : meQuery.data?.user?.role === 'EMPLOYEE'
        ? '/employee'
        : '/login';

  const portalLabel =
    meQuery.data?.user?.role === 'ADMIN'
      ? 'Admin Portal'
      : meQuery.data?.user?.role === 'EMPLOYEE'
        ? 'Employee Portal'
        : 'Sign In';

  return (
    <header className="sticky top-0 z-40 border-b-2 border-[var(--border-ink)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 sm:px-8 py-3">
        {/* Retro Pixel Brand Emblem (inspired by VICTOR.DEV & PixelFolio) */}
        <Link href="/" className="group flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-[#0a0a0a] bg-[#8BAC0F] shadow-[2px_2px_0_#0a0a0a] transition-transform group-hover:-translate-x-0.5 group-hover:-translate-y-0.5">
            <span className="font-pixel text-[11px] font-bold text-[#0a0a0a]">TZ</span>
          </div>
          <div>
            <div className="font-pixel text-xs font-bold tracking-wider text-[var(--text-primary)]">
              TEKZOW.SYS
            </div>
            <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
              WORKFORCE LEDGER
            </div>
          </div>
        </Link>

        {/* Center Numbered Pill Nav */}
        <nav className="hidden lg:flex items-center gap-1.5">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'border-2 border-[#0a0a0a] bg-[#0a0a0a] text-white shadow-[2px_2px_0_#7546FF]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span aria-hidden="true" className="font-pixel text-[9px] opacity-65">
                  {item.code}
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right HUD: Hearts + Sign In Action */}
        <div className="flex items-center gap-2.5">
          <div className="hidden sm:flex items-center gap-1" aria-hidden="true">
            {[0, 1, 2].map((h) => (
              <span
                key={h}
                className="inline-block h-2.5 w-2.5 rotate-45 border border-[#0a0a0a] bg-[#FF2A7A]"
              />
            ))}
          </div>

          <Link
            href={portalHref}
            className="hidden sm:inline-flex h-9 items-center gap-2 rounded-md border-2 border-[#0a0a0a] bg-[#FF2A7A] px-4 font-pixel text-[10px] uppercase tracking-wider text-white shadow-[3px_3px_0_#0a0a0a] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>{portalLabel}</span>
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="lg:hidden rounded-md border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-2 text-[var(--text-primary)] shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-5 py-4 lg:hidden">
          <div className="flex flex-col space-y-2">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <span aria-hidden="true" className="font-pixel text-[9px] text-[#7546FF]">
                  {item.code}
                </span>
                <span>{item.label}</span>
              </Link>
            ))}
            <div className="mt-2 border-t-2 border-[var(--border-subtle)] pt-3">
              <Link
                href={portalHref}
                onClick={() => setMobileOpen(false)}
                className="flex items-center justify-center gap-2 rounded-md border-2 border-[#0a0a0a] bg-[#FF2A7A] py-2.5 font-pixel text-[10px] uppercase text-white shadow-[3px_3px_0_#0a0a0a]"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{portalLabel}</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="tekzow-grid-paper border-t-2 border-[var(--border-ink)] bg-[var(--bg-surface)] pt-14 pb-14 text-[var(--text-primary)]">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid gap-10 lg:grid-cols-12 items-start">
          {/* Retro Pixel Cartridge Overview Card */}
          <div className="lg:col-span-5 relative overflow-hidden rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] p-6 shadow-[5px_5px_0_var(--shadow-ink)] min-h-[250px] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="font-pixel text-[9px] uppercase tracking-[0.18em] text-[#7546FF]">
                CENTRAL LEDGER · UTC / IST
              </span>
              <div className="flex items-center gap-1" aria-hidden="true">
                <span className="h-2.5 w-2.5 border border-[#0a0a0a] bg-[#FF2A7A]" />
                <span className="h-2.5 w-2.5 border border-[#0a0a0a] bg-[#FACC15]" />
                <span className="h-2.5 w-2.5 border border-[#0a0a0a] bg-[#00E5FF]" />
              </div>
            </div>

            <div className="my-5 flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 border-[#0a0a0a] bg-[#8BAC0F] shadow-[3px_3px_0_#0a0a0a]">
                <span className="font-pixel text-base font-bold text-[#0a0a0a]">TZ</span>
              </div>
              <div>
                <div className="font-pixel text-lg font-bold text-[var(--text-primary)]">
                  TEKZOW.SYS
                </div>
                <div className="mt-1 text-xs text-[var(--text-secondary)]">
                  Virtual Employee Time &amp; Activity Tracking · Single PostgreSQL Source of Truth
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <span className="rounded border-2 border-[#0a0a0a] bg-[#FEF08A] px-2 py-0.5 font-pixel text-[9px] text-[#0a0a0a]">
                NO SCREENSHOTS
              </span>
              <span className="rounded border-2 border-[#0a0a0a] bg-[#BBF7D0] px-2 py-0.5 font-pixel text-[9px] text-[#0a0a0a]">
                60S BUCKETS
              </span>
              <span className="rounded border-2 border-[#0a0a0a] bg-[#FBCFE8] px-2 py-0.5 font-pixel text-[9px] text-[#0a0a0a]">
                ARGON2ID RBAC
              </span>
            </div>
          </div>

          {/* 3-Column Navigation & Actions */}
          <div className="lg:col-span-7">
            <div className="grid grid-cols-3 gap-6 text-xs">
              <div>
                <div className="font-pixel text-[11px] uppercase text-[var(--text-primary)]">
                  Menu
                </div>
                <ul className="mt-4 space-y-2.5 text-[var(--text-secondary)]">
                  <li>
                    <Link href="/features" className="hover:text-[#7546FF] font-medium">
                      Features
                    </Link>
                  </li>
                  <li>
                    <Link href="/how-it-works" className="hover:text-[#7546FF] font-medium">
                      How It Works
                    </Link>
                  </li>
                  <li>
                    <Link href="/about" className="hover:text-[#7546FF] font-medium">
                      About Platform
                    </Link>
                  </li>
                  <li>
                    <Link href="/contact" className="hover:text-[#7546FF] font-medium">
                      Walkthrough
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <div className="font-pixel text-[11px] uppercase text-[var(--text-primary)]">
                  Portals
                </div>
                <ul className="mt-4 space-y-2.5 text-[var(--text-secondary)]">
                  <li>
                    <Link href="/login" className="hover:text-[#7546FF] font-medium">
                      Sign In
                    </Link>
                  </li>
                  <li>
                    <Link href="/admin/login" className="hover:text-[#7546FF] font-medium">
                      Admin Portal
                    </Link>
                  </li>
                  <li>
                    <Link href="/employee/login" className="hover:text-[#7546FF] font-medium">
                      Employee Portal
                    </Link>
                  </li>
                  <li>
                    <Link href="/accept-invitation" className="hover:text-[#7546FF] font-medium">
                      Accept Invitation
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <div className="font-pixel text-[11px] uppercase text-[var(--text-primary)]">
                  Governance
                </div>
                <ul className="mt-4 space-y-2.5 text-[var(--text-secondary)]">
                  <li>
                    <Link href="/security" className="hover:text-[#7546FF] font-medium">
                      Security Model
                    </Link>
                  </li>
                  <li>
                    <Link href="/privacy" className="hover:text-[#7546FF] font-medium">
                      Privacy Notice
                    </Link>
                  </li>
                  <li>
                    <Link href="/terms" className="hover:text-[#7546FF] font-medium">
                      Terms of Use
                    </Link>
                  </li>
                  <li>
                    <Link href="/forgot-password" className="hover:text-[#7546FF] font-medium">
                      Password Reset
                    </Link>
                  </li>
                </ul>
              </div>
            </div>

            <div className="my-7 h-0.5 bg-[var(--border-subtle)]" />

            <div className="grid gap-6 sm:grid-cols-2 items-start">
              <div>
                <h3 className="font-pixel text-sm font-bold text-[var(--text-primary)]">
                  Contact us
                </h3>
                <div className="mt-3 space-y-1.5 text-xs text-[var(--text-secondary)]">
                  <p>
                    <strong className="text-[var(--text-primary)]">Platform:</strong> Tekzow SRS
                    V1.0 Enterprise
                  </p>
                  <p>
                    <strong className="text-[var(--text-primary)]">Privacy:</strong> Aggregate Input
                    Counts Only
                  </p>
                  <p>
                    <strong className="text-[var(--text-primary)]">Access:</strong> Server-Side RBAC
                    (Admin / Employee)
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <Link
                  href="/login"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border-2 border-[#0a0a0a] bg-[#7546FF] px-4 font-pixel text-[10px] uppercase text-white shadow-[3px_3px_0_#0a0a0a] hover:-translate-x-0.5 hover:-translate-y-0.5 transition-transform"
                >
                  <LogIn className="h-3.5 w-3.5" /> Sign In to Portal
                </Link>
                <Link
                  href="/contact"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] px-4 text-xs font-semibold text-[var(--text-primary)] shadow-[2px_2px_0_var(--shadow-ink)] hover:bg-[var(--bg-elevated)]"
                >
                  <Mail className="h-3.5 w-3.5" /> Request Architecture Walkthrough
                </Link>
                <Link
                  href="/security"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] px-4 text-xs font-semibold text-[var(--text-primary)] shadow-[2px_2px_0_var(--shadow-ink)] hover:bg-[var(--bg-elevated)]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Inspect Privacy Boundaries
                </Link>

                <div className="grid grid-cols-4 gap-2 pt-1">
                  <Link
                    href="/features"
                    aria-label="Features"
                    className="flex h-9 items-center justify-center rounded-md border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[#FEF08A] hover:text-[#0a0a0a] transition-colors"
                  >
                    <Globe className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/how-it-works"
                    aria-label="How it works"
                    className="flex h-9 items-center justify-center rounded-md border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[#FEF08A] hover:text-[#0a0a0a] transition-colors"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/privacy"
                    aria-label="Privacy policy"
                    className="flex h-9 items-center justify-center rounded-md border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[#FEF08A] hover:text-[#0a0a0a] transition-colors"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/contact"
                    aria-label="Contact"
                    className="flex h-9 items-center justify-center rounded-md border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[#FEF08A] hover:text-[#0a0a0a] transition-colors"
                  >
                    <Mail className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
