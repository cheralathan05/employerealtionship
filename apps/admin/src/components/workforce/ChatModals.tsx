'use client';

import { Camera, Check, Forward, Search, Shield, Users } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Input, Modal, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';
import {
  attachmentUrl,
  ChatAttachmentDto,
  ChatDirectoryDto,
  ChatMessageDto,
  ChatRoomDto,
  GROUP_PRESETS,
  uploadChatFile,
} from './chatTypes';

export function NewDirectChatModal({
  open,
  onClose,
  isManagement,
  directory,
  onOpened,
}: {
  open: boolean;
  onClose: () => void;
  isManagement: boolean;
  directory?: ChatDirectoryDto;
  onOpened: (room: ChatRoomDto) => void;
}) {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const contacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = isManagement ? (directory?.employees ?? []) : (directory?.admins ?? []);
    if (!q) return list;
    return list.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q) ||
        c.employeeCode.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q),
    );
  }, [directory, isManagement, search]);

  const startDirect = async (target: { employeeId: string | null; userId: string }) => {
    setBusyId(target.userId);
    try {
      const room = await apiFetch<ChatRoomDto>('/chat/rooms/direct', {
        method: 'POST',
        body: JSON.stringify(
          isManagement
            ? { employeeId: target.employeeId ?? undefined, targetUserId: target.userId }
            : { targetUserId: target.userId },
        ),
      });
      onOpened(room);
      onClose();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Unable to open direct chat');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isManagement ? 'Message an Employee' : 'Direct Chat with Administration'}
      description={
        isManagement
          ? 'Search any active employee in your organization to open a private 1-to-1 conversation.'
          : 'Private direct messages connect exclusively to Tekzow administrators (peer employee private DMs are restricted).'
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isManagement ? 'Search by name, code, or department...' : 'Search administrators...'}
            className="pl-9"
          />
        </div>

        <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
          {contacts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
              No matching contacts found.
            </div>
          ) : (
            contacts.map((c) => (
              <div
                key={c.userId}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0a0a0a] text-xs font-bold text-white border border-[#2563EB]">
                    {c.fullName
                      .split(' ')
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${
                        c.isOnline ? 'bg-emerald-500' : 'bg-zinc-400'
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {c.fullName}
                      </span>
                      {!isManagement && (
                        <Badge tone="indigo">
                          <Shield className="mr-1 h-3 w-3 inline" />
                          Admin
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {c.employeeCode} · {c.department} · {c.isOnline ? 'Online' : 'Offline'}
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  loading={busyId === c.userId}
                  onClick={() => startDirect(c)}
                >
                  Open Chat
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}

export function NewGroupChatModal({
  open,
  onClose,
  directory,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  directory?: ChatDirectoryDto;
  onCreated: (room: ChatRoomDto) => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Development Team');
  const [description, setDescription] = useState('');
  const [teamId, setTeamId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [isAnnouncementOnly, setIsAnnouncementOnly] = useState(false);
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [avatarAttachmentId, setAvatarAttachmentId] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');

  const filteredEmployees = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const emps = directory?.employees ?? [];
    if (!q) return emps;
    return emps.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q),
    );
  }, [directory, memberSearch]);

  const toggleMember = (empId: string) => {
    setSelectedEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId],
    );
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const att = await uploadChatFile(file, file.name, file.type, { kind: 'GROUP_AVATAR' });
      setAvatarAttachmentId(att.id);
      toast.success('Group profile photo uploaded');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to upload group image');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const submit = async () => {
    if (name.trim().length < 2) {
      toast.error('Please enter a group name');
      return;
    }
    setBusy(true);
    try {
      const room = await apiFetch<ChatRoomDto>('/chat/rooms/group', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          category,
          avatarAttachmentId,
          memberEmployeeIds: selectedEmpIds,
          teamId: teamId || null,
          departmentId: departmentId || null,
          isAnnouncementOnly,
        }),
      });
      toast.success(`Group "${room.displayTitle}" created`);
      setName('');
      setDescription('');
      setSelectedEmpIds([]);
      setTeamId('');
      setDepartmentId('');
      setAvatarAttachmentId(null);
      setIsAnnouncementOnly(false);
      onCreated(room);
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to create group');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Group Conversation"
      description="Assign employees, teams, or departments into a synchronized group channel."
    >
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
        {/* Quick Presets */}
        <div>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Quick Group Templates
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GROUP_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => {
                  setName(p.name);
                  setCategory(p.category);
                  setDescription(p.description);
                  setIsAnnouncementOnly(Boolean(p.announcementOnly));
                }}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium hover:border-[#2563EB] hover:text-[#2563EB] transition-colors cursor-pointer"
              >
                + {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* Avatar & Name */}
        <div className="flex items-center gap-3">
          <label className="relative flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-[#2563EB] bg-[#0a0a0a] text-white">
            {avatarAttachmentId ? (
              <img
                src={attachmentUrl(avatarAttachmentId)}
                alt="Group Avatar"
                className="h-full w-full object-cover"
              />
            ) : (
              <Camera className="h-5 w-5 text-[#2563EB]" />
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleAvatarUpload}
            />
          </label>
          <div className="flex-1 space-y-2">
            <Input
              placeholder="Group Name (e.g. Development Team)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              placeholder="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
        {uploadingAvatar && <div className="text-[11px] text-[#2563EB]">Uploading group image...</div>}

        <div className="grid gap-2 sm:grid-cols-2">
          <SelectInput value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="Development Team">Development Team</option>
            <option value="HR & Management">HR &amp; Management</option>
            <option value="Project Alpha">Project Alpha</option>
            <option value="Marketing Team">Marketing Team</option>
            <option value="General Announcements">General Announcements</option>
            <option value="Custom">Custom Group</option>
          </SelectInput>
          <SelectInput value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">Include Team (optional)</option>
            {(directory?.teams ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                Team: {t.name} ({t.memberCount})
              </option>
            ))}
          </SelectInput>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <SelectInput value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Include Department (optional)</option>
            {(directory?.departments ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                Dept: {d.name} ({d.memberCount})
              </option>
            ))}
          </SelectInput>
          <label className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isAnnouncementOnly}
              onChange={(e) => setIsAnnouncementOnly(e.target.checked)}
              className="accent-[#2563EB]"
            />
            <span>Announcement-only (Admins post)</span>
          </label>
        </div>

        {/* Select Members */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[#2563EB]" />
              Assign Employees ({selectedEmpIds.length} selected)
            </span>
            {(directory?.employees ?? []).length > 0 && (
              <button
                type="button"
                className="text-[11px] text-[#2563EB] hover:underline cursor-pointer"
                onClick={() =>
                  setSelectedEmpIds((prev) =>
                    prev.length === (directory?.employees.length ?? 0)
                      ? []
                      : (directory?.employees ?? []).map((e) => e.employeeId),
                  )
                }
              >
                {selectedEmpIds.length === (directory?.employees.length ?? 0)
                  ? 'Clear All'
                  : 'Select All'}
              </button>
            )}
          </div>
          <Input
            placeholder="Filter employees..."
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
          />
          <div className="max-h-40 overflow-y-auto space-y-1.5 rounded-xl border border-[var(--border-subtle)] p-2">
            {filteredEmployees.map((emp) => {
              const checked = selectedEmpIds.includes(emp.employeeId);
              return (
                <button
                  key={emp.employeeId}
                  type="button"
                  onClick={() => toggleMember(emp.employeeId)}
                  className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                    checked
                      ? 'bg-[#2563EB]/15 border border-[#2563EB] text-[var(--text-primary)]'
                      : 'hover:bg-[var(--bg-elevated)] border border-transparent'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{emp.fullName}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {emp.employeeCode} · {emp.department}
                    </div>
                  </div>
                  {checked && <Check className="h-4 w-4 text-[#2563EB]" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={submit}>
            Create Group
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ForwardMessageModal({
  message,
  rooms,
  onClose,
  onForwarded,
}: {
  message: ChatMessageDto | null;
  rooms: ChatRoomDto[];
  onClose: () => void;
  onForwarded: () => void;
}) {
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  if (!message) return null;

  const toggle = (roomId: string) => {
    setSelectedRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId],
    );
  };

  const handleForward = async () => {
    if (!selectedRoomIds.length) return;
    setBusy(true);
    try {
      await apiFetch(`/chat/messages/${message.id}/forward`, {
        method: 'POST',
        body: JSON.stringify({ targetRoomIds: selectedRoomIds }),
      });
      toast.success(`Forwarded to ${selectedRoomIds.length} conversation(s)`);
      setSelectedRoomIds([]);
      onForwarded();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to forward message');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(message)}
      onClose={onClose}
      title="Forward Message"
      description="Select one or more authorized conversations or groups."
    >
      <div className="space-y-3">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs text-[var(--text-secondary)]">
          &ldquo;{message.body || message.attachments[0]?.originalName || 'Media attachment'}&rdquo;
        </div>
        <div className="max-h-60 overflow-y-auto space-y-1.5">
          {rooms.map((r) => {
            const checked = selectedRoomIds.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => toggle(r.id)}
                className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs cursor-pointer ${
                  checked
                    ? 'border-[#2563EB] bg-[#2563EB]/15 font-semibold'
                    : 'border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <div>
                  <div>{r.displayTitle}</div>
                  <div className="text-[10px] text-[var(--text-muted)]">{r.displaySubtitle}</div>
                </div>
                {checked && <Check className="h-4 w-4 text-[#2563EB]" />}
              </button>
            );
          })}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!selectedRoomIds.length} onClick={handleForward}>
            <Forward className="h-3.5 w-3.5" /> Forward ({selectedRoomIds.length})
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function MediaLightboxModal({
  attachment,
  onClose,
}: {
  attachment: ChatAttachmentDto | null;
  onClose: () => void;
}) {
  if (!attachment) return null;
  return (
    <Modal open={Boolean(attachment)} onClose={onClose} title={attachment.originalName}>
      <div className="space-y-3">
        {attachment.kind === 'IMAGE' ? (
          <img
            src={attachmentUrl(attachment.id)}
            alt={attachment.originalName}
            className="max-h-[65vh] w-full rounded-xl object-contain bg-black"
          />
        ) : attachment.kind === 'VIDEO' ? (
          <video
            src={attachmentUrl(attachment.id)}
            controls
            autoPlay
            className="max-h-[65vh] w-full rounded-xl bg-black"
          />
        ) : null}
        <div className="flex justify-end gap-2">
          <a
            href={attachmentUrl(attachment.id, true)}
            download={attachment.originalName}
            className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white"
          >
            Download Original
          </a>
        </div>
      </div>
    </Modal>
  );
}
