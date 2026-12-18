import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SmartRankingService } from './smart-ranking.service';
import { WorkforceScopeService } from './workforce-scope.service';

@Injectable()
export class RelationshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly scope: WorkforceScopeService,
    private readonly smartRanking: SmartRankingService,
  ) {}

  async listDepartments(organizationId: string) {
    return this.prisma.department.findMany({
      where: { organizationId },
      include: {
        leadEmployee: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
        _count: { select: { teams: true, employees: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createDepartment(
    user: AuthenticatedUserContext,
    input: {
      name: string;
      code: string;
      description?: string | null;
      leadEmployeeId?: string | null;
    },
  ) {
    const dept = await this.prisma.department.create({
      data: {
        organizationId: user.organizationId,
        name: input.name,
        code: input.code.toUpperCase(),
        description: input.description ?? null,
        leadEmployeeId: input.leadEmployeeId ?? null,
      },
    });
    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'DEPARTMENT_CREATED',
      entityType: 'Department',
      entityId: dept.id,
      details: { name: dept.name, code: dept.code },
    });
    return dept;
  }

  async listTeams(user: AuthenticatedUserContext) {
    const where =
      user.role === UserRole.TEAM_MANAGER && user.employeeId
        ? {
            organizationId: user.organizationId,
            OR: [
              { managerEmployeeId: user.employeeId },
              { members: { some: { id: user.employeeId } } },
            ],
          }
        : user.role === UserRole.EMPLOYEE && user.employeeId
          ? {
              organizationId: user.organizationId,
              members: { some: { id: user.employeeId } },
            }
          : { organizationId: user.organizationId };

    return this.prisma.team.findMany({
      where,
      include: {
        department: { select: { id: true, name: true, code: true } },
        manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
        members: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            designation: true,
            department: true,
            status: true,
          },
          orderBy: { fullName: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createTeam(
    user: AuthenticatedUserContext,
    input: {
      name: string;
      departmentId?: string | null;
      description?: string | null;
      objectives?: string | null;
      managerEmployeeId?: string | null;
      memberEmployeeIds?: string[];
    },
  ) {
    const cleanName = input.name.trim();
    const existingName = await this.prisma.team.findFirst({
      where: {
        organizationId: user.organizationId,
        name: { equals: cleanName, mode: 'insensitive' },
      },
    });
    if (existingName) {
      throw new ConflictException(`A team named "${cleanName}" already exists`);
    }

    const memberIds = Array.from(new Set(input.memberEmployeeIds ?? []));
    if (input.memberEmployeeIds !== undefined && (memberIds.length < 2 || memberIds.length > 4)) {
      throw new BadRequestException('A team must have between 2 and 4 assigned employees');
    }

    const validMembers = memberIds.length
      ? await this.prisma.employee.findMany({
          where: { organizationId: user.organizationId, id: { in: memberIds } },
          include: { user: { select: { id: true } } },
        })
      : [];

    if (memberIds.length > 0 && validMembers.length !== memberIds.length) {
      throw new NotFoundException('One or more selected employees do not belong to this organization');
    }

    const team = await this.prisma.$transaction(async (tx) => {
      const created = await tx.team.create({
        data: {
          organizationId: user.organizationId,
          name: cleanName,
          departmentId: input.departmentId ?? null,
          description: input.description ?? null,
          objectives: input.objectives ?? null,
          managerEmployeeId: input.managerEmployeeId ?? null,
        },
      });

      if (memberIds.length > 0) {
        await tx.employee.updateMany({
          where: { organizationId: user.organizationId, id: { in: memberIds } },
          data: {
            teamId: created.id,
            ...(input.departmentId ? { departmentId: input.departmentId } : {}),
            ...(input.managerEmployeeId ? { reportingManagerId: input.managerEmployeeId } : {}),
          },
        });

        for (const emp of validMembers) {
          await tx.employeeRelationshipHistory.create({
            data: {
              organizationId: user.organizationId,
              employeeId: emp.id,
              previousManagerId: emp.reportingManagerId,
              newManagerId: input.managerEmployeeId ?? emp.reportingManagerId,
              previousTeamId: emp.teamId,
              newTeamId: created.id,
              previousDepartment: emp.department,
              newDepartment: emp.department,
              changedByUserId: user.userId,
              reason: `Assigned to team ${created.name}`,
            },
          });
        }
      }

      return tx.team.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          department: { select: { id: true, name: true, code: true } },
          manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
          members: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              designation: true,
              department: true,
              status: true,
            },
            orderBy: { fullName: 'asc' },
          },
        },
      });
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'TEAM_CREATED',
      entityType: 'Team',
      entityId: team.id,
      details: {
        name: team.name,
        managerEmployeeId: team.managerEmployeeId,
        memberCount: memberIds.length,
        memberEmployeeIds: memberIds,
      },
    });

    for (const emp of validMembers) {
      if (emp.user?.id) {
        await this.notifications.create({
          organizationId: user.organizationId,
          recipientUserId: emp.user.id,
          type: 'SETTINGS_CHANGED',
          title: `Assigned to ${team.name}`,
          message: `You were assigned to team ${team.name} (${memberIds.length} members). Team productivity is combined in real time.`,
          entityType: 'Team',
          entityId: team.id,
        });
      }
    }

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'TEAM_CREATED');

    return team;
  }

  async updateTeamMembers(
    user: AuthenticatedUserContext,
    teamId: string,
    input: {
      name?: string;
      objectives?: string | null;
      managerEmployeeId?: string | null;
      memberEmployeeIds: string[];
    },
  ) {
    if (!this.scope.isAdminOrHr(user.role)) {
      throw new ForbiddenException('Only ADMIN or HR_MANAGER can update team roster');
    }

    const existingTeam = await this.prisma.team.findFirst({
      where: { id: teamId, organizationId: user.organizationId },
      include: { members: true },
    });
    if (!existingTeam) {
      throw new NotFoundException('Team not found');
    }

    const memberIds = Array.from(new Set(input.memberEmployeeIds));
    if (memberIds.length < 2 || memberIds.length > 4) {
      throw new BadRequestException('A team must have between 2 and 4 assigned employees');
    }

    const targetMembers = await this.prisma.employee.findMany({
      where: { organizationId: user.organizationId, id: { in: memberIds } },
    });
    if (targetMembers.length !== memberIds.length) {
      throw new NotFoundException('One or more selected employees not found');
    }

    const cleanName = input.name?.trim();
    if (cleanName && cleanName.toLowerCase() !== existingTeam.name.toLowerCase()) {
      const dup = await this.prisma.team.findFirst({
        where: {
          organizationId: user.organizationId,
          id: { not: teamId },
          name: { equals: cleanName, mode: 'insensitive' },
        },
      });
      if (dup) {
        throw new ConflictException(`A team named "${cleanName}" already exists`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.team.update({
        where: { id: teamId },
        data: {
          ...(cleanName ? { name: cleanName } : {}),
          ...(input.objectives !== undefined ? { objectives: input.objectives } : {}),
          ...(input.managerEmployeeId !== undefined ? { managerEmployeeId: input.managerEmployeeId } : {}),
        },
      });

      const removedIds = existingTeam.members
        .map((m) => m.id)
        .filter((id) => !memberIds.includes(id));

      if (removedIds.length > 0) {
        await tx.employee.updateMany({
          where: { id: { in: removedIds }, teamId },
          data: { teamId: null },
        });
      }

      await tx.employee.updateMany({
        where: { id: { in: memberIds }, organizationId: user.organizationId },
        data: { teamId },
      });

      return tx.team.findUniqueOrThrow({
        where: { id: teamId },
        include: {
          department: { select: { id: true, name: true, code: true } },
          manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
          members: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              designation: true,
              department: true,
              status: true,
            },
            orderBy: { fullName: 'asc' },
          },
        },
      });
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'TEAM_MEMBERS_UPDATED',
      entityType: 'Team',
      entityId: teamId,
      details: { name: updated.name, memberEmployeeIds: memberIds },
    });

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'TEAM_UPDATED');

    return updated;
  }

  async updateEmployeeRelationship(
    user: AuthenticatedUserContext,
    employeeId: string,
    input: {
      reportingManagerId?: string | null;
      teamId?: string | null;
      departmentId?: string | null;
      responsibilities?: string | null;
      reason?: string;
    },
  ) {
    if (!this.scope.isAdminOrHr(user.role)) {
      throw new ForbiddenException('Only ADMIN or HR_MANAGER can reassign reporting relationships');
    }

    const existing = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId: user.organizationId },
      include: { user: { select: { id: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Employee not found');
    }

    if (input.reportingManagerId === employeeId) {
      throw new ForbiddenException('Employee cannot report to themselves');
    }

    if (input.reportingManagerId) {
      const mgr = await this.prisma.employee.findFirst({
        where: { id: input.reportingManagerId, organizationId: user.organizationId },
      });
      if (!mgr) {
        throw new NotFoundException('Reporting manager not found in organization');
      }
    }

    let nextDeptName = existing.department;
    if (input.departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: input.departmentId, organizationId: user.organizationId },
      });
      if (!dept) {
        throw new NotFoundException('Department not found');
      }
      nextDeptName = dept.name;
    }

    if (input.teamId && input.teamId !== existing.teamId) {
      const team = await this.prisma.team.findFirst({
        where: { id: input.teamId, organizationId: user.organizationId },
        include: { members: { select: { id: true } } },
      });
      if (!team) {
        throw new NotFoundException('Team not found');
      }
      if (team.members.length >= 4) {
        throw new BadRequestException(`Team "${team.name}" already has the maximum of 4 assigned members`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employeeId },
        data: {
          reportingManagerId:
            input.reportingManagerId !== undefined
              ? input.reportingManagerId
              : existing.reportingManagerId,
          teamId: input.teamId !== undefined ? input.teamId : existing.teamId,
          departmentId:
            input.departmentId !== undefined ? input.departmentId : existing.departmentId,
          department: nextDeptName,
          responsibilities:
            input.responsibilities !== undefined
              ? input.responsibilities
              : existing.responsibilities,
        },
        include: {
          reportingManager: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
          teamRef: { select: { id: true, name: true, objectives: true } },
          departmentRef: { select: { id: true, name: true, code: true } },
        },
      });

      await tx.employeeRelationshipHistory.create({
        data: {
          organizationId: user.organizationId,
          employeeId,
          previousManagerId: existing.reportingManagerId,
          newManagerId: emp.reportingManagerId,
          previousTeamId: existing.teamId,
          newTeamId: emp.teamId,
          previousDepartment: existing.department,
          newDepartment: emp.department,
          changedByUserId: user.userId,
          reason: input.reason ?? 'Administrative organization alignment',
        },
      });

      return emp;
    });

    await this.audit.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'EMPLOYEE_RELATIONSHIP_UPDATED',
      entityType: 'Employee',
      entityId: employeeId,
      details: {
        previousManagerId: existing.reportingManagerId,
        newManagerId: updated.reportingManagerId,
        previousTeamId: existing.teamId,
        newTeamId: updated.teamId,
        reason: input.reason ?? 'Administrative organization alignment',
      },
    });

    if (existing.user?.id) {
      await this.notifications.create({
        organizationId: user.organizationId,
        recipientUserId: existing.user.id,
        type: 'SETTINGS_CHANGED',
        title: 'Reporting & Team Profile Updated',
        message: `Your reporting alignment or responsibilities were updated (${updated.department}).`,
        entityType: 'Employee',
        entityId: employeeId,
      });
    }

    void this.smartRanking.recalculateAndBroadcast(user.organizationId, 'TEAM_ALIGNMENT_UPDATED');

    return updated;
  }

  async getRelationshipProfile(user: AuthenticatedUserContext, employeeId: string) {
    await this.scope.assertCanAccessEmployee(user, employeeId);

    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId: user.organizationId },
      include: {
        departmentRef: { select: { id: true, name: true, code: true } },
        teamRef: {
          include: {
            manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } },
            members: {
              select: { id: true, employeeCode: true, fullName: true, designation: true },
              orderBy: { fullName: 'asc' },
            },
          },
        },
        reportingManager: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            email: true,
            designation: true,
            department: true,
          },
        },
        directReports: {
          select: { id: true, employeeCode: true, fullName: true, designation: true, status: true },
        },
      },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const history = await this.prisma.employeeRelationshipHistory.findMany({
      where: { organizationId: user.organizationId, employeeId },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    return { employee, history };
  }
}
