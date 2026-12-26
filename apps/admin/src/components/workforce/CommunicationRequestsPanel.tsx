'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EMPLOYEE_REQUEST_CATEGORIES, EMPLOYEE_REQUEST_STATUSES } from '@tekzow/shared';
import { Lock, Maximize2, MessageSquare, Minimize2, Ticket } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Input, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import { formatIstTimestamp } from '@/lib/format';
import { WhatsAppChatWorkspace } from './WhatsAppChatWorkspace';

export function CommunicationRequestsPanel({ isManagement }: { isManagement: boolean }) {
  const qc = useQueryClient();
  const [section, setSection] = useState<'CHAT' | 'REQUESTS'>('CHAT');
  const [trueFullscreen, setTrueFullscreen] = useState(false);

  // Support Request State
  const [reqCategory, setReqCategory] = useState<string>('MANAGER_SUPPORT');
  const [reqPriority, setReqPriority] = useState<string>('MEDIUM');
  const [reqSubject, setReqSubject] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [commentByReq, setCommentByReq] = useState<Record<string, string>>({});
  const [internalNoteByReq, setInternalNoteByReq] = useState<Record<string, string>>({});

  const requestsQuery = useQuery({
    queryKey: ['wf-requests'],
    queryFn: () => apiFetch<any[]>('/workforce/requests'),
  });

  const createReqMut = useMutation({
    mutationFn: () =>
      apiFetch('/workforce/requests', {
        method: 'POST',
        body: JSON.stringify({
          category: reqCategory,
          priority: reqPriority,
          subject: reqSubject,
          description: reqDesc,
        }),
      }),
    onSuccess: () => {
      toast.success('Request submitted cleanly');
      setReqSubject('');
      setReqDesc('');
      qc.invalidateQueries({ queryKey: ['wf-requests'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const updateReqStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/workforce/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      toast.success('Request status updated');
      qc.invalidateQueries({ queryKey: ['wf-requests'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const addCommentMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      apiFetch(`/workforce/requests/${id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: (_d, vars) => {
      setCommentByReq((p) => ({ ...p, [vars.id]: '' }));
      qc.invalidateQueries({ queryKey: ['wf-requests'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const addInternalNoteMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      apiFetch(`/workforce/requests/${id}/internal-notes`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: (_d, vars) => {
      toast.success('Private internal note saved');
      setInternalNoteByReq((p) => ({ ...p, [vars.id]: '' }));
      qc.invalidateQueries({ queryKey: ['wf-requests'] });
    },
    onError: (e: Error) => toast.error(e instanceof ApiError ? e.message : e.message),
  });

  const requestCount = (requestsQuery.data ?? []).length;

  return (
    <div
      className={
        trueFullscreen
          ? 'fixed inset-0 z-50 flex h-dvh w-screen flex-col gap-2.5 overflow-hidden bg-[var(--bg-canvas)] p-2.5 md:p-3'
          : section === 'CHAT'
            ? 'flex flex-1 min-h-0 h-full flex-col gap-2.5 overflow-hidden'
            : 'flex-1 min-h-0 overflow-y-auto space-y-4 pr-1'
      }
    >
      {/* Mode Switcher: Full WhatsApp-Style Communication Centre vs Support Requests */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setSection('CHAT')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              section === 'CHAT'
                ? 'bg-[#2563EB] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Live Chat &amp; Groups</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTrueFullscreen(false);
              setSection('REQUESTS');
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              section === 'REQUESTS'
                ? 'bg-[#2563EB] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Ticket className="h-3.5 w-3.5" />
            <span>Support Requests ({requestCount})</span>
          </button>
        </div>

        {section === 'CHAT' && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setTrueFullscreen((v) => !v)}
            title={trueFullscreen ? 'Exit Fullscreen' : 'Expand True Fullscreen'}
          >
            {trueFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" /> Exit Fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" /> Fullscreen
              </>
            )}
          </Button>
        )}
      </div>

      {section === 'CHAT' ? (
        <WhatsAppChatWorkspace isManagement={isManagement} />
      ) : (
        /* EMPLOYEE REQUEST & RESOLUTION CENTRE */
        <Card
          title="Employee Request & Resolution Centre"
          subtitle="7-status support lifecycle with transparent comments & management-only internal notes"
          action={<Ticket className="h-4 w-4 text-[#2563EB]" />}
        >
          {!isManagement && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3 mb-5">
              <div className="font-semibold tracking-wider text-[10px] uppercase text-[#2563EB]">
                Submit Support / Clarification Request
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <SelectInput value={reqCategory} onChange={(e) => setReqCategory(e.target.value)}>
                  {EMPLOYEE_REQUEST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput value={reqPriority} onChange={(e) => setReqPriority(e.target.value)}>
                  {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => (
                    <option key={p} value={p}>
                      Priority: {p}
                    </option>
                  ))}
                </SelectInput>
                <Input
                  placeholder="Subject"
                  value={reqSubject}
                  onChange={(e) => setReqSubject(e.target.value)}
                />
              </div>
              <Input
                placeholder="Describe details (minimum 10 characters)..."
                value={reqDesc}
                onChange={(e) => setReqDesc(e.target.value)}
              />
              <Button
                size="sm"
                loading={createReqMut.isPending}
                disabled={reqSubject.trim().length < 4 || reqDesc.trim().length < 10}
                onClick={() => createReqMut.mutate()}
              >
                Submit Request
              </Button>
            </div>
          )}

          {(requestsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No employee requests"
              description="Submitted support, SOP clarification, and review requests appear here."
            />
          ) : (
            <div className="space-y-4">
              {(requestsQuery.data ?? []).map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="cyan">{r.requestRef}</Badge>
                        <Badge tone={r.status === 'ESCALATED' ? 'danger' : 'emerald'}>
                          {r.status}
                        </Badge>
                        <span className="font-mono text-[10px] font-bold text-[#2563EB]">
                          {r.category} · {r.priority}
                        </span>
                      </div>
                      <h4 className="mt-1.5 font-bold text-sm text-[var(--text-primary)]">
                        {r.subject}
                      </h4>
                      <p className="text-xs text-[var(--text-secondary)]">
                        From: {r.employee?.fullName} ({r.employee?.employeeCode}) ·{' '}
                        {formatIstTimestamp(r.createdAt)}
                      </p>
                    </div>

                    {isManagement && (
                      <SelectInput
                        value={r.status}
                        onChange={(e) =>
                          updateReqStatusMut.mutate({ id: r.id, status: e.target.value })
                        }
                        className="max-w-[200px]"
                      >
                        {EMPLOYEE_REQUEST_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </SelectInput>
                    )}
                  </div>

                  <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-primary)]">
                    {r.description}
                  </p>

                  {/* Public Comments */}
                  <div className="space-y-2">
                    <div className="font-semibold tracking-wider text-[9px] uppercase text-[var(--text-secondary)]">
                      Shared Conversation Comments
                    </div>
                    {(r.comments ?? []).map((cm: any) => (
                      <div
                        key={cm.id}
                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                      >
                        <span className="font-bold text-[#2563EB]">{cm.authorName}: </span>
                        <span>{cm.body}</span>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <Input
                        placeholder="Add public comment..."
                        value={commentByReq[r.id] ?? ''}
                        onChange={(e) =>
                          setCommentByReq((p) => ({ ...p, [r.id]: e.target.value }))
                        }
                      />
                      <Button
                        size="sm"
                        disabled={!(commentByReq[r.id] ?? '').trim()}
                        onClick={() =>
                          addCommentMut.mutate({ id: r.id, body: commentByReq[r.id] ?? '' })
                        }
                      >
                        Comment
                      </Button>
                    </div>
                  </div>

                  {/* Internal Administrative Notes */}
                  {isManagement && (
                    <div className="rounded-lg border-2 border-amber-600/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold tracking-wider text-[9px] uppercase text-amber-800 dark:text-amber-300">
                        <Lock className="h-3 w-3" /> Private Management Internal Notes (Hidden from Employee)
                      </div>
                      {(r.internalNotes ?? []).map((n: any) => (
                        <div key={n.id} className="text-xs text-[var(--text-primary)]">
                          <strong>{n.authorName}:</strong> {n.body}
                        </div>
                      ))}
                      <div className="flex gap-2">
                        <Input
                          placeholder="Add private internal note..."
                          value={internalNoteByReq[r.id] ?? ''}
                          onChange={(e) =>
                            setInternalNoteByReq((p) => ({ ...p, [r.id]: e.target.value }))
                          }
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!(internalNoteByReq[r.id] ?? '').trim()}
                          onClick={() =>
                            addInternalNoteMut.mutate({
                              id: r.id,
                              body: internalNoteByReq[r.id] ?? '',
                            })
                          }
                        >
                          Add Note
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
