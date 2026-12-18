import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { EmployeeStatus, UserRole } from '@prisma/client';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export interface AuthenticatedUserContext {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  organizationId: string;
  organizationName: string;
  employeeId: string | null;
  employeeCode: string | null;
  department: string | null;
  designation: string | null;
  dailyTargetMinutes: number | null;
  weeklyTargetMinutes: number | null;
  monitoringAcknowledgedAt: Date | null;
  emailVerifiedAt: Date | null;
  onboardingCompletedAt: Date | null;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUserContext;
}

export interface JwtAccessPayload {
  sub: string;
  role: UserRole;
  org: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(req);
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    let payload: JwtAccessPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, {
        secret: process.env.JWT_ACCESS_SECRET,
      });
    } catch {
      throw new UnauthorizedException('Session expired or invalid token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        organization: { select: { id: true, name: true } },
        employee: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or unavailable');
    }

    if (user.role === UserRole.EMPLOYEE) {
      if (!user.employee || user.employee.status !== EmployeeStatus.ACTIVE) {
        throw new ForbiddenException('Employee account is inactive');
      }
    }

    (req as AuthenticatedRequest).user = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      organizationId: user.organizationId,
      organizationName: user.organization.name,
      employeeId: user.employeeId,
      employeeCode: user.employee?.employeeCode ?? null,
      department: user.employee?.department ?? null,
      designation: user.employee?.designation ?? null,
      dailyTargetMinutes: user.employee?.dailyTargetMinutes ?? null,
      weeklyTargetMinutes: user.employee?.weeklyTargetMinutes ?? null,
      monitoringAcknowledgedAt: user.employee?.monitoringAcknowledgedAt ?? null,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      onboardingCompletedAt: user.onboardingCompletedAt ?? null,
    };

    return true;
  }

  private extractToken(req: Request): string | null {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    const cookies = req.cookies as Record<string, string> | undefined;
    if (cookies?.tekzow_access) {
      return cookies.tekzow_access;
    }
    return null;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.user || !requiredRoles.includes(req.user.role)) {
      throw new ForbiddenException('Insufficient permissions for this resource');
    }
    return true;
  }
}
