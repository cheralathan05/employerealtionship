'use client';

import { CheckCircle2, Eye, X } from 'lucide-react';
import Link from 'next/link';
import React, { useEffect } from 'react';
import { Badge, Card } from '@/components/ui/primitives';

export interface SentInvitationNotice {
  id: string;
  employeeId?: string | null;
  fullName: string;
  email: string;
  employeeCode: string;
  status: string;
  deliveryStatus?: string;
}

export function InvitationSuccessBanner({
  notice,
  onDismiss,
}: {
  notice: SentInvitationNotice | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(onDismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [notice, onDismiss]);

  if (!notice) return null;

  return (
    <Card className="p-4 border-emerald-500/50 bg-emerald-500/10 text-xs animate-panel-enter">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-sm text-[var(--text-primary)]">
              Employee Invitation Sent Successfully
            </div>
            <p className="text-[var(--text-secondary)]">
              An invitation has been sent to <strong>{notice.email}</strong>.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
              <span>
                Name: <strong>{notice.fullName}</strong>
              </span>
              <span>
                Employee ID: <strong className="font-mono text-cyan-400">{notice.employeeCode}</strong>
              </span>
              <Badge tone="cyan">Invitation: {notice.status}</Badge>
              {notice.deliveryStatus && (
                <Badge tone={notice.deliveryStatus === 'SENT' ? 'emerald' : 'amber'}>
                  Delivery: {notice.deliveryStatus}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {notice.employeeId && (
            <Link
              href={`/employees/${notice.employeeId}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:border-cyan-500"
            >
              <Eye className="h-3.5 w-3.5 text-cyan-400" />
              <span>View Employee</span>
            </Link>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </Card>
  );
}
