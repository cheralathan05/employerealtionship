'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthUser, WS_EVENTS } from '@tekzow/shared';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Download,
  Edit3,
  FileText,
  Forward,
  Image as ImageIcon,
  Link2,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  MoreVertical,
  Paperclip,
  PanelRight,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  Shield,
  Smile,
  Square,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { Badge, Button, Input, SelectInput } from '@/components/ui/primitives';
import { apiFetch, ApiError, createRealtimeSocket } from '@/lib/api';
import {
  attachmentUrl,
  ChatAttachmentDto,
  ChatDirectoryDto,
  ChatMessageDto,
  ChatRoomDto,
  COMPOSER_EMOJIS,
  formatBytes,
  formatChatTime,
  formatDateSeparator,
  formatDurationSecs,
  getDateGroupKey,
  QUICK_EMOJIS,
  uploadChatFile,
} from './chatTypes';
import {
  ForwardMessageModal,
  MediaLightboxModal,
  NewDirectChatModal,
  NewGroupChatModal,
} from './ChatModals';

function VoiceNotePlayer({
  attachment,
  isMine = false,
}: {
  attachment: ChatAttachmentDto;
  isMine?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(attachment.durationSeconds ?? 0);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        toast.error('Unable to play audio clip in this browser');
      }
    }
  };

  return (
    <div
      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 min-w-[210px] ${
        isMine
          ? 'bg-black/25 text-white'
          : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
      }`}
    >
      <audio
        ref={audioRef}
        src={attachmentUrl(attachment.id)}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          const dur = e.currentTarget.duration || duration || 1;
          setCurrentTime(cur);
          setProgress(Math.min(100, (cur / dur) * 100));
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrentTime(0);
        }}
      />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer ${
          isMine
            ? 'bg-white text-[#0a0a0a] hover:bg-zinc-200'
            : 'bg-[#7546FF] text-white hover:bg-[#6434f2]'
        }`}
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className={`h-1.5 w-full overflow-hidden rounded-full ${isMine ? 'bg-white/25' : 'bg-black/15'}`}>
          <div
            className={`h-full rounded-full transition-all ${isMine ? 'bg-white' : 'bg-[#7546FF]'}`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div
          className={`mt-1 flex items-center justify-between text-[10px] font-mono ${
            isMine ? 'text-white/80' : 'text-[var(--text-muted)]'
          }`}
        >
          <span>{playing ? formatDurationSecs(currentTime) : formatDurationSecs(duration)}</span>
          <span>VOICE</span>
        </div>
      </div>
      <a
        href={attachmentUrl(attachment.id, true)}
        download={attachment.originalName}
        title="Download voice note"
        className={isMine ? 'text-white/80 hover:text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}
      >
        <Download className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

export function WhatsAppChatWorkspace({ isManagement }: { isManagement: boolean }) {
  const qc = useQueryClient();

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<AuthUser>('/auth/me'),
  });
  const currentUserId = meQuery.data?.id ?? '';

  const directoryQuery = useQuery({
    queryKey: ['chat-directory'],
    queryFn: () => apiFetch<ChatDirectoryDto>('/chat/directory'),
  });

  const roomsQuery = useQuery({
    queryKey: ['chat-rooms'],
    queryFn: () => apiFetch<ChatRoomDto[]>('/chat/rooms'),
    refetchInterval: 30_000,
  });

  const rooms = roomsQuery.data ?? [];

  // UI Selection & Layout State
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [showInfoPanel, setShowInfoPanel] = useState(true);
  const [roomFilter, setRoomFilter] = useState<'ALL' | 'UNREAD' | 'GROUPS' | 'DIRECT'>('ALL');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');

  // Modals & Popovers
  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<ChatMessageDto | null>(null);
  const [lightboxAtt, setLightboxAtt] = useState<ChatAttachmentDto | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [openMsgActionsId, setOpenMsgActionsId] = useState<string | null>(null);

  // Composer State
  const [draft, setDraft] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<ChatAttachmentDto[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageDto | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessageDto | null>(null);
  const [notifyByEmail, setNotifyByEmail] = useState(false);

  // Voice Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSecs, setRecordingSecs] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingSecsRef = useRef(0);

  // Pagination & Scroll State
  const [olderMessages, setOlderMessages] = useState<ChatMessageDto[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messageContainerRef = useRef<HTMLDivElement | null>(null);

  // Socket.IO & Typing & Presence
  const socketRef = useRef<Socket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, Record<string, string>>>({});
  const lastTypingEmitRef = useRef(0);

  // Push Notifications Preference
  const [pushEnabled, setPushEnabled] = useState(false);
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushEnabled(Notification.permission === 'granted');
    }
  }, []);

  // Right Panel Media / Group Admin State
  const [infoTab, setInfoTab] = useState<'MEDIA' | 'DOCS' | 'VOICE' | 'LINKS'>('MEDIA');
  const [editingGroup, setEditingGroup] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [editGroupAnnounce, setEditGroupAnnounce] = useState(false);
  const [addMemberEmpId, setAddMemberEmpId] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);

  // Hidden File Inputs
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-select first conversation on initial load
  useEffect(() => {
    if (!activeRoomId && rooms.length > 0) {
      setActiveRoomId(rooms[0].id);
    } else if (activeRoomId && rooms.length > 0 && !rooms.some((r) => r.id === activeRoomId)) {
      setActiveRoomId(rooms[0].id);
    }
  }, [activeRoomId, rooms]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) ?? null,
    [rooms, activeRoomId],
  );

  // Sync group edit form fields when activeRoom changes
  useEffect(() => {
    if (activeRoom && activeRoom.type === 'GROUP') {
      setEditGroupName(activeRoom.name ?? activeRoom.displayTitle);
      setEditGroupDesc(activeRoom.description ?? '');
      setEditGroupAnnounce(activeRoom.isAnnouncementOnly);
    }
    setEditingGroup(false);
    setOlderMessages([]);
    setHasMoreOlder(false);
    setInChatSearch('');
    setReplyTo(null);
    setEditingMsg(null);
  }, [activeRoomId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Active room messages query
  const messagesQuery = useQuery({
    queryKey: ['chat-messages', activeRoomId, inChatSearch],
    queryFn: () =>
      apiFetch<{ roomId: string; messages: ChatMessageDto[]; hasMore: boolean; pinnedMessages: ChatMessageDto[] }>(
        `/chat/rooms/${activeRoomId}/messages?limit=40${inChatSearch.trim() ? `&q=${encodeURIComponent(inChatSearch.trim())}` : ''}`,
      ),
    enabled: Boolean(activeRoomId),
  });

  useEffect(() => {
    if (messagesQuery.data && olderMessages.length === 0) {
      setHasMoreOlder(messagesQuery.data.hasMore);
    }
  }, [messagesQuery.data, olderMessages.length]);

  const combinedMessages = useMemo(() => {
    const map = new Map<string, ChatMessageDto>();
    for (const m of olderMessages) map.set(m.id, m);
    for (const m of messagesQuery.data?.messages ?? []) map.set(m.id, m);
    return Array.from(map.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }, [olderMessages, messagesQuery.data?.messages]);

  const pinnedMessages = messagesQuery.data?.pinnedMessages ?? [];

  // Shared Media & Links Query for Right Panel
  const mediaQuery = useQuery({
    queryKey: ['chat-media', activeRoomId],
    queryFn: () =>
      apiFetch<{
        media: ChatAttachmentDto[];
        documents: ChatAttachmentDto[];
        voiceNotes: ChatAttachmentDto[];
        links: Array<{ id: string; linkUrl: string; linkTitle: string | null; body: string; createdAt: string; senderName: string }>;
      }>(`/chat/rooms/${activeRoomId}/media`),
    enabled: Boolean(activeRoomId) && showInfoPanel,
  });

  // Global message search query when sidebar search >= 2 chars
  const globalSearchQuery = useQuery({
    queryKey: ['chat-search', sidebarSearch],
    queryFn: () =>
      apiFetch<{
        messages: Array<{ id: string; roomId: string; body: string; senderName: string; createdAt: string; room: { id: string; name: string | null; type: string } }>;
      }>(`/chat/search?q=${encodeURIComponent(sidebarSearch.trim())}`),
    enabled: sidebarSearch.trim().length >= 2,
  });

  // Mark room read whenever opened or new message arrives in open room
  const markActiveRoomRead = useCallback(
    async (roomId: string) => {
      try {
        await apiFetch(`/chat/rooms/${roomId}/read`, { method: 'POST' });
        qc.invalidateQueries({ queryKey: ['chat-rooms'] });
        qc.invalidateQueries({ queryKey: ['chat-unread-summary'] });
      } catch {
        // ignore transient errors
      }
    },
    [qc],
  );

  useEffect(() => {
    if (activeRoomId && activeRoom && activeRoom.unreadCount > 0) {
      markActiveRoomRead(activeRoomId);
    }
  }, [activeRoomId, activeRoom?.unreadCount, markActiveRoomRead]);

  // Auto-scroll to bottom when latest messages load/arrive
  const prevLenRef = useRef(0);
  useEffect(() => {
    if (combinedMessages.length > prevLenRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: prevLenRef.current === 0 ? 'auto' : 'smooth' });
    }
    prevLenRef.current = combinedMessages.length;
  }, [combinedMessages.length, activeRoomId]);

  // Socket.IO Real-Time Subscription
  const activeRoomIdRef = useRef(activeRoomId);
  activeRoomIdRef.current = activeRoomId;
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;
  const pushEnabledRef = useRef(pushEnabled);
  pushEnabledRef.current = pushEnabled;

  useEffect(() => {
    const socket = createRealtimeSocket();
    socketRef.current = socket;

    socket.on('connect', () => {
      setWsConnected(true);
      if (activeRoomIdRef.current) {
        socket.emit('chat.join', { roomId: activeRoomIdRef.current });
      }
    });
    socket.on('disconnect', () => setWsConnected(false));

    socket.on(WS_EVENTS.CHAT_MESSAGE_CREATED, (payload: { roomId: string; message: ChatMessageDto }) => {
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-unread-summary'] });
      if (payload.roomId === activeRoomIdRef.current) {
        qc.invalidateQueries({ queryKey: ['chat-messages', payload.roomId] });
        qc.invalidateQueries({ queryKey: ['chat-media', payload.roomId] });
        if (payload.message.senderUserId !== currentUserIdRef.current) {
          markActiveRoomRead(payload.roomId);
        }
      } else if (payload.message.senderUserId !== currentUserIdRef.current) {
        const preview = payload.message.body || 'Sent an attachment';
        toast.info(`${payload.message.senderName}: ${preview.slice(0, 80)}`);
        if (
          pushEnabledRef.current &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(`Tekzow · ${payload.message.senderName}`, {
              body: preview.slice(0, 140),
            });
          } catch {
            // ignore Notification API restrictions
          }
        }
      }
    });

    const invalidateRoomMsgs = (roomId?: string) => {
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      if (roomId && roomId === activeRoomIdRef.current) {
        qc.invalidateQueries({ queryKey: ['chat-messages', roomId] });
        qc.invalidateQueries({ queryKey: ['chat-media', roomId] });
      }
    };

    socket.on(WS_EVENTS.CHAT_MESSAGE_UPDATED, (p: { roomId: string }) => invalidateRoomMsgs(p.roomId));
    socket.on(WS_EVENTS.CHAT_MESSAGE_DELETED, (p: { roomId: string }) => invalidateRoomMsgs(p.roomId));
    socket.on(WS_EVENTS.CHAT_REACTION_UPDATED, (p: { roomId: string }) => invalidateRoomMsgs(p.roomId));
    socket.on(WS_EVENTS.CHAT_RECEIPT_UPDATED, (p: { roomId: string }) => invalidateRoomMsgs(p.roomId));
    socket.on(WS_EVENTS.CHAT_ROOM_UPDATED, () => {
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-unread-summary'] });
      qc.invalidateQueries({ queryKey: ['chat-directory'] });
    });
    socket.on(WS_EVENTS.CHAT_PRESENCE, () => {
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-directory'] });
    });

    socket.on(
      WS_EVENTS.CHAT_TYPING,
      (payload: { roomId: string; userId: string; fullName: string; isTyping: boolean }) => {
        if (payload.userId === currentUserIdRef.current) return;
        setTypingByRoom((prev) => {
          const roomMap = { ...(prev[payload.roomId] ?? {}) };
          if (payload.isTyping) {
            roomMap[payload.userId] = payload.fullName;
          } else {
            delete roomMap[payload.userId];
          }
          return { ...prev, [payload.roomId]: roomMap };
        });
        if (payload.isTyping) {
          setTimeout(() => {
            setTypingByRoom((prev) => {
              const roomMap = { ...(prev[payload.roomId] ?? {}) };
              delete roomMap[payload.userId];
              return { ...prev, [payload.roomId]: roomMap };
            });
          }, 3500);
        }
      },
    );

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [qc, markActiveRoomRead]);

  // Explicitly join active room channel when switching rooms
  useEffect(() => {
    if (activeRoomId && socketRef.current?.connected) {
      socketRef.current.emit('chat.join', { roomId: activeRoomId });
    }
  }, [activeRoomId]);

  const emitTyping = (typing: boolean) => {
    if (!activeRoomId || !socketRef.current?.connected) return;
    const now = Date.now();
    if (typing && now - lastTypingEmitRef.current < 1400) return;
    lastTypingEmitRef.current = now;
    socketRef.current.emit('chat.typing', { roomId: activeRoomId, isTyping: typing });
  };

  const requestPushPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast.error('Browser push notifications are not supported in this browser');
      return;
    }
    const perm = await Notification.requestPermission();
    setPushEnabled(perm === 'granted');
    if (perm === 'granted') {
      toast.success('Browser push notifications enabled for new messages');
    } else {
      toast.info('Browser notification permission was not granted');
    }
  };

  // Infinite scroll / Load older messages
  const loadOlderMessages = async () => {
    if (!activeRoomId || !hasMoreOlder || loadingOlder || combinedMessages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldestId = combinedMessages[0].id;
      const res = await apiFetch<{ messages: ChatMessageDto[]; hasMore: boolean }>(
        `/chat/rooms/${activeRoomId}/messages?limit=40&before=${oldestId}`,
      );
      setOlderMessages((prev) => [...res.messages, ...prev]);
      setHasMoreOlder(res.hasMore);
    } catch {
      toast.error('Failed to load older history');
    } finally {
      setLoadingOlder(false);
    }
  };

  // File Selection & Upload Handler
  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>, kindHint?: string) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    setAttachMenuOpen(false);
    if (!files.length) return;

    setUploadingFile(true);
    try {
      for (const file of files.slice(0, 5)) {
        const uploaded = await uploadChatFile(file, file.name, file.type, { kind: kindHint });
        setStagedAttachments((prev) => [...prev, uploaded]);
      }
      toast.success(`${files.length} attachment(s) ready to send`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'File upload failed');
    } finally {
      setUploadingFile(false);
    }
  };

  // Voice Note Recording
  const startVoiceRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Microphone recording is unavailable in this browser');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start(250);
      recorderRef.current = recorder;
      recordingSecsRef.current = 0;
      setRecordingSecs(0);
      setIsRecording(true);
      recordTimerRef.current = setInterval(() => {
        recordingSecsRef.current += 1;
        setRecordingSecs(recordingSecsRef.current);
      }, 1000);
    } catch {
      toast.error('Microphone access denied or unavailable');
    }
  };

  const cancelVoiceRecording = () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recordChunksRef.current = [];
    setIsRecording(false);
    setRecordingSecs(0);
  };

  const finishAndSendVoiceNote = async () => {
    if (!activeRoomId || !recorderRef.current) return;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);

    const recorder = recorderRef.current;
    const duration = Math.max(1, recordingSecsRef.current);
    await new Promise<void>((resolve) => {
      const origStop = recorder.onstop;
      recorder.onstop = (ev) => {
        if (typeof origStop === 'function') origStop.call(recorder, ev);
        resolve();
      };
      if (recorder.state !== 'inactive') recorder.stop();
      else resolve();
    });

    const blob = new Blob(recordChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
    recordChunksRef.current = [];
    setIsRecording(false);
    setRecordingSecs(0);

    if (blob.size === 0) return;

    setSending(true);
    try {
      const ext = (recorder.mimeType || '').includes('ogg') ? 'ogg' : 'webm';
      const uploaded = await uploadChatFile(
        blob,
        `voice-note-${Date.now()}.${ext}`,
        recorder.mimeType || 'audio/webm',
        { kind: 'VOICE', durationSeconds: duration },
      );
      await apiFetch(`/chat/rooms/${activeRoomId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: '',
          type: 'VOICE',
          clientMessageId: crypto.randomUUID(),
          attachmentIds: [uploaded.id],
          replyToMessageId: replyTo?.id ?? null,
        }),
      });
      setReplyTo(null);
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-media', activeRoomId] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to send voice note');
    } finally {
      setSending(false);
    }
  };

  // Send or Edit Message
  const handleSendOrEdit = async () => {
    if (!activeRoomId) return;
    const text = draft.trim();

    if (editingMsg) {
      if (!text) return;
      setSending(true);
      try {
        await apiFetch(`/chat/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ body: text }),
        });
        setEditingMsg(null);
        setDraft('');
        qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not edit message');
      } finally {
        setSending(false);
      }
      return;
    }

    if (!text && stagedAttachments.length === 0) return;
    setSending(true);
    emitTyping(false);

    try {
      await apiFetch(`/chat/rooms/${activeRoomId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: text,
          clientMessageId: crypto.randomUUID(),
          replyToMessageId: replyTo?.id ?? null,
          attachmentIds: stagedAttachments.map((a) => a.id),
          notifyByEmail: isManagement && notifyByEmail,
        }),
      });
      setDraft('');
      setStagedAttachments([]);
      setReplyTo(null);
      setEmojiMenuOpen(false);
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-media', activeRoomId] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    setReactionPickerMsgId(null);
    setOpenMsgActionsId(null);
    try {
      await apiFetch(`/chat/messages/${messageId}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to react');
    }
  };

  const handleTogglePin = async (msg: ChatMessageDto) => {
    setOpenMsgActionsId(null);
    try {
      await apiFetch(`/chat/messages/${msg.id}/pin`, {
        method: 'POST',
        body: JSON.stringify({ pinned: !msg.isPinned }),
      });
      toast.success(msg.isPinned ? 'Message unpinned' : 'Pinned as important notice');
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to pin message');
    }
  };

  const handleDeleteMessage = async (msg: ChatMessageDto) => {
    setOpenMsgActionsId(null);
    try {
      await apiFetch(`/chat/messages/${msg.id}`, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to delete message');
    }
  };

  const handleSaveGroupDetails = async () => {
    if (!activeRoom || activeRoom.type !== 'GROUP') return;
    setGroupBusy(true);
    try {
      await apiFetch(`/chat/rooms/${activeRoom.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editGroupName.trim(),
          description: editGroupDesc.trim() || null,
          isAnnouncementOnly: editGroupAnnounce,
        }),
      });
      setEditingGroup(false);
      toast.success('Group settings updated');
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update group');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleAddGroupMember = async () => {
    if (!activeRoom || !addMemberEmpId) return;
    setGroupBusy(true);
    try {
      await apiFetch(`/chat/rooms/${activeRoom.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ addEmployeeIds: [addMemberEmpId] }),
      });
      setAddMemberEmpId('');
      toast.success('Member added to group');
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoom.id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not add member');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleRemoveGroupMember = async (userId: string) => {
    if (!activeRoom) return;
    setGroupBusy(true);
    try {
      await apiFetch(`/chat/rooms/${activeRoom.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ removeUserIds: [userId] }),
      });
      toast.success('Member removed from group');
      qc.invalidateQueries({ queryKey: ['chat-rooms'] });
      qc.invalidateQueries({ queryKey: ['chat-messages', activeRoom.id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not remove member');
    } finally {
      setGroupBusy(false);
    }
  };

  // Filtered Sidebar Rooms
  const filteredRooms = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return rooms.filter((r) => {
      if (roomFilter === 'UNREAD' && r.unreadCount === 0) return false;
      if (roomFilter === 'GROUPS' && r.type !== 'GROUP') return false;
      if (roomFilter === 'DIRECT' && r.type !== 'DIRECT_ADMIN') return false;
      if (!q) return true;
      return (
        r.displayTitle.toLowerCase().includes(q) ||
        r.displaySubtitle.toLowerCase().includes(q) ||
        (r.lastMessagePreview ?? '').toLowerCase().includes(q)
      );
    });
  }, [rooms, roomFilter, sidebarSearch]);

  const totalUnread = useMemo(
    () => rooms.reduce((sum, r) => sum + (r.unreadCount ?? 0), 0),
    [rooms],
  );

  const activeTypingNames = Object.values(typingByRoom[activeRoomId ?? ''] ?? {});

  const canPostInActiveRoom =
    activeRoom && (!activeRoom.isAnnouncementOnly || isManagement);

  const eligibleEmployeesToAdd = useMemo(() => {
    if (!activeRoom || !directoryQuery.data?.employees) return [];
    const existingIds = new Set(activeRoom.participants.map((p) => p.userId));
    return directoryQuery.data.employees.filter((e) => !existingIds.has(e.userId));
  }, [activeRoom, directoryQuery.data?.employees]);

  return (
    <div className="flex flex-1 min-h-0 h-full w-full overflow-hidden rounded-2xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[6px_6px_0_var(--shadow-ink)]">
      {/* Hidden File Pickers */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e, 'IMAGE')}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={(e) => handleFilesSelected(e, 'VIDEO')}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e, 'DOCUMENT')}
      />

      {/* ============================================================
          LEFT SIDEBAR — CONVERSATIONS & GROUPS
         ============================================================ */}
      <aside
        className={`${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        } w-full md:w-[320px] lg:w-[340px] shrink-0 min-h-0 flex-col border-r-2 border-[var(--border-ink)] bg-[var(--bg-surface)]`}
      >
        {/* Top Sidebar Header */}
        <div className="flex items-center justify-between gap-2 border-b-2 border-[var(--border-ink)] px-4 py-3.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--border-ink)] bg-[#7546FF] text-white font-bold shadow-[2px_2px_0_var(--shadow-ink)]">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)] truncate">
                  Tekzow Messenger
                </h2>
                {totalUnread > 0 && (
                  <span className="rounded-full bg-[#7546FF] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {totalUnread}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                <span
                  className={`h-2 w-2 rounded-full border border-[var(--border-ink)] ${wsConnected ? 'bg-emerald-500' : 'bg-amber-400'}`}
                />
                <span>{wsConnected ? 'Live Socket.IO Sync' : 'Connecting...'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title={pushEnabled ? 'Push alerts enabled' : 'Enable browser push alerts'}
              onClick={requestPushPermission}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border-2 transition-colors cursor-pointer ${
                pushEnabled
                  ? 'border-[#7546FF] bg-[#7546FF]/15 text-[#7546FF]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-ink)]'
              }`}
            >
              {pushEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              title={isManagement ? 'New Employee Chat' : 'Message Administration'}
              onClick={() => setDirectModalOpen(true)}
              className="flex h-8 items-center gap-1 rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[#7546FF] shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[#7546FF]" />
              <span>{isManagement ? 'Chat' : 'Admin'}</span>
            </button>
            {isManagement && (
              <button
                type="button"
                title="Create Group Chat"
                onClick={() => setGroupModalOpen(true)}
                className="flex h-8 items-center gap-1 rounded-lg border-2 border-[var(--border-ink)] bg-[#7546FF] px-2.5 text-[11px] font-semibold text-white hover:bg-[#6434f2] shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" />
                <span>Group</span>
              </button>
            )}
          </div>
        </div>

        {/* Search Input + Filter Pills */}
        <div className="p-3 space-y-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder="Search chats, groups & messages..."
              className="w-full rounded-xl border-2 border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#7546FF] focus:outline-none"
            />
            {sidebarSearch && (
              <button
                type="button"
                onClick={() => setSidebarSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            {(['ALL', 'UNREAD', 'DIRECT', 'GROUPS'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setRoomFilter(f)}
                className={`rounded-full border px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  roomFilter === f
                    ? 'border-[#0a0a0a] bg-[#7546FF] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f === 'ALL' ? 'All' : f === 'UNREAD' ? 'Unread' : f === 'DIRECT' ? 'Direct' : 'Groups'}
              </button>
            ))}
          </div>
        </div>

        {/* Privacy Notice Banner for Employees */}
        {!isManagement && (
          <div className="mx-3 mt-2.5 flex items-center gap-2 rounded-lg border border-[#7546FF]/40 bg-[#7546FF]/10 px-2.5 py-1.5 text-[10px] text-[var(--text-primary)]">
            <Lock className="h-3 w-3 shrink-0 text-[#7546FF]" />
            <span>Direct chat connects to Admin only. Group chats are admin-managed.</span>
          </div>
        )}

        {/* Rooms List & Message Search Results */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {filteredRooms.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-3">
              <MessageSquare className="mx-auto h-8 w-8 text-[var(--text-muted)]" />
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {rooms.length === 0 ? 'No conversations yet' : 'No matching conversations'}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isManagement
                  ? 'Message an employee or create a team group above.'
                  : 'Click + Admin above to start a direct chat with Management.'}
              </p>
              <Button size="sm" onClick={() => setDirectModalOpen(true)}>
                {isManagement ? 'Message Employee' : 'Start Admin Chat'}
              </Button>
            </div>
          ) : (
            filteredRooms.map((room) => {
              const selected = room.id === activeRoomId;
              const isOnline = room.type === 'DIRECT_ADMIN' && room.peer?.isOnline;
              const typingNames = Object.values(typingByRoom[room.id] ?? {});
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    setActiveRoomId(room.id);
                    setMobileShowChat(true);
                  }}
                  className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#7546FF]/15 border-2 border-[#7546FF] shadow-[2px_2px_0_var(--shadow-ink)]'
                      : 'hover:bg-[var(--bg-elevated)] border-2 border-transparent'
                  }`}
                >
                  {/* Avatar */}
                  <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-elevated)] border-2 border-[var(--border-ink)] text-xs font-bold text-[var(--text-primary)]">
                    {room.avatarAttachmentId ? (
                      <img
                        src={attachmentUrl(room.avatarAttachmentId)}
                        alt={room.displayTitle}
                        className="h-full w-full object-cover"
                      />
                    ) : room.type === 'GROUP' ? (
                      <Users className="h-4 w-4 text-[#7546FF]" />
                    ) : (
                      room.displayTitle
                        .split(' ')
                        .map((p) => p[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase()
                    )}
                    {isOnline && (
                      <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[var(--bg-surface)] bg-emerald-500" />
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {room.displayTitle}
                      </span>
                      <span className="shrink-0 text-[10px] text-[var(--text-muted)] font-mono">
                        {formatChatTime(room.lastMessageAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-xs ${
                          typingNames.length > 0 ? 'text-[#7546FF] font-semibold' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {typingNames.length > 0
                          ? `${typingNames[0]} is typing...`
                          : room.lastMessagePreview || room.displaySubtitle}
                      </span>
                      {room.unreadCount > 0 && (
                        <span className="shrink-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7546FF] px-1.5 text-[10px] font-bold text-white">
                          {room.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}

          {/* Message Content Search Hits */}
          {sidebarSearch.trim().length >= 2 && (globalSearchQuery.data?.messages.length ?? 0) > 0 && (
            <div className="mt-3 border-t border-[var(--border-subtle)] pt-2.5 px-1 space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#7546FF]">
                Matching Messages
              </div>
              {globalSearchQuery.data!.messages.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    setActiveRoomId(hit.roomId);
                    setMobileShowChat(true);
                  }}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-left text-xs hover:border-[#7546FF] cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                    <span className="font-semibold text-[#7546FF]">{hit.senderName}</span>
                    <span>{formatChatTime(hit.createdAt)}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[var(--text-primary)]">{hit.body}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* ============================================================
          CENTRAL CHAT WINDOW
         ============================================================ */}
      <section
        className={`${
          mobileShowChat ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 min-h-0 flex-col bg-[var(--bg-canvas)]`}
      >
        {!activeRoom ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-[var(--border-ink)] bg-[#7546FF]/15 text-[#7546FF] shadow-[3px_3px_0_var(--shadow-ink)]">
              <MessageSquare className="h-8 w-8" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-[var(--text-primary)]">Tekzow Real-Time Communication</h3>
              <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
                Select a conversation on the left, or start a new {isManagement ? 'employee chat or group' : 'direct chat with an administrator'}.
              </p>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => setDirectModalOpen(true)}>
                <Plus className="h-4 w-4" /> {isManagement ? 'Message Employee' : 'Message Admin'}
              </Button>
              {isManagement && (
                <Button variant="secondary" onClick={() => setGroupModalOpen(true)}>
                  <Users className="h-4 w-4" /> Create Group
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <header className="flex items-center justify-between gap-3 border-b-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] px-4 py-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowChat(false)}
                  className="md:hidden rounded-lg border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-surface)] border-2 border-[#7546FF] text-xs font-bold text-[var(--text-primary)]">
                  {activeRoom.avatarAttachmentId ? (
                    <img
                      src={attachmentUrl(activeRoom.avatarAttachmentId)}
                      alt={activeRoom.displayTitle}
                      className="h-full w-full object-cover"
                    />
                  ) : activeRoom.type === 'GROUP' ? (
                    <Users className="h-4 w-4 text-[#7546FF]" />
                  ) : (
                    activeRoom.displayTitle
                      .split(' ')
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-bold text-[var(--text-primary)]">
                      {activeRoom.displayTitle}
                    </h3>
                    {activeRoom.type === 'GROUP' && (
                      <Badge tone="indigo">GROUP</Badge>
                    )}
                    {activeRoom.isAnnouncementOnly && (
                      <Badge tone="amber">ANNOUNCEMENTS</Badge>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-[var(--text-secondary)]">
                    {activeTypingNames.length > 0 ? (
                      <span className="text-[#7546FF] font-semibold">
                        {activeTypingNames.join(', ')} {activeTypingNames.length === 1 ? 'is' : 'are'} typing...
                      </span>
                    ) : activeRoom.type === 'DIRECT_ADMIN' && activeRoom.peer ? (
                      activeRoom.peer.isOnline ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Online now</span>
                      ) : activeRoom.peer.lastSeenAt ? (
                        <span>Last seen {formatChatTime(activeRoom.peer.lastSeenAt)}</span>
                      ) : (
                        <span>{activeRoom.displaySubtitle}</span>
                      )
                    ) : (
                      <span>{activeRoom.displaySubtitle}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  title="Search within chat"
                  onClick={() => setInChatSearchOpen((v) => !v)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border-2 transition-colors cursor-pointer ${
                    inChatSearchOpen
                      ? 'border-[#7546FF] bg-[#7546FF] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-ink)]'
                  }`}
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Conversation info & media"
                  onClick={() => setShowInfoPanel((v) => !v)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border-2 transition-colors cursor-pointer ${
                    showInfoPanel
                      ? 'border-[#7546FF] bg-[#7546FF] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-ink)]'
                  }`}
                >
                  <PanelRight className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* In-Chat Search Bar */}
            {inChatSearchOpen && (
              <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2">
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Filter messages in this conversation..."
                  className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                {inChatSearch && (
                  <button
                    type="button"
                    onClick={() => setInChatSearch('')}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* Pinned Announcements Banner */}
            {pinnedMessages.length > 0 && (
              <div className="flex items-center justify-between gap-3 border-b border-[#7546FF]/35 bg-[#7546FF]/12 px-4 py-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[#7546FF]" />
                  <span className="font-semibold text-[#7546FF] shrink-0">
                    Pinned ({pinnedMessages.length}):
                  </span>
                  <span className="truncate text-[var(--text-primary)]">
                    {pinnedMessages[0].body || pinnedMessages[0].attachments[0]?.originalName || 'Attachment'}
                  </span>
                </div>
                {isManagement && (
                  <button
                    type="button"
                    onClick={() => handleTogglePin(pinnedMessages[0])}
                    className="shrink-0 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
                  >
                    Unpin
                  </button>
                )}
              </div>
            )}

            {/* Messages Timeline */}
            <div
              ref={messageContainerRef}
              onScroll={(e) => {
                if (e.currentTarget.scrollTop < 40 && hasMoreOlder && !loadingOlder) {
                  loadOlderMessages();
                }
              }}
              className="flex-1 overflow-y-auto px-4 py-4 space-y-3 tekzow-grid-paper"
            >
              {hasMoreOlder && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    disabled={loadingOlder}
                    className="rounded-full border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[#7546FF] cursor-pointer"
                  >
                    {loadingOlder ? 'Loading history...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {messagesQuery.isLoading ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">Loading messages...</div>
              ) : combinedMessages.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">Start the conversation</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Send text, photos, videos, PDFs, or voice notes in real time.
                  </p>
                </div>
              ) : (
                combinedMessages.map((msg, idx) => {
                  const prev = idx > 0 ? combinedMessages[idx - 1] : null;
                  const showDateDivider =
                    !prev || getDateGroupKey(prev.createdAt) !== getDateGroupKey(msg.createdAt);
                  const isMine = msg.senderUserId === currentUserId;

                  // Group identical emoji reactions
                  const reactionGroups = Object.values(
                    msg.reactions.reduce<Record<string, { emoji: string; count: number; mine: boolean }>>(
                      (acc, r) => {
                        if (!acc[r.emoji]) acc[r.emoji] = { emoji: r.emoji, count: 0, mine: false };
                        acc[r.emoji].count += 1;
                        if (r.userId === currentUserId) acc[r.emoji].mine = true;
                        return acc;
                      },
                      {},
                    ),
                  );

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateDivider && (
                        <div className="my-3 flex justify-center">
                          <span className="rounded-full border border-[var(--border-ink)] bg-[var(--bg-surface)] px-3 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] shadow-[1px_1px_0_var(--shadow-ink)]">
                            {formatDateSeparator(msg.createdAt)}
                          </span>
                        </div>
                      )}

                      {msg.type === 'SYSTEM' ? (
                        <div className="my-2 flex justify-center">
                          <span className="rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-3 py-1 text-[11px] text-[var(--text-secondary)]">
                            {msg.body}
                          </span>
                        </div>
                      ) : (
                        <div
                          className={`group flex flex-col ${
                            isMine ? 'items-end' : 'items-start'
                          } animate-panel-enter`}
                        >
                          <div className={`flex items-end gap-1.5 max-w-[82%] sm:max-w-[70%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                            {/* Bubble */}
                            <div
                              className={`relative rounded-2xl px-3.5 py-2.5 text-xs ${
                                msg.deletedAt
                                  ? 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] italic'
                                  : isMine
                                    ? 'bg-[#7546FF] text-white border-2 border-[#0a0a0a] rounded-br-sm shadow-[2px_2px_0_var(--shadow-ink)]'
                                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-2 border-[var(--border-ink)] rounded-bl-sm shadow-[2px_2px_0_var(--shadow-ink)]'
                              }`}
                            >
                              {/* Sender Header (in incoming or group messages) */}
                              {!isMine && (
                                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-[#7546FF]">
                                  <span>{msg.senderName}</span>
                                  {msg.senderRole !== 'EMPLOYEE' && (
                                    <span className="rounded bg-[#7546FF]/15 px-1 py-0.2 text-[9px] uppercase text-[#7546FF] border border-[#7546FF]/40">
                                      Admin
                                    </span>
                                  )}
                                </div>
                              )}

                              {msg.forwardedFromLabel && !msg.deletedAt && (
                                <div className="mb-1 flex items-center gap-1 text-[10px] italic opacity-80">
                                  <Forward className="h-3 w-3" /> {msg.forwardedFromLabel}
                                </div>
                              )}

                              {/* Reply Quote Box */}
                              {msg.replyTo && !msg.deletedAt && (
                                <div
                                  className={`mb-2 rounded-lg border-l-2 px-2.5 py-1.5 text-[11px] ${
                                    isMine
                                      ? 'border-white/70 bg-black/20 text-white'
                                      : 'border-[#7546FF] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                                  }`}
                                >
                                  <div className={`font-semibold ${isMine ? 'text-[#e9d5ff]' : 'text-[#7546FF]'}`}>
                                    {msg.replyTo.senderName}
                                  </div>
                                  <div className="truncate opacity-85">
                                    {msg.replyTo.deletedAt
                                      ? 'Deleted message'
                                      : msg.replyTo.body || 'Attachment'}
                                  </div>
                                </div>
                              )}

                              {/* Attachments */}
                              {!msg.deletedAt && msg.attachments.length > 0 && (
                                <div className="mb-1.5 space-y-2">
                                  {msg.attachments.map((att) => {
                                    if (att.kind === 'IMAGE') {
                                      return (
                                        <div key={att.id} className="overflow-hidden rounded-xl border border-black/20">
                                          <img
                                            src={attachmentUrl(att.id)}
                                            alt={att.originalName}
                                            onClick={() => setLightboxAtt(att)}
                                            className="max-h-60 w-auto rounded-xl object-cover cursor-pointer hover:opacity-95"
                                          />
                                        </div>
                                      );
                                    }
                                    if (att.kind === 'VIDEO') {
                                      return (
                                        <div key={att.id} className="overflow-hidden rounded-xl bg-black">
                                          <video
                                            src={attachmentUrl(att.id)}
                                            controls
                                            preload="metadata"
                                            className="max-h-60 w-full rounded-xl"
                                          />
                                        </div>
                                      );
                                    }
                                    if (att.kind === 'VOICE') {
                                      return <VoiceNotePlayer key={att.id} attachment={att} isMine={isMine} />;
                                    }
                                    return (
                                      <a
                                        key={att.id}
                                        href={attachmentUrl(att.id, true)}
                                        download={att.originalName}
                                        className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 transition-colors ${
                                          isMine
                                            ? 'bg-black/25 text-white hover:bg-black/40'
                                            : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[#7546FF]'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <FileText className={`h-5 w-5 shrink-0 ${isMine ? 'text-[#e9d5ff]' : 'text-[#7546FF]'}`} />
                                          <div className="min-w-0">
                                            <div className="truncate font-semibold">
                                              {att.originalName}
                                            </div>
                                            <div className="text-[10px] opacity-75">
                                              {formatBytes(att.sizeBytes)}
                                            </div>
                                          </div>
                                        </div>
                                        <Download className="h-4 w-4 shrink-0" />
                                      </a>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Body Text */}
                              {msg.body && (
                                <p className="whitespace-pre-wrap break-words leading-relaxed text-[13px]">
                                  {msg.body}
                                </p>
                              )}

                              {/* Shared Link Preview Card */}
                              {!msg.deletedAt && msg.linkUrl && (
                                <a
                                  href={msg.linkUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`mt-1.5 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] underline ${
                                    isMine
                                      ? 'bg-black/25 text-[#e9d5ff] hover:bg-black/40'
                                      : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[#7546FF]'
                                  }`}
                                >
                                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{msg.linkUrl}</span>
                                </a>
                              )}

                              {/* Footer: Pinned, Edited, Timestamp, Receipts */}
                              <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] opacity-80">
                                {msg.isPinned && <Pin className="h-2.5 w-2.5 text-amber-400" />}
                                {msg.editedAt && !msg.deletedAt && <span>(edited)</span>}
                                <span className="font-mono">{formatChatTime(msg.createdAt)}</span>
                                {isMine && !msg.deletedAt && (
                                  <span
                                    title={
                                      msg.readCount > 0
                                        ? 'Read'
                                        : msg.deliveredCount > 0
                                          ? 'Delivered'
                                          : 'Sent'
                                    }
                                    className="inline-flex items-center"
                                  >
                                    {msg.readCount > 0 ? (
                                      <CheckCheck className="h-3.5 w-3.5 text-cyan-200" />
                                    ) : msg.deliveredCount > 0 ? (
                                      <CheckCheck className="h-3.5 w-3.5 text-white/75" />
                                    ) : (
                                      <Check className="h-3.5 w-3.5 text-white/75" />
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Hover Message Controls */}
                            {!msg.deletedAt && (
                              <div className="relative flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  title="React"
                                  onClick={() =>
                                    setReactionPickerMsgId((id) => (id === msg.id ? null : msg.id))
                                  }
                                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <Smile className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Reply"
                                  onClick={() => {
                                    setReplyTo(msg);
                                    setEditingMsg(null);
                                  }}
                                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <Reply className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="More options"
                                  onClick={() =>
                                    setOpenMsgActionsId((id) => (id === msg.id ? null : msg.id))
                                  }
                                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <MoreVertical className="h-3.5 w-3.5" />
                                </button>

                                {/* Emoji Reaction Picker */}
                                {reactionPickerMsgId === msg.id && (
                                  <div
                                    className={`absolute bottom-8 z-30 flex items-center gap-1 rounded-full border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-2 py-1 shadow-[3px_3px_0_var(--shadow-ink)] ${
                                      isMine ? 'right-0' : 'left-0'
                                    }`}
                                  >
                                    {QUICK_EMOJIS.map((em) => (
                                      <button
                                        key={em}
                                        type="button"
                                        onClick={() => handleToggleReaction(msg.id, em)}
                                        className="rounded-full p-1 text-sm hover:bg-[var(--bg-elevated)] cursor-pointer"
                                      >
                                        {em}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {/* More Actions Dropdown */}
                                {openMsgActionsId === msg.id && (
                                  <div
                                    className={`absolute bottom-8 z-30 w-40 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-1 text-xs text-[var(--text-primary)] shadow-[4px_4px_0_var(--shadow-ink)] ${
                                      isMine ? 'right-0' : 'left-0'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setForwardMsg(msg);
                                        setOpenMsgActionsId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-elevated)] cursor-pointer"
                                    >
                                      <Forward className="h-3.5 w-3.5" /> Forward
                                    </button>
                                    {isManagement && (
                                      <button
                                        type="button"
                                        onClick={() => handleTogglePin(msg)}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-elevated)] cursor-pointer"
                                      >
                                        {msg.isPinned ? (
                                          <>
                                            <PinOff className="h-3.5 w-3.5" /> Unpin
                                          </>
                                        ) : (
                                          <>
                                            <Pin className="h-3.5 w-3.5" /> Pin Message
                                          </>
                                        )}
                                      </button>
                                    )}
                                    {isMine && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingMsg(msg);
                                          setDraft(msg.body);
                                          setReplyTo(null);
                                          setOpenMsgActionsId(null);
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-elevated)] cursor-pointer"
                                      >
                                        <Edit3 className="h-3.5 w-3.5" /> Edit
                                      </button>
                                    )}
                                    {(isMine || isManagement) && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteMessage(msg)}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" /> Delete
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Reaction Badges */}
                          {reactionGroups.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1 px-1">
                              {reactionGroups.map((rg) => (
                                <button
                                  key={rg.emoji}
                                  type="button"
                                  onClick={() => handleToggleReaction(msg.id, rg.emoji)}
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] cursor-pointer ${
                                    rg.mine
                                      ? 'border-[#7546FF] bg-[#7546FF] text-white'
                                      : 'border-[var(--border-ink)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                  }`}
                                >
                                  <span>{rg.emoji}</span>
                                  <span className="font-mono text-[10px]">{rg.count}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer */}
            <footer className="border-t-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] p-3 space-y-2 shrink-0">
              {/* Reply or Edit Context Banner */}
              {(replyTo || editingMsg) && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#7546FF]/50 bg-[#7546FF]/12 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#7546FF]">
                      {editingMsg
                        ? 'Editing message'
                        : `Replying to ${replyTo?.senderName}`}
                    </div>
                    <div className="truncate text-[var(--text-secondary)]">
                      {(editingMsg ?? replyTo)?.body || 'Media attachment'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo(null);
                      setEditingMsg(null);
                      if (editingMsg) setDraft('');
                    }}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Staged Attachments Preview Chips */}
              {stagedAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {stagedAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 rounded-lg border border-[var(--border-ink)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#7546FF]" />
                      <span className="max-w-[160px] truncate">{att.originalName}</span>
                      <span className="text-[10px] text-[var(--text-muted)]">{formatBytes(att.sizeBytes)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setStagedAttachments((prev) => prev.filter((a) => a.id !== att.id))
                        }
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {!canPostInActiveRoom ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-center text-xs text-[var(--text-muted)]">
                  Only administrators can post announcements in this channel.
                </div>
              ) : isRecording ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-rose-500">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
                    <span>Recording Voice Note...</span>
                    <span className="font-mono text-[var(--text-primary)]">{formatDurationSecs(recordingSecs)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={cancelVoiceRecording}>
                      <Trash2 className="h-3.5 w-3.5" /> Cancel
                    </Button>
                    <Button size="sm" onClick={finishAndSendVoiceNote}>
                      <Square className="h-3.5 w-3.5" /> Send Voice
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="relative flex items-end gap-2">
                  {/* Attachment Menu */}
                  <div className="relative">
                    <button
                      type="button"
                      title="Attach photo, video or document"
                      disabled={uploadingFile || Boolean(editingMsg)}
                      onClick={() => {
                        setAttachMenuOpen((v) => !v);
                        setEmojiMenuOpen(false);
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[#7546FF] hover:text-[#7546FF] shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer"
                    >
                      <Paperclip className="h-4 w-4" />
                    </button>
                    {attachMenuOpen && (
                      <div className="absolute bottom-12 left-0 z-30 w-48 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-1.5 text-xs text-[var(--text-primary)] shadow-[4px_4px_0_var(--shadow-ink)] space-y-1">
                        <button
                          type="button"
                          onClick={() => imageInputRef.current?.click()}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[#7546FF]/15 cursor-pointer"
                        >
                          <ImageIcon className="h-4 w-4 text-emerald-500" />
                          <span>Photo / Image</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => videoInputRef.current?.click()}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[#7546FF]/15 cursor-pointer"
                        >
                          <Video className="h-4 w-4 text-amber-500" />
                          <span>Video Clip</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => docInputRef.current?.click()}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[#7546FF]/15 cursor-pointer"
                        >
                          <FileText className="h-4 w-4 text-[#7546FF]" />
                          <span>Document / PDF</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Emoji Picker */}
                  <div className="relative">
                    <button
                      type="button"
                      title="Insert emoji"
                      onClick={() => {
                        setEmojiMenuOpen((v) => !v);
                        setAttachMenuOpen(false);
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[#7546FF] hover:text-[#7546FF] shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer"
                    >
                      <Smile className="h-4 w-4" />
                    </button>
                    {emojiMenuOpen && (
                      <div className="absolute bottom-12 left-0 z-30 grid w-56 grid-cols-6 gap-1 rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] p-2 shadow-[4px_4px_0_var(--shadow-ink)]">
                        {COMPOSER_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => setDraft((prev) => `${prev}${em}`)}
                            className="rounded-lg p-1.5 text-base hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Message Textarea */}
                  <textarea
                    rows={1}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      emitTyping(e.target.value.trim().length > 0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendOrEdit();
                      }
                    }}
                    placeholder={
                      uploadingFile
                        ? 'Uploading attachment...'
                        : 'Type a message, paste a link, or attach media...'
                    }
                    className="flex-1 max-h-28 resize-none rounded-xl border-2 border-[var(--border-ink)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#7546FF] focus:outline-none"
                  />

                  {/* Admin Optional Email Alert Toggle */}
                  {isManagement && !editingMsg && (
                    <button
                      type="button"
                      title={
                        notifyByEmail
                          ? 'Also send email notification (ON)'
                          : 'Click to also notify recipients by email'
                      }
                      onClick={() => setNotifyByEmail((v) => !v)}
                      className={`flex h-10 w-10 items-center justify-center rounded-xl border-2 transition-colors shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer ${
                        notifyByEmail
                          ? 'border-[#0a0a0a] bg-[#7546FF] text-white'
                          : 'border-[var(--border-ink)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[#7546FF]'
                      }`}
                    >
                      <Mail className="h-4 w-4" />
                    </button>
                  )}

                  {/* Voice Recorder or Send Button */}
                  {draft.trim() || stagedAttachments.length > 0 || editingMsg ? (
                    <button
                      type="button"
                      disabled={sending || uploadingFile}
                      onClick={handleSendOrEdit}
                      aria-label="Send message"
                      className="flex h-10 items-center gap-1.5 rounded-xl border-2 border-[#0a0a0a] bg-[#7546FF] px-4 text-xs font-bold text-white hover:bg-[#6434f2] shadow-[2px_2px_0_var(--shadow-ink)] disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="h-4 w-4" />
                      <span>{editingMsg ? 'Save' : 'Send'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      title="Record voice note"
                      onClick={startVoiceRecording}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#0a0a0a] bg-[#7546FF] text-white hover:bg-[#6434f2] shadow-[2px_2px_0_var(--shadow-ink)] cursor-pointer"
                    >
                      <Mic className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )}
            </footer>
          </>
        )}
      </section>

      {/* ============================================================
          RIGHT PANEL — CONTACT / GROUP INFO & SHARED MEDIA
         ============================================================ */}
      {showInfoPanel && activeRoom && (
        <aside className="hidden lg:flex w-[300px] shrink-0 min-h-0 flex-col border-l-2 border-[var(--border-ink)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between border-b-2 border-[var(--border-ink)] bg-[var(--bg-elevated)] px-4 py-3.5">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              {activeRoom.type === 'GROUP' ? 'Group Info & Media' : 'Contact Info & Media'}
            </span>
            <button
              type="button"
              onClick={() => setShowInfoPanel(false)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {/* Profile / Group Summary */}
            <div className="text-center space-y-2 border-b border-[var(--border-subtle)] pb-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-[#7546FF] bg-[var(--bg-elevated)] text-base font-bold text-[var(--text-primary)]">
                {activeRoom.avatarAttachmentId ? (
                  <img
                    src={attachmentUrl(activeRoom.avatarAttachmentId)}
                    alt={activeRoom.displayTitle}
                    className="h-full w-full object-cover"
                  />
                ) : activeRoom.type === 'GROUP' ? (
                  <Users className="h-7 w-7 text-[#7546FF]" />
                ) : (
                  activeRoom.displayTitle
                    .split(' ')
                    .map((p) => p[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()
                )}
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)]">{activeRoom.displayTitle}</div>
              <div className="text-xs text-[var(--text-secondary)]">{activeRoom.displaySubtitle}</div>
              {activeRoom.description && (
                <p className="text-[11px] text-[var(--text-muted)]">{activeRoom.description}</p>
              )}
              {activeRoom.type === 'DIRECT_ADMIN' && activeRoom.peer?.email && (
                <div className="text-[11px] font-mono text-[#7546FF]">{activeRoom.peer.email}</div>
              )}

              {/* Admin Inline Group Editor */}
              {isManagement && activeRoom.type === 'GROUP' && (
                <div className="pt-2">
                  {!editingGroup ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditingGroup(true)}
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit Group Settings
                    </Button>
                  ) : (
                    <div className="mt-2 space-y-2 text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                      <Input
                        value={editGroupName}
                        onChange={(e) => setEditGroupName(e.target.value)}
                        placeholder="Group Name"
                      />
                      <Input
                        value={editGroupDesc}
                        onChange={(e) => setEditGroupDesc(e.target.value)}
                        placeholder="Description"
                      />
                      <label className="flex items-center gap-2 text-[11px] text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={editGroupAnnounce}
                          onChange={(e) => setEditGroupAnnounce(e.target.checked)}
                          className="accent-[#7546FF]"
                        />
                        Announcement-only
                      </label>
                      <div className="flex gap-2">
                        <Button size="sm" loading={groupBusy} onClick={handleSaveGroupDetails}>
                          Save
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setEditingGroup(false)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Group Members Roster + Admin Member Management */}
            {activeRoom.type === 'GROUP' && (
              <div className="space-y-2.5 border-b border-[var(--border-subtle)] pb-4">
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                  <span>Members ({activeRoom.participants.length})</span>
                </div>

                {isManagement && eligibleEmployeesToAdd.length > 0 && (
                  <div className="flex gap-1.5">
                    <SelectInput
                      value={addMemberEmpId}
                      onChange={(e) => setAddMemberEmpId(e.target.value)}
                      className="text-xs"
                    >
                      <option value="">Add employee...</option>
                      {eligibleEmployeesToAdd.map((e) => (
                        <option key={e.employeeId} value={e.employeeId}>
                          {e.fullName} ({e.employeeCode})
                        </option>
                      ))}
                    </SelectInput>
                    <Button
                      size="sm"
                      disabled={!addMemberEmpId || groupBusy}
                      onClick={handleAddGroupMember}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}

                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {activeRoom.participants.map((p) => (
                    <div
                      key={p.userId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              p.isOnline ? 'bg-emerald-500' : 'bg-zinc-400'
                            }`}
                          />
                          <span className="truncate font-semibold text-[var(--text-primary)]">{p.fullName}</span>
                          {p.userRole !== 'EMPLOYEE' && (
                            <Shield className="h-3 w-3 shrink-0 text-[#7546FF]" />
                          )}
                        </div>
                        <div className="truncate text-[10px] text-[var(--text-muted)]">
                          {p.employeeCode ? `${p.employeeCode} · ` : ''}
                          {p.department ?? 'Management'}
                        </div>
                      </div>
                      {isManagement && p.userId !== currentUserId && p.role !== 'OWNER_ADMIN' && (
                        <button
                          type="button"
                          title="Remove from group"
                          onClick={() => handleRemoveGroupMember(p.userId)}
                          className="text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Shared Media, Documents, Voice & Links */}
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-[10px] font-semibold">
                {(['MEDIA', 'DOCS', 'VOICE', 'LINKS'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setInfoTab(t)}
                    className={`rounded-lg py-1.5 transition-colors cursor-pointer ${
                      infoTab === t
                        ? 'bg-[#7546FF] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t === 'MEDIA'
                      ? 'Media'
                      : t === 'DOCS'
                        ? 'Docs'
                        : t === 'VOICE'
                          ? 'Voice'
                          : 'Links'}
                  </button>
                ))}
              </div>

              {infoTab === 'MEDIA' && (
                <div className="grid grid-cols-3 gap-1.5">
                  {(mediaQuery.data?.media ?? []).length === 0 ? (
                    <div className="col-span-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
                      No shared photos or videos yet
                    </div>
                  ) : (
                    mediaQuery.data!.media.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setLightboxAtt(m)}
                        className="aspect-square overflow-hidden rounded-lg border border-[var(--border-ink)] bg-[var(--bg-elevated)] cursor-pointer"
                      >
                        {m.kind === 'IMAGE' ? (
                          <img
                            src={attachmentUrl(m.id)}
                            alt={m.originalName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#7546FF]">
                            <Video className="h-5 w-5" />
                          </div>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}

              {infoTab === 'DOCS' && (
                <div className="space-y-1.5">
                  {(mediaQuery.data?.documents ?? []).length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-[var(--text-muted)]">
                      No shared documents yet
                    </div>
                  ) : (
                    mediaQuery.data!.documents.map((doc) => (
                      <a
                        key={doc.id}
                        href={attachmentUrl(doc.id, true)}
                        download={doc.originalName}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs hover:border-[#7546FF]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#7546FF]" />
                          <span className="truncate text-[var(--text-primary)]">{doc.originalName}</span>
                        </div>
                        <Download className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      </a>
                    ))
                  )}
                </div>
              )}

              {infoTab === 'VOICE' && (
                <div className="space-y-2">
                  {(mediaQuery.data?.voiceNotes ?? []).length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-[var(--text-muted)]">
                      No voice notes yet
                    </div>
                  ) : (
                    mediaQuery.data!.voiceNotes.map((vn) => (
                      <VoiceNotePlayer key={vn.id} attachment={vn} />
                    ))
                  )}
                </div>
              )}

              {infoTab === 'LINKS' && (
                <div className="space-y-1.5">
                  {(mediaQuery.data?.links ?? []).length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-[var(--text-muted)]">
                      No shared links yet
                    </div>
                  ) : (
                    mediaQuery.data!.links.map((lk) => (
                      <a
                        key={lk.id}
                        href={lk.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs hover:border-[#7546FF]"
                      >
                        <div className="truncate text-[#7546FF] underline">{lk.linkUrl}</div>
                        <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                          {lk.senderName} · {formatChatTime(lk.createdAt)}
                        </div>
                      </a>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Modals */}
      <NewDirectChatModal
        open={directModalOpen}
        onClose={() => setDirectModalOpen(false)}
        isManagement={isManagement}
        directory={directoryQuery.data}
        onOpened={(room) => {
          qc.invalidateQueries({ queryKey: ['chat-rooms'] });
          setActiveRoomId(room.id);
          setMobileShowChat(true);
        }}
      />

      {isManagement && (
        <NewGroupChatModal
          open={groupModalOpen}
          onClose={() => setGroupModalOpen(false)}
          directory={directoryQuery.data}
          onCreated={(room) => {
            qc.invalidateQueries({ queryKey: ['chat-rooms'] });
            setActiveRoomId(room.id);
            setMobileShowChat(true);
          }}
        />
      )}

      <ForwardMessageModal
        message={forwardMsg}
        rooms={rooms}
        onClose={() => setForwardMsg(null)}
        onForwarded={() => {
          qc.invalidateQueries({ queryKey: ['chat-rooms'] });
          if (activeRoomId) qc.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
        }}
      />

      <MediaLightboxModal attachment={lightboxAtt} onClose={() => setLightboxAtt(null)} />
    </div>
  );
}
