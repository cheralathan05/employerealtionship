'use client';

import { usePathname, useRouter } from 'next/navigation';
import React from 'react';
import { DesktopTrackerBanner } from '@/components/DesktopTrackerBanner';

export default function EmployeeRootLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLogin = pathname === '/employee/login';
  const isMessages = pathname === '/employee/messages';

  if (isLogin) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex flex-col">
      {!isMessages && (
        <div className="px-4 pt-3 md:px-6">
          <div className="max-w-6xl mx-auto">
            <DesktopTrackerBanner
              fetchEmployeeStatus
              onOpenDevices={() => router.push('/employee/devices')}
            />
          </div>
        </div>
      )}
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </div>
  );
}
