'use client';
import { LiveSmartRankingBoard } from '@/components/workforce/LiveSmartRankingBoard';
import { PerformanceRankingPanel } from '@/components/workforce/PerformanceRankingPanel';

export default function AdminRankingsPage() {
  return (
    <div className="space-y-6">
      <LiveSmartRankingBoard isManagement />
      <PerformanceRankingPanel isManagement view="rankings" />
    </div>
  );
}
