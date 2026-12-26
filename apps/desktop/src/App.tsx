import React, { lazy, Suspense, useEffect, useState } from 'react';
import { AuthUser } from '@tekzow/shared';
import { AdminShell } from '@/components/admin-shell';
import { LoginExperience } from '@/components/auth/LoginExperience';
import type { EmpPortalTab } from '@/components/employee/EmployeePortalTabs';
import { EmployeeWorkspaceView } from '@/components/employee/EmployeeWorkspaceView';
import { StorytellingExperience } from '@/components/onboarding/StorytellingExperience';
import { apiFetch } from '@/lib/api';
import { loadSecureSession } from './lib/tauri-bridge';
import { DesktopNavigationProvider, usePathname, useRouter } from './shims/next-navigation';

// Auth & Public pages
const ForgotPasswordPage = lazy(() => import('@/app/forgot-password/page'));
const ResetPasswordPage = lazy(() => import('@/app/reset-password/page'));
const AcceptInvitationPage = lazy(() => import('@/app/accept-invitation/page'));
const AdminRegisterPage = lazy(() => import('@/app/admin/register/page'));
const AboutPage = lazy(() => import('@/app/about/page'));
const ContactPage = lazy(() => import('@/app/contact/page'));
const FeaturesPage = lazy(() => import('@/app/features/page'));
const HowItWorksPage = lazy(() => import('@/app/how-it-works/page'));
const PrivacyPage = lazy(() => import('@/app/privacy/page'));
const SecurityPage = lazy(() => import('@/app/security/page'));
const TermsPage = lazy(() => import('@/app/terms/page'));

// Employee session detail
const EmployeeSessionDetailPage = lazy(() => import('@/app/employee/sessions/[id]/page'));

// Admin portal pages
const AdminDashboardPage = lazy(() => import('@/app/(portal)/dashboard/page'));
const AdminEmployeesPage = lazy(() => import('@/app/(portal)/employees/page'));
const AdminEmployeeDetailPage = lazy(() => import('@/app/(portal)/employees/[id]/page'));
const AdminTeamsPage = lazy(() => import('@/app/(portal)/admin/teams/page'));
const AdminInvitationsPage = lazy(() => import('@/app/(portal)/invitations/page'));
const AdminMonitoringPage = lazy(() => import('@/app/(portal)/monitoring/page'));
const AdminAttendancePage = lazy(() => import('@/app/(portal)/attendance/page'));
const AdminSessionsPage = lazy(() => import('@/app/(portal)/sessions/page'));
const AdminAnalyticsPage = lazy(() => import('@/app/(portal)/analytics/page'));
const AdminRankingsPage = lazy(() => import('@/app/(portal)/admin/rankings/page'));
const AdminBonusesPage = lazy(() => import('@/app/(portal)/admin/bonuses/page'));
const AdminGoalsPage = lazy(() => import('@/app/(portal)/admin/goals/page'));
const AdminLearningPage = lazy(() => import('@/app/(portal)/admin/learning/page'));
const AdminCommunicationPage = lazy(() => import('@/app/(portal)/admin/communication/page'));
const AdminInsightsPage = lazy(() => import('@/app/(portal)/admin/insights/page'));
const AdminReportsPage = lazy(() => import('@/app/(portal)/reports/page'));
const AdminDevicesPage = lazy(() => import('@/app/(portal)/devices/page'));
const AdminNotificationsPage = lazy(() => import('@/app/(portal)/notifications/page'));
const AdminAuditLogsPage = lazy(() => import('@/app/(portal)/audit-logs/page'));
const AdminSettingsPage = lazy(() => import('@/app/(portal)/settings/page'));
const AdminDataQualityPage = lazy(() => import('@/app/(portal)/data-quality/page'));
const AdminSopsPage = lazy(() => import('@/app/(portal)/admin/sops/page'));
const AdminPerformancePage = lazy(() => import('@/app/(portal)/admin/performance/page'));
const AdminRecognitionPage = lazy(() => import('@/app/(portal)/admin/recognition/page'));

const VALID_EMPLOYEE_TABS = new Set<string>([
  'overview',
  'scheduler',
  'attendance',
  'sessions',
  'analytics',
  'rankings',
  'rewards',
  'goals',
  'learning',
  'team',
  'messages',
  'reports',
  'devices',
  'notifications',
  'privacy',
  'settings',
  'sops',
  'performance',
  'recognition',
  'corrections',
  'support',
  'activity',
  'profile',
  'help',
]);

function mapEmployeeSlug(slug: string): EmpPortalTab {
  if (slug === 'dashboard' || slug === '') return 'overview';
  if (slug === 'activity') return 'analytics';
  if (slug === 'profile') return 'settings';
  if (slug === 'help') return 'support';
  if (VALID_EMPLOYEE_TABS.has(slug)) return slug as EmpPortalTab;
  return 'overview';
}

function PageLoader() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center text-xs text-[var(--text-muted)]">
      Loading Tekzow workspace...
    </div>
  );
}

