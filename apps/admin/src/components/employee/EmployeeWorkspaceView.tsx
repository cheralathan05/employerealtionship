'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TekzowLogo } from '@/components/brand/TekzowLogo';
import { DesktopTrackerBanner } from '@/components/DesktopTrackerBanner';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { EmployeeLearningPanel } from '@/components/employee/EmployeeLearningPanel';
import {
  ApprovedLeaveTodayBanner,
  CompanyHolidayTodayBanner,
  EmployeeLeavesPanel,
  MyLeavesResponse,
} from '@/components/employee/EmployeeLeavesPanel';
import {
  AuthUser,
  formatMinutesAsHoursMinutes,
  formatSecondsAsClock,
  resolveScheduleTimelineAt,
  ScheduleDefinitionLike,
  WS_EVENTS,
} from '@tekzow/shared';
import {
  Activity,
  AlarmClock,
  Banknote,
  BarChart3,
  Bell,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coffee,
  FastForward,
  FileBarChart2,
  GitBranch,
  GraduationCap,
  Laptop,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Play,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useThemeMode } from '@/components/providers';
import { CommunicationRequestsPanel } from '@/components/workforce/CommunicationRequestsPanel';
import { PeopleRelationshipPanel } from '@/components/workforce/PeopleRelationshipPanel';
import { PerformanceRankingPanel } from '@/components/workforce/PerformanceRankingPanel';
import { LiveSmartRankingBoard } from '@/components/workforce/LiveSmartRankingBoard';
import { RewardsRecognitionPanel } from '@/components/workforce/RewardsRecognitionPanel';
import { SopsGoalsLearningPanel } from '@/components/workforce/SopsGoalsLearningPanel';
import {
  EmpDashboardPayload,
  EmpPortalTab,
  WebAnalyticsTab,
  WebAttendanceTab,
  WebCorrectionsTab,
  WebDevicesTab,
  WebNotificationsTab,
  WebPrivacyTab,
  WebReportsTab,
  WebSessionsTab,
  WebSettingsTab,
  WebSupportTab,
} from '@/components/employee/EmployeePortalTabs';
import {
  SchedulerDashboardPayload,
  SmartSchedulerTab,
} from '@/components/employee/SmartSchedulerTab';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  StatCard,
} from '@/components/ui/primitives';
import { apiFetch, ApiError, createRealtimeSocket, resolveWsOrigin } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

