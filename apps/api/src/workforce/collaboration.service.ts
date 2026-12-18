import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EmployeeRequestStatus, RequestPriority, UserRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkforceScopeService } from './workforce-scope.service';

@Injectable()
export class CollaborationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly scope: WorkforceScopeService,
  ) {}

  async listConversations(user: AuthenticatedUserContext) {
    const allowedIds = await this.scope.getAllowedEmployeeIds(user);
    const where =
      user.role === UserRole.EMPLOYEE
        ? { organizationId: user.organizationId, employeeId: user.employeeId ?? '' }
        : allowedIds === null
          ? { organizationId: user.organizationId }
          : { organizationId: user.organizationId, employeeId: { in: allowedIds } };

    return this.prisma.conversation.findMany({
      where,
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
        manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
        messages: { orderBy: { createdAt: 'asc' }, take: 50 },
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 60,
    });
  }

  async startConversation(
    user: AuthenticatedUserContext,
    input: {
      employeeId?: string;
      subject: string;
      channelType: 'DIRECT_MANAGER' | 'ADMIN_SUPPORT' | 'GENERAL';
      initialMessage: string;
    },
  ) {
    const targetEmployeeId =
      user.role === UserRole.EMPLOYEE ? user.employeeId : (input.employeeId ?? user.employeeId);
    if (!targetEmployeeId) {
      throw new BadRequestException('Target employee is required');
    }

    await this.scope.assertCanAccessEmployee(user, targetEmployeeId);

    const emp = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, organizationId: user.organizationId },
      include: {
        user: { select: { id: true } },
        reportingManager: { select: { id: true, user: { select: { id: true } } } },
      },
    });
    if (!emp) {
      throw new NotFoundException('Employee not found');
    }

    const convo = await this.prisma.conversation.create({
      data: {
        organizationId: user.organizationId,
        employeeId: emp.id,
        managerEmployeeId: emp.reportingManagerId ?? null,
        subject: input.subject,
        channelType: input.channelType,
        messages: {
          create: {
            senderUserId: user.userId,
            senderName: user.fullName,
            senderRole: user.role,
            body: input.initialMessage,
          },
        },
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
        manager: { select: { id: true, fullName: true, employeeCode: true } },
        messages: true,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'CONVERSATION_STARTED',
      entityType: 'Conversation',
      entityId: convo.id,
      details: { employeeId: emp.id, subject: convo.subject },
    });

    const recipientUserId =
      user.role === UserRole.EMPLOYEE ? (emp.reportingManager?.user?.id ?? null) : (emp.user?.id ?? null);
    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId,
      type: 'MANAGER_MESSAGE',
      title: `New message: ${convo.subject}`,
      message: `${user.fullName}: ${input.initialMessage.slice(0, 120)}`,
      entityType: 'Conversation',
      entityId: convo.id,
    });

    return convo;
  }

  async sendMessage(user: AuthenticatedUserContext, conversationId: string, body: string) {
    const convo = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId: user.organizationId },
      include: {
        employee: {
          select: {
            id: true,
            user: { select: { id: true } },
            reportingManager: { select: { user: { select: { id: true } } } },
          },
        },
      },
    });
    if (!convo) {
      throw new NotFoundException('Conversation not found');
    }

    await this.scope.assertCanAccessEmployee(user, convo.employeeId);

    const msg = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          conversationId,
          senderUserId: user.userId,
          senderName: user.fullName,
          senderRole: user.role,
          body,
        },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date() },
      });
      return created;
    });

    const recipientUserId =
      user.role === UserRole.EMPLOYEE
        ? (convo.employee.reportingManager?.user?.id ?? null)
        : (convo.employee.user?.id ?? null);

    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId,
      type: 'MANAGER_MESSAGE',
      title: `Reply on "${convo.subject}"`,
      message: `${user.fullName}: ${body.slice(0, 120)}`,
      entityType: 'Conversation',
      entityId: conversationId,
    });

    return msg;
  }

  async listRequests(
    user: AuthenticatedUserContext,
    filters?: { status?: EmployeeRequestStatus; category?: string },
  ) {
    const allowedIds = await this.scope.getAllowedEmployeeIds(user);
    const isEmployee = user.role === UserRole.EMPLOYEE;

    const where = {
      organizationId: user.organizationId,
      ...(isEmployee
        ? { employeeId: user.employeeId ?? '' }
        : allowedIds !== null
          ? { employeeId: { in: allowedIds } }
          : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.category ? { category: filters.category } : {}),
    };

    return this.prisma.employeeRequest.findMany({
      where,
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            department: true,
            designation: true,
          },
        },
        comments: { orderBy: { createdAt: 'asc' } },
        ...(isEmployee ? {} : { internalNotes: { orderBy: { createdAt: 'asc' } } }),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createRequest(
    user: AuthenticatedUserContext,
    input: {
      category: string;
      priority: RequestPriority;
      subject: string;
      description: string;
      sessionId?: string | null;
      attachmentLabel?: string | null;
    },
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only an account with an employee profile can submit requests');
    }

    const requestRef = `REQ-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const req = await this.prisma.employeeRequest.create({
      data: {
        organizationId: user.organizationId,
        requestRef,
        employeeId: user.employeeId,
        category: input.category,
        priority: input.priority,
        status: EmployeeRequestStatus.SUBMITTED,
        subject: input.subject,
        description: input.description,
        sessionId: input.sessionId ?? null,
        attachmentLabel: input.attachmentLabel ?? null,
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
        comments: true,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'EMPLOYEE_REQUEST_CREATED',
      entityType: 'EmployeeRequest',
      entityId: req.id,
      details: { requestRef, category: req.category, priority: req.priority },
    });

    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId: null,
      type: 'REQUEST_UPDATED',
      title: `New employee request ${requestRef}`,
      message: `${user.fullName} submitted [${req.category}] ${req.subject}`,
      entityType: 'EmployeeRequest',
      entityId: req.id,
    });

    return req;
  }

  async updateRequest(
    user: AuthenticatedUserContext,
    requestId: string,
    input: {
      status?: EmployeeRequestStatus;
      priority?: RequestPriority;
      assignedToUserId?: string | null;
      resolutionNote?: string | null;
    },
  ) {
    const existing = await this.prisma.employeeRequest.findFirst({
      where: { id: requestId, organizationId: user.organizationId },
      include: { employee: { select: { user: { select: { id: true } } } } },
    });
    if (!existing) {
      throw new NotFoundException('Employee request not found');
    }

    await this.scope.assertCanManageEmployee(user, existing.employeeId);

    const nextStatus = input.status ?? existing.status;
    const isResolved =
      nextStatus === EmployeeRequestStatus.RESOLVED || nextStatus === EmployeeRequestStatus.CLOSED;

    const updated = await this.prisma.employeeRequest.update({
      where: { id: requestId },
      data: {
        status: nextStatus,
        priority: input.priority ?? existing.priority,
        assignedToUserId:
          input.assignedToUserId !== undefined ? input.assignedToUserId : existing.assignedToUserId,
        resolutionNote:
          input.resolutionNote !== undefined ? input.resolutionNote : existing.resolutionNote,
        escalatedAt:
          nextStatus === EmployeeRequestStatus.ESCALATED ? new Date() : existing.escalatedAt,
        resolvedAt: isResolved ? new Date() : existing.resolvedAt,
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
        comments: { orderBy: { createdAt: 'asc' } },
        internalNotes: { orderBy: { createdAt: 'asc' } },
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'EMPLOYEE_REQUEST_UPDATED',
      entityType: 'EmployeeRequest',
      entityId: requestId,
      details: { previousStatus: existing.status, newStatus: nextStatus },
    });

    if (existing.employee.user?.id) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: existing.employee.user.id,
        type: 'REQUEST_UPDATED',
        title: `Request ${existing.requestRef} updated`,
        message: `Status changed from ${existing.status} to ${nextStatus}.`,
        entityType: 'EmployeeRequest',
        entityId: requestId,
      });
    }

    return updated;
  }

  async addComment(user: AuthenticatedUserContext, requestId: string, body: string) {
    const req = await this.prisma.employeeRequest.findFirst({
      where: { id: requestId, organizationId: user.organizationId },
      include: { employee: { select: { user: { select: { id: true } } } } },
    });
    if (!req) {
      throw new NotFoundException('Employee request not found');
    }

    await this.scope.assertCanAccessEmployee(user, req.employeeId);

    const comment = await this.prisma.requestComment.create({
      data: {
        requestId,
        authorUserId: user.userId,
        authorName: user.fullName,
        authorRole: user.role,
        body,
      },
    });

    const recipientUserId =
      user.role === UserRole.EMPLOYEE ? null : (req.employee.user?.id ?? null);
    await this.notifications.create({
      organizationId: user.organizationId,
      recipientUserId,
      type: 'REQUEST_UPDATED',
      title: `New comment on ${req.requestRef}`,
      message: `${user.fullName}: ${body.slice(0, 120)}`,
      entityType: 'EmployeeRequest',
      entityId: requestId,
    });

    return comment;
  }

  async addInternalNote(user: AuthenticatedUserContext, requestId: string, body: string) {
    if (!this.scope.isManagement(user.role)) {
      throw new ForbiddenException('Employees cannot create or view internal administrative notes');
    }

    const req = await this.prisma.employeeRequest.findFirst({
      where: { id: requestId, organizationId: user.organizationId },
    });
    if (!req) {
      throw new NotFoundException('Employee request not found');
    }
    await this.scope.assertCanManageEmployee(user, req.employeeId);

    const note = await this.prisma.requestInternalNote.create({
      data: {
        requestId,
        authorUserId: user.userId,
        authorName: user.fullName,
        body,
      },
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'EMPLOYEE_REQUEST_INTERNAL_NOTE_ADDED',
      entityType: 'EmployeeRequest',
      entityId: requestId,
      details: { noteId: note.id },
    });

    return note;
  }
}
