'use client';

import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Cpu,
  FileText,
  ShieldCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import { ContactInquiryForm } from './ContactInquiryForm';
import { PublicFooter, PublicNavbar } from './PublicChrome';

const PLATFORM_CAPABILITIES = [
  {
    code: '01',
    title: 'Authoritative Attendance State Machine',
    subtitle: 'UTC Storage · Organization Timezone Display',
    description:
      'Clock-in, break transitions, and clock-out execute inside PostgreSQL transactions using backend server time. Duplicate open sessions and overlapping breaks are blocked at the database layer.',
    highlights: [
      'Server-authoritative timestamptz records in UTC',
      'Local midnight splitting across overnight shifts (Asia/Kolkata default)',
      'Monotonic elapsed timers resilient to client clock tampering',
    ],
    icon: Clock,
  },
  {
    code: '02',
    title: 'Session Intelligence & Chronological Timeline',
    subtitle: 'Clickable Metrics · Full Event Diagnostics',
    description:
      'Every clock-in, break interval, active/idle bucket, Windows lock/unlock, power change, and network state transition merges into one inspectable chronological session timeline.',
    highlights: [
      'Filter events by ATTENDANCE, BREAK, ACTIVITY, SYSTEM, SYNC, or AUDIT',
      'Live elapsed counters on active shifts without fabricated clock-out times',
      'Transparent incomplete and recovered session flags',
    ],
    icon: Activity,
  },
  {
    code: '03',
    title: 'Privacy-Safe Aggregate Input Telemetry',
    subtitle: 'Zero Content Capture · 60-Second Buckets',
    description:
      'Native OS event aggregation counts only keyboard press totals, mouse click totals, scroll wheel counts, and relative activity — strictly excluding characters, passwords, or cursor coordinates.',
    highlights: [
      'System-wide Win32 RawInput counts across tabs and applications',
      'Separate Active, Idle (5m default threshold), and Unclassified classification',
      'Unavailable or suspended intervals never penalized as idle',
    ],
    icon: ShieldCheck,
  },
  {
    code: '04',
    title: 'Laptop Hardware & System Telemetry',
    subtitle: 'Real OS Readings · Explicit Capability Status',
    description:
      'Collects device hostname, model, Windows edition, CPU/RAM load, battery percentage, AC power state, display lock/sleep state, and separate Wi-Fi/Ethernet/Internet/Backend health.',
    highlights: [
      'Physical adapter filtering avoids virtual Hyper-V/WSL false positives',
      'Distinguishes screen lock, display sleep, and system suspend',
      'Displays N/A or UNAVAILABLE transparently on API/hardware gaps',
    ],
    icon: Cpu,
  },
  {
    code: '05',
    title: 'Explicit Break Management & Recovery',
    subtitle: 'Single Open Break Rule · Auditable Closures',
    description:
      'Employees can start and end multiple sequential breaks per shift. Break time is strictly isolated from net working time and active/idle calculations.',
    highlights: [
      'Enforces single active break invariant per open session',
      'Interrupted break recovery flagged cleanly for administrative review',
      'Dedicated break timeline entries with exact duration math',
    ],
    icon: Coffee,
  },
  {
    code: '06',
    title: 'Offline Queue & Idempotent Synchronization',
    subtitle: 'SQLite / Local Disk Vault · Sequence Deduplication',
    description:
      'When network connectivity drops, desktop collectors buffer activity buckets locally with sequence numbers and flush idempotently when the backend returns.',
    highlights: [
      'Sequence-keyed deduplication prevents duplicate counts on retries',
      'Pending vs synced backlog telemetry visible on device & session panels',
      'Sync gaps flagged honestly rather than misclassified as idle time',
    ],
    icon: WifiOff,
  },
  {
    code: '07',
    title: '7-Page Session PDF & CSV Exports',
    subtitle: 'Shared Calculation Engine · Formula-Safe CSVs',
    description:
      'Every daily summary, employee analytics chart, CSV download, and 7-page session intelligence PDF executes through one trusted server-side AttendanceCalculationService.',
    highlights: [
      'Live ongoing snapshot PDFs clearly stamped SNAPSHOT / IN PROGRESS',
      '7 structured pages covering overview, attendance, activity, timeline, hardware, sync & audit',
      'CSV cells hardened against spreadsheet formula injection',
    ],
    icon: FileText,
  },
  {
    code: '08',
    title: 'Role-Isolated Administration & Auditing',
    subtitle: 'Strict RBAC · Non-Destructive Audit History',
    description:
      'Separates the Administrator Workforce Portal from Employee Self-Service routes with Argon2id hashing, HTTP-only SameSite cookies, and comprehensive audit logs.',
    highlights: [
      'Admins manage onboarding invitations, live monitoring, devices & corrections',
      'Employees inspect strictly their own attendance, devices, notifications & exports',
      'Zero public admin self-registration — provisioned invitations only',
    ],
    icon: Users,
  },
];

