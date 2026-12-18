import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';

export const MANAGEMENT_ROLES: UserRole[] = [
  UserRole.ADMIN,
  UserRole.HR_MANAGER,
  UserRole.TEAM_MANAGER,
];

export const ADMIN_HR_ROLES: UserRole[] = [UserRole.ADMIN, UserRole.HR_MANAGER];

@Injectable()
export class WorkforceScopeService {
  constructor(private readonly prisma: PrismaService) {}

  isManagement(role: UserRole): boolean {
    return role === UserRole.ADMIN || role === UserRole.HR_MANAGER || role === UserRole.TEAM_MANAGER;
  }

  isAdminOrHr(role: UserRole): boolean {
    return role === UserRole.ADMIN || role === UserRole.HR_MANAGER;
  }

  /**
   * Returns all employee IDs the current user is permitted to view/manage,
   * or null when the caller has full organization scope (ADMIN / HR_MANAGER).
   */
  async getAllowedEmployeeIds(user: AuthenticatedUserContext): Promise<string[] | null> {
    if (this.isAdminOrHr(user.role)) {
      return null;
    }

    if (user.role === UserRole.EMPLOYEE) {
      if (!user.employeeId) {
        throw new ForbiddenException('Employee profile is not attached to this account');
      }
      return [user.employeeId];
    }

    // TEAM_MANAGER: direct reports + members of managed teams + own employee profile
    if (!user.employeeId) {
      return [];
    }
    const rows = await this.prisma.employee.findMany({
      where: {
        organizationId: user.organizationId,
        OR: [
          { id: user.employeeId },
          { reportingManagerId: user.employeeId },
          { teamRef: { managerEmployeeId: user.employeeId } },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async assertCanAccessEmployee(
    user: AuthenticatedUserContext,
    targetEmployeeId: string,
  ): Promise<void> {
    const emp = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!emp) {
      throw new NotFoundException('Employee not found');
    }

    const allowed = await this.getAllowedEmployeeIds(user);
    if (allowed !== null && !allowed.includes(targetEmployeeId)) {
      throw new ForbiddenException('You do not have permission to access this employee record');
    }
  }

  async assertCanManageEmployee(
    user: AuthenticatedUserContext,
    targetEmployeeId: string,
  ): Promise<void> {
    if (!this.isManagement(user.role)) {
      throw new ForbiddenException('Management permission required');
    }
    await this.assertCanAccessEmployee(user, targetEmployeeId);
  }

  async getEmployeeWhereFilter(user: AuthenticatedUserContext, requestedEmployeeId?: string) {
    if (user.role === UserRole.EMPLOYEE) {
      if (!user.employeeId) {
        throw new ForbiddenException('Employee profile required');
      }
      return { organizationId: user.organizationId, employeeId: user.employeeId };
    }

    const allowed = await this.getAllowedEmployeeIds(user);
    if (requestedEmployeeId) {
      await this.assertCanAccessEmployee(user, requestedEmployeeId);
      return { organizationId: user.organizationId, employeeId: requestedEmployeeId };
    }

    if (allowed === null) {
      return { organizationId: user.organizationId };
    }

    return { organizationId: user.organizationId, employeeId: { in: allowed } };
  }
}
