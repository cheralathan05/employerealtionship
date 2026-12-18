import { apiFetch } from '@/lib/api';

export interface ChatParticipantDto {
  id: string;
  userId: string;
  employeeId: string | null;
  role: 'OWNER_ADMIN' | 'MODERATOR' | 'MEMBER';
  joinedAt: string;
  fullName: string;
  email: string;
  userRole: string;
  employeeCode: string | null;
  department: string | null;
  designation: string | null;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface ChatRoomDto {
  id: string;
  type: 'DIRECT_ADMIN' | 'GROUP';
  name: string | null;
  displayTitle: string;
  displaySubtitle: string;
  description: string | null;
  category: string | null;
  avatarAttachmentId: string | null;
  directEmployeeId: string | null;
  isAnnouncementOnly: boolean;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  unreadCount: number;
  myRoomRole: 'OWNER_ADMIN' | 'MODERATOR' | 'MEMBER';
  peer: ChatParticipantDto | null;
  participants: ChatParticipantDto[];
  pinnedCount?: number;
  createdAt: string;
}

export interface ChatAttachmentDto {
  id: string;
  roomId: string | null;
  messageId: string | null;
  kind: 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'VOICE' | 'GROUP_AVATAR';
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  createdAt: string;
}

export interface ChatReactionDto {
  id: string;
  messageId: string;
  userId: string;
  userName: string;
  emoji: string;
}

export interface ChatReceiptDto {
  userId: string;
  deliveredAt: string | null;
  readAt: string | null;
}

export interface ChatMessageDto {
  id: string;
  roomId: string;
  senderUserId: string;
  senderName: string;
  senderRole: string;
  type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'VOICE' | 'LINK' | 'SYSTEM';
  body: string;
  replyToMessageId: string | null;
  replyTo?: {
    id: string;
    senderName: string;
    senderRole: string;
    type: string;
    body: string;
    deletedAt: string | null;
  } | null;
  forwardedFromMessageId: string | null;
  forwardedFromLabel: string | null;
  linkUrl: string | null;
  linkTitle: string | null;
  isPinned: boolean;
  pinnedAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  deliveredCount: number;
  readCount: number;
  attachments: ChatAttachmentDto[];
  reactions: ChatReactionDto[];
  receipts: ChatReceiptDto[];
  createdAt: string;
}

export interface ChatDirectoryDto {
  canCreateGroups: boolean;
  canMessageEmployeesIndividually: boolean;
  admins: Array<{
    userId: string;
    employeeId: string | null;
    fullName: string;
    email: string;
    role: string;
    department: string;
    designation: string;
    employeeCode: string;
    isOnline: boolean;
    lastSeenAt: string | null;
  }>;
  employees: Array<{
    employeeId: string;
    userId: string;
    fullName: string;
    email: string;
    employeeCode: string;
    department: string;
    designation: string;
    role: string;
    isOnline: boolean;
    lastSeenAt: string | null;
  }>;
  teams: Array<{
    id: string;
    name: string;
    memberCount: number;
    memberEmployeeIds: string[];
  }>;
  departments: Array<{
    id: string;
    name: string;
    code: string;
    memberCount: number;
    memberEmployeeIds: string[];
  }>;
}

export const QUICK_EMOJIS = ['👍', '❤️', '😂', '🎉', '🔥', '✅', '🙏', '👀'];
export const COMPOSER_EMOJIS = [
  '😀', '😂', '🙌', '👍', '❤️', '🔥', '🎉', '✅',
  '🙏', '👀', '🚀', '💡', '📌', '⚡', '📅', '🤝',
  '👏', '😎', '🤔', '📝', '💼', '🎧', '📎', '✨',
];

export const GROUP_PRESETS = [
  { name: 'Development Team', category: 'Development Team', description: 'Engineering sprints, builds, and PR coordination.' },
  { name: 'HR & Management', category: 'HR & Management', description: 'People operations, onboarding, and management updates.' },
  { name: 'Project Alpha', category: 'Project Alpha', description: 'Cross-functional execution and milestone tracking.' },
  { name: 'Marketing Team', category: 'Marketing Team', description: 'Campaign launches, brand assets, and analytics.' },
  { name: 'General Announcements', category: 'General Announcements', description: 'Official organization-wide broadcasts and notices.', announcementOnly: true },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDurationSecs(secs: number | null | undefined): string {
  const s = Math.max(0, Math.round(secs ?? 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function formatChatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
  } catch {
    return '';
  }
}

export function formatDateSeparator(iso: string): string {
  const d = new Date(iso);
  const key = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const yestKey = new Date(Date.now() - 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  if (key === todayKey) return 'Today';
  if (key === yestKey) return 'Yesterday';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export function getDateGroupKey(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function attachmentUrl(id: string, download = false): string {
  return `/api/chat/attachments/${id}/file${download ? '?download=1' : ''}`;
}

export async function uploadChatFile(
  file: Blob,
  fileName: string,
  mimeType: string,
  opts?: { kind?: string; durationSeconds?: number },
): Promise<ChatAttachmentDto> {
  const params = new URLSearchParams({
    fileName,
    mimeType: mimeType || 'application/octet-stream',
  });
  if (opts?.kind) params.set('kind', opts.kind);
  if (typeof opts?.durationSeconds === 'number') {
    params.set('durationSeconds', String(Math.round(opts.durationSeconds)));
  }

  return apiFetch<ChatAttachmentDto>(`/chat/attachments/upload?${params.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(fileName),
      'X-File-Mime': mimeType || 'application/octet-stream',
    },
    body: file,
  });
}