const WORKFLOW_STEPS = [
  { step: '01', actor: 'Admin', title: 'Creates Employee Account & Targets' },
  { step: '02', actor: 'Backend', title: 'Generates Signed Single-Use Invitation' },
  { step: '03', actor: 'Employee', title: 'Accepts Invitation & Sets Password' },
  { step: '04', actor: 'Auth', title: 'Authenticates via Argon2id + RBAC' },
  { step: '05', actor: 'Desktop', title: 'Registers Approved Laptop Device' },
  { step: '06', actor: 'Policy', title: 'Acknowledges Privacy Disclosure' },
  { step: '07', actor: 'Session', title: 'Starts Authoritative UTC Work Session' },
  { step: '08', actor: 'Agent', title: 'Aggregates 60s Input & OS State' },
  { step: '09', actor: 'Sync', title: 'Reconciles Online & Offline Queues' },
  { step: '10', actor: 'Portals', title: 'Inspects Reports & 7-Page PDFs' },
];

const STACK_PRIVACY_TILES = [
  {
    id: 'stack-nest',
    category: 'CORE API',
    label: 'NestJS + TypeScript',
    detail:
      'Modular REST & WebSocket server hosting central RBAC guards, attendance state transactions, and Zod validation pipelines.',
  },
  {
    id: 'stack-pg',
    category: 'LEDGER',
    label: 'PostgreSQL 17 + Prisma',
    detail:
      'Single centralized database storing UTC session ledgers, 60-second telemetry buckets, correction approvals, and immutable audit logs.',
  },
  {
    id: 'stack-tauri',
    category: 'DESKTOP',
    label: 'Tauri 2 + Rust Win32',
    detail:
      'Native Windows collector measuring system-wide keyboard/mouse aggregates, display lock/sleep, AC battery power, and physical network status.',
  },
  {
    id: 'stack-next',
    category: 'WEB UI',
    label: 'Next.js 15 App Router',
    detail:
      'Unified frontend powering public governance documentation, strict Administrator Operations (/admin/*), and Employee Self-Service (/employee/*).',
  },
  {
    id: 'priv-agg',
    category: 'PRIVACY RULE',
    label: 'Aggregate Counts Only',
    detail:
      'Counts interaction totals per 60-second bucket across active shifts. Typed characters, passwords, and raw keystrokes are never stored.',
  },
  {
    id: 'priv-noscreen',
    category: 'ZERO SURVEILLANCE',
    label: 'No Screenshots or Video',
    detail:
      'Screen captures, continuous video recordings, webcam feeds, and microphone audio capture are architecturally excluded from Tekzow SRS V1.0.',
  },
  {
    id: 'priv-nocursor',
    category: 'ZERO SURVEILLANCE',
    label: 'No Cursor Paths or URLs',
    detail:
      'Clipboard text, browser page DOM contents, private chats, and cursor X/Y pixel trajectories are strictly never recorded.',
  },
  {
    id: 'priv-rbac',
    category: 'SECURITY',
    label: 'Argon2id · HTTP-Only RBAC',
    detail:
      'Passwords use Argon2id hashing; web auth relies on HTTP-only SameSite cookies and employee routes always resolve ownership server-side.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Does Tekzow record screenshots, webcam feeds, or typed characters?',
    a: 'No. Tekzow explicitly prohibits screenshots, screen recording, webcam/microphone monitoring, typed characters, passwords, key sequences, clipboard contents, browser content, and cursor coordinate tracking.',
  },
  {
    q: 'How is employee keyboard & mouse activity tracked across tabs cleanly?',
    a: 'During an explicitly clocked-in work session on Windows, Tekzow uses a native OS collector to aggregate interaction volume per 60-second bucket across all active applications without ever reading what you type.',
  },
  {
    q: 'Can employees self-register for administrator access?',
    a: 'No. Public administrator registration is disabled by security policy. Employees onboard only through signed, expiring invitations issued by an authorized organization administrator.',
  },
  {
    q: 'How do laptop sleep, screen lock, or offline disconnects affect time?',
    a: 'Intervals without reliable monitoring input due to sleep, shutdown, permission issues, or network interruption are classified honestly as Unclassified rather than inaccurately labeled active or penalized as idle.',
  },
];

