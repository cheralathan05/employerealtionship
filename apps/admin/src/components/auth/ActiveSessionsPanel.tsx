'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';

interface SessionRow {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isActive: boolean;
}

export function ActiveSessionsPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: () => apiFetch<{ items: SessionRow[] }>('/auth/sessions'),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Session revoked');
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Unable to revoke session'),
  });

  return (
    <Card className="p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div className="font-semibold flex items-center gap-2">
          <Shield className="h-4 w-4 text-cyan-400" />
          <span>Active &amp; Recent Authentication Sessions</span>
        </div>
        <span className="text-[11px] text-[var(--text-muted)]">
          Revoke individual browser or desktop sessions
        </span>
      </div>
      {query.isLoading ? (
        <div className="text-[var(--text-muted)]">Loading sessions...</div>
      ) : (query.data?.items.length ?? 0) === 0 ? (
        <div className="text-[var(--text-muted)]">No authentication sessions recorded.</div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]/60">
          {query.data?.items.map((s) => (
            <div key={s.id} className="py-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone={s.isActive ? 'emerald' : 'neutral'}>
                    {s.isActive ? 'ACTIVE' : s.revokedAt ? 'REVOKED' : 'EXPIRED'}
                  </Badge>
                  <span className="font-mono text-[11px] text-[var(--text-primary)] truncate">
                    {s.ipAddress ?? 'Local client'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                  {s.userAgent ?? 'Tekzow Client'} · Created {formatIstTimestamp(s.createdAt)}
                </div>
              </div>
              {s.isActive && (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={revokeMutation.isPending}
                  onClick={() => revokeMutation.mutate(s.id)}
                >
                  <Trash2 className="h-3 w-3" /> Revoke
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
