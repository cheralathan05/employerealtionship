'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthUser } from '@tekzow/shared';
import {
  ArrowRight,
  Award,
  BarChart3,
  Clock,
  Compass,
  LayoutGrid,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';

interface StorySlide {
  id: string;
  tag: string;
  worldLabel: string;
  heading: string;
  description: string;
  supporting: string;
  accentHex: string;
  skyClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_SLIDES: StorySlide[] = [
  {
    id: 'admin-welcome',
    tag: 'SCREEN 01 · WORKFORCE OVERVIEW',
    worldLabel: 'Workforce Overview',
    heading: 'Your Workforce. One Clear Picture.',
    description:
      'Welcome to Tekzow. Bring your entire workforce into one organized workspace. Understand attendance, working hours, and workforce activity through one centralized platform.',
    supporting: "Everything you need to understand your team's working day, all in one place.",
    accentHex: '#2563EB',
    skyClass: 'from-[#ede9fe] via-[#ddd6fe] to-[#c4b5fd]',
    icon: LayoutGrid,
  },
  {
    id: 'admin-team',
    tag: 'SCREEN 02 · CONNECTED TEAMS',
    worldLabel: 'Team Directory',
    heading: 'Every Employee. One Connected Workspace.',
    description:
      'Create employee accounts, manage access, and organize your workforce from a centralized administration experience.',
    supporting: 'Manage your team with clear access controls and reliable employee records.',
    accentHex: '#00E5FF',
    skyClass: 'from-[#ecfeff] via-[#cffafe] to-[#a5f3fc]',
    icon: Users,
  },
  {
    id: 'admin-attendance',
    tag: 'SCREEN 03 · LIVE ATTENDANCE',
    worldLabel: 'Live Attendance',
    heading: 'Know Who Is Working. At a Glance.',
    description:
      'Get a real-time overview of employee work sessions, attendance, breaks, and availability.',
    supporting:
      'Understand who has started work, who is on break, and who has completed their working day.',
    accentHex: '#FACC15',
    skyClass: 'from-[#fefce8] via-[#fef08a] to-[#fde047]',
    icon: Clock,
  },
  {
    id: 'admin-hours',
    tag: 'SCREEN 04 · HOURS & CLARITY',
    worldLabel: 'Time & Clarity',
    heading: 'Turn Working Hours Into Clarity.',
    description:
      'Review working time, break duration, active time, and idle time through structured employee summaries.',
    supporting: 'Make decisions based on recorded information, not assumptions.',
    accentHex: '#FF2A7A',
    skyClass: 'from-[#fdf2f8] via-[#fbcfe8] to-[#f9a8d4]',
    icon: BarChart3,
  },
  {
    id: 'admin-insights',
    tag: 'SCREEN 05 · WORKFORCE OS INSIGHTS',
    worldLabel: 'Bigger Picture',
    heading: 'See the Bigger Picture.',
    description:
      'Explore daily workforce trends, performance frameworks, transparent rankings, bonus approvals, SOP compliance, and team collaboration in one connected OS.',
    supporting:
      'Lead transparently with factual insights, fair evaluations, and zero invasive guesswork.',
    accentHex: '#8BAC0F',
    skyClass: 'from-[#f7fee7] via-[#d9f99d] to-[#bef264]',
    icon: Compass,
  },
];

const EMPLOYEE_SLIDES: StorySlide[] = [
  {
    id: 'emp-welcome',
    tag: 'SCREEN 01 · MY HUB',
    worldLabel: 'My Workspace',
    heading: 'Your Workday. Transparent & Yours.',
    description:
      'Welcome to Tekzow Self-Service. Track your clocked-in sessions, breaks, goals, and achievements from one calm personal hub.',
    supporting: 'Built for clarity and trust—always showing what is recorded and why.',
    accentHex: '#8BAC0F',
    skyClass: 'from-[#f7fee7] via-[#dce8b2] to-[#bef264]',
    icon: Compass,
  },
  {
    id: 'emp-privacy',
    tag: 'SCREEN 02 · SESSIONS & PRIVACY',
    worldLabel: 'Privacy Boundaries',
    heading: 'Explicit Sessions. Strict Privacy.',
    description:
      'Start your shift deliberately, log breaks cleanly, and view aggregate 60-second interaction totals without invasive capture.',
    supporting: 'Zero screenshots, zero keystroke logging, zero cursor paths—ever.',
    accentHex: '#00E5FF',
    skyClass: 'from-[#ecfeff] via-[#cffafe] to-[#a5f3fc]',
    icon: ShieldCheck,
  },
  {
    id: 'emp-performance',
    tag: 'SCREEN 03 · FAIR GROWTH',
    worldLabel: 'Clear Criteria',
    heading: 'Understand How You Grow.',
    description:
      'Inspect role-specific evaluation criteria, complete self-assessments, and check category ranking eligibility clearly.',
    supporting:
      'Rankings and evaluations use documented deliverables—never raw keyboard or mouse counts.',
    accentHex: '#2563EB',
    skyClass: 'from-[#ede9fe] via-[#ddd6fe] to-[#c4b5fd]',
    icon: BarChart3,
  },
  {
    id: 'emp-rewards',
    tag: 'SCREEN 04 · GOALS, SOPS & AWARDS',
    worldLabel: 'Milestones & Rewards',
    heading: 'Milestones, Awards & Clear Guidance.',
    description:
      'Track milestone goals, acknowledge versioned SOPs, verify learning certificates, and view published recognition & bonuses.',
    supporting: 'Every milestone badge and bonus explanation stays verifiable in your history.',
    accentHex: '#FACC15',
    skyClass: 'from-[#fefce8] via-[#fef08a] to-[#fde047]',
    icon: Award,
  },
  {
    id: 'emp-connect',
    tag: 'SCREEN 05 · MANAGEMENT CONNECTION',
    worldLabel: 'Connected Support',
    heading: 'Direct Support. Always Connected.',
    description:
      'Message your reporting manager directly, raise support requests, and export 7-page session reports anytime.',
    supporting: 'Step into your Employee Hub and start a focused, transparent workday.',
    accentHex: '#FF2A7A',
    skyClass: 'from-[#fdf2f8] via-[#fbcfe8] to-[#f9a8d4]',
    icon: Sparkles,
  },
];

type StoryStage = 'intro' | 'cockpit' | 'detail';

const INTRO_DURATION_MS = 1000;
const SLIDE_DURATION_MS = 2200;

export function StorytellingExperience({ roleMode }: { roleMode: 'ADMIN' | 'EMPLOYEE' }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<StoryStage>('intro');
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [entering, setEntering] = useState(false);
  const [stepProgressPct, setStepProgressPct] = useState(0);
  const finishedRef = useRef(false);

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<AuthUser>('/auth/me'),
    retry: (failureCount, err) => {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        return false;
      }
      return failureCount < 2;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (
      meQuery.isError &&
      meQuery.error instanceof ApiError &&
      (meQuery.error.status === 401 || meQuery.error.status === 403)
    ) {
      router.replace('/login');
      return;
    }
    if (!meQuery.data) return;
    if (roleMode === 'ADMIN' && meQuery.data.role === 'EMPLOYEE') {
      router.replace('/onboarding/employee');
    } else if (roleMode === 'EMPLOYEE' && meQuery.data.role !== 'EMPLOYEE') {
      router.replace('/onboarding/admin');
    }
  }, [meQuery.isError, meQuery.error, meQuery.data, roleMode, router]);

  const slides = roleMode === 'ADMIN' ? ADMIN_SLIDES : EMPLOYEE_SLIDES;
  const activeSlide = slides[activeIdx];
  const destination = roleMode === 'ADMIN' ? '/dashboard' : '/employee';
  const hasSessionUser = Boolean(meQuery.data);
  const userId = meQuery.data?.id;

  useEffect(() => {
    if (hasSessionUser) {
      router.prefetch(destination);
    }
  }, [hasSessionUser, destination, router]);

  const finishStory = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setEntering(true);
    setStepProgressPct(100);
    if (typeof window !== 'undefined' && userId) {
      try {
        window.sessionStorage.setItem(`tekzow_story_seen_${userId}`, '1');
      } catch {}
    }
    try {
      await apiFetch('/auth/onboarding/complete', { method: 'POST' });
    } catch {
      // ignore and still navigate to role portal
    }
    await queryClient.invalidateQueries({ queryKey: ['auth-me'] }).catch(() => undefined);
    router.replace(destination);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (window.location.pathname.startsWith('/onboarding')) {
          window.location.assign(destination);
        }
      }, 700);
    }
  }, [destination, queryClient, router, userId]);

  // Automatic progression: Intro -> Screen 1 -> 2 -> 3 -> 4 -> 5 -> Auto-Enter Portal
  useEffect(() => {
    if (!hasSessionUser || paused || entering) return;
    const duration = stage === 'intro' ? INTRO_DURATION_MS : SLIDE_DURATION_MS;
    const tickMs = 50;
    const startedAt = Date.now();
    setStepProgressPct(0);

    const intervalId = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.min(100, (elapsed / duration) * 100);
      setStepProgressPct(pct);

      if (elapsed >= duration) {
        window.clearInterval(intervalId);
        if (stage === 'intro') {
          setActiveIdx(0);
          setStage('cockpit');
        } else if (activeIdx < slides.length - 1) {
          setActiveIdx((prev) => prev + 1);
        } else {
          void finishStory();
        }
      }
    }, tickMs);

    return () => window.clearInterval(intervalId);
  }, [hasSessionUser, paused, entering, stage, activeIdx, slides.length, finishStory]);

  if (meQuery.isLoading || !meQuery.data) {
    return (
      <div className="tekzow-grid-paper flex h-screen w-full items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-white px-6 py-4 font-semibold tracking-wider text-xs shadow-sm">
          LOADING STORYTELLING...
        </div>
      </div>
    );
  }

  return (
    <div className="tekzow-grid-paper relative flex h-screen w-full flex-col justify-between overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] select-none">
      {/* Top Retro Pixel Header Chrome */}
      <header className="relative z-20 flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 sm:px-8 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] shadow-sm ${
              roleMode === 'ADMIN' ? 'bg-[#2563EB] text-white' : 'bg-[#16A34A] text-[var(--text-primary)]'
            }`}
          >
            <span className="font-semibold tracking-wider text-[11px] font-bold">TZ</span>
          </div>
          <div>
            <div className="font-semibold tracking-wider text-[11px] font-bold tracking-wider">
              {roleMode === 'ADMIN' ? 'TEKZOW · OWNER CONSOLE' : 'TEKZOW · EMPLOYEE HUB'}
            </div>
            <div className="font-mono text-[10px] text-[var(--text-muted)]">
              Welcome, {meQuery.data.fullName} · {meQuery.data.role}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden sm:inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-2.5 py-1 font-semibold tracking-wider text-[9px] font-bold text-[var(--text-primary)]">
            {stage === 'intro' ? 'AUTO PLAYING...' : `AUTO STORY 0${activeIdx + 1}/05`}
          </span>
          {stage !== 'intro' && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Resume auto story' : 'Pause auto story'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-semibold tracking-wider text-[9px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)] cursor-pointer"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={finishStory}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] shadow-sm hover:bg-amber-50 dark:bg-amber-500/15 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span>Skip</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Full-Screen Auto-Playing Storytelling Stage */}
      <main className="relative flex-1 overflow-hidden flex items-center justify-center px-4 sm:px-8 py-4">
        {/* STAGE 1: INTRO LAUNCHPAD (auto-transitions cleanly in 1.4s) */}
        {stage === 'intro' && (
          <div className="animate-panel-enter mx-auto flex w-full max-w-5xl flex-col items-center justify-center gap-6">
            <div className="grid w-full items-center gap-8 md:grid-cols-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10 shadow-sm">
              <div className="tekzow-grid-paper relative flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[#ede9fe] p-8">
                <span className="absolute top-3 left-3 -rotate-2 rounded border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-2.5 py-0.5 font-semibold tracking-wider text-[9px] text-[var(--text-primary)] shadow-sm">
                  ★ {roleMode === 'ADMIN' ? 'OWNER BRIEFING' : 'PLAYER BRIEFING'}
                </span>
                <svg viewBox="0 0 220 220" className="h-52 w-52">
                  <rect x="22" y="42" width="14" height="14" fill="#8BAC0F" stroke="#0a0a0a" strokeWidth="3" />
                  <rect x="180" y="54" width="12" height="24" fill="#FACC15" stroke="#0a0a0a" strokeWidth="3" />
                  <rect x="165" y="168" width="20" height="12" fill="#FF2A7A" stroke="#0a0a0a" strokeWidth="3" />
                  <circle
                    cx="110"
                    cy="112"
                    r="66"
                    fill={roleMode === 'ADMIN' ? '#2563EB' : '#8BAC0F'}
                    stroke="#0a0a0a"
                    strokeWidth="4"
                  />
                  <rect x="64" y="84" width="38" height="46" rx="8" fill="#1e1b4b" stroke="#0a0a0a" strokeWidth="3" />
                  <rect x="116" y="84" width="38" height="46" rx="8" fill="#312e81" stroke="#0a0a0a" strokeWidth="3" />
                  <rect x="70" y="92" width="10" height="18" rx="3" fill="#00E5FF" opacity="0.7" />
                  <rect x="122" y="92" width="10" height="18" rx="3" fill="#FEF08A" opacity="0.8" />
                </svg>
              </div>

              <div className="space-y-4 text-left">
                <div className="inline-flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[#FBCFE8] px-3 py-1 font-semibold tracking-wider text-[9px] uppercase text-[var(--text-primary)] shadow-sm">
                  {roleMode === 'ADMIN' ? 'ADMINISTRATOR ONBOARDING' : 'EMPLOYEE ONBOARDING'}
                </div>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                  Your Mission
                </h1>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {roleMode === 'ADMIN'
                    ? 'Entering the Owner Observatory—auto-advancing through attendance, connected teams, working hours, and workforce insights.'
                    : 'Entering your Employee Observatory—auto-advancing through your workday sessions, privacy boundaries, growth criteria, and support.'}
                </p>

                {/* Live Auto-Launch Progress Bar */}
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between font-semibold tracking-wider text-[9px] uppercase text-[var(--text-muted)]">
                    <span>Launching Observatory...</span>
                    <span>{Math.round(stepProgressPct)}%</span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <div
                      className={`h-full transition-[width] duration-75 ${
                        roleMode === 'ADMIN' ? 'bg-[#2563EB]' : 'bg-[#16A34A]'
                      }`}
                      style={{ width: `${stepProgressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STAGE 2: AUTO-ADVANCING MULTI-WINDOW OBSERVATORY COCKPIT */}
        {stage === 'cockpit' && (
          <div className="animate-panel-enter mx-auto flex h-full max-h-[540px] w-full max-w-6xl flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[#d8d3f2] p-4 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between text-[var(--text-primary)]">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 border border-[var(--border-subtle)] bg-[#DC2626]" />
                <span className="h-3 w-3 border border-[var(--border-subtle)] bg-[#FACC15]" />
                <span className="h-3 w-3 border border-[var(--border-subtle)] bg-[#00E5FF]" />
                <span className="ml-2 font-semibold tracking-wider text-[10px] uppercase">
                  OBSERVATORY DECK · {activeSlide.worldLabel}
                </span>
              </div>
              <span className="rounded border border-[var(--border-subtle)] bg-white px-2.5 py-0.5 font-semibold tracking-wider text-[9px] font-bold">
                0{activeIdx + 1} / 05
              </span>
            </div>

            <div className="relative my-3 flex flex-1 items-stretch gap-4 overflow-hidden">
              <div
                key={activeSlide.id}
                className={`animate-panel-enter flex-1 flex flex-col justify-between overflow-hidden rounded-2xl border-4 border-[var(--border-subtle)] bg-gradient-to-b ${activeSlide.skyClass} p-6 sm:p-8 text-[var(--text-primary)] shadow-sm`}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded border border-[var(--border-subtle)] bg-white px-2.5 py-1 font-semibold tracking-wider text-[9px] font-bold">
                    {activeSlide.tag}
                  </span>
                  <activeSlide.icon className="h-6 w-6 text-[var(--text-primary)]" />
                </div>

                <div className="my-auto py-3">
                  <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight leading-tight">
                    {activeSlide.heading}
                  </h2>
                  <p className="mt-2.5 max-w-2xl text-xs sm:text-sm font-medium leading-relaxed text-[#18181b]">
                    {activeSlide.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="rounded-md border border-[var(--border-subtle)] bg-white/95 px-3 py-1.5 text-xs font-semibold">
                    {activeSlide.supporting}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStage('detail')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] px-4 font-semibold tracking-wider text-xs uppercase text-white shadow-sm cursor-pointer transition-colors"
                  >
                    <span>Focus Card</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {/* Next Auto-Advancing Window Preview */}
              {(() => {
                const isLast = activeIdx === slides.length - 1;
                const nextIdx = (activeIdx + 1) % slides.length;
                const nextSlide = slides[nextIdx];
                return (
                  <button
                    type="button"
                    onClick={() => (isLast ? finishStory() : setActiveIdx(nextIdx))}
                    className={`hidden lg:flex w-[300px] shrink-0 flex-col justify-between overflow-hidden rounded-2xl border-4 border-[var(--border-subtle)] bg-gradient-to-b ${nextSlide.skyClass} p-5 text-left text-[var(--text-primary)] opacity-90 hover:opacity-100 shadow-sm cursor-pointer`}
                  >
                    <span className="w-fit rounded border border-[var(--border-subtle)] bg-white px-2 py-0.5 font-semibold tracking-wider text-[8px]">
                      {isLast ? 'FINAL STEP · PORTAL' : `UP NEXT · 0${nextIdx + 1}`}
                    </span>
                    <div>
                      <h3 className="font-display text-lg font-bold leading-snug">
                        {isLast
                          ? roleMode === 'ADMIN'
                            ? 'Entering Admin Dashboard...'
                            : 'Entering Employee Hub...'
                          : nextSlide.heading}
                      </h3>
                      <p className="mt-1.5 line-clamp-3 text-xs text-[#27272a]">
                        {isLast ? 'Redirecting automatically after final step.' : nextSlide.description}
                      </p>
                    </div>
                    <span className="font-semibold tracking-wider text-[9px] uppercase">Auto-advancing ▶</span>
                  </button>
                );
              })()}
            </div>

            {/* Automatic Multi-Segment Timeline Progress Bar */}
            <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[#2e1065] px-4 py-3 text-white">
              <div className="grid grid-cols-5 gap-2">
                {slides.map((s, idx) => {
                  const fillPct = idx < activeIdx ? 100 : idx === activeIdx ? stepProgressPct : 0;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`Jump to Screen ${idx + 1}`}
                      onClick={() => setActiveIdx(idx)}
                      className="group relative h-2.5 overflow-hidden rounded-full border border-white/40 bg-white/20 cursor-pointer"
                    >
                      <div
                        className="h-full bg-amber-50 dark:bg-amber-500/15 transition-[width] duration-75"
                        style={{ width: `${fillPct}%` }}
                      />
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] text-purple-200">
                <span>
                  {entering
                    ? roleMode === 'ADMIN'
                      ? 'Completing onboarding — entering Admin Portal automatically...'
                      : 'Completing onboarding — entering Employee Hub automatically...'
                    : paused
                      ? 'Paused — click Resume to continue'
                      : 'Auto-advancing — no manual Next needed'}
                </span>
                <span className="font-semibold tracking-wider text-[9px] text-[#FEF08A]">
                  {entering
                    ? 'ENTERING NOW...'
                    : activeIdx === slides.length - 1
                      ? roleMode === 'ADMIN'
                        ? 'AUTO-ENTERING ADMIN PORTAL...'
                        : 'AUTO-ENTERING EMPLOYEE HUB...'
                      : `STEP 0${activeIdx + 1} / 05`}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* STAGE 3: ZOOMED DEEP-DIVE CARD (Also auto-advances!) */}
        {stage === 'detail' && (
          <div className="animate-panel-enter mx-auto flex w-full max-w-2xl flex-col items-center gap-4">
            <div
              key={activeSlide.id}
              className="w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm"
            >
              <div
                className={`relative border-b-2 border-[var(--border-subtle)] bg-gradient-to-br ${activeSlide.skyClass} px-6 py-5 text-[var(--text-primary)]`}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded border border-[var(--border-subtle)] bg-white px-2.5 py-0.5 font-semibold tracking-wider text-[9px] font-bold">
                    {activeSlide.tag}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStage('cockpit')}
                    className="rounded border border-[var(--border-subtle)] bg-white px-2.5 py-0.5 font-semibold tracking-wider text-[9px] font-bold hover:bg-amber-50 dark:bg-amber-500/15 cursor-pointer"
                  >
                    Cockpit View
                  </button>
                </div>

                <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-white/90 px-5 py-3.5 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-white"
                      style={{ backgroundColor: activeSlide.accentHex }}
                    >
                      <activeSlide.icon className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="font-semibold tracking-wider text-[10px] uppercase text-[#52525b]">
                        {activeSlide.worldLabel}
                      </div>
                      <div className="font-mono text-xs font-bold text-[var(--text-primary)]">
                        {roleMode === 'ADMIN' ? 'Owner Operations' : 'Employee Self-Service'}
                      </div>
                    </div>
                  </div>
                  <span className="font-semibold tracking-wider text-base font-bold text-[var(--text-primary)]">
                    0{activeIdx + 1}/05
                  </span>
                </div>
              </div>

              <div className="p-6 text-center space-y-3">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  {activeSlide.heading}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {activeSlide.description}
                </p>
                <div className="mx-auto max-w-lg rounded-lg border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 px-4 py-2 text-xs font-semibold text-[var(--text-primary)]">
                  {activeSlide.supporting}
                </div>

                <div className="pt-2 space-y-1.5">
                  <div className="h-2.5 w-full overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <div
                      className={`h-full transition-[width] duration-75 ${
                        roleMode === 'ADMIN' ? 'bg-[#2563EB]' : 'bg-[#16A34A]'
                      }`}
                      style={{ width: `${stepProgressPct}%` }}
                    />
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    Auto-advancing to{' '}
                    {activeIdx < slides.length - 1 ? `Screen 0${activeIdx + 2}` : destination}...
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {slides.map((s, idx) => (
                <React.Fragment key={s.id}>
                  <button
                    type="button"
                    aria-label={`Jump to Screen ${idx + 1}`}
                    onClick={() => setActiveIdx(idx)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] font-semibold tracking-wider text-[9px] font-bold transition-all cursor-pointer ${
                      idx === activeIdx
                        ? 'bg-amber-50 dark:bg-amber-500/15 text-[var(--text-primary)] scale-110 shadow-sm'
                        : idx < activeIdx
                          ? 'bg-[#16A34A] text-[var(--text-primary)]'
                          : 'bg-white text-[#71717a]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                  {idx < slides.length - 1 && (
                    <span className="h-0.5 w-6 bg-[var(--border-ink)]" aria-hidden="true" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