export function PreDashboardLanding() {
  const [slideIdx, setSlideIdx] = useState(0);
  const [tileIdx, setTileIdx] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [showWorkflowDrawer, setShowWorkflowDrawer] = useState(false);
  const [showMobileDetails, setShowMobileDetails] = useState(false);

  const currentCapability = PLATFORM_CAPABILITIES[slideIdx];
  const CapIcon = currentCapability.icon;
  const activeTile = STACK_PRIVACY_TILES[tileIdx];

  return (
    <div className="tekzow-grid-paper min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] selection:bg-[#2563EB] selection:text-white">
      <PublicNavbar />

      {/* 1. RETRO PIXEL HERO (VICTOR.DEV + PixelFolio Inspired) */}
      <section className="relative overflow-hidden border-b-2 border-[var(--border-subtle)] py-8 sm:py-14 md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-8">
          {/* Top Chip Pill */}
          <div className="flex justify-center">
            <div className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-semibold tracking-wider text-[9px] sm:text-[10px] uppercase tracking-[0.12em] sm:tracking-[0.16em] text-[var(--text-primary)] shadow-sm text-center">
              <span className="h-2 w-2 shrink-0 bg-[#2563EB]" />
              <span>WINDOWS DESKTOP · NEXT.JS · POSTGRESQL 17</span>
            </div>
          </div>

          {/* Floating Tilted Sticker Tags (Desktop) */}
          <div className="relative mx-auto mt-6 md:mt-10 max-w-4xl">
            <div className="hidden md:flex justify-between items-center mb-3 px-4">
              <span className="-rotate-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-3 py-1 font-semibold tracking-wider text-[10px] text-[var(--text-primary)] shadow-sm">
                ★ REAL TELEMETRY
              </span>
              <span className="rotate-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#FBCFE8] px-3 py-1 font-semibold tracking-wider text-[10px] text-[var(--text-primary)] shadow-sm">
                ♥ UTC · ASIA/KOLKATA
              </span>
            </div>

            {/* Cyan Pixel Targeting Brackets framing Headline */}
            <div className="relative px-4 sm:px-10 py-6 text-center">
              <span className="hidden sm:block absolute top-0 left-0 h-5 w-5 border-t-4 border-l-4 border-[#00E5FF]" />
              <span className="hidden sm:block absolute top-0 right-0 h-5 w-5 border-t-4 border-r-4 border-[#00E5FF]" />
              <span className="hidden sm:block absolute bottom-0 left-0 h-5 w-5 border-b-4 border-l-4 border-[#00E5FF]" />
              <span className="hidden sm:block absolute bottom-0 right-0 h-5 w-5 border-b-4 border-r-4 border-[#00E5FF]" />

              <div className="font-semibold tracking-wider text-[11px] uppercase tracking-[0.2em] text-[var(--text-secondary)]">
                TEKZOW WORKFORCE OPERATING SYSTEM
              </div>

              <h1 className="mt-3 sm:mt-4 font-display text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.08] text-[var(--text-primary)]">
                Understand Work.{' '}
                <span className="text-[#2563EB] drop-shadow-sm">Manage Time.</span>{' '}
                Build Accountability.
              </h1>

              <p className="mx-auto mt-4 sm:mt-5 max-w-2xl text-sm sm:text-base leading-relaxed text-[var(--text-secondary)]">
                Real-time employee attendance, native Windows RawInput interaction aggregates,
                hardware telemetry, and strict Admin vs Employee portals backed by one authoritative
                PostgreSQL ledger.
              </p>

              {/* Bottom Hero Tilted Chip + Buttons */}
              <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5 sm:gap-3">
                <a
                  href="#cartridges"
                  className="inline-flex h-11 sm:h-12 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] px-6 font-semibold tracking-wider text-[11px] uppercase tracking-wider text-white shadow-sm transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5"
                >
                  <span>Browse Portals</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
                <Link
                  href="/admin/login"
                  className="inline-flex h-11 sm:h-12 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[var(--text-primary)] shadow-sm hover:bg-[var(--bg-elevated)]"
                >
                  <span>Admin Console</span>
                </Link>
                <Link
                  href="/employee/login"
                  className="inline-flex h-11 sm:h-12 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#FACC15] px-5 font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[var(--text-primary)] shadow-sm hover:-translate-x-0.5 hover:-translate-y-0.5 transition-transform"
                >
                  <span>Employee Hub</span>
                </Link>
              </div>
            </div>

            <div className="hidden md:flex justify-between items-center mt-2 px-4">
              <span className="-rotate-1 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#BBF7D0] px-3 py-1 font-semibold tracking-wider text-[10px] text-[var(--text-primary)] shadow-sm">
                🪙 8 CORE SUBSYSTEMS
              </span>
              <span className="rotate-1 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-semibold tracking-wider text-[10px] text-[var(--text-primary)] shadow-sm">
                ● ZERO SCREENSHOTS
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 01 SELECT CARTRIDGE — THREE DISTINCT VISUAL WORLDS (PixelFolio Video 1 Exact Model) */}
      <section id="cartridges" className="border-b-2 border-[var(--border-subtle)] py-10 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2">
                <span className="rounded border border-[var(--border-subtle)] bg-[#FACC15] px-2 py-0.5 font-semibold tracking-wider text-[10px] font-bold text-[var(--text-primary)] shadow-sm">
                  01
                </span>
                <span className="font-semibold tracking-wider text-[11px] uppercase tracking-[0.18em] text-[#2563EB]">
                  SELECT CARTRIDGE
                </span>
              </div>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                Three Distinct Portal Experiences
              </h2>
            </div>
            <p className="font-mono text-xs text-[var(--text-secondary)]">
              Single PostgreSQL Truth · Role-Isolated RBAC · Light &amp; Dark Modes
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {/* Edition 01: Admin Colorful Arcade */}
            <div className="flex flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
              <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#FACC15]" />
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
                </div>
                <span className="font-semibold tracking-wider text-[9px] text-[var(--text-muted)]">EDITION 01</span>
                <span className="font-mono text-[10px] font-bold text-[#2563EB]">#2563EB</span>
              </div>
              <div className="tekzow-grid-paper border-b-2 border-[var(--border-subtle)] bg-[#efe8ff] p-5 text-[var(--text-primary)]">
                <div className="font-semibold tracking-wider text-[9px] uppercase tracking-[0.16em] text-[#2563EB]">
                  ROLE: ADMIN
                </div>
                <h3 className="mt-1.5 font-display text-xl font-bold">Admin Operations</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#3f3f46]">
                  Live workforce monitoring, invitation provisioning, device revocation, correction
                  reviews &amp; audit logs.
                </p>
              </div>
              <div className="flex flex-1 flex-col justify-between p-4 gap-4">
                <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                  13 Admin Modules · Full Export Engine
                </div>
                <Link
                  href="/admin/login"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] font-semibold tracking-wider text-[10px] uppercase text-white shadow-sm hover:-translate-x-0.5 hover:-translate-y-0.5 transition-transform"
                >
                  <span>Launch Admin Portal</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Edition 02: Employee Handheld Olive */}
            <div className="flex flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
              <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#1A2E05]" />
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#365314]" />
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-emerald-50 dark:bg-emerald-500/15" />
                </div>
                <span className="font-semibold tracking-wider text-[9px] text-[var(--text-muted)]">EDITION 02</span>
                <span className="font-mono text-[10px] font-bold text-[#365314]">#8BAC0F</span>
              </div>
              <div className="tekzow-grid-paper border-b-2 border-[var(--border-subtle)] bg-emerald-50 dark:bg-emerald-500/15 p-5 text-[#1A2E05]">
                <div className="font-semibold tracking-wider text-[9px] uppercase tracking-[0.16em] text-[#365314]">
                  ROLE: EMPLOYEE
                </div>
                <h3 className="mt-1.5 font-display text-xl font-bold">Employee Self-Service</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#1A2E05]/80">
                  Hand-held LCD work session console, breaks, 7-page session reports, laptop health
                  &amp; privacy controls.
                </p>
              </div>
              <div className="flex flex-1 flex-col justify-between p-4 gap-4">
                <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                  11 Employee Screens · Strict Isolation
                </div>
                <Link
                  href="/employee/login"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[#FACC15] font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:-translate-x-0.5 hover:-translate-y-0.5 transition-transform"
                >
                  <span>Launch Employee Portal</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Edition 03: Cyber Native Desktop */}
            <div className="flex flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
              <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
                  <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#16A34A]" />
                </div>
                <span className="font-semibold tracking-wider text-[9px] text-[var(--text-muted)]">EDITION 03</span>
                <span className="font-mono text-[10px] font-bold text-[#0891b2]">#00E5FF</span>
              </div>
              <div className="border-b-2 border-[var(--border-subtle)] bg-[#080b16] p-5 text-white">
                <div className="font-semibold tracking-wider text-[9px] uppercase tracking-[0.16em] text-[#00E5FF]">
                  WIN32 + TAURI 2
                </div>
                <h3 className="mt-1.5 font-display text-xl font-bold">Native Hardware Agent</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  Real Windows RawInput aggregate counters, screen lock/sleep, AC power, Wi-Fi &amp;
                  offline queue recovery.
                </p>
              </div>
              <div className="flex flex-1 flex-col justify-between p-4 gap-4">
                <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                  60s Buckets · Zero Content Capture
                </div>
                <Link
                  href="/security"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-[var(--bg-elevated)]"
                >
                  <span>Inspect Security Model</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Mobile Expand Toggle for Architecture, Telemetry & FAQ */}
      <div className="md:hidden border-b-2 border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 text-center">
        <button
          type="button"
          onClick={() => setShowMobileDetails((v) => !v)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5 font-semibold tracking-wider text-[10px] uppercase tracking-wider text-[var(--text-primary)] shadow-sm cursor-pointer"
        >
          <span>{showMobileDetails ? 'Hide Architecture & FAQ' : 'Explore Architecture, Telemetry & FAQ'}</span>
          <ChevronDown className={`h-4 w-4 transition-transform ${showMobileDetails ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <div className={showMobileDetails ? 'block' : 'hidden md:block'}>
      {/* 3. INTERACTIVE PLATFORM CAPABILITIES WINDOW (Preserves Next/Previous Capability Test Selectors) */}
      <section className="border-b-2 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-10 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2">
                <span className="rounded border border-[var(--border-subtle)] bg-[#00E5FF] px-2 py-0.5 font-semibold tracking-wider text-[10px] font-bold text-[var(--text-primary)] shadow-sm">
                  02
                </span>
                <span className="font-semibold tracking-wider text-[11px] uppercase tracking-[0.18em] text-[#2563EB]">
                  PLATFORM ARCHITECTURE
                </span>
              </div>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                Eight Integrated Core Subsystems
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous capability"
                onClick={() =>
                  setSlideIdx((prev) => (prev === 0 ? PLATFORM_CAPABILITIES.length - 1 : prev - 1))
                }
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-semibold tracking-wider text-[10px] text-[var(--text-primary)] tabular-nums">
                {currentCapability.code} / 08
              </span>
              <button
                type="button"
                aria-label="Next capability"
                onClick={() => setSlideIdx((prev) => (prev + 1) % PLATFORM_CAPABILITIES.length)}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-8 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] shadow-sm">
            <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-2.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#FACC15]" />
                <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
                <span className="ml-2 font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
                  SUBSYSTEM://{currentCapability.code}.SYS
                </span>
              </div>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                {currentCapability.subtitle}
              </span>
            </div>

            <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-12 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[#2563EB] text-white shadow-sm">
                  <CapIcon className="h-6 w-6" />
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  {currentCapability.title}
                </h3>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {currentCapability.description}
                </p>
                <div className="space-y-2 pt-2">
                  {currentCapability.highlights.map((h) => (
                    <div
                      key={h}
                      className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]"
                    >
                      <Check className="h-4 w-4 shrink-0 text-[#059669]" />
                      <span>{h}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="hidden sm:grid lg:col-span-5 grid-cols-2 gap-2.5">
                {PLATFORM_CAPABILITIES.map((cap, idx) => (
                  <button
                    key={cap.code}
                    type="button"
                    onClick={() => setSlideIdx(idx)}
                    className={`rounded-lg border-2 p-3 text-left transition-all cursor-pointer ${
                      idx === slideIdx
                        ? 'border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 text-[var(--text-primary)] shadow-sm'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <div className="font-semibold tracking-wider text-[9px] text-[#2563EB]">{cap.code}</div>
                    <div className="mt-1 text-xs font-bold line-clamp-2">{cap.title}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. PICK A POWER-UP / HARDWARE & PRIVACY MATRIX (VICTOR.DEV Controller Section) */}
      <section className="border-b-2 border-[var(--border-subtle)] py-10 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <span className="rounded border border-[var(--border-subtle)] bg-[#FBCFE8] px-3 py-1 font-semibold tracking-wider text-[10px] text-[var(--text-primary)] shadow-sm">
              03 · TELEMETRY &amp; PRIVACY POWER-UPS
            </span>
            <h2 className="mt-4 font-semibold tracking-wider text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              Pick a Telemetry Layer
            </h2>
            <p className="mt-2 text-xs font-mono text-[var(--text-secondary)]">
              Tap the controller buttons or any card to inspect strict SRS compliance rules
            </p>
          </div>

          <div className="mt-10 grid gap-8 lg:grid-cols-12 items-center">
            {/* Pixel Controller Widget */}
            <div className="lg:col-span-5 mx-auto w-full max-w-[380px] rounded-2xl border border-[var(--border-subtle)] bg-[#f5f3eb] p-5 shadow-sm">
              <div className="rounded-xl border-4 border-[#00E5FF] bg-[#ffffff] p-4 shadow-[inset_0_0_0_2px_#0a0a0a]">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[#16A34A] p-4 text-[#0F380F]">
                  <div className="flex items-center justify-between font-semibold tracking-wider text-[9px]">
                    <span>{activeTile.category}</span>
                    <span>
                      0{tileIdx + 1}/0{STACK_PRIVACY_TILES.length}
                    </span>
                  </div>
                  <div className="mt-3 font-semibold tracking-wider text-sm font-bold">{activeTile.label}</div>
                  <p className="mt-2 text-xs font-medium leading-relaxed">{activeTile.detail}</p>
                </div>

                <div className="mt-4 flex items-center justify-between px-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Previous power-up"
                      onClick={() =>
                        setTileIdx((prev) =>
                          prev === 0 ? STACK_PRIVACY_TILES.length - 1 : prev - 1,
                        )
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[#18181b] text-white shadow-sm cursor-pointer"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      aria-label="Next power-up"
                      onClick={() => setTileIdx((prev) => (prev + 1) % STACK_PRIVACY_TILES.length)}
                      className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[#18181b] text-white shadow-sm cursor-pointer"
                    >
                      ▶
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTileIdx((prev) => (prev + 1) % STACK_PRIVACY_TILES.length)}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#FACC15] font-semibold tracking-wider text-[10px] text-[var(--text-primary)] shadow-sm cursor-pointer"
                    >
                      B
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTileIdx((prev) =>
                          prev === 0 ? STACK_PRIVACY_TILES.length - 1 : prev - 1,
                        )
                      }
                      className="-mt-3 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#DC2626] font-semibold tracking-wider text-[10px] text-white shadow-sm cursor-pointer"
                    >
                      A
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Tile Selector Grid */}
            <div className="hidden sm:grid lg:col-span-7 gap-3 sm:grid-cols-2">
              {STACK_PRIVACY_TILES.map((tile, idx) => (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => setTileIdx(idx)}
                  className={`rounded-xl border-2 p-4 text-left transition-all cursor-pointer ${
                    idx === tileIdx
                      ? 'border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 text-[var(--text-primary)] shadow-sm'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="font-semibold tracking-wider text-[9px] text-[#2563EB]">{tile.category}</div>
                  <div className="mt-1 font-display text-sm font-bold">{tile.label}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 5. EXPLORE ALL INNER PAGES MAP + 10-STEP WORKFLOW */}
      <section className="border-b-2 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-10 md:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-8 space-y-8">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded border border-[var(--border-subtle)] bg-[#FACC15] px-2 py-0.5 font-semibold tracking-wider text-[9px] text-[var(--text-primary)]">
                    MAP
                  </span>
                  <span className="font-semibold tracking-wider text-[10px] text-[#2563EB]">
                    COMPLETE TEKZOW SYSTEM DIRECTORY
                  </span>
                </div>
                <h2 className="mt-2 font-display text-2xl font-bold text-[var(--text-primary)]">
                  Explore Any Portal or Specification Directly
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowWorkflowDrawer((v) => !v)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showWorkflowDrawer ? 'Hide 10-Step Pipeline' : 'Show 10-Step Pipeline'}
              </button>
            </div>

            {showWorkflowDrawer && (
              <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-5 border-t-2 border-[var(--border-subtle)] pt-5">
                {WORKFLOW_STEPS.map((s) => (
                  <div
                    key={s.step}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                  >
                    <div className="font-semibold tracking-wider text-[9px] text-[#2563EB]">
                      {s.step} · {s.actor}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--text-primary)]">
                      {s.title}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
              {[
                ['Features Matrix', '/features'],
                ['How It Works', '/how-it-works'],
                ['Security & Privacy', '/security'],
                ['About Architecture', '/about'],
                ['Admin Login', '/admin/login'],
                ['Employee Login', '/employee/login'],
                ['Accept Invitation', '/accept-invitation'],
                ['Contact Walkthrough', '/contact'],
              ].map(([label, href]) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{label}</span>
                  <span>↗</span>
                </Link>
              ))}
            </div>
          </div>

          {/* 6. FAQ + CONTACT INQUIRY FORM */}
          <div className="grid gap-8 lg:grid-cols-12 items-start">
            <div className="lg:col-span-6 space-y-3">
              <div className="font-semibold tracking-wider text-[10px] uppercase tracking-[0.16em] text-[#2563EB]">
                FAQ · TELEMETRY POLICY
              </div>
              <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                Frequently Asked Architecture Questions
              </h2>
              <div className="space-y-2.5 pt-2">
                {FAQ_ITEMS.map((item, idx) => {
                  const open = openFaq === idx;
                  return (
                    <div
                      key={item.q}
                      className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaq(open ? null : idx)}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-bold text-[var(--text-primary)] cursor-pointer"
                      >
                        <span>{item.q}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 transition-transform ${
                            open ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {open && (
                        <div className="border-t-2 border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-6 shadow-sm">
              <div className="font-semibold tracking-wider text-[10px] uppercase tracking-[0.16em] text-[#2563EB]">
                DEPLOYMENT INQUIRY · POSTGRESQL
              </div>
              <h3 className="mt-1 font-display text-xl font-bold text-[var(--text-primary)]">
                Request Architecture Walkthrough
              </h3>
              <p className="mt-1 mb-4 text-xs text-[var(--text-secondary)]">
                Submissions save directly into PostgreSQL via POST /api/public/inquiries.
              </p>
              <ContactInquiryForm />
            </div>
          </div>
        </div>
      </section>
      </div>

      <PublicFooter />
    </div>
  );
}
