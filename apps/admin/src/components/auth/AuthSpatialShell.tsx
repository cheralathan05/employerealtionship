'use client';

import { ArrowLeft, Shield } from 'lucide-react';
import Link from 'next/link';
import React from 'react';

interface AuthSpatialShellProps {
  mode?: 'ADMIN' | 'EMPLOYEE';
  onModeChange?: (mode: 'ADMIN' | 'EMPLOYEE') => void;
  badge?: string;
  children: React.ReactNode;
}

export function AuthSpatialShell({
  mode = 'ADMIN',
  onModeChange,
  badge,
  children,
}: AuthSpatialShellProps) {
  const isEmployee = mode === 'EMPLOYEE';

  return (
    <div className="tekzow-grid-paper relative min-h-screen md:h-screen md:overflow-hidden w-full overflow-x-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] selection:bg-[#2563EB] selection:text-white">
      {/* FORM COLUMN: Glides smoothly Left (translate-x-0) for Employee <-> Right (translate-x-full) for Admin */}
      <div
        className={`tekzow-grid-paper relative z-10 flex min-h-screen md:h-screen md:overflow-y-auto w-full md:w-1/2 flex-col justify-between bg-[var(--bg-canvas)] px-5 sm:px-8 lg:px-10 py-3.5 will-change-transform transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEmployee
            ? 'md:translate-x-0 md:border-r-2 md:border-[var(--border-subtle)]'
            : 'md:translate-x-full md:border-l-2 md:border-[var(--border-subtle)]'
        }`}
      >
        {/* Top Row: Retro Pixel Back CTA + Pixel Emblem + Theme Switcher */}
        <header className="flex items-center justify-between gap-3">
          <Link
            href="/"
            aria-label="Back to Tekzow Website"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[var(--text-primary)] shadow-sm transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Home</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/"
              title="Tekzow Workforce Platform"
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 shadow-sm"
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded border border-[var(--border-subtle)] font-semibold tracking-wider text-[9px] font-bold text-white ${
                  isEmployee ? 'bg-[#16A34A]' : 'bg-[#2563EB]'
                }`}
              >
                TZ
              </span>
              <span className="font-semibold tracking-wider text-[10px] tracking-wider text-[var(--text-primary)]">
                TEKZOW
              </span>
            </Link>
          </div>
        </header>

        {/* Centered Retro Pixel Form Card Slot */}
        <main className="mx-auto my-auto w-full max-w-[420px] py-2">
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
            {/* Classic 3-Pixel-Square Cartridge Title Bar */}
            <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#FACC15]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
              </div>
              <span className="font-semibold tracking-wider text-[9px] uppercase tracking-[0.16em] text-[var(--text-secondary)]">
                {isEmployee ? 'AUTH://EMPLOYEE.EXE' : 'AUTH://ADMIN.EXE'}
              </span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[var(--text-primary)]">
                {isEmployee ? '02' : '01'}
              </span>
            </div>

            <div className="p-5">{children}</div>
          </div>
        </main>

        {/* Bottom Legal & Locale Anchor */}
        <footer className="mx-auto w-full max-w-[420px] pt-1 text-center text-[10px] leading-4 text-[var(--text-secondary)]">
          <p>
            By continuing, you agree to our{' '}
            <Link
              href="/terms"
              className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:text-[#2563EB]"
            >
              Terms
            </Link>{' '}
            &amp;{' '}
            <Link
              href="/privacy"
              className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:text-[#2563EB]"
            >
              Privacy
            </Link>{' '}
            ·{' '}
            <Link
              href="/contact"
              className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:text-[#2563EB]"
            >
              Support
            </Link>
          </p>
          <div className="mt-1.5 inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-semibold tracking-wider text-[8px] uppercase tracking-wider text-[var(--text-primary)] shadow-sm">
            <Shield className="h-3 w-3 text-[#2563EB]" />
            <span>{badge ?? 'UTC / Asia-Kolkata'}</span>
          </div>
        </footer>

        {/* Vertical Center Seam Pixel Slide Indicators */}
        {onModeChange && (
          <div
            aria-label="Workspace theme switcher"
            className={`hidden md:flex flex-col items-center gap-2.5 absolute top-1/2 -translate-y-1/2 z-20 transition-all duration-700 ${
              isEmployee ? 'right-2.5' : 'left-2.5'
            }`}
          >
            <button
              type="button"
              aria-label="Preview Admin Portal backdrop"
              onClick={() => onModeChange('ADMIN')}
              className={`w-1.5 rounded-sm border border-[var(--border-subtle)] transition-all duration-300 cursor-pointer ${
                !isEmployee
                  ? 'h-9 bg-[#2563EB] shadow-sm'
                  : 'h-4 bg-[var(--bg-surface)] hover:bg-[#2563EB]/40'
              }`}
            />
            <button
              type="button"
              aria-label="Preview Employee Portal backdrop"
              onClick={() => onModeChange('EMPLOYEE')}
              className={`w-1.5 rounded-sm border border-[var(--border-subtle)] transition-all duration-300 cursor-pointer ${
                isEmployee
                  ? 'h-9 bg-[#16A34A] shadow-sm'
                  : 'h-4 bg-[var(--bg-surface)] hover:bg-[#16A34A]/40'
              }`}
            />
          </div>
        )}
      </div>

      {/* RETRO PIXEL SHOWCASE COLUMN: Glides smoothly Right (translate-x-full) for Employee <-> Left (translate-x-0) for Admin */}
      <div
        className={`tekzow-grid-paper hidden md:flex fixed top-0 bottom-0 left-0 w-1/2 items-center justify-center bg-[var(--bg-elevated)] p-4 lg:p-6 will-change-transform transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEmployee ? 'translate-x-full' : 'translate-x-0'
        }`}
      >
        <div className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
          {/* Top Cartridge Chrome Bar */}
          <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-3">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 border border-[var(--border-subtle)] bg-[#DC2626]" />
              <span className="h-3 w-3 border border-[var(--border-subtle)] bg-[#FACC15]" />
              <span className="h-3 w-3 border border-[var(--border-subtle)] bg-[#00E5FF]" />
              <span className="ml-2 font-semibold tracking-wider text-[10px] uppercase tracking-[0.16em] text-[var(--text-primary)]">
                {isEmployee ? 'EDITION 02 · HANDHELD OLIVE' : 'EDITION 01 · COLORFUL ARCADE'}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Pixel Hearts HUD (from VICTOR.DEV video) */}
              <div className="flex items-center gap-1" aria-hidden="true">
                {[0, 1, 2].map((heart) => (
                  <span
                    key={heart}
                    className={`inline-block h-3 w-3 rotate-45 border border-[var(--border-subtle)] ${
                      isEmployee ? 'bg-[#16A34A]' : 'bg-[#DC2626]'
                    }`}
                  />
                ))}
              </div>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-semibold tracking-wider text-[9px] text-[var(--text-primary)]">
                {isEmployee ? '#8BAC0F' : '#2563EB'}
              </span>
            </div>
          </div>

          {/* Showcase Inner Canvas (Smoothly switches Edition 01 Admin <-> Edition 02 Employee) */}
          <div className="tekzow-grid-paper relative flex-1 overflow-hidden p-6 lg:p-8 flex flex-col justify-center">
            {!isEmployee ? (
              /* ADMIN EDITION 01 — COLORFUL ARCADE (#2563EB) */
              <div className="animate-panel-enter mx-auto w-full max-w-[460px] space-y-6">
                {/* Floating Tilted Tags */}
                <div className="flex items-center justify-between">
                  <span className="-rotate-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-3 py-1 font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-sm">
                    ★ ADMIN GOVERNANCE
                  </span>
                  <span className="rotate-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#FBCFE8] px-3 py-1 font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-sm">
                    ♥ STRICT RBAC
                  </span>
                </div>

                {/* Cyan Corner Brackets + Big Pixel Hero Name */}
                <div className="relative px-4 py-5 text-center">
                  <span className="absolute top-0 left-0 h-4 w-4 border-t-4 border-l-4 border-[#00E5FF]" />
                  <span className="absolute top-0 right-0 h-4 w-4 border-t-4 border-r-4 border-[#00E5FF]" />
                  <span className="absolute bottom-0 left-0 h-4 w-4 border-b-4 border-l-4 border-[#00E5FF]" />
                  <span className="absolute bottom-0 right-0 h-4 w-4 border-b-4 border-r-4 border-[#00E5FF]" />

                  <div className="font-semibold tracking-wider text-[10px] uppercase tracking-[0.22em] text-[var(--text-secondary)]">
                    PLAYER ZERO // OVERSEER
                  </div>
                  <div className="mt-2 font-semibold tracking-wider text-3xl lg:text-4xl font-bold tracking-tight">
                    <span className="text-[var(--text-primary)]">ADMIN </span>
                    <span className="text-[#2563EB] drop-shadow-sm">CONSOLE</span>
                  </div>
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    Single PostgreSQL ledger, device verification &amp; workforce analytics.
                  </p>
                </div>

                {/* Arcade Cartridge Preview Window */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <span className="font-semibold tracking-wider text-[9px] text-[#2563EB]">01 // CAPABILITIES</span>
                    <span className="font-mono text-[10px] font-bold text-[#059669]">
                      PGSQL + NESTJS LIVE
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    {[
                      ['Attendance', 'Server UTC + IST'],
                      ['Monitoring', '60s Aggregate Buckets'],
                      ['Invitations', 'Signed Token Flow'],
                      ['Audit Logs', 'Immutable Trail'],
                    ].map(([title, sub]) => (
                      <div
                        key={title}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5"
                      >
                        <div className="font-semibold tracking-wider text-[10px] text-[var(--text-primary)]">
                          {title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{sub}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-center">
                  <span className="-rotate-1 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#BBF7D0] px-3 py-1 font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-sm">
                    🪙 PROVISIONED ADMIN ACCESS ONLY
                  </span>
                </div>
              </div>
            ) : (
              /* EMPLOYEE EDITION 02 — HANDHELD OLIVE (#8BAC0F) */
              <div className="animate-panel-enter mx-auto w-full max-w-[460px] space-y-5">
                <div className="flex items-center justify-between">
                  <span className="-rotate-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#BBF7D0] px-3 py-1 font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-sm">
                    🪙 EMPLOYEE PORTAL
                  </span>
                  <span className="rotate-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-3 py-1 font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-sm">
                    ★ PRIVACY FIRST
                  </span>
                </div>

                {/* Handheld Retro Console Frame (inspired by VICTOR.DEV & PixelFolio Edition 02) */}
                <div className="mx-auto max-w-[380px] rounded-2xl border border-[var(--border-subtle)] bg-[#d8d5c9] p-4 shadow-sm">
                  {/* Outer Bezel */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[#2a2d34] p-3.5">
                    <div className="mb-2 flex items-center justify-between text-[9px] font-semibold tracking-wider text-[#a1a1aa]">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#ef4444]" />
                        BATTERY
                      </span>
                      <span>TEKZOW · SRS V1.0</span>
                    </div>
                    {/* Olive Dot Matrix LCD Screen */}
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[#9BBC0F] p-4 text-[#0F380F]">
                      <div className="flex items-center justify-between font-semibold tracking-wider text-[9px]">
                        <span>LVL 01</span>
                        <span>60S BUCKETS</span>
                      </div>
                      <div className="mt-3 text-center">
                        <div className="mx-auto inline-grid grid-cols-5 gap-0.5 border-2 border-[#0F380F] bg-[#16A34A] p-1.5">
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-transparent" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-transparent" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-transparent" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-[#0F380F]" />
                          <span className="h-2 w-2 bg-transparent" />
                        </div>
                        <div className="mt-2 font-semibold tracking-wider text-sm tracking-tight">
                          PLAYER ONE READY
                        </div>
                        <div className="mt-1 font-mono text-[10px] font-bold">
                          CLOCK-IN · BREAKS · SESSION TIMELINE
                        </div>
                      </div>
                      <div className="mt-3 border-t border-[#0F380F]/35 pt-2 flex items-center justify-between font-mono text-[9px] font-bold">
                        <span>NO SCREENSHOTS</span>
                        <span>XP 100%</span>
                      </div>
                    </div>
                  </div>

                  {/* Console Controls (D-Pad + A/B Buttons) */}
                  <div className="mt-4 flex items-center justify-between px-2">
                    <div className="grid grid-cols-3 gap-0.5 w-14 h-14">
                      <span />
                      <span className="bg-[#18181b] rounded-t-sm" />
                      <span />
                      <span className="bg-[#18181b] rounded-l-sm" />
                      <span className="bg-[#18181b]" />
                      <span className="bg-[#18181b] rounded-r-sm" />
                      <span />
                      <span className="bg-[#18181b] rounded-b-sm" />
                      <span />
                    </div>
                    <div className="flex items-center gap-2 font-semibold tracking-wider text-[8px] text-[#3f3f46]">
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[#a1a1aa] px-2 py-0.5">
                        SELECT
                      </span>
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[#a1a1aa] px-2 py-0.5">
                        START
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#FACC15] font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-[1.5px_1.5px_0_#0a0a0a]">
                        B
                      </span>
                      <span className="-mt-3 flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#DC2626] font-semibold tracking-wider text-[9px] text-white shadow-[1.5px_1.5px_0_#0a0a0a]">
                        A
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Status Strip (Preserves exact test selectors ROLE: ADMIN / ROLE: EMPLOYEE) */}
          <div className="flex items-center justify-between border-t-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-3 text-xs">
            <div className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 shadow-sm">
              <span
                className={`h-2.5 w-2.5 border border-[var(--border-subtle)] ${
                  isEmployee ? 'bg-[#16A34A]' : 'bg-[#2563EB]'
                }`}
              />
              <span className="font-semibold text-[var(--text-primary)]">
                {isEmployee ? 'Employee Self-Service · /employee' : 'Admin Operations · /admin/dashboard'}
              </span>
            </div>
            <span className="font-semibold tracking-wider text-[10px] uppercase tracking-[0.16em] text-[var(--text-primary)]">
              {isEmployee ? 'ROLE: EMPLOYEE' : 'ROLE: ADMIN'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