function DesktopRouter() {
  const pathname = usePathname();
  const router = useRouter();
  const [booting, setBooting] = useState(true);

  // Hydrate existing encrypted Tauri session on startup
  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      try {
        const vault = await loadSecureSession();
        if (!vault?.accessToken) {
          return;
        }
        const me = await apiFetch<AuthUser>('/auth/me');
        if (!active) return;
        if (pathname === '/' || pathname === '/login' || pathname === '/index.html') {
          router.replace(me.role === 'EMPLOYEE' ? '/employee' : '/dashboard');
        }
      } catch {
        // Stay on login screen when unauthenticated
      } finally {
        if (active) setBooting(false);
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  if (booting) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-white shadow-sm">
          T
        </div>
        <div className="text-xs font-medium">Starting Tekzow Desktop...</div>
      </div>
    );
  }

  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  // Auth & Public routes
  if (cleanPath === '/' || cleanPath === '/login' || cleanPath === '/index.html') {
    return <LoginExperience initialMode="EMPLOYEE" />;
  }
  if (cleanPath === '/employee/login') {
    return <LoginExperience initialMode="EMPLOYEE" lockedMode />;
  }
  if (cleanPath === '/admin/login') {
    return <LoginExperience initialMode="ADMIN" lockedMode />;
  }
  if (cleanPath === '/forgot-password') {
    return (
      <Suspense fallback={<PageLoader />}>
        <ForgotPasswordPage />
      </Suspense>
    );
  }
  if (cleanPath === '/reset-password') {
    return (
      <Suspense fallback={<PageLoader />}>
        <ResetPasswordPage />
      </Suspense>
    );
  }
  if (cleanPath === '/accept-invitation') {
    return (
      <Suspense fallback={<PageLoader />}>
        <AcceptInvitationPage />
      </Suspense>
    );
  }
  if (cleanPath === '/admin/register') {
    return (
      <Suspense fallback={<PageLoader />}>
        <AdminRegisterPage />
      </Suspense>
    );
  }
  if (cleanPath === '/about') return <Suspense fallback={<PageLoader />}><AboutPage /></Suspense>;
  if (cleanPath === '/contact') return <Suspense fallback={<PageLoader />}><ContactPage /></Suspense>;
  if (cleanPath === '/features') return <Suspense fallback={<PageLoader />}><FeaturesPage /></Suspense>;
  if (cleanPath === '/how-it-works') return <Suspense fallback={<PageLoader />}><HowItWorksPage /></Suspense>;
  if (cleanPath === '/privacy') return <Suspense fallback={<PageLoader />}><PrivacyPage /></Suspense>;
  if (cleanPath === '/security') return <Suspense fallback={<PageLoader />}><SecurityPage /></Suspense>;
  if (cleanPath === '/terms') return <Suspense fallback={<PageLoader />}><TermsPage /></Suspense>;

  // Onboarding
  if (cleanPath === '/onboarding/employee') {
    return <StorytellingExperience roleMode="EMPLOYEE" />;
  }
  if (cleanPath === '/onboarding/admin') {
    return <StorytellingExperience roleMode="ADMIN" />;
  }

  // Employee session detail
  if (cleanPath.startsWith('/employee/sessions/')) {
    return (
      <Suspense fallback={<PageLoader />}>
        <EmployeeSessionDetailPage />
      </Suspense>
    );
  }

  // Employee Portal (all tabs)
  if (cleanPath === '/employee' || cleanPath.startsWith('/employee/')) {
    const slug = cleanPath === '/employee' ? '' : cleanPath.slice('/employee/'.length).split('/')[0] ?? '';
    const tab = mapEmployeeSlug(slug);
    return <EmployeeWorkspaceView key={tab} initialTab={tab} />;
  }

  // Admin Portal routes (normalized with /admin prefix compatibility)
  const normalizedAdmin = cleanPath.startsWith('/admin/') ? cleanPath.slice('/admin'.length) : cleanPath;

  const renderAdminPage = () => {
    if (normalizedAdmin === '/dashboard' || cleanPath === '/admin') return <AdminDashboardPage />;
    if (normalizedAdmin === '/employees') return <AdminEmployeesPage />;
    if (normalizedAdmin.startsWith('/employees/')) return <AdminEmployeeDetailPage />;
    if (cleanPath === '/admin/teams') return <AdminTeamsPage />;
    if (normalizedAdmin === '/invitations') return <AdminInvitationsPage />;
    if (normalizedAdmin === '/monitoring') return <AdminMonitoringPage />;
    if (normalizedAdmin === '/attendance') return <AdminAttendancePage />;
    if (normalizedAdmin === '/sessions') return <AdminSessionsPage />;
    if (normalizedAdmin === '/analytics' || normalizedAdmin === '/activity') return <AdminAnalyticsPage />;
    if (cleanPath === '/admin/rankings') return <AdminRankingsPage />;
    if (cleanPath === '/admin/performance') return <AdminPerformancePage />;
    if (cleanPath === '/admin/bonuses') return <AdminBonusesPage />;
    if (cleanPath === '/admin/recognition') return <AdminRecognitionPage />;
    if (cleanPath === '/admin/goals') return <AdminGoalsPage />;
    if (cleanPath === '/admin/learning') return <AdminLearningPage />;
    if (cleanPath === '/admin/communication') return <AdminCommunicationPage />;
    if (cleanPath === '/admin/insights') return <AdminInsightsPage />;
    if (cleanPath === '/admin/sops') return <AdminSopsPage />;
    if (normalizedAdmin === '/reports') return <AdminReportsPage />;
    if (normalizedAdmin === '/devices') return <AdminDevicesPage />;
    if (normalizedAdmin === '/notifications') return <AdminNotificationsPage />;
    if (normalizedAdmin === '/audit-logs') return <AdminAuditLogsPage />;
    if (normalizedAdmin === '/settings' || normalizedAdmin === '/organisation') return <AdminSettingsPage />;
    if (normalizedAdmin === '/data-quality') return <AdminDataQualityPage />;
    return <AdminDashboardPage />;
  };

  return (
    <AdminShell>
      <Suspense fallback={<PageLoader />}>{renderAdminPage()}</Suspense>
    </AdminShell>
  );
}

export default function App() {
  return (
    <DesktopNavigationProvider initialPath="/login">
      <DesktopRouter />
    </DesktopNavigationProvider>
  );
}
