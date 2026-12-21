'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthUser, changePasswordSchema } from '@tekzow/shared';
import {
  Activity,
  Banknote,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileBarChart2,
  GitBranch,
  GraduationCap,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  MailPlus,
  Menu,
  MessageSquare,
  Moon,
  Radio,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  Target,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useThemeMode } from '@/components/providers';
import { Badge, Button, Input, Modal } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { cn, formatIstTimestamp, getOffsetDateIstKey, getTodayIstKey } from '@/lib/format';

export type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

interface DateFilterContextValue {
  preset: DatePreset;
  from: string;
  to: string;
  setPreset: (preset: DatePreset) => void;
  setCustomRange: (from: string, to: string) => void;
}

const DateFilterContext = createContext<DateFilterContextValue>({
  preset: 'today',
  from: getTodayIstKey(),
  to: getTodayIstKey(),
  setPreset: () => {},
  setCustomRange: () => {},
});

export function useDateRange() {
  return useContext(DateFilterContext);
}

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/employees', label: 'Employees', icon: Users },
  { href: '/admin/teams', label: 'Teams & Reporting', icon: GitBranch },
  { href: '/invitations', label: 'Invitations', icon: MailPlus },
  { href: '/monitoring', label: 'Live Monitoring', icon: Radio },
  { href: '/attendance', label: 'Attendance', icon: CalendarDays },
  { href: '/sessions', label: 'Work Sessions', icon: Clock },
  { href: '/analytics', label: 'Activity Analytics', icon: Activity },
  { href: '/admin/rankings', label: 'Rankings', icon: Trophy },
  { href: '/admin/bonuses', label: 'Rewards & Bonuses', icon: Banknote },
  { href: '/admin/goals', label: 'Goals', icon: Target },
  { href: '/admin/learning', label: 'Learning Centre', icon: GraduationCap },
  { href: '/admin/communication', label: 'Messages & Requests', icon: MessageSquare },
  { href: '/admin/insights', label: 'Workforce Insights', icon: Lightbulb },
  { href: '/reports', label: 'Reports', icon: FileBarChart2 },
  { href: '/devices', label: 'Devices', icon: Laptop },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/audit-logs', label: 'Audit Logs', icon: ShieldAlert },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function normalizePortalPath(path: string): string {
  const stripped = path.startsWith('/admin/') ? path.slice('/admin'.length) : path;
  if (stripped === '/activity') return '/analytics';
  if (stripped === '/organisation') return '/settings';
  if (stripped === '/performance') return '/rankings';
  if (stripped === '/recognition') return '/bonuses';
  return stripped;
}

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useThemeMode();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const effectivePath = useMemo(() => normalizePortalPath(pathname), [pathname]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem('tekzow_sidebar_collapsed') === '1') {
        setCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.sessionStorage.setItem('tekzow_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const [preset, setPresetState] = useState<DatePreset>('today');
  const [customFrom, setCustomFrom] = useState(getTodayIstKey());
  const [customTo, setCustomTo] = useState(getTodayIstKey());

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const { from, to } = useMemo(() => {
    const today = getTodayIstKey();
    if (preset === 'today') return { from: today, to: today };
    if (preset === 'yesterday') {
      const y = getOffsetDateIstKey(-1);
      return { from: y, to: y };
    }
    if (preset === '7d') return { from: getOffsetDateIstKey(-6), to: today };
    if (preset === '30d') return { from: getOffsetDateIstKey(-29), to: today };
    return { from: customFrom, to: customTo };
  }, [preset, customFrom, customTo]);

  const setPreset = (next: DatePreset) => {
    setPresetState(next);
  };

  const setCustomRange = (f: string, t: string) => {
    setCustomFrom(f);
    setCustomTo(t);
    setPresetState('custom');
  };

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
    } else if (meQuery.data && meQuery.data.role === 'EMPLOYEE') {
      router.replace('/employee');
    }
  }, [meQuery.isError, meQuery.error, meQuery.data, router]);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          type: string;
          title: string;
          message: string;
          isRead: boolean;
          createdAt: string;
        }>;
        unreadCount: number;
      }>('/notifications?limit=20'),
    enabled: Boolean(meQuery.data && meQuery.data.role === 'ADMIN'),
    refetchInterval: 30_000,
  });

  const chatUnreadQuery = useQuery({
    queryKey: ['chat-unread-summary'],
    queryFn: () =>
      apiFetch<{ totalUnreadMessages: number }>('/chat/unread-summary'),
    enabled: Boolean(meQuery.data && meQuery.data.role === 'ADMIN'),
    refetchInterval: 20_000,
  });
  const totalUnreadChat = chatUnreadQuery.data?.totalUnreadMessages ?? 0;

  const searchQuery = useQuery({
    queryKey: ['global-search', debouncedSearch],
    queryFn: () =>
      apiFetch<{
        employees: Array<{ id: string; fullName: string; employeeCode: string; department: string }>;
        devices: Array<{ id: string; deviceName: string; platform: string; employee: { fullName: string } }>;
        invitations: Array<{ id: string; fullName: string; email: string; status: string }>;
      }>(`/dashboard/search?q=${encodeURIComponent(debouncedSearch)}`),
    enabled: debouncedSearch.length >= 2 && Boolean(meQuery.data),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    } finally {
      queryClient.clear();
      router.replace('/login');
    }
  };

  const pwdForm = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
  });

  const onChangePassword = async (values: ChangePasswordValues) => {
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      toast.success('Password updated. Please sign in again.');
      setChangePwdOpen(false);
      router.replace('/login');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to change password');
    }
  };

  if (
    meQuery.isError &&
    !(meQuery.error instanceof ApiError && (meQuery.error.status === 401 || meQuery.error.status === 403))
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] px-4 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">
          Temporarily unable to reach the server.
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          The backend may be waking up or restarting. Your current page and session are preserved.
        </p>
        <Button size="sm" onClick={() => void meQuery.refetch()}>
          Retry Connection
        </Button>
      </div>
    );
  }

  if (meQuery.isLoading || !meQuery.data || meQuery.data.role !== 'ADMIN') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-secondary)]">
        Verifying administrator session...
      </div>
    );
  }

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const isCommRoute = effectivePath === '/communication';

  return (
    <DateFilterContext.Provider value={{ preset, from, to, setPreset, setCustomRange }}>
      <div
        className={
          isCommRoute
            ? 'h-dvh overflow-hidden flex tekzow-grid-paper text-[var(--text-primary)]'
            : 'min-h-screen flex tekzow-grid-paper text-[var(--text-primary)]'
        }
      >
        {/* Mobile Drawer Backdrop */}
        {mobileMenuOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-30 bg-black/50 md:hidden"
          />
        )}

        {/* Collapsible Left Sidebar (Slide-out drawer on mobile) */}
        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-40 h-dvh shrink-0 border-r-2 border-[var(--border-ink)] bg-[var(--bg-surface)] flex flex-col transition-all duration-200 md:sticky md:top-0 md:h-screen md:z-30 md:translate-x-0',
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full',
            collapsed ? 'md:w-[72px] w-[260px]' : 'w-[260px] md:w-[248px]',
          )}
        >
          <div className="h-14 flex items-center justify-between px-3.5 border-b-2 border-[var(--border-ink)]">
            <Link href="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-[#0a0a0a] bg-[#7546FF] font-pixel text-[11px] font-bold text-white shadow-[2px_2px_0_var(--shadow-ink)]">
                TZ
              </div>
              {(!collapsed || mobileMenuOpen) && (
                <div className="truncate">
                  <div className="font-display text-sm font-bold tracking-tight">Tekzow</div>
                  <div className="font-pixel text-[9px] text-[var(--text-muted)] uppercase">
                    Admin Console
                  </div>
                </div>
              )}
            </Link>
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden md:inline-flex rounded-md border border-transparent p-1 text-[var(--text-muted)] hover:border-[var(--border-ink)] hover:bg-[#FEF08A] hover:text-[#0a0a0a] cursor-pointer transition-colors"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="md:hidden rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
            {NAV_ITEMS.map((item, idx) => {
              const Icon = item.icon;
              const targetPath = normalizePortalPath(item.href);
              const active =
                effectivePath === targetPath ||
                (targetPath !== '/dashboard' && effectivePath.startsWith(`${targetPath}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-all',
                    active
                      ? 'bg-[#2563EB] text-white font-semibold border-2 border-[#0a0a0a] shadow-[3px_3px_0_var(--shadow-ink)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] border-2 border-transparent hover:border-[var(--border-subtle)]',
                  )}
                >
                  {!collapsed && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'font-mono text-[10px] w-4 shrink-0',
                        active ? 'text-[#DBEAFE]' : 'text-[var(--text-muted)]',
                      )}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  )}
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                  {!collapsed && item.href === '/admin/communication' && totalUnreadChat > 0 && (
                    <span className="rounded-full border border-[#0a0a0a] bg-[#7546FF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {totalUnreadChat}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {!collapsed && (
            <div className="border-t-2 border-[var(--border-ink)] bg-[var(--bg-elevated)]/60 p-3 text-[11px] text-[var(--text-muted)]">
              <div className="font-semibold text-[var(--text-primary)] truncate">
                {meQuery.data.organizationName}
              </div>
              <div className="font-mono text-[10px]">TZ: Asia/Kolkata (IST)</div>
            </div>
          )}
        </aside>

        {/* Main Content Column */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          {/* Top Navigation HUD Bar */}
          <header className="sticky top-0 z-20 h-14 border-b-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4">
            {/* Breadcrumb + Global Search */}
            <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="md:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="hidden md:flex items-center gap-2 text-xs text-[var(--text-muted)] shrink-0">
                <span className="rounded border-[1.5px] border-[#0a0a0a] bg-[#FEF08A] px-2 py-0.5 font-mono text-[10px] font-bold text-[#0a0a0a] shadow-[1.5px_1.5px_0_#0a0a0a]">
                  ADMIN
                </span>
                <span>/</span>
                <span className="font-display font-bold text-[var(--text-primary)]">
                  {NAV_ITEMS.find((n) => {
                    const targetPath = normalizePortalPath(n.href);
                    return (
                      effectivePath === targetPath ||
                      (targetPath !== '/dashboard' && effectivePath.startsWith(`${targetPath}/`))
                    );
                  })?.label ?? 'Portal'}
                </span>
              </div>
              <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search employees, codes, devices, invitations..."
                className="pl-8 h-8 text-xs"
              />
              {debouncedSearch.length >= 2 && searchQuery.data && (
                <div className="absolute left-0 right-0 top-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl p-2 z-50 space-y-2 max-h-80 overflow-y-auto">
                  {searchQuery.data.employees.length === 0 &&
                  searchQuery.data.devices.length === 0 &&
                  searchQuery.data.invitations.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                      No matching records for &ldquo;{debouncedSearch}&rdquo;
                    </div>
                  ) : (
                    <>
                      {searchQuery.data.employees.map((e) => (
                        <Link
                          key={e.id}
                          href={`/employees/${e.id}`}
                          onClick={() => setSearchTerm('')}
                          className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-[var(--bg-elevated)]"
                        >
                          <span>{e.fullName}</span>
                          <span className="font-mono text-[11px] text-cyan-300">
                            {e.employeeCode}
                          </span>
                        </Link>
                      ))}
                      {searchQuery.data.devices.map((d) => (
                        <Link
                          key={d.id}
                          href="/devices"
                          onClick={() => setSearchTerm('')}
                          className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-[var(--bg-elevated)]"
                        >
                          <span>{d.deviceName}</span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {d.employee.fullName}
                          </span>
                        </Link>
                      ))}
                      {searchQuery.data.invitations.map((i) => (
                        <Link
                          key={i.id}
                          href="/invitations"
                          onClick={() => setSearchTerm('')}
                          className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-[var(--bg-elevated)]"
                        >
                          <span>{i.fullName}</span>
                          <Badge tone="neutral">{i.status}</Badge>
                        </Link>
                      ))}
                    </>
                  )}
                </div>
              )}
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2.5 shrink-0">
              {/* Replay Storytelling Tour */}
              <button
                type="button"
                onClick={() => router.push('/onboarding/admin')}
                className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg border-2 border-[var(--border-ink)] bg-[#FEF08A] px-2.5 font-pixel text-[9px] uppercase font-bold text-[#0a0a0a] shadow-[2px_2px_0_#0a0a0a] hover:-translate-y-0.5 transition-transform cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                <span>Story Tour</span>
              </button>

              {/* Date Range Preset Selector */}
              <div className="hidden lg:flex items-center gap-1 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                {(
                  [
                    ['today', 'Today'],
                    ['yesterday', 'Yesterday'],
                    ['7d', '7D'],
                    ['30d', '30D'],
                    ['custom', 'Custom'],
                  ] as Array<[DatePreset, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreset(key)}
                    className={cn(
                      'rounded-md px-2.5 py-1 transition-all cursor-pointer font-mono text-[11px]',
                      preset === key
                        ? 'bg-[#0a0a0a] text-[#FEF08A] font-bold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {preset === 'custom' && (
                <div className="hidden xl:flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomRange(e.target.value, customTo)}
                    className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                  />
                  <span className="text-[var(--text-muted)]">to</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomRange(customFrom, e.target.value)}
                    className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={toggleTheme}
                className={cn(
                  'h-8 w-8 rounded-lg border-2 border-[var(--border-ink)] shadow-[2px_2px_0_var(--shadow-ink)] flex items-center justify-center cursor-pointer transition-colors',
                  theme === 'dark'
                    ? 'bg-[#dc2626] text-white hover:bg-[#ef4444]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[#FEF08A] hover:text-[#0a0a0a]',
                )}
                title={theme === 'dark' ? 'Switch to Light Paper Grid' : 'Switch to Red & White Mode'}
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>

              {/* Notifications Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    setAccountOpen(false);
                  }}
                  className="relative h-8 w-8 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] shadow-[2px_2px_0_var(--shadow-ink)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[#A5F3FC] hover:text-[#0a0a0a] cursor-pointer transition-colors"
                  aria-label="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-[#0a0a0a] bg-[#FF2A7A] px-1 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-10 w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl z-50">
                    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
                      <span className="text-xs font-semibold">Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllReadMutation.mutate()}
                          className="text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                      {(notificationsQuery.data?.items ?? []).length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                          No notifications yet
                        </div>
                      ) : (
                        notificationsQuery.data?.items.map((n) => (
                          <div
                            key={n.id}
                            onClick={() => !n.isRead && markReadMutation.mutate(n.id)}
                            className={cn(
                              'px-3.5 py-2.5 text-xs cursor-pointer hover:bg-[var(--bg-elevated)]',
                              !n.isRead && 'bg-cyan-500/5',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[var(--text-primary)]">
                                {n.title}
                              </span>
                              {!n.isRead && (
                                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 shrink-0" />
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              {n.message}
                            </p>
                            <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                              {formatIstTimestamp(n.createdAt)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="border-t border-[var(--border-subtle)] p-2 text-center">
                      <Link
                        href="/notifications"
                        onClick={() => setNotifOpen(false)}
                        className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300"
                      >
                        View all notifications
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              {/* Account Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen((o) => !o);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs hover:border-[var(--border-strong)] cursor-pointer"
                >
                  <div className="flex h-5 w-5 items-center justify-center rounded-full bg-cyan-500/20 text-[10px] font-bold text-cyan-300">
                    {meQuery.data.fullName.slice(0, 2).toUpperCase()}
                  </div>
                  <span className="hidden sm:inline font-medium">{meQuery.data.fullName}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </button>

                {accountOpen && (
                  <div className="absolute right-0 top-10 w-56 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl p-1.5 z-50 text-xs">
                    <div className="px-2.5 py-2 border-b border-[var(--border-subtle)] mb-1">
                      <div className="font-medium text-[var(--text-primary)]">
                        {meQuery.data.fullName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {meQuery.data.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        setChangePwdOpen(true);
                      }}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Change Password
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main
            className={
              isCommRoute
                ? 'flex-1 min-h-0 p-2 md:p-3 w-full max-w-none flex flex-col overflow-hidden'
                : 'flex-1 p-5 md:p-6 max-w-[1600px] w-full mx-auto'
            }
          >
            {children}
          </main>
        </div>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
        title="Change Password"
        description="Verify your current password before setting a new credential."
      >
        <form onSubmit={pwdForm.handleSubmit(onChangePassword)} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Current Password
            </label>
            <Input type="password" {...pwdForm.register('currentPassword')} />
            {pwdForm.formState.errors.currentPassword && (
              <p className="mt-1 text-xs text-rose-400">
                {pwdForm.formState.errors.currentPassword.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              New Password
            </label>
            <Input type="password" {...pwdForm.register('newPassword')} />
            {pwdForm.formState.errors.newPassword && (
              <p className="mt-1 text-xs text-rose-400">
                {pwdForm.formState.errors.newPassword.message}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setChangePwdOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pwdForm.formState.isSubmitting}>
              {pwdForm.formState.isSubmitting ? 'Saving...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Modal>
    </DateFilterContext.Provider>
  );
}
