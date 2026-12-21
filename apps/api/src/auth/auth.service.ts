import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { EmployeeStatus, UserRole } from '@prisma/client';
import { AuthUser } from '@tekzow/shared';
import * as crypto from 'crypto';
import { AuditService } from '../audit/audit.service';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from '../common/crypto';
import { resolveAdminWebUrl } from '../common/url';
import {
  buildOwnerProvisioningEmail,
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
} from '../email/email-templates';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUserContext, JwtAccessPayload } from './auth.guards';

export interface LoginMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {}

  async registerOwner(
    params: {
      fullName: string;
      organizationName: string;
      email: string;
      password: string;
      setupToken?: string;
    },
    meta: LoginMeta,
  ) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const rawToken = (params.setupToken ?? '').trim();
    const now = new Date();

    const [existingUser, existingEmployee] = await this.prisma.$transaction([
      this.prisma.user.findUnique({ where: { email: normalizedEmail } }),
      this.prisma.employee.findFirst({ where: { email: normalizedEmail } }),
    ]);

    if (existingUser || existingEmployee) {
      throw new ConflictException(
        'This email address is already registered. Owner and Employee accounts cannot share an email.',
      );
    }

    let targetOrganizationId: string | null = null;
    let provisioningToken: Awaited<
      ReturnType<typeof this.prisma.ownerProvisioningToken.findUnique>
    > | null = null;

    if (rawToken) {
      const tokenHash = hashOpaqueToken(rawToken);
      provisioningToken = await this.prisma.ownerProvisioningToken.findUnique({
        where: { tokenHash },
      });
      if (provisioningToken) {
        if (
          provisioningToken.usedAt ||
          provisioningToken.revokedAt ||
          provisioningToken.expiresAt <= now
        ) {
          throw new ForbiddenException('This Owner setup provisioning token has expired or been used');
        }
        if (
          provisioningToken.targetEmail &&
          provisioningToken.targetEmail.trim().toLowerCase() !== normalizedEmail
        ) {
          throw new ForbiddenException('This provisioning token is locked to a different email address');
        }
        targetOrganizationId = provisioningToken.organizationId;
      }
    }

    const passwordHash = await hashPassword(params.password);
    const baseSlug =
      params.organizationName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'tekzow-org';

    const createdUser = await this.prisma.$transaction(async (tx) => {
      let orgId = targetOrganizationId;
      if (!orgId) {
        const slugTaken = await tx.organization.findUnique({ where: { slug: baseSlug } });
        const finalSlug = slugTaken
          ? `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`
          : baseSlug;
        const org = await tx.organization.create({
          data: {
            name: params.organizationName.trim(),
            slug: finalSlug,
          },
        });
        await tx.organizationSettings.create({
          data: {
            organizationId: org.id,
            timezone: process.env.APP_TIMEZONE ?? 'Asia/Kolkata',
            defaultDailyTargetMinutes: Number(process.env.DEFAULT_DAILY_TARGET_MINUTES ?? 480),
            defaultWeeklyTargetMinutes: Number(process.env.DEFAULT_WEEKLY_TARGET_MINUTES ?? 2400),
            idleThresholdSeconds: Number(process.env.DEFAULT_IDLE_THRESHOLD_SECONDS ?? 300),
            activityBucketSeconds: Number(process.env.DEFAULT_ACTIVITY_BUCKET_SECONDS ?? 60),
            heartbeatIntervalSeconds: Number(process.env.DEFAULT_HEARTBEAT_INTERVAL_SECONDS ?? 30),
          },
        });
        orgId = org.id;
      }

      const ownerUser = await tx.user.create({
        data: {
          organizationId: orgId,
          email: normalizedEmail,
          fullName: params.fullName.trim(),
          passwordHash,
          role: UserRole.ADMIN,
          isActive: true,
          emailVerifiedAt: now,
          lastLoginAt: now,
        },
        include: {
          organization: true,
          employee: true,
        },
      });

      if (provisioningToken) {
        await tx.ownerProvisioningToken.update({
          where: { id: provisioningToken.id },
          data: { usedAt: now },
        });
      }

      return ownerUser;
    });

    const ttlMinutes = Number(process.env.ACCESS_TOKEN_TTL_MINUTES ?? 15);
    const refreshDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 7);
    const accessToken = await this.jwtService.signAsync(
      {
        sub: createdUser.id,
        role: createdUser.role,
        org: createdUser.organizationId,
      } satisfies JwtAccessPayload,
      {
        secret: process.env.JWT_ACCESS_SECRET,
        expiresIn: `${ttlMinutes}m`,
      },
    );
    const refreshToken = generateOpaqueToken(48);
    const refreshExpiresAt = new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000);

    await this.prisma.refreshSession.create({
      data: {
        userId: createdUser.id,
        tokenHash: hashOpaqueToken(refreshToken),
        expiresAt: refreshExpiresAt,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    await this.auditService.record({
      organizationId: createdUser.organizationId,
      actorUserId: createdUser.id,
      action: 'OWNER_REGISTERED',
      entityType: 'user',
      entityId: createdUser.id,
      details: {
        organizationName: createdUser.organization.name,
        viaProvisioningToken: Boolean(provisioningToken),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      accessToken,
      refreshToken,
      accessExpiresInSeconds: ttlMinutes * 60,
      refreshExpiresAt,
      user: this.serializeUser(createdUser),
    };
  }

  async createOwnerProvisioningToken(
    actor: AuthenticatedUserContext,
    input: { targetEmail?: string; sendEmail?: boolean; expiresHours?: number },
    meta: LoginMeta,
  ) {
    const targetEmail = input.targetEmail ? input.targetEmail.trim().toLowerCase() : null;
    if (targetEmail) {
      const [existingUser, existingEmployee] = await this.prisma.$transaction([
        this.prisma.user.findUnique({ where: { email: targetEmail } }),
        this.prisma.employee.findFirst({ where: { email: targetEmail } }),
      ]);
      if (existingUser || existingEmployee) {
        throw new ConflictException(
          'An account with this email already exists and cannot be re-provisioned.',
        );
      }
    }

    const rawToken = generateOpaqueToken(24);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresHours = Math.min(168, Math.max(1, input.expiresHours ?? 24));
    const expiresAt = new Date(Date.now() + expiresHours * 3600 * 1000);
    const webBase = resolveAdminWebUrl();
    const setupUrl = `${webBase}/admin/register?token=${rawToken}`;

    if (input.sendEmail && targetEmail) {
      const mail = buildOwnerProvisioningEmail({
        organizationName: actor.organizationName,
        setupUrl,
        expiresAt,
      });
      await this.emailService.sendEmail({
        to: targetEmail,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    }

    const tokenRow = await this.prisma.ownerProvisioningToken.create({
      data: {
        organizationId: actor.organizationId,
        createdByUserId: actor.userId,
        targetEmail,
        tokenHash,
        expiresAt,
      },
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: 'OWNER_PROVISIONING_TOKEN_CREATED',
      entityType: 'owner_provisioning_token',
      entityId: tokenRow.id,
      details: { targetEmail, expiresHours, sentEmail: Boolean(input.sendEmail && targetEmail) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      id: tokenRow.id,
      targetEmail,
      expiresAt: expiresAt.toISOString(),
      setupUrl,
      rawToken,
    };
  }

  async login(
    params: {
      email: string;
      password: string;
      rememberMe?: boolean;
      portalRole?: 'OWNER' | 'EMPLOYEE';
    },
    meta: LoginMeta,
    enforcedPortalRole?: 'OWNER' | 'EMPLOYEE',
  ) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        organization: true,
        employee: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validPassword = await verifyPassword(user.passwordHash, params.password);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!user.isActive) {
      throw new ForbiddenException('This account has been deactivated');
    }

    const portal = enforcedPortalRole ?? params.portalRole;
    if (portal === 'OWNER' && user.role === UserRole.EMPLOYEE) {
      throw new ForbiddenException(
        'This account is registered as an Employee. Please use Employee Login.',
      );
    }
    if (portal === 'EMPLOYEE' && user.role !== UserRole.EMPLOYEE) {
      throw new ForbiddenException(
        'This account is registered as an Owner. Please use Owner Login.',
      );
    }

    if (user.role === UserRole.EMPLOYEE) {
      if (!user.employee || user.employee.status !== EmployeeStatus.ACTIVE) {
        throw new ForbiddenException('Employee profile is not active');
      }
    }

    const ttlMinutes = Number(process.env.ACCESS_TOKEN_TTL_MINUTES ?? 15);
    const refreshDays = params.rememberMe
      ? Number(process.env.REMEMBER_ME_TTL_DAYS ?? 30)
      : Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 7);

    const payload: JwtAccessPayload = {
      sub: user.id,
      role: user.role,
      org: user.organizationId,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: process.env.JWT_ACCESS_SECRET,
      expiresIn: `${ttlMinutes}m`,
    });

    const refreshToken = generateOpaqueToken(48);
    const refreshTokenHash = hashOpaqueToken(refreshToken);
    const refreshExpiresAt = new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000);

    await this.prisma.$transaction([
      this.prisma.refreshSession.create({
        data: {
          userId: user.id,
          tokenHash: refreshTokenHash,
          expiresAt: refreshExpiresAt,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: user.role === UserRole.ADMIN ? 'ADMIN_LOGIN' : 'EMPLOYEE_LOGIN',
      entityType: 'user',
      entityId: user.id,
      details: { rememberMe: Boolean(params.rememberMe) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      accessToken,
      refreshToken,
      accessExpiresInSeconds: ttlMinutes * 60,
      refreshExpiresAt,
      user: this.serializeUser(user),
    };
  }

  async refresh(refreshToken: string | undefined, meta: LoginMeta) {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is missing');
    }

    const tokenHash = hashOpaqueToken(refreshToken);
    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            organization: true,
            employee: true,
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh session expired or revoked');
    }

    const user = session.user;
    if (!user.isActive) {
      throw new ForbiddenException('Account is deactivated');
    }
    if (
      user.role === UserRole.EMPLOYEE &&
      (!user.employee || user.employee.status !== EmployeeStatus.ACTIVE)
    ) {
      throw new ForbiddenException('Employee account is inactive');
    }

    const ttlMinutes = Number(process.env.ACCESS_TOKEN_TTL_MINUTES ?? 15);
    const remainingMs = session.expiresAt.getTime() - Date.now();
    const newRefreshToken = generateOpaqueToken(48);
    const newRefreshHash = hashOpaqueToken(newRefreshToken);
    const newAccessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        role: user.role,
        org: user.organizationId,
      } satisfies JwtAccessPayload,
      {
        secret: process.env.JWT_ACCESS_SECRET,
        expiresIn: `${ttlMinutes}m`,
      },
    );

    await this.prisma.$transaction([
      this.prisma.refreshSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      }),
      this.prisma.refreshSession.create({
        data: {
          userId: user.id,
          tokenHash: newRefreshHash,
          expiresAt: new Date(Date.now() + Math.max(remainingMs, 60_000)),
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      }),
    ]);

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      accessExpiresInSeconds: ttlMinutes * 60,
      refreshExpiresAt: session.expiresAt,
      user: this.serializeUser(user),
    };
  }

  async logout(refreshToken: string | undefined, user: AuthenticatedUserContext | undefined, meta: LoginMeta) {
    if (refreshToken) {
      const tokenHash = hashOpaqueToken(refreshToken);
      await this.prisma.refreshSession.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    if (user) {
      await this.auditService.record({
        organizationId: user.organizationId,
        actorUserId: user.userId,
        action: 'LOGOUT',
        entityType: 'user',
        entityId: user.userId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
    return { success: true };
  }

  async forgotPassword(
    email: string,
    meta: LoginMeta,
    portalRole?: 'OWNER' | 'EMPLOYEE',
  ) {
    const emailStatus = this.emailService.getStatus();
    if (!emailStatus.configured) {
      // Fail clearly when email delivery is unconfigured rather than faking success.
      await this.emailService.sendEmail({
        to: email,
        subject: 'Password reset check',
        html: '',
        text: '',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { organization: true },
    });

    const roleEligible =
      !!user &&
      user.isActive &&
      (portalRole === 'OWNER'
        ? user.role !== UserRole.EMPLOYEE
        : portalRole === 'EMPLOYEE'
          ? user.role === UserRole.EMPLOYEE
          : true);

    if (roleEligible && user) {
      const rawToken = generateOpaqueToken(32);
      const tokenHash = hashOpaqueToken(rawToken);
      const expiresMinutes = 60;
      const expiresAt = new Date(Date.now() + expiresMinutes * 60 * 1000);
      const expectedRole =
        portalRole === 'OWNER'
          ? UserRole.ADMIN
          : portalRole === 'EMPLOYEE'
            ? UserRole.EMPLOYEE
            : null;

      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expectedRole,
          expiresAt,
        },
      });

      const webBase = resolveAdminWebUrl();
      const portalParam = portalRole ? `&portal=${portalRole.toLowerCase()}` : '';
      const resetUrl = `${webBase}/reset-password?token=${rawToken}${portalParam}`;

      const mail = buildPasswordResetEmail({
        userName: user.fullName,
        organizationName: user.organization.name,
        resetUrl,
        portalLabel: user.role === UserRole.EMPLOYEE ? 'Employee Portal' : 'Owner Console',
        expiresMinutes,
      });

      await this.emailService.sendEmail({
        to: user.email,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });

      await this.auditService.record({
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'user',
        entityId: user.id,
        details: { portalRole: portalRole ?? 'ANY' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    return {
      success: true,
      message:
        'If an eligible account exists, a password reset link will be sent to the registered email address.',
    };
  }

  async resetPassword(
    token: string,
    newPassword: string,
    meta: LoginMeta,
    portalRole?: 'OWNER' | 'EMPLOYEE',
  ) {
    const tokenHash = hashOpaqueToken(token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { organization: true } } },
    });

    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new BadRequestException('Reset token is invalid or has expired');
    }

    if (!record.user.isActive) {
      throw new ForbiddenException('This account has been deactivated');
    }

    const effectivePortalRole =
      portalRole ??
      (record.expectedRole === UserRole.EMPLOYEE
        ? 'EMPLOYEE'
        : record.expectedRole === UserRole.ADMIN
          ? 'OWNER'
          : undefined);

    if (effectivePortalRole === 'OWNER' && record.user.role === UserRole.EMPLOYEE) {
      throw new ForbiddenException(
        'This reset token belongs to an Employee account. Please reset through Employee Login.',
      );
    }
    if (effectivePortalRole === 'EMPLOYEE' && record.user.role !== UserRole.EMPLOYEE) {
      throw new ForbiddenException(
        'This reset token belongs to an Owner account. Please reset through Owner Login.',
      );
    }

    const passwordHash = await hashPassword(newPassword);
    const changedAt = new Date();

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: changedAt },
      }),
      this.prisma.refreshSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: changedAt },
      }),
    ]);

    try {
      const notice = buildPasswordChangedEmail({
        userName: record.user.fullName,
        organizationName: record.user.organization.name,
        changedAt,
      });
      await this.emailService.sendEmail({
        to: record.user.email,
        subject: notice.subject,
        text: notice.text,
        html: notice.html,
      });
    } catch (err) {
      this.logger.warn(
        `Password-changed notice email skipped for ${record.user.email}: ${
          err instanceof Error ? err.message : 'unknown error'
        }`,
      );
    }

    await this.auditService.record({
      organizationId: record.user.organizationId,
      actorUserId: record.userId,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: record.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      success: true,
      message: 'Password has been reset successfully',
      role: record.user.role,
      loginPath: record.user.role === UserRole.EMPLOYEE ? '/employee/login' : '/admin/login',
    };
  }

  async changePassword(
    userCtx: AuthenticatedUserContext,
    currentPassword: string,
    newPassword: string,
    meta: LoginMeta,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userCtx.userId },
    });
    if (!user) {
      throw new UnauthorizedException('Account not found');
    }

    const valid = await verifyPassword(user.passwordHash, currentPassword);
    if (!valid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      this.prisma.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { success: true, message: 'Password updated successfully' };
  }

  async getOptionalSession(accessToken?: string): Promise<{ authenticated: boolean; user: AuthUser | null }> {
    if (!accessToken) {
      return { authenticated: false, user: null };
    }
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string }>(accessToken, {
        secret: process.env.JWT_ACCESS_SECRET,
      });
      if (!payload?.sub) {
        return { authenticated: false, user: null };
      }
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: {
          organization: true,
          employee: true,
        },
      });
      if (!user || !user.isActive) {
        return { authenticated: false, user: null };
      }
      if (user.role === UserRole.EMPLOYEE && (!user.employee || user.employee.status !== EmployeeStatus.ACTIVE)) {
        return { authenticated: false, user: null };
      }
      return { authenticated: true, user: this.serializeUser(user) };
    } catch {
      return { authenticated: false, user: null };
    }
  }

  async getMe(userCtx: AuthenticatedUserContext): Promise<AuthUser> {
    return {
      id: userCtx.userId,
      email: userCtx.email,
      role: userCtx.role,
      fullName: userCtx.fullName,
      isActive: true,
      organizationId: userCtx.organizationId,
      organizationName: userCtx.organizationName,
      employeeId: userCtx.employeeId,
      employeeCode: userCtx.employeeCode,
      department: userCtx.department,
      designation: userCtx.designation,
      dailyTargetMinutes: userCtx.dailyTargetMinutes,
      weeklyTargetMinutes: userCtx.weeklyTargetMinutes,
      monitoringAcknowledgedAt: userCtx.monitoringAcknowledgedAt?.toISOString() ?? null,
      emailVerifiedAt: userCtx.emailVerifiedAt?.toISOString() ?? null,
      onboardingCompletedAt: userCtx.onboardingCompletedAt?.toISOString() ?? null,
    };
  }

  async listSessions(userCtx: AuthenticatedUserContext) {
    const sessions = await this.prisma.refreshSession.findMany({
      where: { userId: userCtx.userId },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
    const now = new Date();
    return {
      items: sessions.map((s) => ({
        ...s,
        isActive: !s.revokedAt && s.expiresAt > now,
      })),
    };
  }

  async revokeSession(userCtx: AuthenticatedUserContext, sessionId: string, meta: LoginMeta) {
    const session = await this.prisma.refreshSession.findFirst({
      where: { id: sessionId, userId: userCtx.userId },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }
    if (!session.revokedAt) {
      await this.prisma.refreshSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date() },
      });
      await this.auditService.record({
        organizationId: userCtx.organizationId,
        actorUserId: userCtx.userId,
        action: 'AUTH_SESSION_REVOKED',
        entityType: 'refresh_session',
        entityId: sessionId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
    return { success: true };
  }

  async completeOnboarding(userCtx: AuthenticatedUserContext, meta: LoginMeta) {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userCtx.userId },
        data: { onboardingCompletedAt: now },
      }),
      ...(userCtx.employeeId
        ? [
            this.prisma.employee.update({
              where: { id: userCtx.employeeId },
              data: { onboardingCompletedAt: now },
            }),
          ]
        : []),
    ]);

    await this.auditService.record({
      organizationId: userCtx.organizationId,
      actorUserId: userCtx.userId,
      action:
        userCtx.role === UserRole.EMPLOYEE
          ? 'EMPLOYEE_STORY_ONBOARDING_COMPLETED'
          : 'OWNER_STORY_ONBOARDING_COMPLETED',
      entityType: 'user',
      entityId: userCtx.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { success: true, onboardingCompletedAt: now.toISOString() };
  }

  async issueWsToken(userCtx: AuthenticatedUserContext): Promise<{
    token: string;
    expiresInSeconds: number;
  }> {
    const expiresInSeconds = 300;
    const token = await this.jwtService.signAsync(
      {
        sub: userCtx.userId,
        role: userCtx.role,
        org: userCtx.organizationId,
      } satisfies JwtAccessPayload,
      {
        secret: process.env.JWT_ACCESS_SECRET,
        expiresIn: `${expiresInSeconds}s`,
      },
    );
    return { token, expiresInSeconds };
  }

  private serializeUser(user: {
    id: string;
    email: string;
    role: UserRole;
    fullName: string;
    isActive: boolean;
    organizationId: string;
    emailVerifiedAt?: Date | null;
    onboardingCompletedAt?: Date | null;
    organization: { name: string };
    employee: {
      id: string;
      employeeCode: string;
      department: string;
      designation: string;
      dailyTargetMinutes: number;
      weeklyTargetMinutes: number;
      monitoringAcknowledgedAt: Date | null;
    } | null;
  }): AuthUser {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      isActive: user.isActive,
      organizationId: user.organizationId,
      organizationName: user.organization.name,
      employeeId: user.employee?.id ?? null,
      employeeCode: user.employee?.employeeCode ?? null,
      department: user.employee?.department ?? null,
      designation: user.employee?.designation ?? null,
      dailyTargetMinutes: user.employee?.dailyTargetMinutes ?? null,
      weeklyTargetMinutes: user.employee?.weeklyTargetMinutes ?? null,
      monitoringAcknowledgedAt: user.employee?.monitoringAcknowledgedAt?.toISOString() ?? null,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      onboardingCompletedAt: user.onboardingCompletedAt?.toISOString() ?? null,
    };
  }
}
