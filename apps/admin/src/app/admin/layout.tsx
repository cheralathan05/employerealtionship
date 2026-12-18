'use client';

import { usePathname } from 'next/navigation';
import { AdminShell } from '@/components/admin-shell';

export default function AdminPortalLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/admin/login' || pathname === '/admin/register') {
    return <>{children}</>;
  }
  return <AdminShell>{children}</AdminShell>;
}
