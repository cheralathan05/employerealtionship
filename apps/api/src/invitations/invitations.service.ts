import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EmployeeStatus,
  InvitationDeliveryStatus,
  InvitationStatus,
  NotificationType,
  UserRole,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { generateOpaqueToken, hashOpaqueToken, hashPassword } from '../common/crypto';
import { buildEmployeeInvitationEmail } from '../email/email-templates';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private getTtlHours(): number {
    return Math.max(1, Math.min(336, Number(process.env.INVITATION_TTL_HOURS ?? 48)));
  }

  async create(
    actor: AuthenticatedUserContext,
    input: {
      fullName: string;
      email: string;
      employeeCode: string;
      department?: string;
      designation?: string;
      reportingManagerId?: string | null;
      joiningDate: string;
      dailyTargetMinutes: number;
      weeklyTargetMinutes: number;
      idempotencyKey?: string;
    },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const email = input.email.trim().toLowerCase();

    if (input.idempotencyKey) {
      const existingIdempotent = await this.prisma.invitation.findFirst({
        where: {
          organizationId: actor.organizationId,
          idempotencyKey: input.idempotencyKey,
        },
        include: {
          invitedBy: { select: { id: true, fullName: true, email: true } },
        },
      });
      if (existingIdempotent) {
        return this.sanitizeInvitation(existingIdempotent);
      }
    }

    // Check email provider first so we never create a phantom invitation when unconfigured.
    if (!this.emailService.getStatus().configured) {
      await this.emailService.sendEmail({
        to: email,
        subject: 'Configuration Check',
        html: '',
        text: '',
      });
    }

    const [dupEmp, dupUser, dupInvite, manager] = await this.prisma.$transaction([
      this.prisma.employee.findFirst({
        where: {
          organizationId: actor.organizationId,
          OR: [{ email }, { employeeCode: input.employeeCode }],
        },
      }),
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.invitation.findFirst({
        where: {
          organizationId: actor.organizationId,
          status: InvitationStatus.PENDING,
          expiresAt: { gt: new Date() },
          OR: [{ email }, { employeeCode: input.employeeCode }],
        },
      }),
      input.reportingManagerId
        ? this.prisma.employee.findFirst({
            where: { id: input.reportingManagerId, organizationId: actor.organizationId },
          })
        : this.prisma.employee.findFirst({ where: { id: '00000000-0000-0000-0000-000000000000' } }),
    ]);

    if (dupUser) {
      throw new ConflictException(
        dupUser.role === UserRole.EMPLOYEE
          ? 'An employee account with this email already exists'
          : 'This email is already registered as an Owner/Administrator account and cannot be invited as an Employee',
      );
    }
    if (dupEmp) {
      throw new ConflictException(
        dupEmp.email === email
          ? 'An employee with this email already exists'
          : 'An employee with this employee code already exists',
      );
    }
    if (dupInvite) {
      throw new ConflictException(
        dupInvite.email === email
          ? 'A pending invitation already exists for this email'
          : 'A pending invitation already exists for this employee code',
      );
    }
    if (input.reportingManagerId && !manager) {
      throw new BadRequestException('Selected reporting manager does not exist in this organization');
    }

    const ttlHours = this.getTtlHours();
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    const departmentName = input.department?.trim() || 'General';
    const designationName = input.designation?.trim() || 'Team Member';

    const { invitation, employee } = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.create({
        data: {
          organizationId: actor.organizationId,
          fullName: input.fullName.trim(),
          email,
          employeeCode: input.employeeCode.trim(),
          department: departmentName,
          designation: designationName,
          reportingManagerId: input.reportingManagerId ?? null,
          joiningDate: new Date(`${input.joiningDate}T00:00:00.000Z`),
          dailyTargetMinutes: input.dailyTargetMinutes,
          weeklyTargetMinutes: input.weeklyTargetMinutes,
          status: EmployeeStatus.INVITED,
        },
      });

      const inv = await tx.invitation.create({
        data: {
          organizationId: actor.organizationId,
          employeeId: emp.id,
          invitedByUserId: actor.userId,
          reportingManagerId: input.reportingManagerId ?? null,
          fullName: input.fullName.trim(),
          email,
          employeeCode: input.employeeCode.trim(),
          department: departmentName,
          designation: designationName,
          joiningDate: new Date(`${input.joiningDate}T00:00:00.000Z`),
          dailyTargetMinutes: input.dailyTargetMinutes,
          weeklyTargetMinutes: input.weeklyTargetMinutes,
          tokenHash,
          idempotencyKey: input.idempotencyKey ?? null,
          status: InvitationStatus.PENDING,
          deliveryStatus: InvitationDeliveryStatus.PENDING,
          expiresAt,
        },
        include: {
          organization: { select: { name: true } },
        },
      });

      return { invitation: inv, employee: emp };
    });

    try {
      const delivery = await this.sendInvitationEmail({
        to: invitation.email,
        fullName: invitation.fullName,
        organizationName: invitation.organization.name,
        employeeCode: invitation.employeeCode,
        department: invitation.department,
        designation: invitation.designation,
        rawToken,
        expiresAt,
        ttlHours,
      });

      const sentNow = new Date();
      const updated = await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          deliveryStatus: InvitationDeliveryStatus.SENT,
          deliveryProvider: delivery.provider,
          providerMessageId: delivery.messageId,
          deliveryError: null,
          sentAt: sentNow,
          lastSentAt: sentNow,
        },
      });

      await this.auditService.record({
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'INVITATION_SENT',
        entityType: 'invitation',
        entityId: invitation.id,
        details: {
          employeeId: employee.id,
          email: invitation.email,
          employeeCode: invitation.employeeCode,
          department: invitation.department,
          provider: delivery.provider,
          messageId: delivery.messageId,
          deliveryStatus: 'SENT',
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return this.sanitizeInvitation(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Email provider rejected invitation';
      await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          deliveryStatus: InvitationDeliveryStatus.FAILED,
          deliveryError: message.slice(0, 490),
        },
      });
      await this.auditService.record({
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'INVITATION_DELIVERY_FAILED',
        entityType: 'invitation',
        entityId: invitation.id,
        details: { email: invitation.email, error: message },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw error;
    }
  }

  async inviteExistingEmployee(
    employeeId: string,
    actor: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId: actor.organizationId },
      include: { user: true, organization: { select: { name: true } } },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }
    if (employee.user) {
      throw new ConflictException('This employee has already activated their account');
    }

    const email = employee.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ConflictException('This email address is already registered to another user');
    }

    if (!this.emailService.getStatus().configured) {
      await this.emailService.sendEmail({
        to: email,
        subject: 'Configuration Check',
        html: '',
        text: '',
      });
    }

    const ttlHours = this.getTtlHours();
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
    const now = new Date();

    const invitation = await this.prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: {
          organizationId: actor.organizationId,
          OR: [{ employeeId: employee.id }, { email }],
          status: InvitationStatus.PENDING,
        },
        data: {
          status: InvitationStatus.REVOKED,
          deliveryStatus: InvitationDeliveryStatus.CANCELLED,
          revokedAt: now,
          cancelledAt: now,
        },
      });

      await tx.employee.update({
        where: { id: employee.id },
        data: { status: EmployeeStatus.INVITED },
      });

      return tx.invitation.create({
        data: {
          organizationId: actor.organizationId,
          employeeId: employee.id,
          invitedByUserId: actor.userId,
          reportingManagerId: employee.reportingManagerId ?? null,
          fullName: employee.fullName,
          email,
          employeeCode: employee.employeeCode,
          department: employee.department,
          designation: employee.designation,
          joiningDate: employee.joiningDate,
          dailyTargetMinutes: employee.dailyTargetMinutes,
          weeklyTargetMinutes: employee.weeklyTargetMinutes,
          tokenHash,
          status: InvitationStatus.PENDING,
          deliveryStatus: InvitationDeliveryStatus.PENDING,
          expiresAt,
        },
      });
    });

    try {
      const delivery = await this.sendInvitationEmail({
        to: email,
        fullName: employee.fullName,
        organizationName: employee.organization.name,
        employeeCode: employee.employeeCode,
        department: employee.department,
        designation: employee.designation,
        rawToken,
        expiresAt,
        ttlHours,
      });

      const sentAt = new Date();
      const updated = await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          deliveryStatus: InvitationDeliveryStatus.SENT,
          deliveryProvider: delivery.provider,
          providerMessageId: delivery.messageId,
          deliveryError: null,
          sentAt,
          lastSentAt: sentAt,
        },
      });

      await this.auditService.record({
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'INVITATION_SENT',
        entityType: 'invitation',
        entityId: invitation.id,
        details: { employeeId: employee.id, email, provider: delivery.provider },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return this.sanitizeInvitation(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Email provider rejected invitation';
      await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          deliveryStatus: InvitationDeliveryStatus.FAILED,
          deliveryError: message.slice(0, 490),
        },
      });
      throw error;
    }
  }

  async list(actor: AuthenticatedUserContext, status?: InvitationStatus) {
    // Synchronize expired pending invitations accurately.
    await this.prisma.invitation.updateMany({
      where: {
        organizationId: actor.organizationId,
        status: InvitationStatus.PENDING,
        expiresAt: { lte: new Date() },
      },
      data: {
        status: InvitationStatus.EXPIRED,
        deliveryStatus: InvitationDeliveryStatus.EXPIRED,
      },
    });

    const items = await this.prisma.invitation.findMany({
      where: {
        organizationId: actor.organizationId,
        ...(status ? { status } : {}),
      },
      include: {
        invitedBy: { select: { id: true, fullName: true, email: true } },
        employee: { select: { id: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      items: items.map((i) => this.sanitizeInvitation(i)),
      emailStatus: this.emailService.getStatus(),
    };
  }

  async verifyToken(rawToken: string) {
    const tokenHash = hashOpaqueToken(rawToken);
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash },
      include: {
        organization: { select: { name: true } },
      },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation link is invalid');
    }
    if (invitation.status === InvitationStatus.ACCEPTED) {
      throw new GoneException('This invitation has already been accepted');
    }
    if (invitation.status === InvitationStatus.REVOKED) {
      throw new GoneException('This invitation has been cancelled by an administrator');
    }
    if (invitation.status === InvitationStatus.EXPIRED || invitation.expiresAt <= new Date()) {
      if (invitation.status === InvitationStatus.PENDING) {
        await this.prisma.invitation.update({
          where: { id: invitation.id },
          data: {
            status: InvitationStatus.EXPIRED,
            deliveryStatus: InvitationDeliveryStatus.EXPIRED,
          },
        });
      }
      throw new GoneException('This invitation link has expired. Please ask your administrator to resend an invitation.');
    }

    return {
      organizationName: invitation.organization.name,
      fullName: invitation.fullName,
      email: invitation.email,
      employeeCode: invitation.employeeCode,
      department: invitation.department,
      designation: invitation.designation,
      joiningDate: invitation.joiningDate.toISOString().slice(0, 10),
      dailyTargetMinutes: invitation.dailyTargetMinutes,
      weeklyTargetMinutes: invitation.weeklyTargetMinutes,
      expiresAt: invitation.expiresAt.toISOString(),
    };
  }

  async resend(
    id: string,
    actor: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const invitation = await this.prisma.invitation.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    if (invitation.status === InvitationStatus.ACCEPTED) {
      throw new BadRequestException('Accepted invitations cannot be resent');
    }
    if (invitation.status === InvitationStatus.REVOKED) {
      throw new BadRequestException('Cancelled invitations cannot be resent. Create a new invitation instead.');
    }

    const ttlHours = this.getTtlHours();
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    try {
      const delivery = await this.sendInvitationEmail({
        to: invitation.email,
        fullName: invitation.fullName,
        organizationName: invitation.organization.name,
        employeeCode: invitation.employeeCode,
        department: invitation.department,
        designation: invitation.designation,
        rawToken,
        expiresAt,
        ttlHours,
      });

      const sentAt = new Date();
      const updated = await this.prisma.invitation.update({
        where: { id },
        data: {
          tokenHash,
          status: InvitationStatus.PENDING,
          deliveryStatus: InvitationDeliveryStatus.SENT,
          deliveryProvider: delivery.provider,
          providerMessageId: delivery.messageId,
          deliveryError: null,
          expiresAt,
          sentAt,
          lastSentAt: sentAt,
        },
      });

      await this.auditService.record({
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: 'INVITATION_RESENT',
        entityType: 'invitation',
        entityId: id,
        details: { email: invitation.email, provider: delivery.provider, messageId: delivery.messageId },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return this.sanitizeInvitation(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Resend failed';
      await this.prisma.invitation.update({
        where: { id },
        data: {
          tokenHash,
          status: InvitationStatus.PENDING,
          deliveryStatus: InvitationDeliveryStatus.FAILED,
          deliveryError: message.slice(0, 490),
          expiresAt,
        },
      });
      throw error;
    }
  }

  async resendByEmployeeId(
    employeeId: string,
    actor: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const latest = await this.prisma.invitation.findFirst({
      where: {
        organizationId: actor.organizationId,
        employeeId,
        status: { in: [InvitationStatus.PENDING, InvitationStatus.EXPIRED] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest) {
      return this.inviteExistingEmployee(employeeId, actor, meta);
    }
    return this.resend(latest.id, actor, meta);
  }

  async revoke(
    id: string,
    actor: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const invitation = await this.prisma.invitation.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    if (invitation.status === InvitationStatus.ACCEPTED) {
      throw new BadRequestException('Accepted invitations cannot be cancelled');
    }

    const now = new Date();
    const updated = await this.prisma.invitation.update({
      where: { id },
      data: {
        status: InvitationStatus.REVOKED,
        deliveryStatus: InvitationDeliveryStatus.CANCELLED,
        revokedAt: now,
        cancelledAt: now,
      },
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: 'INVITATION_REVOKED',
      entityType: 'invitation',
      entityId: id,
      details: { email: invitation.email },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.sanitizeInvitation(updated);
  }

  async cancelByEmployeeId(
    employeeId: string,
    actor: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const latest = await this.prisma.invitation.findFirst({
      where: {
        organizationId: actor.organizationId,
        employeeId,
        status: { in: [InvitationStatus.PENDING, InvitationStatus.EXPIRED] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest) {
      throw new NotFoundException('No active invitation found for this employee');
    }
    return this.revoke(latest.id, actor, meta);
  }

  async accept(
    input: { token: string; password: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const tokenHash = hashOpaqueToken(input.token);
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash },
      include: { organization: { select: { name: true } } },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation token is invalid');
    }
    if (invitation.status === InvitationStatus.ACCEPTED) {
      throw new GoneException('This invitation has already been accepted');
    }
    if (invitation.status === InvitationStatus.REVOKED) {
      throw new GoneException('This invitation has been cancelled by an administrator');
    }
    if (invitation.status === InvitationStatus.EXPIRED || invitation.expiresAt <= new Date()) {
      await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          status: InvitationStatus.EXPIRED,
          deliveryStatus: InvitationDeliveryStatus.EXPIRED,
        },
      });
      throw new GoneException('This invitation has expired');
    }

    const passwordHash = await hashPassword(input.password);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({ where: { email: invitation.email } });
      if (existingUser) {
        throw new ConflictException('A user account already exists for this email');
      }

      const existingEmployee = invitation.employeeId
        ? await tx.employee.findUnique({ where: { id: invitation.employeeId } })
        : await tx.employee.findFirst({
            where: {
              organizationId: invitation.organizationId,
              OR: [{ email: invitation.email }, { employeeCode: invitation.employeeCode }],
            },
          });

      const employee = existingEmployee
        ? await tx.employee.update({
            where: { id: existingEmployee.id },
            data: {
              status: EmployeeStatus.ACTIVE,
              email: invitation.email,
              reportingManagerId:
                existingEmployee.reportingManagerId ?? invitation.reportingManagerId ?? null,
            },
          })
        : await tx.employee.create({
            data: {
              organizationId: invitation.organizationId,
              employeeCode: invitation.employeeCode,
              fullName: invitation.fullName,
              email: invitation.email,
              department: invitation.department,
              designation: invitation.designation,
              reportingManagerId: invitation.reportingManagerId ?? null,
              joiningDate: invitation.joiningDate,
              dailyTargetMinutes: invitation.dailyTargetMinutes,
              weeklyTargetMinutes: invitation.weeklyTargetMinutes,
              status: EmployeeStatus.ACTIVE,
            },
          });

      const user = await tx.user.create({
        data: {
          organizationId: invitation.organizationId,
          employeeId: employee.id,
          email: invitation.email,
          fullName: invitation.fullName,
          passwordHash,
          role: UserRole.EMPLOYEE,
          isActive: true,
          emailVerifiedAt: now,
        },
      });

      await tx.invitation.update({
        where: { id: invitation.id },
        data: {
          status: InvitationStatus.ACCEPTED,
          deliveryStatus: InvitationDeliveryStatus.ACCEPTED,
          employeeId: employee.id,
          acceptedAt: now,
        },
      });

      return { employee, user };
    });

    await this.notificationsService.create({
      organizationId: invitation.organizationId,
      type: NotificationType.INVITATION_ACCEPTED,
      title: 'Employee invitation accepted',
      message: `${invitation.fullName} (${invitation.employeeCode}) accepted their invitation and activated their account.`,
      entityType: 'employee',
      entityId: result.employee.id,
    });

    await this.auditService.record({
      organizationId: invitation.organizationId,
      actorUserId: result.user.id,
      action: 'INVITATION_ACCEPTED',
      entityType: 'invitation',
      entityId: invitation.id,
      details: {
        employeeId: result.employee.id,
        employeeCode: result.employee.employeeCode,
        email: result.employee.email,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      success: true,
      organizationName: invitation.organization.name,
      employee: {
        id: result.employee.id,
        fullName: result.employee.fullName,
        email: result.employee.email,
        employeeCode: result.employee.employeeCode,
      },
    };
  }

  private async sendInvitationEmail(params: {
    to: string;
    fullName: string;
    organizationName: string;
    employeeCode: string;
    department: string;
    designation: string;
    rawToken: string;
    expiresAt: Date;
    ttlHours: number;
  }) {
    const webBase = (
      process.env.ADMIN_WEB_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
    const activateUrl = `${webBase}/accept-invitation?token=${params.rawToken}`;
    const mail = buildEmployeeInvitationEmail({
      employeeName: params.fullName,
      invitedEmail: params.to,
      employeeCode: params.employeeCode,
      department: params.department,
      designation: params.designation,
      organizationName: params.organizationName,
      activateUrl,
      ttlHours: params.ttlHours,
      expiresAt: params.expiresAt,
    });
    return this.emailService.sendEmail({
      to: params.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  }

  private sanitizeInvitation<T extends { tokenHash?: string }>(inv: T) {
    const { tokenHash: _removed, ...rest } = inv;
    return rest;
  }
}
