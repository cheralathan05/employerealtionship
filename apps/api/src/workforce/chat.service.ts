import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  ChatAttachmentKind,
  ChatMemberRole,
  ChatMessageType,
  ChatRoomType,
  NotificationType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { WS_EVENTS } from '@tekzow/shared';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { WorkforceScopeService } from './workforce-scope.service';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
]);

const BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.sh',
  '.msi',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.htm',
  '.svg',
  '.dll',
  '.scr',
  '.pif',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.mp4',
  '.webm',
  '.mov',
  '.mkv',
  '.ogg',
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.opus',
  '.pdf',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.zip',
]);

const MESSAGE_INCLUDE = {
  attachments: true,
  reactions: { orderBy: { createdAt: 'asc' as const } },
  replyTo: {
    select: {
      id: true,
      senderName: true,
      senderRole: true,
      type: true,
      body: true,
      deletedAt: true,
    },
  },
  receipts: {
    select: {
      userId: true,
      deliveredAt: true,
      readAt: true,
    },
  },
};

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly storageRoot = process.env.CHAT_STORAGE_DIR
    ? path.resolve(process.env.CHAT_STORAGE_DIR)
    : process.env.STORAGE_DIR
      ? path.resolve(process.env.STORAGE_DIR, 'chat')
      : path.resolve(process.cwd(), 'storage', 'chat');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
    private readonly realtime: RealtimeGateway,
    private readonly scope: WorkforceScopeService,
  ) {
    fs.mkdirSync(this.storageRoot, { recursive: true });
  }

  private sanitizeFilename(raw: string): string {
    const base = path.basename(raw || 'file').replace(/[^\w.\- ()]/g, '_');
    return base.slice(0, 180) || 'attachment';
  }

  private inferAttachmentKind(mimeType: string, ext: string, requested?: string): ChatAttachmentKind {
    if (requested === 'GROUP_AVATAR') return ChatAttachmentKind.GROUP_AVATAR;
    if (requested === 'VOICE') return ChatAttachmentKind.VOICE;
    if (mimeType.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(ext)) {
      return ChatAttachmentKind.IMAGE;
    }
    if (mimeType.startsWith('video/') || ['.mp4', '.mov', '.mkv'].includes(ext)) {
      return ChatAttachmentKind.VIDEO;
    }
    if (
      mimeType.startsWith('audio/') ||
      ['.mp3', '.wav', '.m4a', '.aac', '.opus', '.ogg'].includes(ext)
    ) {
      // Distinguish recorded voice notes vs .webm video if webm has video mime
      if (mimeType.includes('video/webm')) return ChatAttachmentKind.VIDEO;
      return ChatAttachmentKind.VOICE;
    }
    if (ext === '.webm') {
      return mimeType.includes('audio') ? ChatAttachmentKind.VOICE : ChatAttachmentKind.VIDEO;
    }
    return ChatAttachmentKind.DOCUMENT;
  }

  private inferMessageTypeFromAttachment(kind: ChatAttachmentKind): ChatMessageType {
    switch (kind) {
      case ChatAttachmentKind.IMAGE:
        return ChatMessageType.IMAGE;
      case ChatAttachmentKind.VIDEO:
        return ChatMessageType.VIDEO;
      case ChatAttachmentKind.VOICE:
        return ChatMessageType.VOICE;
      default:
        return ChatMessageType.DOCUMENT;
    }
  }

  private extractFirstUrl(text: string): string | null {
    const match = text.match(/https?:\/\/[^\s<>"']+/i);
    return match ? match[0].slice(0, 500) : null;
  }

  async uploadAttachment(params: {
    user: AuthenticatedUserContext;
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    kindHint?: string;
    durationSeconds?: number | null;
  }) {
    const { user, buffer, fileName, mimeType, kindHint, durationSeconds } = params;
    if (!buffer || buffer.length === 0) {
      throw new BadRequestException('Cannot upload empty file');
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new PayloadTooLargeException('File exceeds maximum upload limit of 25 MB');
    }

    const safeName = this.sanitizeFilename(fileName);
    const ext = path.extname(safeName).toLowerCase();
    const cleanMime = (mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();

    if (BLOCKED_EXTENSIONS.has(ext) || cleanMime.includes('svg') || cleanMime.includes('html')) {
      throw new BadRequestException('Unsupported or potentially unsafe file format');
    }

    const mimeAllowed =
      ALLOWED_MIME_PREFIXES.some((p) => cleanMime.startsWith(p)) || ALLOWED_EXACT_MIMES.has(cleanMime);
    const extAllowed = !ext || ALLOWED_EXTENSIONS.has(ext);
    if (!mimeAllowed || !extAllowed) {
      throw new BadRequestException(`File type "${cleanMime || ext}" is not permitted`);
    }

    const kind = this.inferAttachmentKind(cleanMime, ext, kindHint);
    if (kind === ChatAttachmentKind.GROUP_AVATAR && !this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only management can upload group avatars');
    }

    const orgDir = path.join(this.storageRoot, user.organizationId);
    await fs.promises.mkdir(orgDir, { recursive: true });
    const storedName = `${crypto.randomUUID()}${ext || '.bin'}`;
    const absPath = path.join(orgDir, storedName);
    await fs.promises.writeFile(absPath, buffer);

    const relPath = path.posix.join(user.organizationId, storedName);
    const created = await this.prisma.chatAttachment.create({
      data: {
        organizationId: user.organizationId,
        uploadedByUserId: user.userId,
        kind,
        originalName: safeName,
        mimeType: cleanMime,
        sizeBytes: buffer.length,
        storagePath: relPath,
        durationSeconds:
          typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds >= 0
            ? Math.round(durationSeconds)
            : null,
      },
    });

    return created;
  }

  async getAuthorizedAttachment(user: AuthenticatedUserContext, attachmentId: string) {
    const attachment = await this.prisma.chatAttachment.findFirst({
      where: { id: attachmentId, organizationId: user.organizationId },
      include: {
        message: { select: { id: true, roomId: true } },
      },
    });
    if (!attachment) {
      throw new NotFoundException('Attachment not found');
    }

    const roomId = attachment.roomId ?? attachment.message?.roomId ?? null;
    if (roomId) {
      const member = await this.prisma.chatParticipant.findFirst({
        where: { roomId, userId: user.userId },
      });
      if (!member && !this.scope.isAdminOrHr(user.role)) {
        throw new ForbiddenException('You do not have access to this conversation attachment');
      }
    } else if (attachment.kind === ChatAttachmentKind.GROUP_AVATAR) {
      // Allow users inside the same org who belong to a room referencing this avatar
      const linkedRoom = await this.prisma.chatRoom.findFirst({
        where: {
          organizationId: user.organizationId,
          avatarAttachmentId: attachment.id,
          participants: { some: { userId: user.userId } },
        },
      });
      if (!linkedRoom && attachment.uploadedByUserId !== user.userId && !this.scope.isAdminOrHr(user.role)) {
        throw new ForbiddenException('Access denied');
      }
    } else if (attachment.uploadedByUserId !== user.userId) {
      throw new ForbiddenException('Access denied');
    }

    const absPath = path.resolve(this.storageRoot, attachment.storagePath);
    const rootWithSep = path.resolve(this.storageRoot) + path.sep;
    if (!absPath.startsWith(rootWithSep) || !fs.existsSync(absPath)) {
      throw new NotFoundException('Stored attachment file is unavailable');
    }

    return { attachment, absPath };
  }

  async getDirectory(user: AuthenticatedUserContext) {
    const isMgmt = this.scope.isManagement(user.role);

    const admins = await this.prisma.user.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        role: { in: [UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER] },
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        lastSeenAt: true,
        employeeId: true,
        employee: {
          select: {
            employeeCode: true,
            department: true,
            designation: true,
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const formattedAdmins = admins
      .filter((a) => a.id !== user.userId)
      .map((a) => ({
        userId: a.id,
        employeeId: a.employeeId,
        fullName: a.fullName,
        email: a.email,
        role: a.role,
        department: a.employee?.department ?? 'Management',
        designation: a.employee?.designation ?? (a.role === UserRole.ADMIN ? 'Organization Owner / Admin' : a.role),
        employeeCode: a.employee?.employeeCode ?? 'ADMIN',
        isOnline: this.realtime.isUserOnline(a.id),
        lastSeenAt: a.lastSeenAt,
      }));

    if (!isMgmt) {
      // STRICT EMPLOYEE ISOLATION: employees can ONLY see Admins/Management for 1:1 conversations
      return {
        canCreateGroups: false,
        canMessageEmployeesIndividually: false,
        admins: formattedAdmins,
        employees: [],
        teams: [],
        departments: [],
      };
    }

    const allowedEmpIds = await this.scope.getAllowedEmployeeIds(user);
    const employees = await this.prisma.employee.findMany({
      where: {
        organizationId: user.organizationId,
        status: 'ACTIVE',
        ...(allowedEmpIds !== null ? { id: { in: allowedEmpIds } } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            isActive: true,
            lastSeenAt: true,
            role: true,
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const [teams, departments] = await Promise.all([
      this.prisma.team.findMany({
        where: { organizationId: user.organizationId },
        include: { members: { select: { id: true, fullName: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.department.findMany({
        where: { organizationId: user.organizationId },
        include: { employees: { select: { id: true, fullName: true } } },
        orderBy: { name: 'asc' },
      }),
    ]);

    return {
      canCreateGroups: true,
      canMessageEmployeesIndividually: true,
      admins: formattedAdmins,
      employees: employees
        .filter((e) => e.user?.isActive && e.user.id !== user.userId)
        .map((e) => ({
          employeeId: e.id,
          userId: e.user!.id,
          fullName: e.fullName,
          email: e.email,
          employeeCode: e.employeeCode,
          department: e.department,
          designation: e.designation,
          role: e.user!.role,
          isOnline: this.realtime.isUserOnline(e.user!.id),
          lastSeenAt: e.user!.lastSeenAt,
        })),
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        memberCount: t.members.length,
        memberEmployeeIds: t.members.map((m) => m.id),
      })),
      departments: departments.map((d) => ({
        id: d.id,
        name: d.name,
        code: d.code,
        memberCount: d.employees.length,
        memberEmployeeIds: d.employees.map((e) => e.id),
      })),
    };
  }

  private formatRoomForUser(room: any, currentUserId: string) {
    const me = (room.participants ?? []).find((p: any) => p.userId === currentUserId);
    const participants = (room.participants ?? []).map((p: any) => ({
      id: p.id,
      userId: p.userId,
      employeeId: p.employeeId,
      role: p.role,
      joinedAt: p.joinedAt,
      fullName: p.user?.fullName ?? p.employee?.fullName ?? 'Member',
      email: p.user?.email ?? p.employee?.email ?? '',
      userRole: p.user?.role ?? UserRole.EMPLOYEE,
      employeeCode: p.employee?.employeeCode ?? null,
      department: p.employee?.department ?? (p.user?.role === UserRole.ADMIN ? 'Administration' : null),
      designation: p.employee?.designation ?? null,
      isOnline: this.realtime.isUserOnline(p.userId),
      lastSeenAt: p.user?.lastSeenAt ?? null,
    }));

    let displayTitle = room.name ?? 'Conversation';
    let displaySubtitle = room.description ?? '';
    let peer: any = null;

    if (room.type === ChatRoomType.DIRECT_ADMIN) {
      // For Admin viewing: peer is the Employee. For Employee viewing: peer is the Admin/Owner.
      const others = participants.filter((p: any) => p.userId !== currentUserId);
      const employeeMember = participants.find((p: any) => p.userRole === UserRole.EMPLOYEE);
      const adminMember = participants.find((p: any) => p.userRole !== UserRole.EMPLOYEE);
      peer =
        others.find((p: any) => p.employeeId === room.directEmployeeId) ??
        (me?.user?.role === UserRole.EMPLOYEE ? adminMember : employeeMember) ??
        others[0] ??
        participants[0] ??
        null;

      if (peer) {
        displayTitle = peer.fullName;
        displaySubtitle = peer.employeeCode
          ? `${peer.employeeCode} · ${peer.department ?? peer.designation ?? 'Team Member'}`
          : peer.designation ?? 'Administrator';
      }
    } else {
      displaySubtitle = `${participants.length} member${participants.length === 1 ? '' : 's'}${room.category ? ` · ${room.category}` : ''}`;
    }

    return {
      id: room.id,
      type: room.type,
      name: room.name,
      displayTitle,
      displaySubtitle,
      description: room.description,
      category: room.category,
      avatarAttachmentId: room.avatarAttachmentId,
      directEmployeeId: room.directEmployeeId,
      isAnnouncementOnly: room.isAnnouncementOnly,
      lastMessageAt: room.lastMessageAt,
      lastMessagePreview: room.lastMessagePreview,
      unreadCount: me?.unreadCount ?? 0,
      myRoomRole: me?.role ?? ChatMemberRole.MEMBER,
      peer,
      participants,
      pinnedCount: room._count?.messages ?? undefined,
      createdAt: room.createdAt,
    };
  }

  private async fetchFormattedRoom(roomId: string, currentUserId: string) {
    const room = await this.prisma.chatRoom.findUnique({
      where: { id: roomId },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                role: true,
                lastSeenAt: true,
              },
            },
            employee: {
              select: {
                id: true,
                fullName: true,
                employeeCode: true,
                department: true,
                designation: true,
                email: true,
              },
            },
          },
          orderBy: { joinedAt: 'asc' },
        },
        _count: {
          select: {
            messages: { where: { isPinned: true, deletedAt: null } },
          },
        },
      },
    });
    if (!room) throw new NotFoundException('Chat room not found');
    return this.formatRoomForUser(room, currentUserId);
  }

  async listRooms(user: AuthenticatedUserContext) {
    const rooms = await this.prisma.chatRoom.findMany({
      where: {
        organizationId: user.organizationId,
        participants: { some: { userId: user.userId } },
      },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                role: true,
                lastSeenAt: true,
              },
            },
            employee: {
              select: {
                id: true,
                fullName: true,
                employeeCode: true,
                department: true,
                designation: true,
                email: true,
              },
            },
          },
          orderBy: { joinedAt: 'asc' },
        },
        _count: {
          select: {
            messages: { where: { isPinned: true, deletedAt: null } },
          },
        },
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 100,
    });

    return rooms.map((r) => this.formatRoomForUser(r, user.userId));
  }

  async getUnreadSummary(user: AuthenticatedUserContext) {
    const parts = await this.prisma.chatParticipant.findMany({
      where: {
        userId: user.userId,
        unreadCount: { gt: 0 },
        room: { organizationId: user.organizationId },
      },
      select: { roomId: true, unreadCount: true },
    });
    const totalUnreadMessages = parts.reduce((acc, p) => acc + p.unreadCount, 0);
    return { totalUnreadMessages, roomUnreads: parts };
  }

  async getOrCreateDirectRoom(
    user: AuthenticatedUserContext,
    input: { employeeId?: string; targetUserId?: string },
  ) {
    const isMgmt = this.scope.isManagement(user.role);

    if (!isMgmt) {
      // Employee strictly forbidden from initiating private chats with other employees
      if (input.employeeId && input.employeeId !== user.employeeId) {
        throw new ForbiddenException(
          'Employees cannot initiate private conversations with other employees',
        );
      }
      if (!user.employeeId) {
        throw new ForbiddenException('Employee profile missing');
      }

      // Verify targetUserId (if provided) is actually an Admin / Management user in this org
      let targetAdmin = input.targetUserId
        ? await this.prisma.user.findFirst({
            where: {
              id: input.targetUserId,
              organizationId: user.organizationId,
              isActive: true,
            },
          })
        : null;

      if (input.targetUserId && (!targetAdmin || !this.scope.isManagement(targetAdmin.role))) {
        throw new ForbiddenException(
          'Employees can only initiate direct conversations with administrators',
        );
      }

      if (!targetAdmin) {
        targetAdmin = await this.prisma.user.findFirst({
          where: {
            organizationId: user.organizationId,
            isActive: true,
            role: UserRole.ADMIN,
          },
          orderBy: { createdAt: 'asc' },
        });
      }

      if (!targetAdmin) {
        throw new NotFoundException('No active administrator available to message');
      }

      // Find existing direct admin room for this employee
      const existing = await this.prisma.chatRoom.findFirst({
        where: {
          organizationId: user.organizationId,
          type: ChatRoomType.DIRECT_ADMIN,
          directEmployeeId: user.employeeId,
        },
      });
      if (existing) {
        // Ensure caller & admin are participants
        await this.ensureDirectParticipants(existing.id, user.organizationId, user.employeeId, targetAdmin.id);
        return this.fetchFormattedRoom(existing.id, user.userId);
      }

      const room = await this.prisma.chatRoom.create({
        data: {
          organizationId: user.organizationId,
          type: ChatRoomType.DIRECT_ADMIN,
          directEmployeeId: user.employeeId,
          createdByUserId: user.userId,
          lastMessagePreview: 'Direct conversation started with Administration',
          participants: {
            create: [
              {
                userId: targetAdmin.id,
                employeeId: targetAdmin.employeeId,
                role: ChatMemberRole.OWNER_ADMIN,
              },
              {
                userId: user.userId,
                employeeId: user.employeeId,
                role: ChatMemberRole.MEMBER,
              },
            ],
          },
        },
      });

      this.joinSocketsToRoom([targetAdmin.id, user.userId], room.id);
      await this.emitRoomUpdated(room.id);
      return this.fetchFormattedRoom(room.id, user.userId);
    }

    // Management creating/opening a 1:1 chat with an employee
    let targetEmployeeId = input.employeeId;
    if (!targetEmployeeId && input.targetUserId) {
      const targetUser = await this.prisma.user.findFirst({
        where: { id: input.targetUserId, organizationId: user.organizationId, isActive: true },
      });
      targetEmployeeId = targetUser?.employeeId ?? undefined;
    }

    if (!targetEmployeeId) {
      throw new BadRequestException('Please select an employee to message');
    }

    await this.scope.assertCanAccessEmployee(user, targetEmployeeId);

    const emp = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, organizationId: user.organizationId, status: 'ACTIVE' },
      include: { user: { select: { id: true, isActive: true } } },
    });
    if (!emp || !emp.user || !emp.user.isActive) {
      throw new NotFoundException('Active employee user account not found');
    }

    const existing = await this.prisma.chatRoom.findFirst({
      where: {
        organizationId: user.organizationId,
        type: ChatRoomType.DIRECT_ADMIN,
        directEmployeeId: emp.id,
      },
    });
    if (existing) {
      await this.ensureDirectParticipants(existing.id, user.organizationId, emp.id, user.userId);
      this.joinSocketsToRoom([user.userId, emp.user.id], existing.id);
      return this.fetchFormattedRoom(existing.id, user.userId);
    }

    const room = await this.prisma.chatRoom.create({
      data: {
        organizationId: user.organizationId,
        type: ChatRoomType.DIRECT_ADMIN,
        directEmployeeId: emp.id,
        createdByUserId: user.userId,
        lastMessagePreview: `Direct chat opened by ${user.fullName}`,
        participants: {
          create: [
            {
              userId: user.userId,
              employeeId: user.employeeId,
              role: ChatMemberRole.OWNER_ADMIN,
            },
            ...(emp.user.id !== user.userId
              ? [
                  {
                    userId: emp.user.id,
                    employeeId: emp.id,
                    role: ChatMemberRole.MEMBER,
                  },
                ]
              : []),
          ],
        },
      },
    });

    this.joinSocketsToRoom([user.userId, emp.user.id], room.id);
    await this.emitRoomUpdated(room.id);
    return this.fetchFormattedRoom(room.id, user.userId);
  }

  private async ensureDirectParticipants(
    roomId: string,
    organizationId: string,
    employeeId: string,
    adminUserId: string,
  ) {
    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId },
      include: { user: { select: { id: true, employeeId: true } } },
    });
    const targets: Array<{ userId: string; employeeId: string | null; role: ChatMemberRole }> = [
      { userId: adminUserId, employeeId: null, role: ChatMemberRole.OWNER_ADMIN },
    ];
    if (emp?.user) {
      targets.push({ userId: emp.user.id, employeeId: emp.id, role: ChatMemberRole.MEMBER });
    }
    for (const t of targets) {
      await this.prisma.chatParticipant.upsert({
        where: { roomId_userId: { roomId, userId: t.userId } },
        create: { roomId, userId: t.userId, employeeId: t.employeeId, role: t.role },
        update: {},
      });
    }
  }

  async createGroupRoom(
    user: AuthenticatedUserContext,
    input: {
      name: string;
      description?: string | null;
      category?: string | null;
      avatarAttachmentId?: string | null;
      memberEmployeeIds?: string[];
      teamId?: string | null;
      departmentId?: string | null;
      isAnnouncementOnly?: boolean;
    },
  ) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only administrators or managers can create group chats');
    }

    const empIdsSet = new Set<string>(input.memberEmployeeIds ?? []);
    if (input.teamId) {
      const teamMembers = await this.prisma.employee.findMany({
        where: { organizationId: user.organizationId, teamId: input.teamId, status: 'ACTIVE' },
        select: { id: true },
      });
      teamMembers.forEach((m) => empIdsSet.add(m.id));
    }
    if (input.departmentId) {
      const deptMembers = await this.prisma.employee.findMany({
        where: { organizationId: user.organizationId, departmentId: input.departmentId, status: 'ACTIVE' },
        select: { id: true },
      });
      deptMembers.forEach((m) => empIdsSet.add(m.id));
    }

    const memberEmployees = empIdsSet.size
      ? await this.prisma.employee.findMany({
          where: {
            organizationId: user.organizationId,
            id: { in: Array.from(empIdsSet) },
            status: 'ACTIVE',
          },
          include: { user: { select: { id: true, isActive: true, fullName: true } } },
        })
      : [];

    const validMembers = memberEmployees.filter(
      (e) => e.user?.isActive && e.user.id !== user.userId,
    );

    const previewText = `${user.fullName} created group "${input.name}"`;
    const room = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatRoom.create({
        data: {
          organizationId: user.organizationId,
          type: ChatRoomType.GROUP,
          name: input.name,
          description: input.description ?? null,
          category: input.category ?? 'General',
          avatarAttachmentId: input.avatarAttachmentId ?? null,
          teamId: input.teamId ?? null,
          departmentId: input.departmentId ?? null,
          isAnnouncementOnly: Boolean(input.isAnnouncementOnly),
          createdByUserId: user.userId,
          lastMessagePreview: previewText,
          participants: {
            create: [
              {
                userId: user.userId,
                employeeId: user.employeeId,
                role: ChatMemberRole.OWNER_ADMIN,
              },
              ...validMembers.map((e) => ({
                userId: e.user!.id,
                employeeId: e.id,
                role: ChatMemberRole.MEMBER,
              })),
            ],
          },
          messages: {
            create: {
              organizationId: user.organizationId,
              senderUserId: user.userId,
              senderName: user.fullName,
              senderRole: user.role,
              type: ChatMessageType.SYSTEM,
              body: previewText,
            },
          },
        },
      });

      if (input.avatarAttachmentId) {
        await tx.chatAttachment.updateMany({
          where: { id: input.avatarAttachmentId, organizationId: user.organizationId },
          data: { roomId: created.id },
        });
      }

      return created;
    });

    const userIds = [user.userId, ...validMembers.map((m) => m.user!.id)];
    this.joinSocketsToRoom(userIds, room.id);

    await Promise.all(
      validMembers.map((m) =>
        this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: m.user!.id,
          type: NotificationType.CHAT_GROUP_ADDED,
          title: `Added to group: ${room.name}`,
          message: `${user.fullName} added you to ${room.name}.`,
          entityType: 'ChatRoom',
          entityId: room.id,
        }),
      ),
    );

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'CHAT_GROUP_CREATED',
      entityType: 'ChatRoom',
      entityId: room.id,
      details: { name: room.name, memberCount: userIds.length },
    });

    await this.emitRoomUpdated(room.id);
    return this.fetchFormattedRoom(room.id, user.userId);
  }

  async updateGroupRoom(
    user: AuthenticatedUserContext,
    roomId: string,
    input: {
      name?: string;
      description?: string | null;
      category?: string | null;
      avatarAttachmentId?: string | null;
      isAnnouncementOnly?: boolean;
    },
  ) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only administrators or managers can edit groups');
    }

    const room = await this.prisma.chatRoom.findFirst({
      where: { id: roomId, organizationId: user.organizationId, type: ChatRoomType.GROUP },
    });
    if (!room) throw new NotFoundException('Group conversation not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.chatRoom.update({
        where: { id: roomId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.avatarAttachmentId !== undefined
            ? { avatarAttachmentId: input.avatarAttachmentId }
            : {}),
          ...(input.isAnnouncementOnly !== undefined
            ? { isAnnouncementOnly: input.isAnnouncementOnly }
            : {}),
        },
      });
      if (input.avatarAttachmentId) {
        await tx.chatAttachment.updateMany({
          where: { id: input.avatarAttachmentId, organizationId: user.organizationId },
          data: { roomId },
        });
      }
    });

    await this.emitRoomUpdated(roomId);
    return this.fetchFormattedRoom(roomId, user.userId);
  }

  async manageGroupMembers(
    user: AuthenticatedUserContext,
    roomId: string,
    input: { addEmployeeIds?: string[]; removeUserIds?: string[] },
  ) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only administrators or managers can manage group members');
    }

    const room = await this.prisma.chatRoom.findFirst({
      where: { id: roomId, organizationId: user.organizationId, type: ChatRoomType.GROUP },
      include: { participants: true },
    });
    if (!room) throw new NotFoundException('Group conversation not found');

    const addedNames: string[] = [];
    const addedUserIds: string[] = [];
    if (input.addEmployeeIds?.length) {
      const emps = await this.prisma.employee.findMany({
        where: {
          organizationId: user.organizationId,
          id: { in: input.addEmployeeIds },
          status: 'ACTIVE',
        },
        include: { user: { select: { id: true, isActive: true, fullName: true } } },
      });
      for (const e of emps) {
        if (!e.user?.isActive) continue;
        const already = room.participants.some((p) => p.userId === e.user!.id);
        if (!already) {
          await this.prisma.chatParticipant.create({
            data: {
              roomId,
              userId: e.user.id,
              employeeId: e.id,
              role: ChatMemberRole.MEMBER,
            },
          });
          addedNames.push(e.fullName);
          addedUserIds.push(e.user.id);
        }
      }
    }

    const removedNames: string[] = [];
    if (input.removeUserIds?.length) {
      const toRemove = input.removeUserIds.filter((uid) => uid !== room.createdByUserId && uid !== user.userId);
      if (toRemove.length) {
        const users = await this.prisma.user.findMany({
          where: { id: { in: toRemove }, organizationId: user.organizationId },
          select: { id: true, fullName: true },
        });
        await this.prisma.chatParticipant.deleteMany({
          where: { roomId, userId: { in: toRemove } },
        });
        removedNames.push(...users.map((u) => u.fullName));
        for (const uid of toRemove) {
          this.realtime.server?.in(`user:${uid}`).socketsLeave(`chat:${roomId}`);
          this.realtime.emitToUser(uid, WS_EVENTS.CHAT_ROOM_UPDATED, { roomId, removed: true });
        }
      }
    }

    const summaryParts: string[] = [];
    if (addedNames.length) summaryParts.push(`${user.fullName} added ${addedNames.join(', ')}`);
    if (removedNames.length) summaryParts.push(`${user.fullName} removed ${removedNames.join(', ')}`);

    if (summaryParts.length) {
      const sysBody = summaryParts.join(' · ');
      const sysMsg = await this.prisma.chatMessage.create({
        data: {
          roomId,
          organizationId: user.organizationId,
          senderUserId: user.userId,
          senderName: user.fullName,
          senderRole: user.role,
          type: ChatMessageType.SYSTEM,
          body: sysBody,
        },
        include: MESSAGE_INCLUDE,
      });
      await this.prisma.chatRoom.update({
        where: { id: roomId },
        data: { lastMessageAt: new Date(), lastMessagePreview: sysBody.slice(0, 240) },
      });
      this.realtime.emitToChatRoom(roomId, WS_EVENTS.CHAT_MESSAGE_CREATED, { roomId, message: sysMsg });
    }

    if (addedUserIds.length) {
      this.joinSocketsToRoom(addedUserIds, roomId);
      await Promise.all(
        addedUserIds.map((uid) =>
          this.notifications.create({
            organizationId: user.organizationId,
            recipientUserId: uid,
            type: NotificationType.CHAT_GROUP_ADDED,
            title: `Added to group: ${room.name}`,
            message: `${user.fullName} added you to ${room.name}.`,
            entityType: 'ChatRoom',
            entityId: roomId,
          }),
        ),
      );
    }

    await this.emitRoomUpdated(roomId);
    return this.fetchFormattedRoom(roomId, user.userId);
  }

  private async assertParticipant(user: AuthenticatedUserContext, roomId: string) {
    const participant = await this.prisma.chatParticipant.findFirst({
      where: {
        roomId,
        userId: user.userId,
        room: { organizationId: user.organizationId },
      },
      include: { room: true },
    });
    if (!participant) {
      throw new ForbiddenException('You are not a member of this conversation');
    }
    return participant;
  }

  async getMessages(
    user: AuthenticatedUserContext,
    roomId: string,
    opts?: { limit?: number; before?: string; query?: string },
  ) {
    await this.assertParticipant(user, roomId);
    const limit = Math.min(80, Math.max(10, opts?.limit ?? 40));

    let beforeCreatedAt: Date | null = null;
    if (opts?.before) {
      const ref = await this.prisma.chatMessage.findFirst({
        where: { id: opts.before, roomId },
        select: { createdAt: true },
      });
      beforeCreatedAt = ref?.createdAt ?? null;
    }

    const searchText = opts?.query?.trim();
    const where: Prisma.ChatMessageWhereInput = {
      roomId,
      ...(beforeCreatedAt ? { createdAt: { lt: beforeCreatedAt } } : {}),
      ...(searchText ? { deletedAt: null, body: { contains: searchText, mode: 'insensitive' } } : {}),
    };

    const raw = await this.prisma.chatMessage.findMany({
      where,
      include: MESSAGE_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
    });

    const hasMore = raw.length > limit;
    const sliced = hasMore ? raw.slice(0, limit) : raw;
    const messages = sliced.reverse();

    const pinnedMessages = await this.prisma.chatMessage.findMany({
      where: { roomId, isPinned: true, deletedAt: null },
      include: MESSAGE_INCLUDE,
      orderBy: { pinnedAt: 'desc' },
      take: 15,
    });

    // Mark delivered for messages sent by others when fetched
    const otherIds = messages
      .filter((m) => m.senderUserId !== user.userId && !m.deletedAt)
      .map((m) => m.id);
    if (otherIds.length) {
      const now = new Date();
      await this.prisma.chatMessageReceipt.updateMany({
        where: { messageId: { in: otherIds }, userId: user.userId, deliveredAt: null },
        data: { deliveredAt: now },
      });
    }

    return {
      roomId,
      messages,
      hasMore,
      pinnedMessages,
    };
  }

  async sendMessage(
    user: AuthenticatedUserContext,
    roomId: string,
    input: {
      body?: string;
      type?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'VOICE' | 'LINK' | 'SYSTEM';
      clientMessageId?: string;
      replyToMessageId?: string | null;
      attachmentIds?: string[];
      linkUrl?: string | null;
      linkTitle?: string | null;
      notifyByEmail?: boolean;
    },
  ) {
    const membership = await this.assertParticipant(user, roomId);
    const room = membership.room;

    if (room.isAnnouncementOnly && !this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only administrators can post announcements in this channel');
    }

    const bodyText = (input.body ?? '').trim();
    const attachmentIds = input.attachmentIds ?? [];
    if (!bodyText && attachmentIds.length === 0 && !input.linkUrl) {
      throw new BadRequestException('Message text or attachment is required');
    }

    if (input.clientMessageId) {
      const existing = await this.prisma.chatMessage.findFirst({
        where: { roomId, clientMessageId: input.clientMessageId },
        include: MESSAGE_INCLUDE,
      });
      if (existing) {
        return existing;
      }
    }

    if (input.replyToMessageId) {
      const replyTarget = await this.prisma.chatMessage.findFirst({
        where: { id: input.replyToMessageId, roomId },
        select: { id: true },
      });
      if (!replyTarget) {
        throw new BadRequestException('Referenced reply message was not found in this chat');
      }
    }

    const attachments = attachmentIds.length
      ? await this.prisma.chatAttachment.findMany({
          where: {
            id: { in: attachmentIds },
            organizationId: user.organizationId,
            uploadedByUserId: user.userId,
          },
        })
      : [];

    if (attachmentIds.length > 0 && attachments.length === 0) {
      throw new BadRequestException('Uploaded attachment records could not be found');
    }

    const detectedUrl = input.linkUrl?.trim() || this.extractFirstUrl(bodyText);
    let msgType: ChatMessageType = (input.type as ChatMessageType) ?? ChatMessageType.TEXT;
    if (attachments.length > 0) {
      msgType = this.inferMessageTypeFromAttachment(attachments[0].kind);
    } else if (detectedUrl && msgType === ChatMessageType.TEXT) {
      msgType = ChatMessageType.LINK;
    }

    const allParticipants = await this.prisma.chatParticipant.findMany({
      where: { roomId },
      include: { user: { select: { id: true, email: true, fullName: true } } },
    });
    const recipientParticipants = allParticipants.filter((p) => p.userId !== user.userId);
    const now = new Date();

    const onlineRecipientIds = recipientParticipants
      .filter((p) => this.realtime.isUserOnline(p.userId))
      .map((p) => p.userId);

    const preview =
      bodyText ||
      (attachments[0]?.kind === ChatAttachmentKind.VOICE
        ? 'Voice message'
        : attachments[0]?.kind === ChatAttachmentKind.IMAGE
          ? 'Photo'
          : attachments[0]?.kind === ChatAttachmentKind.VIDEO
            ? 'Video'
            : attachments[0]?.originalName || 'Attachment');

    const created = await this.prisma.$transaction(async (tx) => {
      const msg = await tx.chatMessage.create({
        data: {
          roomId,
          organizationId: user.organizationId,
          clientMessageId: input.clientMessageId ?? null,
          senderUserId: user.userId,
          senderName: user.fullName,
          senderRole: user.role,
          type: msgType,
          body: bodyText,
          replyToMessageId: input.replyToMessageId ?? null,
          linkUrl: detectedUrl ?? null,
          linkTitle: input.linkTitle ?? null,
          deliveredCount: onlineRecipientIds.length,
          readCount: 0,
        },
      });

      if (attachments.length) {
        await tx.chatAttachment.updateMany({
          where: { id: { in: attachments.map((a) => a.id) }, organizationId: user.organizationId },
          data: { roomId, messageId: msg.id },
        });
      }

      if (recipientParticipants.length) {
        await tx.chatMessageReceipt.createMany({
          data: recipientParticipants.map((p) => ({
            messageId: msg.id,
            userId: p.userId,
            deliveredAt: onlineRecipientIds.includes(p.userId) ? now : null,
            readAt: null,
          })),
          skipDuplicates: true,
        });

        await tx.chatParticipant.updateMany({
          where: { roomId, userId: { in: recipientParticipants.map((p) => p.userId) } },
          data: { unreadCount: { increment: 1 } },
        });
      }

      await tx.chatRoom.update({
        where: { id: roomId },
        data: {
          lastMessageAt: now,
          lastMessagePreview: `${user.fullName.split(' ')[0]}: ${preview}`.slice(0, 240),
        },
      });

      return tx.chatMessage.findUniqueOrThrow({
        where: { id: msg.id },
        include: MESSAGE_INCLUDE,
      });
    });

    // Real-time Socket.IO dispatch to room & individual participant channels
    this.realtime.emitToChatRoom(roomId, WS_EVENTS.CHAT_MESSAGE_CREATED, {
      roomId,
      message: created,
    });
    this.realtime.emitToUsers(
      allParticipants.map((p) => p.userId),
      WS_EVENTS.CHAT_MESSAGE_CREATED,
      { roomId, message: created },
    );
    await this.emitRoomUpdated(roomId);

    // Create in-app notifications for recipients
    const roomLabel =
      room.type === ChatRoomType.GROUP && room.name ? room.name : `Message from ${user.fullName}`;
    await Promise.all(
      recipientParticipants.slice(0, 40).map((p) =>
        this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: p.userId,
          type: NotificationType.CHAT_MESSAGE,
          title: roomLabel,
          message: `${user.fullName}: ${preview.slice(0, 120)}`,
          entityType: 'ChatRoom',
          entityId: roomId,
        }),
      ),
    );

    // Optional Email Notification when requested by Admin / Sender and email provider is configured
    if (input.notifyByEmail && this.email.getStatus().configured) {
      const recipients = recipientParticipants
        .map((p) => p.user?.email)
        .filter((e): e is string => Boolean(e));
      for (const emailAddr of recipients.slice(0, 25)) {
        this.email
          .sendEmail({
            to: emailAddr,
            subject: `[Tekzow Chat] ${roomLabel}`,
            html: `<div style="font-family:Arial,sans-serif;padding:24px;background:#0a0a0a;color:#ffffff;border-radius:12px;">
              <h2 style="margin:0 0 8px;color:#ffffff;">${roomLabel}</h2>
              <p style="color:#d4d4d8;font-size:14px;"><strong>${user.fullName}</strong> sent a message:</p>
              <blockquote style="margin:16px 0;padding:12px 16px;border-left:4px solid #7546ff;background:#18181b;color:#ffffff;">${preview}</blockquote>
              <p style="font-size:12px;color:#a1a1aa;">Open the Tekzow Communication Centre to reply in real time.</p>
            </div>`,
            text: `${roomLabel}\n${user.fullName}: ${preview}\nOpen Tekzow Communication Centre to reply.`,
          })
          .catch((err: unknown) =>
            this.logger.warn(
              `Chat email alert failed for ${emailAddr}: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
      }
    }

    return created;
  }

  async markRoomRead(user: AuthenticatedUserContext, roomId: string) {
    await this.assertParticipant(user, roomId);
    const now = new Date();

    const unreadReceipts = await this.prisma.chatMessageReceipt.findMany({
      where: {
        userId: user.userId,
        readAt: null,
        message: { roomId, senderUserId: { not: user.userId } },
      },
      select: { messageId: true },
    });

    const affectedMessageIds = unreadReceipts.map((r) => r.messageId);

    await this.prisma.$transaction(async (tx) => {
      await tx.chatParticipant.update({
        where: { roomId_userId: { roomId, userId: user.userId } },
        data: { unreadCount: 0, lastReadAt: now, lastDeliveredAt: now },
      });

      if (affectedMessageIds.length) {
        await tx.chatMessageReceipt.updateMany({
          where: { messageId: { in: affectedMessageIds }, userId: user.userId },
          data: { readAt: now, deliveredAt: now },
        });

        for (const msgId of affectedMessageIds) {
          const [delivCount, readCount] = await Promise.all([
            tx.chatMessageReceipt.count({
              where: { messageId: msgId, deliveredAt: { not: null } },
            }),
            tx.chatMessageReceipt.count({
              where: { messageId: msgId, readAt: { not: null } },
            }),
          ]);
          await tx.chatMessage.update({
            where: { id: msgId },
            data: { deliveredCount: delivCount, readCount },
          });
        }
      }
    });

    if (affectedMessageIds.length) {
      this.realtime.emitToChatRoom(roomId, WS_EVENTS.CHAT_RECEIPT_UPDATED, {
        roomId,
        readerUserId: user.userId,
        messageIds: affectedMessageIds,
        readAt: now.toISOString(),
      });
    }
    await this.emitRoomUpdated(roomId);
    return { roomId, markedCount: affectedMessageIds.length };
  }

  async editMessage(user: AuthenticatedUserContext, messageId: string, body: string) {
    const msg = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, organizationId: user.organizationId },
    });
    if (!msg || msg.deletedAt) throw new NotFoundException('Message not found');
    await this.assertParticipant(user, msg.roomId);

    if (msg.senderUserId !== user.userId) {
      throw new ForbiddenException('You can only edit your own messages');
    }

    const updated = await this.prisma.chatMessage.update({
      where: { id: messageId },
      data: { body: body.trim(), editedAt: new Date() },
      include: MESSAGE_INCLUDE,
    });

    this.realtime.emitToChatRoom(msg.roomId, WS_EVENTS.CHAT_MESSAGE_UPDATED, {
      roomId: msg.roomId,
      message: updated,
    });
    return updated;
  }

  async deleteMessage(user: AuthenticatedUserContext, messageId: string) {
    const msg = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, organizationId: user.organizationId },
    });
    if (!msg) throw new NotFoundException('Message not found');
    await this.assertParticipant(user, msg.roomId);

    if (msg.senderUserId !== user.userId && !this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only the sender or an administrator can delete this message');
    }

    const deleted = await this.prisma.chatMessage.update({
      where: { id: messageId },
      data: {
        deletedAt: new Date(),
        deletedByUserId: user.userId,
        isPinned: false,
        body: 'This message was deleted',
      },
      include: MESSAGE_INCLUDE,
    });

    this.realtime.emitToChatRoom(msg.roomId, WS_EVENTS.CHAT_MESSAGE_DELETED, {
      roomId: msg.roomId,
      message: deleted,
    });
    return deleted;
  }

  async toggleReaction(user: AuthenticatedUserContext, messageId: string, emoji: string) {
    const msg = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, organizationId: user.organizationId },
    });
    if (!msg || msg.deletedAt) throw new NotFoundException('Message not found');
    await this.assertParticipant(user, msg.roomId);

    const existing = await this.prisma.chatReaction.findUnique({
      where: { messageId_userId_emoji: { messageId, userId: user.userId, emoji } },
    });

    if (existing) {
      await this.prisma.chatReaction.delete({ where: { id: existing.id } });
    } else {
      await this.prisma.chatReaction.create({
        data: { messageId, userId: user.userId, userName: user.fullName, emoji },
      });
    }

    const reactions = await this.prisma.chatReaction.findMany({
      where: { messageId },
      orderBy: { createdAt: 'asc' },
    });

    this.realtime.emitToChatRoom(msg.roomId, WS_EVENTS.CHAT_REACTION_UPDATED, {
      roomId: msg.roomId,
      messageId,
      reactions,
    });

    return { messageId, reactions };
  }

  async pinMessage(user: AuthenticatedUserContext, messageId: string, pinned: boolean) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Only administrators or managers can pin messages');
    }

    const msg = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, organizationId: user.organizationId },
    });
    if (!msg || msg.deletedAt) throw new NotFoundException('Message not found');
    await this.assertParticipant(user, msg.roomId);

    const updated = await this.prisma.chatMessage.update({
      where: { id: messageId },
      data: {
        isPinned: pinned,
        pinnedByUserId: pinned ? user.userId : null,
        pinnedAt: pinned ? new Date() : null,
      },
      include: MESSAGE_INCLUDE,
    });

    this.realtime.emitToChatRoom(msg.roomId, WS_EVENTS.CHAT_MESSAGE_UPDATED, {
      roomId: msg.roomId,
      message: updated,
    });
    await this.emitRoomUpdated(msg.roomId);
    return updated;
  }

  async forwardMessage(
    user: AuthenticatedUserContext,
    messageId: string,
    targetRoomIds: string[],
  ) {
    const src = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, organizationId: user.organizationId },
      include: { attachments: true },
    });
    if (!src || src.deletedAt) throw new NotFoundException('Source message not found');
    await this.assertParticipant(user, src.roomId);

    const createdMessages = [];
    for (const targetRoomId of targetRoomIds) {
      const targetMembership = await this.assertParticipant(user, targetRoomId);
      if (targetMembership.room.isAnnouncementOnly && !this.scope.isManagement(user.role)) {
        throw new ForbiddenException('Only administrators can post into announcement channels');
      }

      const clonedAttIds: string[] = [];
      for (const att of src.attachments) {
        const cloned = await this.prisma.chatAttachment.create({
          data: {
            organizationId: user.organizationId,
            roomId: targetRoomId,
            uploadedByUserId: user.userId,
            kind: att.kind,
            originalName: att.originalName,
            mimeType: att.mimeType,
            sizeBytes: att.sizeBytes,
            storagePath: att.storagePath,
            durationSeconds: att.durationSeconds,
          },
        });
        clonedAttIds.push(cloned.id);
      }

      const allParticipants = await this.prisma.chatParticipant.findMany({
        where: { roomId: targetRoomId },
        select: { userId: true },
      });
      const recipientIds = allParticipants.map((p) => p.userId).filter((id) => id !== user.userId);
      const now = new Date();
      const onlineIds = recipientIds.filter((uid) => this.realtime.isUserOnline(uid));

      const fwd = await this.prisma.$transaction(async (tx) => {
        const created = await tx.chatMessage.create({
          data: {
            roomId: targetRoomId,
            organizationId: user.organizationId,
            senderUserId: user.userId,
            senderName: user.fullName,
            senderRole: user.role,
            type: src.type,
            body: src.body,
            forwardedFromMessageId: src.id,
            forwardedFromLabel: `Forwarded from ${src.senderName}`,
            linkUrl: src.linkUrl,
            linkTitle: src.linkTitle,
            deliveredCount: onlineIds.length,
          },
        });

        if (clonedAttIds.length) {
          await tx.chatAttachment.updateMany({
            where: { id: { in: clonedAttIds } },
            data: { messageId: created.id },
          });
        }

        if (recipientIds.length) {
          await tx.chatMessageReceipt.createMany({
            data: recipientIds.map((uid) => ({
              messageId: created.id,
              userId: uid,
              deliveredAt: onlineIds.includes(uid) ? now : null,
            })),
            skipDuplicates: true,
          });
          await tx.chatParticipant.updateMany({
            where: { roomId: targetRoomId, userId: { in: recipientIds } },
            data: { unreadCount: { increment: 1 } },
          });
        }

        await tx.chatRoom.update({
          where: { id: targetRoomId },
          data: {
            lastMessageAt: now,
            lastMessagePreview: `Forwarded: ${src.body || src.attachments[0]?.originalName || 'Media'}`.slice(0, 240),
          },
        });

        return tx.chatMessage.findUniqueOrThrow({
          where: { id: created.id },
          include: MESSAGE_INCLUDE,
        });
      });

      this.realtime.emitToChatRoom(targetRoomId, WS_EVENTS.CHAT_MESSAGE_CREATED, {
        roomId: targetRoomId,
        message: fwd,
      });
      this.realtime.emitToUsers(allParticipants.map((p) => p.userId), WS_EVENTS.CHAT_MESSAGE_CREATED, {
        roomId: targetRoomId,
        message: fwd,
      });
      await this.emitRoomUpdated(targetRoomId);
      createdMessages.push(fwd);
    }

    return createdMessages;
  }

  async getRoomMedia(user: AuthenticatedUserContext, roomId: string) {
    await this.assertParticipant(user, roomId);
    const items = await this.prisma.chatAttachment.findMany({
      where: {
        organizationId: user.organizationId,
        roomId,
        message: { deletedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return {
      media: items.filter(
        (i) => i.kind === ChatAttachmentKind.IMAGE || i.kind === ChatAttachmentKind.VIDEO,
      ),
      documents: items.filter((i) => i.kind === ChatAttachmentKind.DOCUMENT),
      voiceNotes: items.filter((i) => i.kind === ChatAttachmentKind.VOICE),
      links: await this.prisma.chatMessage.findMany({
        where: { roomId, deletedAt: null, linkUrl: { not: null } },
        select: { id: true, linkUrl: true, linkTitle: true, body: true, createdAt: true, senderName: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    };
  }

  async searchConversations(user: AuthenticatedUserContext, query: string) {
    const q = query.trim();
    if (q.length < 2) {
      return { rooms: [], messages: [] };
    }

    const myParticipations = await this.prisma.chatParticipant.findMany({
      where: { userId: user.userId, room: { organizationId: user.organizationId } },
      select: { roomId: true },
    });
    const allowedRoomIds = myParticipations.map((p) => p.roomId);
    if (!allowedRoomIds.length) return { rooms: [], messages: [] };

    const matchingMessages = await this.prisma.chatMessage.findMany({
      where: {
        roomId: { in: allowedRoomIds },
        deletedAt: null,
        body: { contains: q, mode: 'insensitive' },
      },
      include: {
        room: { select: { id: true, name: true, type: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    return { messages: matchingMessages };
  }

  private joinSocketsToRoom(userIds: string[], roomId: string) {
    for (const uid of userIds) {
      this.realtime.server?.in(`user:${uid}`).socketsJoin(`chat:${roomId}`);
    }
  }

  private async emitRoomUpdated(roomId: string) {
    const participants = await this.prisma.chatParticipant.findMany({
      where: { roomId },
      select: { userId: true },
    });
    this.realtime.emitToChatRoom(roomId, WS_EVENTS.CHAT_ROOM_UPDATED, { roomId });
    this.realtime.emitToUsers(
      participants.map((p) => p.userId),
      WS_EVENTS.CHAT_ROOM_UPDATED,
      { roomId },
    );
  }
}
