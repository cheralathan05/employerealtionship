'use client';

import { useParams, useRouter } from 'next/navigation';
import React from 'react';
import { SessionDetailExperience } from '@/components/employee/SessionDetailExperience';
import { Button, Card } from '@/components/ui/primitives';

export default function EmployeeSessionDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = params?.id;

  if (!sessionId) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] p-6 flex items-center justify-center">
        <Card className="p-6 space-y-3">
          <p className="text-sm text-[var(--text-primary)]">Missing session identifier.</p>
          <Button variant="secondary" size="sm" onClick={() => router.push('/employee')}>
            Back to Employee Portal
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] p-4 md:p-6">
      <div className="mx-auto max-w-7xl">
        <SessionDetailExperience
          sessionId={sessionId}
          onClose={() => router.push('/employee?tab=sessions')}
          backLabel="Back to Employee Portal"
        />
      </div>
    </div>
  );
}