const NAV_ITEMS: Array<{
  id: EmpPortalTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'scheduler', label: 'Smart Scheduler', icon: CalendarClock },
  { id: 'messages', label: 'Messages & Requests', icon: MessageSquare },
  { id: 'attendance', label: 'My Attendance', icon: Calendar },
  { id: 'leaves', label: 'My Leaves', icon: CalendarClock },
  { id: 'sessions', label: 'My Work Sessions', icon: Clock },
  { id: 'analytics', label: 'My Analytics', icon: BarChart3 },
  { id: 'rankings', label: 'My Ranking', icon: Trophy },
  { id: 'rewards', label: 'My Bonuses', icon: Banknote },
  { id: 'learning', label: 'My Learning', icon: GraduationCap },
  { id: 'team', label: 'My Team & Manager', icon: GitBranch },
  { id: 'reports', label: 'My Reports', icon: FileBarChart2 },
  { id: 'devices', label: 'My Devices & Hardware', icon: Laptop },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'privacy', label: 'Privacy & Monitoring', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function EmployeeWorkspaceView({ initialTab = 'overview' }: { initialTab?: EmpPortalTab }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useThemeMode();

  const [tab, setTab] = useState<EmpPortalTab>(initialTab);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);

  const navigateTab = useCallback((nextTab: EmpPortalTab) => {
    setTab(nextTab);
    setRequestSessionId(null);
    if (typeof window !== 'undefined') {
      const targetPath = nextTab === 'overview' ? '/employee' : `/employee/${nextTab}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab: nextTab }, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const validTabs = new Set<string>([
      'overview', 'scheduler', 'attendance', 'sessions', 'analytics', 'rankings',
      'rewards', 'goals', 'learning', 'team', 'messages', 'reports', 'devices',
      'notifications', 'privacy', 'settings', 'sops', 'performance', 'recognition',
      'corrections', 'support',
    ]);
    const onPopState = () => {
      const path = window.location.pathname.replace(/\/+$/, '');
      if (path === '/employee') {
        setTab('overview');
        return;
      }
      const slug = path.startsWith('/employee/') ? path.slice('/employee/'.length).split('/')[0] : '';
      if (slug && validTabs.has(slug)) {
        setTab(slug as EmpPortalTab);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Quick correction panel (kept compatible with E2E Workflow 5)
  const [requestSessionId, setRequestSessionId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!requestSessionId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRequestSessionId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestSessionId]);

  const [webDeviceCred, setWebDeviceCred] = useState<{
    deviceId: string;
    deviceCredential: string;
  } | null>(null);
  const [breakNote, setBreakNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [agentOnline, setAgentOnline] = useState(false);
  const [liveInputCounters, setLiveInputCounters] = useState({
    keys: 0,
    clicks: 0,
    scrolls: 0,
    moves: 0,
  });
  const [tick, setTick] = useState(0);

  // Refs for accurate low-overhead interaction aggregation & flush
  const tabIdRef = useRef<string>(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`,
  );
  const isLeaderTabRef = useRef<boolean>(true);
  const countsRef = useRef({ keys: 0, clicks: 0, moves: 0, scrolls: 0 });
  const liveSegmentRef = useRef({ active: 0, idle: 0, unverified: 0, lastTickMs: 0 });
  const [liveSegmentState, setLiveSegmentState] = useState({ active: 0, idle: 0, unverified: 0 });
  const pendingBatchesRef = useRef<Array<Record<string, unknown>>>([]);
  const [agentTelemetry, setAgentTelemetry] = useState<Record<string, any> | null>(null);
  const agentTelemetryRef = useRef<Record<string, any> | null>(null);
  const agentOnlineRef = useRef<boolean>(false);
  const idleThresholdRef = useRef<number>(300);
  const agentMissCountRef = useRef<number>(0);
  const [agentDiagnostics, setAgentDiagnostics] = useState<Record<string, any> | null>(null);
  const lastInputAtRef = useRef<number>(Date.now());
  const lastFlushAtRef = useRef<number>(Date.now());
  const flushingRef = useRef<boolean>(false);
  const lastReportedIdleStateRef = useRef<'ACTIVE' | 'IDLE'>('ACTIVE');
  const lastIdleTransitionPushRef = useRef<number>(0);
  const idleStreakAlreadyAccRef = useRef<number>(0);
  const sessionIdleHighWaterRef = useRef<number>(0);
  const sessionActiveHighWaterRef = useRef<number>(0);
  const activeIntervalStartMsRef = useRef<number | null>(null);
  const activeIntervalBaseRef = useRef<number>(0);
  const idleHighWaterSessionIdRef = useRef<string | null>(null);

  const bankIdleBeforeInput = useCallback((newInputMs: number) => {
    const prevInputMs = lastInputAtRef.current;
    if (!Number.isFinite(prevInputMs) || newInputMs <= prevInputMs) return;
    const threshold = idleThresholdRef.current;
    const prevAgeSec = Math.max(0, Math.floor((newInputMs - prevInputMs) / 1000));
    if (prevAgeSec >= threshold) {
      const completedIdleSec = Math.max(0, prevAgeSec - threshold + 1);
      const missing = Math.max(0, completedIdleSec - idleStreakAlreadyAccRef.current);
      if (missing > 0) {
        liveSegmentRef.current.idle += missing;
        setLiveSegmentState({
          active: liveSegmentRef.current.active,
          idle: liveSegmentRef.current.idle,
          unverified: liveSegmentRef.current.unverified,
        });
      }
      const nextFloor = Math.max(sessionIdleHighWaterRef.current, completedIdleSec);
      sessionIdleHighWaterRef.current = nextFloor;
    }
    idleStreakAlreadyAccRef.current = 0;
  }, []);

  const [schedulerOffsetMs, setSchedulerOffsetMs] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastAlertBanner, setLastAlertBanner] = useState<{
    title: string;
    message: string;
    tone: 'emerald' | 'amber' | 'cyan';
  } | null>(null);
  const prevSchedulerKeyRef = useRef<string | null>(null);
  const syncInFlightRef = useRef<boolean>(false);

  const playChime = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    } catch {
      // ignore autoplay audio restrictions
    }
  }, [soundEnabled]);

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
    } else if (meQuery.data && meQuery.data.role !== 'EMPLOYEE') {
      router.replace('/dashboard');
    }
  }, [meQuery.isError, meQuery.error, meQuery.data, router]);

  const dashboardQuery = useQuery({
    queryKey: ['web-emp-dashboard'],
    queryFn: () => apiFetch<EmpDashboardPayload>('/employee/dashboard'),
    enabled: Boolean(meQuery.data && meQuery.data.role === 'EMPLOYEE'),
    refetchInterval: 30000,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const employeeHomeQuery = useQuery({
    queryKey: ['wf-employee-home'],
    queryFn: () => apiFetch<any>('/workforce/employee-home'),
    enabled: Boolean(meQuery.data && meQuery.data.role === 'EMPLOYEE'),
    refetchInterval: 45000,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const chatUnreadQuery = useQuery({
    queryKey: ['chat-unread-summary'],
    queryFn: () => apiFetch<{ totalUnreadMessages: number }>('/chat/unread-summary'),
    enabled: Boolean(meQuery.data && meQuery.data.role === 'EMPLOYEE'),
    refetchInterval: 20000,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const myLeavesQuery = useQuery({
    queryKey: ['employee-my-leaves'],
    queryFn: () => apiFetch<MyLeavesResponse>('/leave/my'),
    enabled: Boolean(meQuery.data && meQuery.data.role === 'EMPLOYEE'),
    refetchInterval: 30000,
    staleTime: 20_000,
    refetchOnWindowFocus: false,
  });
  const totalUnreadChat = chatUnreadQuery.data?.totalUnreadMessages ?? 0;

  const schedulerQuery = useQuery({
    queryKey: ['web-emp-scheduler'],
    queryFn: async () => {
      const res = await apiFetch<SchedulerDashboardPayload>('/employee/scheduler');
      if (res.serverNow) {
        const diff = new Date(res.serverNow).getTime() - Date.now();
        setSchedulerOffsetMs(diff);
      }
      return res;
    },
    enabled: Boolean(meQuery.data && meQuery.data.role === 'EMPLOYEE'),
    refetchInterval: 15000,
    staleTime: 10_000,
    refetchOnWindowFocus: false,
  });

  const activeSchedule = useMemo(() => {
    const list = schedulerQuery.data?.schedules;
    if (!list || list.length === 0) return null;
    return (
      list.find((s) => s.id === schedulerQuery.data?.activeScheduleId) ??
      list.find((s) => s.isEnabled) ??
      null
    );
  }, [schedulerQuery.data]);

  useEffect(() => {
    const hasActiveWork = Boolean(dashboardQuery.data?.openSession || activeSchedule);
    if (!hasActiveWork) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [dashboardQuery.data?.openSession, activeSchedule]);

  const activeLiveSchedule = useMemo(() => {
    void tick;
    if (!activeSchedule) return null;
    return resolveScheduleTimelineAt(
      activeSchedule as unknown as ScheduleDefinitionLike,
      new Date(Date.now() + schedulerOffsetMs),
    );
  }, [tick, activeSchedule, schedulerOffsetMs]);

  // Real-time automated boundary monitor: triggers /sync instantaneously on phase/slot transitions
  useEffect(() => {
    if (!activeSchedule || !activeLiveSchedule) return;
    const key = `${activeSchedule.id}|${activeLiveSchedule.dateKey}|${activeLiveSchedule.phase}|${activeLiveSchedule.currentSlot?.id ?? ''}`;
    const prevKey = prevSchedulerKeyRef.current;

    if (!prevKey) {
      prevSchedulerKeyRef.current = key;
      // Ensure DB reflects initial state if stale on mount/refresh
      const backendExpectedState =
        activeLiveSchedule.phase === 'WORKING'
          ? 'WORKING'
          : activeLiveSchedule.phase === 'ON_BREAK'
            ? 'ON_BREAK'
            : activeLiveSchedule.phase === 'COMPLETED'
              ? 'COMPLETED'
              : null;
      if (
        backendExpectedState &&
        (activeSchedule.lastTriggeredDate !== activeLiveSchedule.dateKey ||
          activeSchedule.lastTriggeredState !== backendExpectedState) &&
        !syncInFlightRef.current
      ) {
        syncInFlightRef.current = true;
        void apiFetch(`/employee/scheduler/${activeSchedule.id}/sync`, { method: 'POST' })
          .then(() => {
            queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
            queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
            queryClient.invalidateQueries({ queryKey: ['web-emp-notifications'] });
          })
          .finally(() => {
            syncInFlightRef.current = false;
          });
      }
      return;
    }

    if (prevKey !== key && !syncInFlightRef.current) {
      const prevPhase = prevKey.split('|')[2];
      prevSchedulerKeyRef.current = key;

      if (
        activeLiveSchedule.phase === 'WORKING' ||
        activeLiveSchedule.phase === 'ON_BREAK' ||
        activeLiveSchedule.phase === 'COMPLETED'
      ) {
        syncInFlightRef.current = true;
        void apiFetch(`/employee/scheduler/${activeSchedule.id}/sync`, { method: 'POST' })
          .then(() => {
            queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
            queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
            queryClient.invalidateQueries({ queryKey: ['web-emp-sessions'] });
            queryClient.invalidateQueries({ queryKey: ['web-emp-notifications'] });
          })
          .finally(() => {
            syncInFlightRef.current = false;
          });

        let alertTitle = '';
        let alertMsg = '';
        let tone: 'emerald' | 'amber' | 'cyan' = 'cyan';

        if (activeLiveSchedule.phase === 'WORKING' && activeLiveSchedule.currentSlot) {
          alertTitle =
            prevPhase === 'ON_BREAK'
              ? `Break Ended · Started ${activeLiveSchedule.currentSlot.title}`
              : `Task Started · ${activeLiveSchedule.currentSlot.title}`;
          alertMsg = `Scheduled until ${activeLiveSchedule.currentSlot.endTime}`;
          tone = 'emerald';
          toast.success(alertTitle, { description: alertMsg });
        } else if (activeLiveSchedule.phase === 'ON_BREAK' && activeLiveSchedule.currentSlot) {
          alertTitle = `Break Started · ${activeLiveSchedule.currentSlot.title}`;
          alertMsg = `${activeLiveSchedule.currentSlot.description ? `${activeLiveSchedule.currentSlot.description} · ` : ''}Resumes automatically at ${activeLiveSchedule.currentSlot.endTime}`;
          tone = 'amber';
          toast.info(alertTitle, { description: alertMsg });
        } else if (activeLiveSchedule.phase === 'COMPLETED') {
          alertTitle = `Scheduled Session Completed · ${activeSchedule.title}`;
          alertMsg = 'All scheduled slots finished and saved automatically.';
          tone = 'emerald';
          toast.success(alertTitle, { description: alertMsg });
        }

        if (alertTitle) {
          setLastAlertBanner({ title: alertTitle, message: alertMsg, tone });
          playChime();
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification(alertTitle, { body: alertMsg });
            } catch {}
          }
        }
      }
    }
  }, [activeSchedule, activeLiveSchedule, queryClient, playChime]);

  // Restore & validate tab-scoped Web workstation device binding (never stored in localStorage)
  useEffect(() => {
    const uid = meQuery.data?.id;
    if (!uid || typeof window === 'undefined') return;
    if (!webDeviceCred) {
      try {
        const raw =
          window.localStorage.getItem(`tekzow_web_dev_${uid}`) ??
          window.sessionStorage.getItem(`tekzow_web_dev_${uid}`);
        if (raw) {
          const parsed = JSON.parse(raw) as { deviceId: string; deviceCredential: string };
          if (parsed?.deviceId && parsed?.deviceCredential) {
            const devList = dashboardQuery.data?.devices;
            if (!devList || devList.some((d) => d.id === parsed.deviceId && d.isActive && !d.revokedAt)) {
              setWebDeviceCred(parsed);
              window.localStorage.setItem(`tekzow_web_dev_${uid}`, raw);
            } else {
              window.localStorage.removeItem(`tekzow_web_dev_${uid}`);
              window.sessionStorage.removeItem(`tekzow_web_dev_${uid}`);
            }
          }
        }
      } catch {
        // ignore storage errors
      }
    } else if (dashboardQuery.data?.devices && !dashboardQuery.isFetching) {
      const matched = dashboardQuery.data.devices.find((d) => d.id === webDeviceCred.deviceId);
      const explicitlyRevoked = matched ? (!matched.isActive || Boolean(matched.revokedAt)) : false;
      if (explicitlyRevoked) {
        setWebDeviceCred(null);
        try {
          window.localStorage.removeItem(`tekzow_web_dev_${uid}`);
          window.sessionStorage.removeItem(`tekzow_web_dev_${uid}`);
        } catch {}
      }
    }
  }, [meQuery.data?.id, dashboardQuery.data?.devices, dashboardQuery.isFetching, webDeviceCred]);

  // Real-time Socket.IO subscription scoped to employee
  useEffect(() => {
    if (!meQuery.data || meQuery.data.role !== 'EMPLOYEE') return;
    const socket = createRealtimeSocket();
    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    const refreshAll = () => {
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-corrections'] });
      queryClient.invalidateQueries({ queryKey: ['smart-ranking-live'] });
      queryClient.invalidateQueries({ queryKey: ['chat-unread-summary'] });
      queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
    };

    Object.values(WS_EVENTS).forEach((evt) => socket.on(evt, refreshAll));
    socket.on(WS_EVENTS.SETTINGS_CHANGED, refreshAll);
    socket.on('correction.updated', refreshAll);

    return () => {
      socket.disconnect();
      setSocketConnected(false);
    };
  }, [meQuery.data, queryClient]);

  const correctionMutation = useMutation({
    mutationFn: () =>
      apiFetch('/sessions/correction-requests', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: requestSessionId,
          reason,
        }),
      }),
    onSuccess: () => {
      toast.success('Correction request submitted to administrators');
      setRequestSessionId(null);
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['web-emp-corrections'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Request failed'),
  });

  const openSession = dashboardQuery.data?.openSession ?? null;
  const openSessionRef = useRef(openSession);
  const webDeviceCredRef = useRef(webDeviceCred);
  const flushActivityBucketRef = useRef<(opts?: { keepalive?: boolean; force?: boolean }) => Promise<void>>(
    async () => {},
  );
  useEffect(() => {
    openSessionRef.current = openSession;
  }, [openSession]);
  useEffect(() => {
    webDeviceCredRef.current = webDeviceCred;
  }, [webDeviceCred]);

  const queryAgent = async <T,>(path: string, init?: RequestInit): Promise<T | null> => {
    const knownPort =
      typeof window !== 'undefined'
        ? (window as unknown as { __TEKZOW_NATIVE_PORT__?: number }).__TEKZOW_NATIVE_PORT__
        : undefined;
    const ports = knownPort ? [knownPort] : [43112, 43113, 43114, 43111];
    for (const port of ports) {
      try {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 1800);
        const res = await fetch(`http://127.0.0.1:${port}${path}`, {
          ...init,
          signal: controller.signal,
          headers: {
            ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init?.headers ?? {}),
          },
        });
        clearTimeout(tid);
        if (!res.ok) continue;
        return (await res.json()) as T;
      } catch {
        // try next port
      }
    }
    return null;
  };

  // Sync Windows Agent collector lifecycle with authoritative backend session status
  useEffect(() => {
    let active = true;
    const syncLifecycle = async () => {
      const h = await queryAgent<{ ok: boolean; source?: string }>('/health');
      if (!active) return;
      const isNativeDesktop = Boolean(h?.ok && h?.source === 'tekzow-tauri-native');
      setAgentOnline(isNativeDesktop);
      if (!isNativeDesktop) return;
      if (!openSession) {
        await queryAgent('/collector/stop', { method: 'POST' });
      } else {
        await queryAgent('/collector/start', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: openSession.id,
            backendHealthUrl: `${resolveWsOrigin()}/api/health`,
            idleThresholdSeconds: dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300,
          }),
        });
        await queryAgent('/collector/break', {
          method: 'POST',
          body: JSON.stringify({ onBreak: openSession.status === 'ON_BREAK' }),
        });
      }
    };
    void syncLifecycle();
    const onAgentStatus = (ev: Event) => {
      const online = Boolean((ev as CustomEvent<{ online?: boolean }>).detail?.online);
      setAgentOnline((prev) => {
        if (!prev && online) {
          void syncLifecycle();
        }
        return online;
      });
    };
    window.addEventListener('tekzow:agent-status', onAgentStatus);
    // If clocked in and agent is not yet online, re-check /health every 5s so late-starting
    // or reconnected desktop agents are detected immediately without page refresh.
    const retryId = !agentOnline && openSession
      ? window.setInterval(() => {
          void syncLifecycle();
        }, 5000)
      : null;
    return () => {
      active = false;
      window.removeEventListener('tekzow:agent-status', onAgentStatus);
      if (retryId) window.clearInterval(retryId);
    };
  }, [openSession?.id, openSession?.status, agentOnline]);

  const persistBufferToStorage = useCallback((sessionId: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        `tekzow_act_buf_${sessionId}`,
        JSON.stringify({
          ...countsRef.current,
          lastFlushAt: lastFlushAtRef.current,
          lastInputAt: lastInputAtRef.current,
        }),
      );
      window.localStorage.setItem(
        `tekzow_act_pending_${sessionId}`,
        JSON.stringify(pendingBatchesRef.current),
      );
    } catch {
      // ignore storage quota errors
    }
  }, []);

  // Hydrate persisted activity buffer & pending batches when session loads
  useEffect(() => {
    if (!openSession?.id || typeof window === 'undefined') return;
    const sessionId = openSession.id;
    try {
      const rawBuf = window.localStorage.getItem(`tekzow_act_buf_${sessionId}`);
      if (rawBuf) {
        const parsed = JSON.parse(rawBuf) as Partial<{
          keys: number;
          clicks: number;
          moves: number;
          scrolls: number;
          lastFlushAt: number;
          lastInputAt: number;
        }>;
        countsRef.current = {
          keys: Math.max(0, Number(parsed.keys) || 0),
          clicks: Math.max(0, Number(parsed.clicks) || 0),
          moves: Math.max(0, Number(parsed.moves) || 0),
          scrolls: Math.max(0, Number(parsed.scrolls) || 0),
        };
        setLiveInputCounters({ ...countsRef.current });
        if (typeof parsed.lastFlushAt === 'number' && parsed.lastFlushAt > 0) {
          lastFlushAtRef.current = Math.min(Date.now(), parsed.lastFlushAt);
        }
        if (typeof parsed.lastInputAt === 'number' && parsed.lastInputAt > 0) {
          lastInputAtRef.current = Math.min(Date.now(), parsed.lastInputAt);
        }
      } else if (openSession.lastInputAt) {
        const serverLastInput = new Date(openSession.lastInputAt).getTime();
        if (Number.isFinite(serverLastInput)) {
          lastInputAtRef.current = Math.min(Date.now(), serverLastInput);
        }
      }
      const rawPending = window.localStorage.getItem(`tekzow_act_pending_${sessionId}`);
      if (rawPending) {
        const parsedPending = JSON.parse(rawPending);
        if (Array.isArray(parsedPending)) {
          pendingBatchesRef.current = parsedPending.slice(-50);
        }
      }
    } catch {
      // ignore malformed storage
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === `tekzow_act_buf_${sessionId}` && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          countsRef.current = {
            keys: Math.max(0, Number(parsed.keys) || 0),
            clicks: Math.max(0, Number(parsed.clicks) || 0),
            moves: Math.max(0, Number(parsed.moves) || 0),
            scrolls: Math.max(0, Number(parsed.scrolls) || 0),
          };
          setLiveInputCounters({ ...countsRef.current });
          if (typeof parsed.lastFlushAt === 'number' && parsed.lastFlushAt > 0) {
            lastFlushAtRef.current = Math.max(lastFlushAtRef.current, Math.min(Date.now(), parsed.lastFlushAt));
          }
          if (typeof parsed.lastInputAt === 'number' && parsed.lastInputAt > 0) {
            lastInputAtRef.current = Math.max(lastInputAtRef.current, Math.min(Date.now(), parsed.lastInputAt));
          }
        } catch {
          // ignore
        }
      }
      if (e.key === `tekzow_act_pending_${sessionId}` && e.newValue) {
        try {
          const parsedPending = JSON.parse(e.newValue);
          if (Array.isArray(parsedPending)) {
            pendingBatchesRef.current = parsedPending.slice(-50);
            if (parsedPending.length === 0) {
              void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
              void queryClient.invalidateQueries({ queryKey: ['web-emp-sessions'] });
            }
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [openSession?.id, openSession?.lastInputAt, queryClient]);

  // Multi-tab leader election so only one browser tab tracks & flushes per session
  useEffect(() => {
    if (!openSession?.id || typeof window === 'undefined') {
      isLeaderTabRef.current = true;
      return;
    }
    const lockKey = `tekzow_tracker_leader_${openSession.id}`;
    const myId = tabIdRef.current;

    const tryAcquireOrRenew = () => {
      try {
        const now = Date.now();
        const raw = window.localStorage.getItem(lockKey);
        if (raw) {
          const parsed = JSON.parse(raw) as { tabId: string; updatedAt: number; visible?: boolean };
          const isStale = now - (parsed.updatedAt || 0) > 10_000;
          const otherHiddenAndWeVisible =
            parsed.tabId !== myId &&
            parsed.visible === false &&
            document.visibilityState === 'visible';
          if (parsed.tabId !== myId && !isStale && !otherHiddenAndWeVisible) {
            isLeaderTabRef.current = false;
            return;
          }
        }
        window.localStorage.setItem(
          lockKey,
          JSON.stringify({
            tabId: myId,
            updatedAt: now,
            visible: document.visibilityState === 'visible',
          }),
        );
        isLeaderTabRef.current = true;
      } catch {
        isLeaderTabRef.current = true;
      }
    };

    tryAcquireOrRenew();
    const id = window.setInterval(tryAcquireOrRenew, 3000);
    const release = () => {
      try {
        const raw = window.localStorage.getItem(lockKey);
        if (raw) {
          const parsed = JSON.parse(raw) as { tabId: string };
          if (parsed.tabId === myId) {
            window.localStorage.removeItem(lockKey);
          }
        }
      } catch {}
    };
    window.addEventListener('beforeunload', release);
    window.addEventListener('pagehide', release);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('beforeunload', release);
      window.removeEventListener('pagehide', release);
      release();
    };
  }, [openSession?.id]);

  // Keep live refs synced so the 1Hz accumulator never tears down/recreates its interval
  useEffect(() => {
    agentTelemetryRef.current = agentTelemetry;
  }, [agentTelemetry]);
  useEffect(() => {
    agentOnlineRef.current = agentOnline;
  }, [agentOnline]);
  useEffect(() => {
    const nextThreshold = dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300;
    idleThresholdRef.current = nextThreshold;
    if (agentOnline) {
      void queryAgent('/collector/threshold', {
        method: 'POST',
        body: JSON.stringify({ idleThresholdSeconds: nextThreshold }),
      });
    }
  }, [dashboardQuery.data?.settings?.idleThresholdSeconds, agentOnline]);

  // 1-second exact active/idle/unverified accumulator while WORKING (paused during BREAK)
  useEffect(() => {
    if (!openSession || openSession.status !== 'WORKING') {
      liveSegmentRef.current = { active: 0, idle: 0, unverified: 0, lastTickMs: Date.now() };
      setLiveSegmentState({ active: 0, idle: 0, unverified: 0 });
      return;
    }
    if (!liveSegmentRef.current.lastTickMs) {
      liveSegmentRef.current.lastTickMs = Date.now();
    }

    const step = () => {
      const nowMs = Date.now();
      const prevMs = liveSegmentRef.current.lastTickMs || nowMs;
      const deltaSec = Math.max(0, Math.floor((nowMs - prevMs) / 1000));
      if (deltaSec === 0) return;
      liveSegmentRef.current.lastTickMs = prevMs + deltaSec * 1000;

      if (!isLeaderTabRef.current) return;

      const isAgentLive = agentOnlineRef.current;
      const tel = agentTelemetryRef.current;
      const threshold = idleThresholdRef.current;

      // Never treat tab minimization or visibility hidden as unverified when the native Windows agent is connected.
      const isHiddenWithoutAgent =
        !isAgentLive && typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const isHwUnavailable = Boolean(
        tel?.isScreenLocked ||
          tel?.isDisplaySleeping ||
          tel?.permissionLost ||
          tel?.verificationStatus === 'UNVERIFIED',
      );
      const isSuspended = tel?.verificationStatus === 'SUSPENDED';

      if (isSuspended) {
        // Laptop sleep is never counted as idle or active.
        return;
      }
      if (isHiddenWithoutAgent || isHwUnavailable) {
        liveSegmentRef.current.unverified += deltaSec;
      } else if (isAgentLive && (deltaSec > 5 || (typeof document !== 'undefined' && document.visibilityState === 'hidden'))) {
        // When the native Windows agent is online, Chrome throttles hidden/minimized tabs.
        // Do NOT classify throttled background gaps using a stale browser lastInputAtRef;
        // the native agent's 1Hz GetLastInputInfo sampler owns all minimized/other-tab time.
        return;
      } else {
        // Always compute continuous inactivity from the authoritative last-input timestamp
        const idleAgeSec = Math.max(0, Math.floor((nowMs - lastInputAtRef.current) / 1000));
        if (idleAgeSec >= threshold) {
          liveSegmentRef.current.idle += deltaSec;
          idleStreakAlreadyAccRef.current += deltaSec;
        } else {
          idleStreakAlreadyAccRef.current = 0;
          liveSegmentRef.current.active += deltaSec;
        }
      }

      setLiveSegmentState({
        active: liveSegmentRef.current.active,
        idle: liveSegmentRef.current.idle,
        unverified: liveSegmentRef.current.unverified,
      });
    };

    const id = window.setInterval(step, 1000);
    return () => window.clearInterval(id);
  }, [openSession?.id, openSession?.status]);

  // Attach DOM interaction listeners while session is WORKING
  useEffect(() => {
    if (!openSession || openSession.status !== 'WORKING') return;
    if (!lastFlushAtRef.current || lastFlushAtRef.current > Date.now()) {
      lastFlushAtRef.current = Date.now();
    }

    const bump = (field: 'keys' | 'clicks' | 'moves' | 'scrolls') => {
      const nowMs = Date.now();
      countsRef.current[field] += 1;
      bankIdleBeforeInput(nowMs);
      lastInputAtRef.current = nowMs;
      setLiveInputCounters({ ...countsRef.current });
      persistBufferToStorage(openSession.id);
    };
    const onKey = () => bump('keys');
    const onClick = () => bump('clicks');
    const onMove = () => bump('moves');
    const onScroll = () => bump('scrolls');

    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('wheel', onScroll, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('wheel', onScroll);
    };
  }, [openSession?.id, openSession?.status, persistBufferToStorage]);

  const flushActivityBucket = useCallback(async (opts?: { keepalive?: boolean; force?: boolean }) => {
    if (!openSession || openSession.status !== 'WORKING' || !webDeviceCred || flushingRef.current) {
      return;
    }
    if (!opts?.force && !isLeaderTabRef.current) {
      return;
    }
    const nowMs = Date.now();
    const elapsedSec = Math.max(1, Math.round((nowMs - lastFlushAtRef.current) / 1000));
    const hasBufferedInput =
      countsRef.current.keys +
        countsRef.current.clicks +
        countsRef.current.moves +
        countsRef.current.scrolls >
      0;
    if (opts?.keepalive && !hasBufferedInput && pendingBatchesRef.current.length === 0 && elapsedSec < 5) {
      return;
    }
    flushingRef.current = true;
    try {
      lastFlushAtRef.current = nowMs;

      const snapshotCounts = { ...countsRef.current };
      countsRef.current = { keys: 0, clicks: 0, moves: 0, scrolls: 0 };
      setLiveInputCounters({ keys: 0, clicks: 0, scrolls: 0, moves: 0 });
      const segSnap = {
        active: liveSegmentRef.current.active,
        idle: liveSegmentRef.current.idle,
        unverified: liveSegmentRef.current.unverified,
      };
      liveSegmentRef.current = { active: 0, idle: 0, unverified: 0, lastTickMs: nowMs };
      idleStreakAlreadyAccRef.current = 0;
      setLiveSegmentState({ active: 0, idle: 0, unverified: 0 });
      persistBufferToStorage(openSession.id);

      const agentSample = opts?.keepalive
        ? null
        : await queryAgent<{
        rawInputActive?: boolean;
        keyboardCount?: number;
        mouseClickCount?: number;
        mouseScrollCount?: number;
        mouseMovementCount?: number;
        osInputEvents?: number;
        activeSeconds?: number;
        idleSeconds?: number;
        unclassifiedSeconds?: number;
        secondsSinceLastInput?: number;
        permissionLost?: boolean;
        batteryPercent?: number | null;
        isCharging?: boolean | null;
        displayCount?: number;
        systemUptimeSeconds?: number | null;
        isDisplaySleeping?: boolean;
        isScreenLocked?: boolean;
        isSystemSuspended?: boolean;
        clockDriftMs?: number;
        appUsages?: Array<{ appName: string; windowTitle?: string | null; seconds: number }>;
      }>('/collector/sample', {
          method: 'POST',
          body: JSON.stringify({
            idleThresholdSeconds: dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300,
          }),
        });
      if (agentSample) {
        setAgentOnline(true);
        setAgentTelemetry((prev) =>
          prev
            ? {
                ...prev,
                keyboardCount: 0,
                mouseClickCount: 0,
                mouseScrollCount: 0,
                mouseMovementCount: 0,
              }
            : null,
        );
      }

      const useNativeRaw = Boolean(agentSample?.rawInputActive);
      const finalKeys = useNativeRaw
        ? Math.max(agentSample?.keyboardCount ?? 0, snapshotCounts.keys)
        : snapshotCounts.keys;
      const finalClicks = useNativeRaw
        ? Math.max(agentSample?.mouseClickCount ?? 0, snapshotCounts.clicks)
        : snapshotCounts.clicks;
      const finalMoves = useNativeRaw
        ? Math.max(agentSample?.mouseMovementCount ?? 0, snapshotCounts.moves)
        : snapshotCounts.moves;
      const finalScrolls = useNativeRaw
        ? Math.max(agentSample?.mouseScrollCount ?? 0, snapshotCounts.scrolls)
        : snapshotCounts.scrolls;

      const idleThreshold = dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300;
      const domIdleSec = Math.floor((nowMs - lastInputAtRef.current) / 1000);
      const osEvents = agentSample?.osInputEvents ?? 0;
      const osIdleSec =
        typeof agentSample?.secondsSinceLastInput === 'number'
          ? agentSample.secondsSinceLastInput
          : domIdleSec;

      const bucketSeconds = Math.min(3600, Math.max(10, elapsedSec));
      const targetDuration = Math.min(bucketSeconds, elapsedSec);
      const unclReason =
        Boolean(agentSample?.isScreenLocked || agentSample?.isDisplaySleeping || agentSample?.permissionLost) ||
        (!useNativeRaw && !agentOnline && typeof document !== 'undefined' && document.visibilityState === 'hidden');

      let activeSecs = 0;
      let idleSecs = 0;
      let unclSecs = 0;

      if (useNativeRaw) {
        if (unclReason) {
          unclSecs = targetDuration;
        } else if (
          typeof agentSample?.activeSeconds === 'number' &&
          typeof agentSample?.idleSeconds === 'number' &&
          (agentSample.activeSeconds + agentSample.idleSeconds) > 0
        ) {
          // Use native agent active/idle counts only when non-zero; otherwise fall through to 1Hz monotonic segSnap
          const natAct = Math.max(0, Math.floor(agentSample.activeSeconds));
          const natIdl = Math.max(0, Math.floor(agentSample.idleSeconds));
          const natUnc = Math.max(0, Math.floor(agentSample.unclassifiedSeconds ?? 0));
          const natSum = natAct + natIdl + natUnc;
          if (natSum > bucketSeconds) {
            const scale = bucketSeconds / natSum;
            activeSecs = Math.floor(natAct * scale);
            idleSecs = Math.floor(natIdl * scale);
            unclSecs = Math.max(0, bucketSeconds - activeSecs - idleSecs);
          } else {
            activeSecs = natAct;
            idleSecs = natIdl;
            unclSecs = natUnc;
          }
        } else if (segSnap.active + segSnap.idle + segSnap.unverified > 0) {
          const segSum = segSnap.active + segSnap.idle + segSnap.unverified;
          if (segSum > targetDuration) {
            const scale = targetDuration / segSum;
            activeSecs = Math.floor(segSnap.active * scale);
            idleSecs = Math.floor(segSnap.idle * scale);
            unclSecs = Math.max(0, targetDuration - activeSecs - idleSecs);
          } else {
            activeSecs = segSnap.active;
            idleSecs = segSnap.idle;
            unclSecs = segSnap.unverified;
          }
        } else if (osIdleSec >= idleThreshold) {
          const idleInBucket = Math.min(targetDuration, Math.max(1, osIdleSec - idleThreshold));
          idleSecs = idleInBucket;
          activeSecs = Math.max(0, targetDuration - idleSecs);
        } else {
          activeSecs = targetDuration;
        }
      } else {
        const segTotal = segSnap.active + segSnap.idle + segSnap.unverified;
        if (segTotal > 0) {
          if (segTotal > targetDuration) {
            const scale = targetDuration / segTotal;
            activeSecs = Math.floor(segSnap.active * scale);
            idleSecs = Math.floor(segSnap.idle * scale);
            unclSecs = Math.max(0, targetDuration - activeSecs - idleSecs);
          } else {
            activeSecs = segSnap.active;
            idleSecs = segSnap.idle;
            unclSecs = segSnap.unverified;
          }
        } else if (unclReason) {
          unclSecs = targetDuration;
        } else if (domIdleSec >= idleThreshold && finalKeys + finalClicks + finalMoves + finalScrolls === 0) {
          idleSecs = targetDuration;
        } else {
          activeSecs = targetDuration;
        }
      }

      const batchId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-0000-4000-8000-000000000000`;

      const authoritativeLastInputMs =
        typeof (agentSample as { lastInputAtMs?: number } | null)?.lastInputAtMs === 'number' &&
        (agentSample as { lastInputAtMs?: number }).lastInputAtMs! > 0
          ? (agentSample as { lastInputAtMs?: number }).lastInputAtMs!
          : lastInputAtRef.current;

      const nextBatch = {
        batchId,
        sessionId: openSession.id,
        recordedAt: new Date().toISOString(),
        bucketSeconds,
        keyboardCount: finalKeys,
        mouseClickCount: finalClicks,
        mouseMovementCount: finalMoves,
        mouseScrollCount: finalScrolls,
        activeSeconds: activeSecs,
        idleSeconds: idleSecs,
        unclassifiedSeconds: unclSecs,
        lastInputAt: new Date(Math.min(Date.now(), authoritativeLastInputMs)).toISOString(),
        isDeviceLocked: Boolean(agentSample?.isScreenLocked),
        permissionLost: Boolean(agentSample?.permissionLost),
        batteryPercent: agentSample?.batteryPercent ?? null,
        isCharging: agentSample?.isCharging ?? null,
        monitorCount: agentSample?.displayCount ?? 1,
        systemUptimeSeconds: agentSample?.systemUptimeSeconds ?? null,
        isDisplaySleeping: Boolean(agentSample?.isDisplaySleeping),
        isSystemSuspended: Boolean(agentSample?.isSystemSuspended),
        clockDriftMs: agentSample?.clockDriftMs ?? 0,
        appUsages:
          agentSample?.appUsages && agentSample.appUsages.length > 0
            ? agentSample.appUsages
            : [
                {
                  appName: 'Tekzow Web Portal',
                  windowTitle: typeof document !== 'undefined' ? document.title : 'Tekzow',
                  seconds: Math.min(3600, elapsedSec),
                },
              ],
        intervals: Array.isArray((agentSample as { intervals?: unknown[] } | null)?.intervals)
          ? (agentSample as { intervals?: Array<{ startAt: string; endAt: string | null; state: string; verificationStatus?: string; durationSeconds?: number }> }).intervals!
              .slice(-100)
              .map((iv) => ({
                startAt: iv.startAt,
                endAt: iv.endAt ?? null,
                state: iv.state,
                verificationStatus: iv.verificationStatus ?? 'VERIFIED',
                durationSeconds: iv.durationSeconds ?? 0,
              }))
          : [],
      };

      const batchesToSend = [...pendingBatchesRef.current, nextBatch];
      pendingBatchesRef.current = batchesToSend.slice(-50);
      persistBufferToStorage(openSession.id);
      try {
        await apiFetch('/tracking/activity', {
          method: 'POST',
          keepalive: Boolean(opts?.keepalive),
          headers: {
            'X-Device-Credential': webDeviceCred.deviceCredential,
            'X-Device-Id': webDeviceCred.deviceId,
          },
          body: JSON.stringify({ batches: batchesToSend }),
        });
        // Immediately clear acknowledged queue & merge confirmed increments into local cache
        pendingBatchesRef.current = [];
        persistBufferToStorage(openSession.id);
        queryClient.setQueryData<EmpDashboardPayload>(['web-emp-dashboard'], (old) => {
          if (!old?.openSession || old.openSession.id !== openSession.id) return old;
          return {
            ...old,
            openSession: {
              ...old.openSession,
              activeSeconds: old.openSession.activeSeconds + activeSecs,
              idleSeconds: old.openSession.idleSeconds + idleSecs,
              unclassifiedSeconds: old.openSession.unclassifiedSeconds + unclSecs,
              keyboardCount: old.openSession.keyboardCount + finalKeys,
              mouseClickCount: old.openSession.mouseClickCount + finalClicks,
              mouseMovementCount: old.openSession.mouseMovementCount + finalMoves,
              mouseScrollCount: (old.openSession.mouseScrollCount ?? 0) + finalScrolls,
            },
          };
        });
        void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
        void queryClient.invalidateQueries({ queryKey: ['web-emp-sessions'] });
      } catch {
        pendingBatchesRef.current = batchesToSend.slice(-50);
        persistBufferToStorage(openSession.id);
      }
    } catch {
      // Preserve unsent local counts if sampling fails
    } finally {
      flushingRef.current = false;
    }
  }, [openSession, webDeviceCred, agentOnline, dashboardQuery.data?.settings?.idleThresholdSeconds, queryClient, persistBufferToStorage]);

  useEffect(() => {
    flushActivityBucketRef.current = flushActivityBucket;
  }, [flushActivityBucket]);

  // Flush pending activity immediately before tab hides, navigates away, or closes
  useEffect(() => {
    if (!openSession || openSession.status !== 'WORKING' || !webDeviceCred) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushActivityBucket({ keepalive: true });
      } else if (document.visibilityState === 'visible') {
        // Reset tick anchor so resuming from a throttled hidden tab never attributes
        // the entire background gap to a stale browser timestamp.
        liveSegmentRef.current.lastTickMs = Date.now();
        if (agentOnlineRef.current) {
          void queryAgent<Record<string, unknown>>('/telemetry')
            .then((tel) => {
              if (tel) {
                setAgentTelemetry(tel);
                if (typeof tel.lastInputAtMs === 'number' && Number.isFinite(tel.lastInputAtMs) && tel.lastInputAtMs > 0) {
                  lastInputAtRef.current = tel.lastInputAtMs;
                } else if (typeof tel.secondsSinceLastInput === 'number' && Number.isFinite(tel.secondsSinceLastInput)) {
                  lastInputAtRef.current = Date.now() - Math.max(0, tel.secondsSinceLastInput) * 1000;
                }
              }
            })
            .finally(() => {
              void flushActivityBucket();
              void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
            });
        } else {
          void flushActivityBucket();
          void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
        }
      }
    };
    const onPageHide = () => {
      void flushActivityBucket({ keepalive: true });
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
    };
  }, [openSession?.id, openSession?.status, webDeviceCred, flushActivityBucket, queryClient]);

  // Periodic 15s hardware telemetry + activity flush & 30s heartbeat while registered on Web
  useEffect(() => {
    if (!webDeviceCred) return;

    const pushInventoryAndCaps = async () => {
      const [inv, caps] = await Promise.all([
        queryAgent<Record<string, unknown>>('/inventory'),
        queryAgent<Array<Record<string, unknown>>>('/capabilities'),
      ]);
      if (inv) {
        setAgentOnline(true);
        await apiFetch(`/devices/${webDeviceCred.deviceId}/inventory`, {
          method: 'POST',
          headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
          body: JSON.stringify(inv),
        }).catch(() => undefined);
      }
      if (caps && caps.length > 0) {
        await apiFetch(`/devices/${webDeviceCred.deviceId}/capabilities`, {
          method: 'POST',
          headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
          body: JSON.stringify({ capabilities: caps }),
        }).catch(() => undefined);
      }
    };

    const sampleAndHeartbeat = async () => {
      if (openSession && !isLeaderTabRef.current) return;
      const shouldQueryLocalAgent =
        agentOnline ||
        (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window);
      const [tel, diag] = shouldQueryLocalAgent
        ? await Promise.all([
            queryAgent<Record<string, unknown>>('/telemetry'),
            queryAgent<Record<string, unknown>>('/diagnostics'),
          ])
        : [null, null];
      if (tel) {
        agentMissCountRef.current = 0;
        setAgentOnline(true);
        setAgentTelemetry(tel);
        // Prefer exact OS lastInputAtMs from GetLastInputInfo to avoid integer-second Math.floor forward creep.
        if (typeof tel.lastInputAtMs === 'number' && Number.isFinite(tel.lastInputAtMs) && tel.lastInputAtMs > 0) {
          if (tel.lastInputAtMs > lastInputAtRef.current + 1200) {
            bankIdleBeforeInput(tel.lastInputAtMs);
          }
          lastInputAtRef.current = tel.lastInputAtMs;
        } else if (typeof tel.secondsSinceLastInput === 'number' && Number.isFinite(tel.secondsSinceLastInput)) {
          const nativeLastInputMs = Date.now() - Math.max(0, tel.secondsSinceLastInput) * 1000;
          if (nativeLastInputMs > lastInputAtRef.current + 1200) {
            bankIdleBeforeInput(nativeLastInputMs);
            lastInputAtRef.current = nativeLastInputMs;
          }
        }
        await apiFetch(`/devices/${webDeviceCred.deviceId}/telemetry`, {
          method: 'POST',
          headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
          body: JSON.stringify({
            ...tel,
            sessionId: openSession?.id ?? null,
          }),
        }).catch(() => undefined);
      } else {
        agentMissCountRef.current += 1;
        // Require 3 consecutive misses before marking offline so transient loopback hiccups never mark time unverified.
        if (agentMissCountRef.current >= 3) {
          setAgentOnline(false);
        }
      }
      if (diag) setAgentDiagnostics(diag);

      const events = shouldQueryLocalAgent
        ? await queryAgent<Array<{ eventType: string; source: string; occurredAtMs: number }>>('/events')
        : null;
      if (events && events.length > 0) {
        await apiFetch(`/devices/${webDeviceCred.deviceId}/system-events`, {
          method: 'POST',
          headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
          body: JSON.stringify({
            events: events.map((ev) => ({
              sessionId: openSession?.id ?? null,
              eventType: ev.eventType,
              source: ev.source,
              occurredAt: new Date(ev.occurredAtMs).toISOString(),
            })),
          }),
        }).catch(() => undefined);
      }

      const curThreshold = dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300;
      const curIdleAge =
        typeof tel?.secondsSinceLastInput === 'number'
          ? (tel.secondsSinceLastInput as number)
          : Math.max(0, Math.floor((Date.now() - lastInputAtRef.current) / 1000));

      await apiFetch('/tracking/heartbeat', {
        method: 'POST',
        headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
        body: JSON.stringify({
          deviceId: webDeviceCred.deviceId,
          sessionId: openSession?.id ?? null,
          syncPendingCount: 0,
          clientTimestamp: new Date().toISOString(),
          batteryPercent: (tel?.batteryPercent as number | null) ?? null,
          isCharging: (tel?.isCharging as boolean | null) ?? null,
          powerStatus: (tel?.powerStatus as string) ?? undefined,
          monitorCount: (tel?.displayCount as number) ?? 1,
          systemUptimeSeconds: (tel?.systemUptimeSeconds as number | null) ?? null,
          isDisplaySleeping: Boolean(tel?.isDisplaySleeping),
          isScreenLocked: Boolean(tel?.isScreenLocked),
          clockDriftMs: (tel?.clockDriftMs as number) ?? 0,
          activeAppName: (tel?.activeAppName as string | null) ?? null,
          secondsSinceLastInput: curIdleAge,
          lastInputAt: new Date(Math.min(Date.now(), lastInputAtRef.current)).toISOString(),
          isIdle: openSession?.status === 'WORKING' ? curIdleAge >= curThreshold : false,
        }),
      }).catch(() => undefined);
    };

    void pushInventoryAndCaps();
    void sampleAndHeartbeat();

    const actTimer = window.setInterval(() => void flushActivityBucketRef.current(), 15000);
    const hwTimer = window.setInterval(() => void sampleAndHeartbeat(), 10000);
    return () => {
      window.clearInterval(actTimer);
      window.clearInterval(hwTimer);
    };
  }, [webDeviceCred?.deviceId, openSession?.id]);

  const handleRegisterWebDevice = async () => {
    setActionBusy(true);
    try {
      const rawPlatform = (navigator.platform || navigator.userAgent || '').toLowerCase();
      const detectedPlatform = rawPlatform.includes('mac')
        ? 'macos'
        : rawPlatform.includes('linux')
          ? 'linux'
          : 'windows';
      const res = await apiFetch<{
        device: { id: string; deviceName: string };
        deviceCredential: string;
      }>('/devices/register', {
        method: 'POST',
        body: JSON.stringify({
          deviceName: `Web-Workstation (${navigator.platform || detectedPlatform})`,
          platform: detectedPlatform,
          osVersion: navigator.platform || 'Web',
          appVersion: '1.0.0',
        }),
      });
      const bound = { deviceId: res.device.id, deviceCredential: res.deviceCredential };
      queryClient.setQueryData<EmpDashboardPayload | undefined>(['web-emp-dashboard'], (prev) => {
        if (!prev) return prev;
        if (prev.devices.some((d) => d.id === res.device.id)) return prev;
        return {
          ...prev,
          devices: [
            {
              id: res.device.id,
              deviceName: res.device.deviceName,
              platform: 'windows',
              osVersion: navigator.platform || 'Web',
              appVersion: '1.0.0',
              lastSeenAt: new Date().toISOString(),
              lastSyncAt: null,
              syncPendingCount: 0,
              isActive: true,
              revokedAt: null,
              createdAt: new Date().toISOString(),
            },
            ...prev.devices,
          ],
        };
      });
      setWebDeviceCred(bound);
      if (meQuery.data?.id && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(`tekzow_web_dev_${meQuery.data.id}`, JSON.stringify(bound));
          window.sessionStorage.setItem(`tekzow_web_dev_${meQuery.data.id}`, JSON.stringify(bound));
        } catch {}
      }
      await apiFetch('/employee/monitoring-acknowledgement', {
        method: 'POST',
        body: JSON.stringify({ deviceId: res.device.id, version: 'V1.1' }),
      }).catch(() => undefined);
      await apiFetch('/employee/onboarding/complete', { method: 'POST' }).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['desktop-banner-tracking-status'] });
      toast.success(`Registered ${res.device.deviceName}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Device registration failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleClockIn = async () => {
    if (actionBusy || dashboardQuery.data?.openSession) return;
    if (!webDeviceCred) {
      toast.error('Register this workstation first or use the Tekzow Desktop App');
      return;
    }
    setActionBusy(true);
    try {
      const nowMs = Date.now();
      countsRef.current = { keys: 0, clicks: 0, moves: 0, scrolls: 0 };
      setLiveInputCounters({ keys: 0, clicks: 0, scrolls: 0, moves: 0 });
      liveSegmentRef.current = { active: 0, idle: 0, unverified: 0, lastTickMs: nowMs };
      setLiveSegmentState({ active: 0, idle: 0, unverified: 0 });
      setAgentTelemetry(null);
      lastFlushAtRef.current = nowMs;
      lastInputAtRef.current = nowMs;

      // Persist authoritative clock-in on the server first (do not block on native agent)
      const created = await apiFetch<{
        id: string;
        deviceId?: string | null;
        clockInAt: string;
        status: 'WORKING' | 'ON_BREAK' | 'COMPLETED' | 'INTERRUPTED';
      }>('/tracking/clock-in', {
        method: 'POST',
        headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
        body: JSON.stringify({
          deviceId: webDeviceCred.deviceId,
          monitoringAcknowledged: true,
          clientClockInAt: new Date(nowMs).toISOString(),
        }),
      });

      const confirmedMs = new Date(created.clockInAt).getTime();
      liveSegmentRef.current = {
        active: 0,
        idle: 0,
        unverified: 0,
        lastTickMs: Number.isFinite(confirmedMs) ? confirmedMs : nowMs,
      };
      lastFlushAtRef.current = Number.isFinite(confirmedMs) ? confirmedMs : nowMs;
      lastInputAtRef.current = Date.now();

      // Immediately update dashboard cache with the server-confirmed session (0ms wait for refetch)
      queryClient.setQueryData<EmpDashboardPayload>(['web-emp-dashboard'], (old) =>
        old
          ? {
              ...old,
              openSession: {
                id: created.id,
                deviceId: created.deviceId ?? webDeviceCred.deviceId,
                clockInAt: created.clockInAt,
                status: created.status ?? 'WORKING',
                breakSeconds: 0,
                activeSeconds: 0,
                idleSeconds: 0,
                unclassifiedSeconds: 0,
                keyboardCount: 0,
                mouseClickCount: 0,
                mouseScrollCount: 0,
                mouseMovementCount: 0,
                lastInputAt: created.clockInAt,
                breaks: [],
              },
            }
          : old,
      );

      // Kick off native Windows tracker asynchronously after server confirms clock-in
      void queryAgent('/collector/start', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: created.id,
          idleThresholdSeconds: dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300,
        }),
      });

      toast.success('Clocked in');

      // Background reconciliation — never blocks button or timer start
      void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['desktop-banner-tracking-status'] });
      void queryClient.invalidateQueries({ queryKey: ['web-emp-sessions'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Clock-in failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartBreak = async () => {
    if (!webDeviceCred || !dashboardQuery.data?.openSession) return;
    const prevDashboard = queryClient.getQueryData<EmpDashboardPayload>(['web-emp-dashboard']);
    const sessionId = dashboardQuery.data.openSession.id;
    const note = breakNote.trim() || undefined;
    const nowIso = new Date().toISOString();

    setActionBusy(true);
    setBreakNote('');
    // Instant optimistic UI flip (0ms response) — rolls back on error
    queryClient.setQueryData<EmpDashboardPayload>(['web-emp-dashboard'], (old) =>
      old?.openSession
        ? {
            ...old,
            openSession: {
              ...old.openSession,
              status: 'ON_BREAK',
              openBreakStartedAt: nowIso,
            },
          }
        : old,
    );
    try {
      void queryAgent('/collector/break', {
        method: 'POST',
        body: JSON.stringify({ onBreak: true }),
      });
      await Promise.race([
        flushActivityBucket({ force: true }),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
      liveSegmentRef.current = { active: 0, idle: 0, unverified: 0, lastTickMs: Date.now() };
      setLiveSegmentState({ active: 0, idle: 0, unverified: 0 });
      await apiFetch('/tracking/break/start', {
        method: 'POST',
        headers: {
          'X-Device-Credential': webDeviceCred.deviceCredential,
          'X-Device-Id': webDeviceCred.deviceId,
        },
        body: JSON.stringify({ sessionId, note }),
      });
      void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['desktop-banner-tracking-status'] });
      toast.success('Break started');
    } catch (err) {
      if (prevDashboard) {
        queryClient.setQueryData(['web-emp-dashboard'], prevDashboard);
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not start break');
    } finally {
      setActionBusy(false);
    }
  };

  const handleEndBreak = async () => {
    if (!webDeviceCred || !dashboardQuery.data?.openSession) return;
    const prevDashboard = queryClient.getQueryData<EmpDashboardPayload>(['web-emp-dashboard']);
    const sessionId = dashboardQuery.data.openSession.id;

    setActionBusy(true);
    // Instant optimistic UI flip (0ms response) — rolls back on error
    queryClient.setQueryData<EmpDashboardPayload>(['web-emp-dashboard'], (old) =>
      old?.openSession
        ? {
            ...old,
            openSession: {
              ...old.openSession,
              status: 'WORKING',
              openBreakStartedAt: null,
            },
          }
        : old,
    );
    try {
      lastFlushAtRef.current = Date.now();
      void queryAgent('/collector/break', {
        method: 'POST',
        body: JSON.stringify({ onBreak: false }),
      });
      await apiFetch('/tracking/break/end', {
        method: 'POST',
        headers: {
          'X-Device-Credential': webDeviceCred.deviceCredential,
          'X-Device-Id': webDeviceCred.deviceId,
        },
        body: JSON.stringify({ sessionId }),
      });
      void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['desktop-banner-tracking-status'] });
      toast.success('Break ended');
    } catch (err) {
      if (prevDashboard) {
        queryClient.setQueryData(['web-emp-dashboard'], prevDashboard);
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not end break');
    } finally {
      setActionBusy(false);
    }
  };

  const handleClockOut = async () => {
    if (!webDeviceCred || !dashboardQuery.data?.openSession) return;
    const prevDashboard = queryClient.getQueryData<EmpDashboardPayload>(['web-emp-dashboard']);
    const sessionId = dashboardQuery.data.openSession.id;

    setActionBusy(true);
    try {
      void queryAgent('/collector/stop', { method: 'POST' });
      // Bound pre-clockout activity flush so slow network never stalls clock-out button
      await Promise.race([
        flushActivityBucket({ force: true }),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
      liveSegmentRef.current = { active: 0, idle: 0, unverified: 0, lastTickMs: 0 };
      setLiveSegmentState({ active: 0, idle: 0, unverified: 0 });
      countsRef.current = { keys: 0, clicks: 0, moves: 0, scrolls: 0 };
      setLiveInputCounters({ keys: 0, clicks: 0, scrolls: 0, moves: 0 });
      queryClient.setQueryData<EmpDashboardPayload>(['web-emp-dashboard'], (old) =>
        old ? { ...old, openSession: null } : old,
      );
      await apiFetch('/tracking/clock-out', {
        method: 'POST',
        headers: {
          'X-Device-Credential': webDeviceCred.deviceCredential,
          'X-Device-Id': webDeviceCred.deviceId,
        },
        body: JSON.stringify({ sessionId }),
      });
      try {
        window.localStorage.removeItem(`tekzow_act_buf_${sessionId}`);
        window.localStorage.removeItem(`tekzow_act_pending_${sessionId}`);
      } catch {
        // ignore
      }
      void queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['desktop-banner-tracking-status'] });
      void queryClient.invalidateQueries({ queryKey: ['web-emp-sessions'] });
      toast.success('Clocked out — session saved');
    } catch (err) {
      if (prevDashboard) {
        queryClient.setQueryData(['web-emp-dashboard'], prevDashboard);
      }
      toast.error(err instanceof ApiError ? err.message : 'Clock-out failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAcknowledgeNotice = async () => {
    try {
      await apiFetch('/employee/monitoring-acknowledgement', {
        method: 'POST',
        body: JSON.stringify({ version: 'V1.1' }),
      });
      await queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      toast.success('Privacy & monitoring notice acknowledged');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to acknowledge');
    }
  };

  const logout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  };

  const liveTimers = useMemo(() => {
    void tick;
    if (!openSession) return { elapsed: 0, breakTotal: 0, net: 0, currentBreak: 0 };
    const nowMs = Date.now();
    const elapsed = Math.max(0, Math.floor((nowMs - new Date(openSession.clockInAt).getTime()) / 1000));
    let closedBreak = 0;
    let currentBreak = 0;
    let foundOpenBreak = false;
    for (const b of openSession.breaks) {
      if (b.endedAt) closedBreak += b.durationSeconds;
      else {
        foundOpenBreak = true;
        currentBreak += Math.max(0, Math.floor((nowMs - new Date(b.startedAt).getTime()) / 1000));
      }
    }
    if (
      !foundOpenBreak &&
      openSession.status === 'ON_BREAK' &&
      (openSession as { openBreakStartedAt?: string | null }).openBreakStartedAt
    ) {
      const startedMs = new Date(
        (openSession as { openBreakStartedAt?: string | null }).openBreakStartedAt!,
      ).getTime();
      if (Number.isFinite(startedMs)) {
        currentBreak = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
      }
    }
    const breakTotal = Math.max(openSession.breakSeconds, closedBreak + currentBreak);
    return { elapsed, breakTotal, net: Math.max(0, elapsed - breakTotal), currentBreak };
  }, [tick, openSession]);

  // Fast 2-second local loopback telemetry sync while clocked in and desktop agent is connected
  useEffect(() => {
    if (!openSession || openSession.status !== 'WORKING' || !agentOnline) return;
    let active = true;
    const pollFast = async () => {
      const tel = await queryAgent<Record<string, unknown>>('/telemetry');
      if (!active) return;
      if (tel) {
        agentMissCountRef.current = 0;
        setAgentTelemetry(tel);
        // Prefer exact OS lastInputAtMs from GetLastInputInfo to avoid integer-second Math.floor forward creep.
        if (typeof tel.lastInputAtMs === 'number' && Number.isFinite(tel.lastInputAtMs) && tel.lastInputAtMs > 0) {
          if (tel.lastInputAtMs > lastInputAtRef.current + 1200) {
            bankIdleBeforeInput(tel.lastInputAtMs);
          }
          lastInputAtRef.current = tel.lastInputAtMs;
        } else if (typeof tel.secondsSinceLastInput === 'number' && Number.isFinite(tel.secondsSinceLastInput)) {
          const nativeLastInputMs = Date.now() - Math.max(0, tel.secondsSinceLastInput) * 1000;
          if (nativeLastInputMs > lastInputAtRef.current + 1200) {
            bankIdleBeforeInput(nativeLastInputMs);
            lastInputAtRef.current = nativeLastInputMs;
          }
        }
        // NOTE: Do NOT overwrite liveSegmentRef.current here — the single 1Hz step() accumulator owns active/idle/unverified.
      } else {
        agentMissCountRef.current += 1;
        if (agentMissCountRef.current >= 3) {
          setAgentOnline(false);
        }
      }
    };
    const id = window.setInterval(() => void pollFast(), 2000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [openSession?.id, openSession?.status, agentOnline]);

  const idleThresholdSec = dashboardQuery.data?.settings?.idleThresholdSeconds ?? 300;
  const liveIdleAgeSec = useMemo(() => {
    void tick;
    if (!openSession || openSession.status !== 'WORKING') return 0;
    return Math.max(0, Math.floor((Date.now() - lastInputAtRef.current) / 1000));
  }, [tick, openSession]);

  const isCurrentlyIdle = Boolean(
    openSession && openSession.status === 'WORKING' && liveIdleAgeSec >= idleThresholdSec,
  );

  // Single source of truth for live session active / idle / unverified totals
  // using timestamp-based open intervals:
  //   ActiveTime = PreviousActiveTime + (Now - ActiveStartTime)
  // so neither Active nor Idle resets or freezes between heartbeats/flushes.
  const liveSessionMetrics = useMemo(() => {
    void tick;
    if (!openSession) {
      sessionIdleHighWaterRef.current = 0;
      sessionActiveHighWaterRef.current = 0;
      activeIntervalStartMsRef.current = null;
      activeIntervalBaseRef.current = 0;
      idleHighWaterSessionIdRef.current = null;
      return {
        liveSessionActive: 0,
        liveSessionIdle: 0,
        liveSessionUncl: 0,
      };
    }
    if (idleHighWaterSessionIdRef.current !== openSession.id) {
      idleHighWaterSessionIdRef.current = openSession.id;
      sessionIdleHighWaterRef.current = 0;
      sessionActiveHighWaterRef.current = 0;
      activeIntervalStartMsRef.current = null;
      activeIntervalBaseRef.current = 0;
    }
    const nowMs = Date.now();
    const pendingAct = pendingBatchesRef.current.reduce(
      (s, b) => s + (Number(b.activeSeconds) || 0),
      0,
    );
    const pendingIdl = pendingBatchesRef.current.reduce(
      (s, b) => s + (Number(b.idleSeconds) || 0),
      0,
    );
    const persistedAct =
      typeof (openSession as { persistedActiveSeconds?: number }).persistedActiveSeconds === 'number'
        ? (openSession as { persistedActiveSeconds?: number }).persistedActiveSeconds!
        : openSession.activeSeconds;
    const persistedIdl =
      typeof (openSession as { persistedIdleSeconds?: number }).persistedIdleSeconds === 'number'
        ? (openSession as { persistedIdleSeconds?: number }).persistedIdleSeconds!
        : openSession.idleSeconds;
    const accumulatedAct = persistedAct + pendingAct + liveSegmentState.active;
    const accumulatedIdl = persistedIdl + pendingIdl + liveSegmentState.idle;
    // Account for continuous inactivity past the idle threshold even before the next batch flush
    // or dashboard refetch (matches backend computeLiveOpenIntervalMetrics).
    const continuousIdleNowSec = isCurrentlyIdle
      ? Math.max(0, liveIdleAgeSec - idleThresholdSec + 1)
      : 0;
    const rawIdle = Math.max(
      openSession.idleSeconds,
      accumulatedIdl,
      continuousIdleNowSec,
      sessionIdleHighWaterRef.current,
    );

    const isWorkingAndActive = openSession.status === 'WORKING' && !isCurrentlyIdle;
    let rawActive = Math.max(
      openSession.activeSeconds,
      accumulatedAct,
      sessionActiveHighWaterRef.current,
    );

    if (isWorkingAndActive) {
      if (activeIntervalStartMsRef.current === null) {
        activeIntervalStartMsRef.current = nowMs;
        activeIntervalBaseRef.current = rawActive;
      }
      const openActiveSec = Math.max(
        0,
        Math.floor((nowMs - activeIntervalStartMsRef.current) / 1000),
      );
      const timestampActiveTotal = activeIntervalBaseRef.current + openActiveSec;
      rawActive = Math.max(rawActive, timestampActiveTotal);
    } else if (activeIntervalStartMsRef.current !== null) {
      // Close the active interval cleanly at the idle threshold boundary (or now on break)
      const boundaryEndMs = isCurrentlyIdle
        ? Math.min(nowMs, lastInputAtRef.current + Math.max(0, idleThresholdSec - 1) * 1000)
        : nowMs;
      const closedActiveSec = Math.max(
        0,
        Math.floor((boundaryEndMs - activeIntervalStartMsRef.current) / 1000),
      );
      const closedTotal = activeIntervalBaseRef.current + closedActiveSec;
      sessionActiveHighWaterRef.current = Math.max(
        sessionActiveHighWaterRef.current,
        closedTotal,
      );
      activeIntervalStartMsRef.current = null;
      activeIntervalBaseRef.current = sessionActiveHighWaterRef.current;
      rawActive = Math.max(rawActive, sessionActiveHighWaterRef.current);
    }

    const liveSessionIdle = Math.min(liveTimers.net, Math.max(0, rawIdle));
    if (liveSessionIdle > sessionIdleHighWaterRef.current) {
      sessionIdleHighWaterRef.current = liveSessionIdle;
    }
    const liveSessionActive = Math.min(
      Math.max(0, liveTimers.net - liveSessionIdle),
      Math.max(0, rawActive),
    );
    if (liveSessionActive > sessionActiveHighWaterRef.current) {
      sessionActiveHighWaterRef.current = liveSessionActive;
    }
    const liveSessionUncl = Math.max(0, liveTimers.net - liveSessionActive - liveSessionIdle);
    return { liveSessionActive, liveSessionIdle, liveSessionUncl };
  }, [
    tick,
    openSession,
    liveSegmentState.active,
    liveSegmentState.idle,
    liveTimers.net,
    isCurrentlyIdle,
    liveIdleAgeSec,
    idleThresholdSec,
  ]);

  // Immediately inform backend & refresh rankings when crossing Idle Threshold (Active <-> Idle)
  useEffect(() => {
    if (!openSession || openSession.status !== 'WORKING' || !webDeviceCred) {
      lastReportedIdleStateRef.current = 'ACTIVE';
      return;
    }
    const desired: 'ACTIVE' | 'IDLE' = isCurrentlyIdle ? 'IDLE' : 'ACTIVE';
    if (desired === lastReportedIdleStateRef.current) return;
    const nowMs = Date.now();
    if (nowMs - lastIdleTransitionPushRef.current < 1500) return;

    lastReportedIdleStateRef.current = desired;
    lastIdleTransitionPushRef.current = nowMs;

    void apiFetch('/tracking/heartbeat', {
      method: 'POST',
      headers: { 'X-Device-Credential': webDeviceCred.deviceCredential },
      body: JSON.stringify({
        deviceId: webDeviceCred.deviceId,
        sessionId: openSession.id,
        syncPendingCount: 0,
        clientTimestamp: new Date(nowMs).toISOString(),
        secondsSinceLastInput: liveIdleAgeSec,
        lastInputAt: new Date(Math.min(nowMs, lastInputAtRef.current)).toISOString(),
        isIdle: desired === 'IDLE',
      }),
    })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['smart-ranking-live'] });
        queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
      })
      .catch(() => undefined);
  }, [isCurrentlyIdle, liveIdleAgeSec, openSession, webDeviceCred, queryClient]);

  if (meQuery.isLoading || !meQuery.data || meQuery.data.role !== 'EMPLOYEE') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-secondary)]">
        Loading your Tekzow workspace...
      </div>
    );
  }

  const data = dashboardQuery.data;
  const activeNav = NAV_ITEMS.find((n) => n.id === tab) ?? NAV_ITEMS[0];
  const unreadCount = data?.unreadNotificationsCount ?? 0;
  const isMessagesTab = tab === 'messages';

  return (
    <div className="h-dvh overflow-hidden flex tekzow-grid-paper text-[var(--text-primary)]">
      {/* Sidebar */}
      <aside
        aria-label="Employee Navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-200 md:sticky md:top-0 md:h-dvh ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${sidebarCollapsed ? 'w-16' : 'w-60'}`}
      >
        <div className="h-14 flex items-center justify-between px-4 border-b border-[var(--border-subtle)] shrink-0">
          {!sidebarCollapsed && (
            <div className="flex items-center min-w-0">
              <TekzowLogo variant="full" size={30} />
            </div>
          )}
          <button
            type="button"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden md:flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="md:hidden h-8 w-8 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!sidebarCollapsed && (
          <div className="mx-3 mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)] truncate">{meQuery.data.fullName}</span>
              <Badge tone="emerald">Active</Badge>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="font-mono font-medium text-[var(--text-secondary)]">{meQuery.data.employeeCode}</span>
              <span className="truncate">{meQuery.data.department}</span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-subtle)] text-[11px]">
              <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span className={`h-2 w-2 rounded-full ${socketConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {socketConnected ? 'Live' : 'Connected'}
              </span>
              <span className="font-medium text-[var(--text-primary)]">
                {openSession
                  ? openSession.status === 'ON_BREAK'
                    ? 'On Break'
                    : isCurrentlyIdle
                      ? 'Idle'
                      : 'Working'
                  : 'Not Clocked In'}
              </span>
            </div>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => {
                  navigateTab(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[#2563EB] dark:text-blue-400 font-semibold'
                    : 'text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#2563EB] dark:text-blue-400' : 'text-[var(--text-muted)]'
                    }`}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.id === 'notifications' && unreadCount > 0 && (
                  <span className="rounded-full bg-[#DC2626] text-white px-1.5 py-0.5 text-[10px] font-semibold">
                    {unreadCount}
                  </span>
                )}
                {!sidebarCollapsed && item.id === 'messages' && totalUnreadChat > 0 && (
                  <span className="rounded-full bg-[#2563EB] text-white px-1.5 py-0.5 text-[10px] font-semibold">
                    {totalUnreadChat}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-5 flex items-center justify-between gap-2 shrink-0 overflow-x-hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden h-9 w-9 shrink-0 flex items-center justify-center rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {meQuery.data.designation} · {meQuery.data.department}
              </div>
              <h1 className="text-sm font-semibold text-[var(--text-primary)] truncate">{activeNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {data && (
              <div className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-[#2563EB] dark:text-blue-400 whitespace-nowrap">
                <span>Daily Target: {formatMinutesAsHoursMinutes(data.employee.dailyTargetMinutes)}</span>
              </div>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="h-8 w-8 shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button variant="secondary" size="sm" onClick={() => navigateTab('notifications')}>
              <Bell className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{unreadCount > 0 ? `${unreadCount} Unread` : 'Notifications'}</span>
              {unreadCount > 0 && <span className="sm:hidden">{unreadCount}</span>}
            </Button>
            <Button variant="secondary" size="sm" onClick={logout}>
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        </header>

        <main
          className={
            isMessagesTab
              ? 'flex-1 min-h-0 overflow-hidden p-2 md:p-3 flex flex-col'
              : 'flex-1 overflow-y-auto p-3.5 pb-24 md:p-6 md:pb-6'
          }
        >
          <div
            className={
              isMessagesTab
                ? 'flex-1 min-h-0 w-full flex flex-col'
                : 'max-w-6xl mx-auto space-y-6'
            }
          >
            {!isMessagesTab && (
              <DesktopTrackerBanner
                fetchEmployeeStatus
                externalOnline={agentOnline}
                onOpenDevices={() => navigateTab('devices')}
              />
            )}
            {dashboardQuery.isError && tab === 'overview' ? (
              <ErrorState
                message={
                  dashboardQuery.error instanceof ApiError
                    ? dashboardQuery.error.message
                    : 'Unable to load your records'
                }
                onRetry={() => dashboardQuery.refetch()}
              />
            ) : !data && tab === 'overview' ? (
              <div className="text-xs text-[var(--text-secondary)]">Loading employee telemetry...</div>
            ) : (
              <>
                {tab === 'overview' && data && (
                  <>
                    {/* Declared Holiday / Approved Leave Banners (backend priority: Holiday -> Leave) */}
                    {myLeavesQuery.data?.todayHoliday ? (
                      <CompanyHolidayTodayBanner holiday={myLeavesQuery.data.todayHoliday} />
                    ) : myLeavesQuery.data?.todayLeave ? (
                      <ApprovedLeaveTodayBanner leave={myLeavesQuery.data.todayLeave} />
                    ) : null}

                    {/* Contextual Employee Onboarding Checklist (persisted DB state + interactive Web Setup) */}
                    {(!data.employee.monitoringAcknowledgedAt ||
                      data.devices.length === 0 ||
                      (data.recentSessions?.length ?? 0) === 0) && (
                      <Card className="p-4 border-cyan-500/25 bg-cyan-500/5 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-cyan-300">Employee Onboarding Checklist</div>
                          <div className="flex flex-wrap gap-2">
                            {data.devices.length === 0 && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={actionBusy}
                                onClick={handleRegisterWebDevice}
                              >
                                Register Workstation
                              </Button>
                            )}
                            {!data.employee.monitoringAcknowledgedAt && (
                              <Button size="sm" variant="secondary" onClick={handleAcknowledgeNotice}>
                                Acknowledge Privacy Notice
                              </Button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          {[
                            { label: 'Account activated', done: true },
                            { label: 'Desktop device registered', done: data.devices.length > 0 },
                            {
                              label: 'Monitoring notice acknowledged',
                              done: Boolean(data.employee.monitoringAcknowledgedAt),
                            },
                            {
                              label: 'First work session recorded',
                              done: (data.recentSessions?.length ?? 0) > 0,
                            },
                          ].map((step) => (
                            <div
                              key={step.label}
                              className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  step.done ? 'bg-emerald-400' : 'bg-slate-600'
                                }`}
                              />
                              <span>{step.label}</span>
                            </div>
                          ))}
                        </div>
                      </Card>
                    )}

                    {/* Current Session Console Card (PixelFolio Window Chrome + Handheld Olive LCD Clock) */}
                    <Card className="overflow-hidden">
                      <div className="flex items-center justify-between border-b-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className="flex items-center gap-1" aria-hidden="true">
                            <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#DC2626]" />
                            <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#FACC15]" />
                            <span className="h-2.5 w-2.5 border border-[var(--border-subtle)] bg-[#00E5FF]" />
                          </span>
                          <span className="font-semibold tracking-wider text-[10px] uppercase text-[var(--text-primary)] ml-1">
                            Work Session Console
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          SRS V1.0 · IST
                        </span>
                      </div>

                      <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Badge
                              className="-rotate-1"
                              tone={
                                openSession?.status === 'WORKING'
                                  ? isCurrentlyIdle
                                    ? 'amber'
                                    : 'emerald'
                                  : openSession?.status === 'ON_BREAK'
                                    ? 'cyan'
                                    : 'neutral'
                              }
                            >
                              {openSession
                                ? openSession.status === 'ON_BREAK'
                                  ? 'ON BREAK'
                                  : isCurrentlyIdle
                                    ? 'IDLE (THRESHOLD REACHED)'
                                    : 'ACTIVE'
                                : 'NOT CLOCKED IN'}
                            </Badge>
                            {openSession && (
                              <button
                                type="button"
                                onClick={() => router.push(`/employee/sessions/${openSession.id}`)}
                                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[#2563EB] underline-offset-2 hover:underline cursor-pointer"
                              >
                                Clocked in at {formatIstTimestamp(openSession.clockInAt)}
                              </button>
                            )}
                            {agentOnline ? (
                              <Badge className="rotate-1" tone="cyan">
                                Windows Agent Connected (All Apps &amp; Tabs)
                              </Badge>
                            ) : (
                              <button
                                type="button"
                                onClick={() => navigateTab('devices')}
                                title="Browsers block reading keystrokes in other tabs. Click to download & run the local Windows Agent for all-tab & all-app detection."
                                className="cursor-pointer"
                              >
                                <Badge className="rotate-1 hover:bg-amber-50 dark:bg-amber-500/15" tone="neutral">
                                  Browser Tab Only · Enable All-Tab Agent →
                                </Badge>
                              </button>
                            )}
                          </div>

                          <div className="inline-block rounded-xl border border-[var(--border-subtle)] bg-[#DCE8B2] px-5 py-2.5 shadow-xs">
                            {openSession ? (
                              <button
                                type="button"
                                onClick={() => router.push(`/employee/sessions/${openSession.id}`)}
                                className="block font-mono text-3xl font-bold tracking-tight tabular-nums text-[#1A2E05] hover:opacity-80 transition-opacity cursor-pointer"
                                title="Open full Session Intelligence & 7-Page PDF Report"
                              >
                                {formatSecondsAsClock(liveTimers.elapsed)}
                              </button>
                            ) : (
                              <div className="font-mono text-3xl font-bold tracking-tight tabular-nums text-[#1A2E05]">
                                {formatSecondsAsClock(liveTimers.elapsed)}
                              </div>
                            )}
                          </div>

                          <p className="text-xs text-[var(--text-secondary)]">
                            Today net work:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {formatMinutesAsHoursMinutes(
                                Math.max(data.todaySummary?.netWorkMinutes ?? 0, Math.floor(liveTimers.net / 60)),
                              )}
                            </strong>{' '}
                            · Daily target: {formatMinutesAsHoursMinutes(data.employee.dailyTargetMinutes)}
                            {(openSession || data.todaySummary) && (() => {
                              const pendingKeys = openSession
                                ? pendingBatchesRef.current.reduce(
                                    (s, b) => s + (Number(b.keyboardCount) || 0),
                                    0,
                                  )
                                : 0;
                              const pendingClicks = openSession
                                ? pendingBatchesRef.current.reduce(
                                    (s, b) => s + (Number(b.mouseClickCount) || 0),
                                    0,
                                  )
                                : 0;
                              const pendingScrolls = openSession
                                ? pendingBatchesRef.current.reduce(
                                    (s, b) => s + (Number(b.mouseScrollCount) || 0),
                                    0,
                                  )
                                : 0;
                              const bufKeys = openSession
                                ? Math.max(liveInputCounters.keys, (agentTelemetry?.keyboardCount as number) ?? 0)
                                : 0;
                              const bufClicks = openSession
                                ? Math.max(liveInputCounters.clicks, (agentTelemetry?.mouseClickCount as number) ?? 0)
                                : 0;
                              const bufScrolls = openSession
                                ? Math.max(liveInputCounters.scrolls, (agentTelemetry?.mouseScrollCount as number) ?? 0)
                                : 0;
                              const sessionKeys = (openSession?.keyboardCount ?? 0) + pendingKeys + bufKeys;
                              const sessionClicks = (openSession?.mouseClickCount ?? 0) + pendingClicks + bufClicks;
                              const sessionScrolls = (openSession?.mouseScrollCount ?? 0) + pendingScrolls + bufScrolls;
                              const totalKeys =
                                Math.max(data.todaySummary?.keyboardCount ?? 0, openSession?.keyboardCount ?? 0) +
                                pendingKeys +
                                bufKeys;
                              const totalClicks =
                                Math.max(data.todaySummary?.mouseClickCount ?? 0, openSession?.mouseClickCount ?? 0) +
                                pendingClicks +
                                bufClicks;
                              const totalScrolls =
                                Math.max(data.todaySummary?.mouseScrollCount ?? 0, openSession?.mouseScrollCount ?? 0) +
                                pendingScrolls +
                                bufScrolls;
                              return (
                                <span className="ml-2 font-mono text-[11px] font-semibold text-[#5b21b6] dark:text-[#a78bfa]">
                                  {openSession && (
                                    <>
                                      · Session: <strong>{sessionKeys}</strong> keys ·{' '}
                                      <strong>{sessionClicks}</strong> clicks ·{' '}
                                      <strong>{sessionScrolls}</strong> scrolls{' '}
                                    </>
                                  )}
                                  · Today Total:{' '}
                                  <strong data-testid="today-keys-total">{totalKeys}</strong> keys ·{' '}
                                  <strong data-testid="today-clicks-total">{totalClicks}</strong> clicks ·{' '}
                                  <strong data-testid="today-scrolls-total">{totalScrolls}</strong> scrolls
                                </span>
                              );
                            })()}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                            <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5">
                              Idle Threshold: <strong>{idleThresholdSec}s</strong>
                            </span>
                            {openSession && (() => {
                              const { liveSessionActive, liveSessionIdle } = liveSessionMetrics;
                              return (
                                <>
                                  <span
                                    className={`rounded border px-2 py-0.5 ${
                                      isCurrentlyIdle
                                        ? 'border-amber-500/60 bg-amber-500/10 text-amber-500'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                                    }`}
                                  >
                                    Inactivity: <strong>{liveIdleAgeSec}s</strong> / {idleThresholdSec}s
                                  </span>
                                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-emerald-500">
                                    Session Active: <strong>{formatSecondsAsClock(liveSessionActive)}</strong>
                                  </span>
                                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-amber-500">
                                    Session Idle: <strong>{formatSecondsAsClock(liveSessionIdle)}</strong>
                                  </span>
                                </>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {!webDeviceCred ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={actionBusy}
                              onClick={handleRegisterWebDevice}
                            >
                              <Laptop className="h-4 w-4" /> Enable Web Clock-In on This Device
                            </Button>
                          ) : !openSession ? (
                            <Button loading={actionBusy} onClick={handleClockIn}>
                              <Play className="h-4 w-4" /> Clock In
                            </Button>
                          ) : (
                            <>
                              {openSession.status !== 'ON_BREAK' ? (
                                <>
                                  <Input
                                    value={breakNote}
                                    onChange={(e) => setBreakNote(e.target.value)}
                                    placeholder="Break note (optional)"
                                    className="w-52"
                                  />
                                  <Button variant="secondary" loading={actionBusy} onClick={handleStartBreak}>
                                    <Coffee className="h-4 w-4" /> Start Break
                                  </Button>
                                </>
                              ) : (
                                <Button variant="primary" loading={actionBusy} onClick={handleEndBreak}>
                                  <Play className="h-4 w-4" /> End Break ({formatSecondsAsClock(liveTimers.currentBreak)})
                                </Button>
                              )}
                              <Button variant="danger" loading={actionBusy} onClick={handleClockOut}>
                                <Square className="h-4 w-4" /> Clock Out
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </Card>

                    {/* Active Smart Time & Break Scheduler Live Bar */}
                    {activeSchedule && activeLiveSchedule && activeSchedule.isEnabled && (
                      <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-[#2563EB]/40 bg-[#2563EB]/5 text-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] text-white shrink-0">
                            <AlarmClock className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[var(--text-primary)] truncate">
                                Smart Scheduler: {activeSchedule.title}
                              </span>
                              <Badge
                                tone={
                                  activeLiveSchedule.phase === 'WORKING'
                                    ? 'emerald'
                                    : activeLiveSchedule.phase === 'ON_BREAK'
                                      ? 'amber'
                                      : activeLiveSchedule.phase === 'PAUSED'
                                        ? 'rose'
                                        : 'cyan'
                                }
                              >
                                {activeLiveSchedule.phase}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">
                              {activeLiveSchedule.currentSlot
                                ? `Active: ${activeLiveSchedule.currentSlot.title} · Countdown ${formatSecondsAsClock(activeLiveSchedule.countdownSeconds)}`
                                : activeLiveSchedule.nextSlot
                                  ? `Next: ${activeLiveSchedule.nextSlot.title} in ${formatSecondsAsClock(activeLiveSchedule.countdownSeconds)}`
                                  : 'Today’s schedule completed.'}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activeLiveSchedule.phase === 'PAUSED' ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                void apiFetch(`/employee/scheduler/${activeSchedule.id}/resume`, {
                                  method: 'POST',
                                }).then(() => {
                                  queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
                                  queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
                                })
                              }
                            >
                              <Play className="h-3 w-3" /> Resume
                            </Button>
                          ) : (
                            ['WORKING', 'ON_BREAK', 'BEFORE_START'].includes(activeLiveSchedule.phase) && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  void apiFetch(`/employee/scheduler/${activeSchedule.id}/pause`, {
                                    method: 'POST',
                                  }).then(() => {
                                    queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
                                    queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
                                  })
                                }
                              >
                                <Pause className="h-3 w-3" /> Pause
                              </Button>
                            )
                          )}
                          {activeLiveSchedule.currentSlot?.slotType === 'BREAK' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                void apiFetch(
                                  `/employee/scheduler/${activeSchedule.id}/skip-break`,
                                  { method: 'POST' },
                                ).then(() => {
                                  queryClient.invalidateQueries({ queryKey: ['web-emp-scheduler'] });
                                  queryClient.invalidateQueries({ queryKey: ['web-emp-dashboard'] });
                                })
                              }
                            >
                              <FastForward className="h-3 w-3" /> Skip Break
                            </Button>
                          )}
                          <Button size="sm" variant="secondary" onClick={() => navigateTab('scheduler')}>
                            Open Scheduler
                          </Button>
                        </div>
                      </Card>
                    )}

                    {/* Today Statistics (click any metric to inspect the active or latest session) */}
                    {(() => {
                      const primarySessionId = openSession?.id ?? data.recentSessions?.[0]?.id ?? null;
                      const sessionHref = primarySessionId ? `/employee/sessions/${primarySessionId}` : undefined;
                      const { liveSessionActive, liveSessionIdle, liveSessionUncl } = liveSessionMetrics;
                      const liveActiveMin = Math.max(
                        data.todaySummary?.activeMinutes ?? 0,
                        Math.floor(liveSessionActive / 60),
                      );
                      const liveIdleMin = Math.max(
                        data.todaySummary?.idleMinutes ?? 0,
                        Math.floor(liveSessionIdle / 60),
                      );
                      const liveUnclMin = Math.max(
                        data.todaySummary?.unclassifiedMinutes ?? 0,
                        Math.floor(liveSessionUncl / 60),
                      );
                      const liveBreakMin = Math.max(
                        data.todaySummary?.breakMinutes ?? 0,
                        Math.floor(liveTimers.breakTotal / 60),
                      );
                      const liveNetMin = Math.max(
                        data.todaySummary?.netWorkMinutes ?? 0,
                        Math.floor(liveTimers.net / 60),
                        liveActiveMin + liveIdleMin + liveUnclMin,
                      );
                      const totalTrackedMin = liveActiveMin + liveIdleMin + liveUnclMin;
                      const activePct =
                        totalTrackedMin > 0 ? Math.round((liveActiveMin / totalTrackedMin) * 100) : 0;
                      const idlePct =
                        totalTrackedMin > 0 ? Math.round((liveIdleMin / totalTrackedMin) * 100) : 0;
                      return (
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
                          <StatCard
                            label="Today Net Work"
                            value={formatMinutesAsHoursMinutes(liveNetMin)}
                            sublabel={`Daily target: ${formatMinutesAsHoursMinutes(data.employee.dailyTargetMinutes)}${liveUnclMin > 0 ? ` · ${formatMinutesAsHoursMinutes(liveUnclMin)} unverified` : ''}`}
                            icon={<Clock className="h-4 w-4 text-cyan-400" />}
                            accent="cyan"
                            href={sessionHref}
                          />
                          <StatCard
                            label="Today Active"
                            value={formatMinutesAsHoursMinutes(liveActiveMin)}
                            sublabel={
                              totalTrackedMin > 0
                                ? `${activePct}% of tracked time${openSession ? ` · ${formatSecondsAsClock(liveSessionActive)}` : ''}`
                                : openSession && !isCurrentlyIdle && openSession.status === 'WORKING'
                                  ? `Active now · ${formatSecondsAsClock(liveSessionActive)}`
                                  : 'Keyboard / mouse activity'
                            }
                            icon={<Activity className="h-4 w-4 text-emerald-500" />}
                            accent="emerald"
                            href={sessionHref}
                          />
                          <StatCard
                            label="Today Idle"
                            value={formatMinutesAsHoursMinutes(liveIdleMin)}
                            sublabel={
                              isCurrentlyIdle
                                ? `Idle now: ${formatSecondsAsClock(liveIdleAgeSec)} · Total: ${formatSecondsAsClock(liveSessionIdle)}`
                                : `Threshold: ${idleThresholdSec}s${totalTrackedMin > 0 ? ` · ${idlePct}% idle` : ''}`
                            }
                            icon={<Clock className="h-4 w-4 text-rose-500" />}
                            accent="rose"
                            href={sessionHref}
                          />
                          <StatCard
                            label="Today Break"
                            value={formatMinutesAsHoursMinutes(liveBreakMin)}
                            sublabel={
                              openSession?.status === 'ON_BREAK'
                                ? `On break: ${formatSecondsAsClock(liveTimers.currentBreak)} · Total: ${formatSecondsAsClock(liveTimers.breakTotal)}`
                                : openSession && liveTimers.breakTotal > 0
                                  ? `Session break: ${formatSecondsAsClock(liveTimers.breakTotal)}`
                                  : 'Scheduled & approved breaks'
                            }
                            icon={<Coffee className="h-4 w-4 text-amber-500" />}
                            accent="amber"
                            href={sessionHref}
                          />
                        </div>
                      );
                    })()}

                    {/* Weekly Progress & Activity Timeline */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      <Card className="p-5 lg:col-span-2 space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <h2 className="text-sm font-semibold">Recent Work Sessions</h2>
                            <p className="text-xs text-[var(--text-secondary)]">
                              Weekly Net: {formatMinutesAsHoursMinutes(data.weekly.netWorkMinutes)} /{' '}
                              {formatMinutesAsHoursMinutes(data.weekly.targetMinutes)} ({data.weekly.completionPct}%)
                            </p>
                          </div>
                          <Button variant="secondary" size="sm" onClick={() => navigateTab('sessions')}>
                            View All Sessions
                          </Button>
                        </div>

                        {(data.recentSessions?.length ?? 0) === 0 ? (
                          <EmptyState
                            title="No sessions recorded yet"
                            description="Clock in via the Tekzow Windows Desktop Application or enable web clock-in above."
                          />
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                                <tr>
                                  <th className="py-2">Clock In</th>
                                  <th className="py-2">Net</th>
                                  <th className="py-2">Break</th>
                                  <th className="py-2">Status</th>
                                  <th className="py-2 text-right">Correction</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--border-subtle)]">
                                {(data.recentSessions ?? []).map((s) => (
                                  <tr key={s.id} className="hover:bg-[var(--bg-elevated)]/40">
                                    <td className="py-2 tabular-nums">
                                      <button
                                        type="button"
                                        onClick={() => router.push(`/employee/sessions/${s.id}`)}
                                        className="hover:text-cyan-300 underline-offset-2 hover:underline cursor-pointer"
                                      >
                                        {formatIstTimestamp(s.clockInAt)}
                                      </button>
                                    </td>
                                    <td className="py-2 font-mono tabular-nums">
                                      <button
                                        type="button"
                                        onClick={() => router.push(`/employee/sessions/${s.id}`)}
                                        className="hover:text-cyan-300 cursor-pointer"
                                      >
                                        {formatSecondsAsClock(s.netWorkSeconds)}
                                      </button>
                                    </td>
                                    <td className="py-2 font-mono tabular-nums">
                                      <button
                                        type="button"
                                        onClick={() => router.push(`/employee/sessions/${s.id}`)}
                                        className="hover:text-amber-300 cursor-pointer"
                                      >
                                        {formatSecondsAsClock(s.breakSeconds)}
                                      </button>
                                    </td>
                                    <td className="py-2">
                                      <button
                                        type="button"
                                        onClick={() => router.push(`/employee/sessions/${s.id}`)}
                                        className="cursor-pointer"
                                      >
                                        <Badge tone="cyan">{s.status}</Badge>
                                      </button>
                                    </td>
                                    <td className="py-2 text-right">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setRequestSessionId(s.id)}
                                      >
                                        <Pencil className="h-3 w-3" /> Request
                                      </Button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </Card>

                      <Card className="p-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="text-sm font-semibold">Recent Activity</h2>
                          <Button variant="ghost" size="sm" onClick={() => navigateTab('analytics')}>
                            Analytics
                          </Button>
                        </div>
                        {data.recentActivity.length === 0 ? (
                          <EmptyState
                            title="No activity events yet"
                            description="Clock in, break, and sync events appear chronologically."
                          />
                        ) : (
                          <div className="space-y-2 text-xs max-h-72 overflow-y-auto pr-1">
                            {data.recentActivity.map((ev) => (
                              <div
                                key={ev.id}
                                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                              >
                                <div className="font-medium">{ev.label}</div>
                                <div className="text-[10px] text-[var(--text-muted)]">
                                  {formatIstTimestamp(ev.timestamp)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </Card>
                    </div>

                    {/* Workforce Connection, Action Centre & Personal Progress (Live PostgreSQL) */}
                    {employeeHomeQuery.data && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs flex flex-col justify-between gap-2">
                          <div className="font-semibold tracking-wider text-[9px] uppercase text-[#2563EB]">
                            Workforce Connection
                          </div>
                          <div>
                            <div className="font-bold text-sm text-[var(--text-primary)]">
                              Mgr: {employeeHomeQuery.data.relationship?.reportingManager?.fullName ?? 'Unassigned'}
                            </div>
                            <div className="text-xs text-[var(--text-secondary)]">
                              Team: {employeeHomeQuery.data.relationship?.teamRef?.name ?? 'General'}
                            </div>
                          </div>
                          <Button size="sm" variant="secondary" onClick={() => navigateTab('messages')}>
                            Message Manager
                          </Button>
                        </div>

                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs flex flex-col justify-between gap-2">
                          <div className="font-semibold tracking-wider text-[9px] uppercase text-[#2563EB]">
                            Goals &amp; Reviews
                          </div>
                          <div>
                            <div className="font-bold text-sm text-[var(--text-primary)]">
                              {employeeHomeQuery.data.activeGoals?.length ?? 0} Active Goal(s)
                            </div>
                            <div className="text-xs text-[var(--text-secondary)]">
                              {employeeHomeQuery.data.activeReviews?.length ?? 0} Review Cycle(s)
                            </div>
                          </div>
                          <Button size="sm" variant="secondary" onClick={() => navigateTab('goals')}>
                            Open Goals
                          </Button>
                        </div>

                        <div className="rounded-xl border border-[var(--border-subtle)] bg-amber-50 dark:bg-amber-500/15 p-4 text-[#0a0a0a] shadow-xs flex flex-col justify-between gap-2">
                          <div className="font-semibold tracking-wider text-[9px] uppercase">
                            Recognition &amp; Bonuses
                          </div>
                          <div>
                            <div className="font-bold text-sm">
                              {employeeHomeQuery.data.badges?.length ?? 0} Badges ·{' '}
                              {employeeHomeQuery.data.recentRecognitions?.length ?? 0} Awards
                            </div>
                            <div className="text-xs font-medium">
                              {employeeHomeQuery.data.publishedBonuses?.length ?? 0} Published Bonus Decision(s)
                            </div>
                          </div>
                          <Button size="sm" onClick={() => navigateTab('recognition')}>
                            View Achievements
                          </Button>
                        </div>
                      </div>
                    )}

                    <Card className="p-5 space-y-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-sm">
                        <CheckCircle2 className="h-4 w-4 text-cyan-400" /> Privacy &amp; Monitoring Notice
                      </div>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        Tekzow records declared session clock-in/out timestamps, explicit breaks, aggregate
                        keyboard/mouse counts, hardware/power/lock status, and disclosed foreground application usage
                        per 60-second bucket. Tekzow <strong>never</strong> captures keystroke characters, passwords,
                        screenshots, clipboard contents, webcam, microphone, or cursor coordinates.
                      </p>
                    </Card>
                  </>
                )}

                {tab === 'scheduler' && (
                  <SmartSchedulerTab
                    schedulerData={schedulerQuery.data}
                    isLoading={schedulerQuery.isLoading}
                    isError={schedulerQuery.isError}
                    onRetry={() => schedulerQuery.refetch()}
                    clockOffsetMs={schedulerOffsetMs}
                    soundEnabled={soundEnabled}
                    onToggleSound={() => setSoundEnabled((v) => !v)}
                    lastAlertBanner={lastAlertBanner}
                    onDismissBanner={() => setLastAlertBanner(null)}
                  />
                )}
                {tab === 'attendance' && <WebAttendanceTab />}
                {tab === 'leaves' && <EmployeeLeavesPanel />}
                {tab === 'sessions' && (
                  <WebSessionsTab onRequestCorrection={(id) => setRequestSessionId(id)} />
                )}
                {tab === 'analytics' && <WebAnalyticsTab />}
                {tab === 'performance' && <PerformanceRankingPanel isManagement={false} view="performance" />}
                {tab === 'rankings' && (
                  <div className="space-y-6">
                    <LiveSmartRankingBoard isManagement={false} />
                    <PerformanceRankingPanel isManagement={false} view="rankings" />
                  </div>
                )}
                {tab === 'rewards' && <RewardsRecognitionPanel isManagement={false} view="bonuses" />}
                {tab === 'recognition' && <RewardsRecognitionPanel isManagement={false} view="recognition" />}
                {tab === 'goals' && <SopsGoalsLearningPanel isManagement={false} view="goals" />}
                {tab === 'sops' && <SopsGoalsLearningPanel isManagement={false} view="sops" />}
                {tab === 'learning' && <EmployeeLearningPanel />}
                {tab === 'team' && <PeopleRelationshipPanel isManagement={false} />}
                {tab === 'messages' && <CommunicationRequestsPanel isManagement={false} />}
                {tab === 'reports' && <WebReportsTab />}
                {tab === 'devices' && (
                  <WebDevicesTab
                    devices={data?.devices ?? []}
                    onRegisterWebDevice={handleRegisterWebDevice}
                    registerBusy={actionBusy}
                    onRefresh={() => dashboardQuery.refetch()}
                    agentOnline={agentOnline}
                    agentTelemetry={agentTelemetry}
                    agentDiagnostics={agentDiagnostics}
                    openSession={openSession}
                  />
                )}
                {tab === 'notifications' && <WebNotificationsTab onNavigate={setTab} />}
                {tab === 'corrections' && <WebCorrectionsTab />}
                {tab === 'privacy' && <WebPrivacyTab />}
                {tab === 'support' && <WebSupportTab />}
                {tab === 'settings' && data && <WebSettingsTab dashboard={data} onLogout={logout} />}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (phones only) */}
      <MobileBottomNav
        items={[
          {
            id: 'overview',
            label: 'Home',
            icon: LayoutDashboard,
            active: tab === 'overview',
            onClick: () => navigateTab('overview'),
          },
          {
            id: 'attendance',
            label: 'Attendance',
            icon: Calendar,
            active: tab === 'attendance' || tab === 'leaves',
            onClick: () => navigateTab('attendance'),
          },
          {
            id: 'messages',
            label: 'Messages',
            icon: MessageSquare,
            active: tab === 'messages',
            badge: totalUnreadChat,
            onClick: () => navigateTab('messages'),
          },
          {
            id: 'reports',
            label: 'Reports',
            icon: FileBarChart2,
            active: tab === 'reports' || tab === 'analytics',
            onClick: () => navigateTab('reports'),
          },
          {
            id: 'more',
            label: 'More',
            icon: Menu,
            active: mobileMenuOpen,
            onClick: () => setMobileMenuOpen((o) => !o),
          },
        ]}
      />

      {/* Non-blocking Time Correction Request panel so sidebar navigation stays clickable */}
      {requestSessionId && (
        <div
          role="dialog"
          aria-label="Request Time Correction"
          className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-30 w-[calc(100vw-2rem)] max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Request Time Correction
              </h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Submit a reason for administrator review. Original timestamps remain preserved.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRequestSessionId(null)}
              aria-label="Close time correction request"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 space-y-3 text-xs">
            <textarea
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Describe the adjustment needed (min 10 characters)..."
              aria-label="Correction reason"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRequestSessionId(null)}>
                Cancel
              </Button>
              <Button
                disabled={reason.trim().length < 10 || correctionMutation.isPending}
                onClick={() => correctionMutation.mutate()}
              >
                Submit Request
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
