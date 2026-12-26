import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';

export type LearningStatusValue = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

const VALID_STATUSES = new Set<LearningStatusValue>([
  'NOT_STARTED',
  'IN_PROGRESS',
  'COMPLETED',
]);

export interface LearningRow {
  id: string;
  organizationId: string;
  employeeId: string;
  skillName: string;
  skillKey: string;
  level: number;
  progress: number;
  startDate: Date;
  goal: string | null;
  description: string | null;
  status: LearningStatusValue;
  createdAt: Date;
  updatedAt: Date;
}

type DbDelegate = {
  employeeLearning: {
    findMany: (args: Record<string, unknown>) => Promise<LearningRow[]>;
    findFirst: (args: Record<string, unknown>) => Promise<LearningRow | null>;
    create: (args: Record<string, unknown>) => Promise<LearningRow>;
    update: (args: Record<string, unknown>) => Promise<LearningRow>;
    delete: (args: Record<string, unknown>) => Promise<LearningRow>;
  };
};

function normalizeSkillKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseStartDate(raw?: string): Date {
  if (!raw) {
    const now = new Date();
    return new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  }
  const key = raw.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    throw new BadRequestException('Start date must be in YYYY-MM-DD format');
  }
  const dt = new Date(`${key}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) {
    throw new BadRequestException('Invalid start date');
  }
  return dt;
}

function serializeLearning(row: LearningRow) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    employeeId: row.employeeId,
    skillName: row.skillName,
    level: row.level,
    progress: row.progress,
    startDate:
      typeof row.startDate === 'string'
        ? (row.startDate as string).slice(0, 10)
        : row.startDate.toISOString().slice(0, 10),
    goal: row.goal,
    description: row.description,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class LearningService {
  constructor(private readonly prisma: PrismaService) {}

  private db(): DbDelegate {
    return this.prisma as unknown as DbDelegate;
  }

  private requireEmployee(user: AuthenticatedUserContext): string {
    if (user.role !== UserRole.EMPLOYEE || !user.employeeId) {
      throw new ForbiddenException('Employee account is required');
    }
    return user.employeeId;
  }

  private normalizeLevel(level: unknown): number {
    const n = Number(level);
    if (!Number.isFinite(n) || n < 1 || n > 5) {
      throw new BadRequestException('Level must be between 1 and 5');
    }
    return Math.round(n);
  }

  private normalizeProgress(progress: unknown, status: LearningStatusValue): number {
    if (status === 'COMPLETED') return 100;
    const n = Number(progress ?? 0);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      throw new BadRequestException('Progress must be between 0 and 100');
    }
    return Math.round(n);
  }

  private normalizeStatus(raw: unknown): LearningStatusValue {
    const val = String(raw ?? 'IN_PROGRESS').toUpperCase() as LearningStatusValue;
    if (!VALID_STATUSES.has(val)) {
      throw new BadRequestException('Status must be NOT_STARTED, IN_PROGRESS, or COMPLETED');
    }
    return val;
  }

  // -------------------------------------------------------------------------
  // Employee self-service CRUD
  // -------------------------------------------------------------------------

  async getMyLearning(user: AuthenticatedUserContext) {
    const employeeId = this.requireEmployee(user);
    const rows = await this.db().employeeLearning.findMany({
      where: { organizationId: user.organizationId, employeeId },
      orderBy: [{ updatedAt: 'desc' }],
    });
    const items = rows.map(serializeLearning);
    const completed = items.filter((i) => i.status === 'COMPLETED').length;
    const inProgress = items.filter((i) => i.status === 'IN_PROGRESS').length;
    const notStarted = items.filter((i) => i.status === 'NOT_STARTED').length;
    const avgProgress =
      items.length > 0
        ? Math.round(items.reduce((sum, i) => sum + i.progress, 0) / items.length)
        : 0;

    return {
      summary: {
        totalSkills: items.length,
        completed,
        inProgress,
        notStarted,
        avgProgress,
      },
      items,
    };
  }

  async createMyLearning(
    user: AuthenticatedUserContext,
    body: {
      skillName: string;
      level?: number;
      progress?: number;
      startDate?: string;
      goal?: string | null;
      description?: string | null;
      status?: string;
    },
  ) {
    const employeeId = this.requireEmployee(user);
    const skillName = (body.skillName ?? '').trim();
    if (skillName.length < 1 || skillName.length > 120) {
      throw new BadRequestException('Technology / skill name is required');
    }
    const skillKey = normalizeSkillKey(skillName);

    const existing = await this.db().employeeLearning.findFirst({
      where: { employeeId, skillKey },
    });
    if (existing) {
      throw new ConflictException(
        `You already added "${existing.skillName}". Edit it instead to update your level or progress.`,
      );
    }

    const status = this.normalizeStatus(body.status);
    const level = this.normalizeLevel(body.level ?? 1);
    const progress = this.normalizeProgress(body.progress, status);
    const startDate = parseStartDate(body.startDate);

    const created = await this.db().employeeLearning.create({
      data: {
        organizationId: user.organizationId,
        employeeId,
        skillName,
        skillKey,
        level,
        progress,
        startDate,
        goal: body.goal?.trim().slice(0, 300) || null,
        description: body.description?.trim() || null,
        status,
      },
    });
    return serializeLearning(created);
  }

  async updateMyLearning(
    user: AuthenticatedUserContext,
    id: string,
    body: {
      skillName?: string;
      level?: number;
      progress?: number;
      startDate?: string;
      goal?: string | null;
      description?: string | null;
      status?: string;
    },
  ) {
    const employeeId = this.requireEmployee(user);
    const existing = await this.db().employeeLearning.findFirst({
      where: { id, organizationId: user.organizationId, employeeId },
    });
    if (!existing) {
      throw new NotFoundException('Learning record not found');
    }

    const data: Record<string, unknown> = {};
    if (body.skillName !== undefined) {
      const skillName = body.skillName.trim();
      if (skillName.length < 1 || skillName.length > 120) {
        throw new BadRequestException('Technology / skill name is required');
      }
      const skillKey = normalizeSkillKey(skillName);
      if (skillKey !== existing.skillKey) {
        const dup = await this.db().employeeLearning.findFirst({
          where: { employeeId, skillKey },
        });
        if (dup) {
          throw new ConflictException(`You already have a record for "${dup.skillName}"`);
        }
      }
      data.skillName = skillName;
      data.skillKey = skillKey;
    }

    const nextStatus =
      body.status !== undefined ? this.normalizeStatus(body.status) : existing.status;
    if (body.status !== undefined) data.status = nextStatus;
    if (body.level !== undefined) data.level = this.normalizeLevel(body.level);
    if (body.progress !== undefined || body.status === 'COMPLETED') {
      data.progress = this.normalizeProgress(body.progress ?? existing.progress, nextStatus);
    }
    if (body.startDate !== undefined) data.startDate = parseStartDate(body.startDate);
    if (body.goal !== undefined) data.goal = body.goal?.trim().slice(0, 300) || null;
    if (body.description !== undefined) data.description = body.description?.trim() || null;

    const updated = await this.db().employeeLearning.update({
      where: { id },
      data,
    });
    return serializeLearning(updated);
  }

  async deleteMyLearning(user: AuthenticatedUserContext, id: string) {
    const employeeId = this.requireEmployee(user);
    const existing = await this.db().employeeLearning.findFirst({
      where: { id, organizationId: user.organizationId, employeeId },
    });
    if (!existing) {
      throw new NotFoundException('Learning record not found');
    }
    await this.db().employeeLearning.delete({ where: { id } });
    return { deleted: true, id };
  }

  // -------------------------------------------------------------------------
  // Admin Learning Center Dashboard & Analytics
  // -------------------------------------------------------------------------

  async getAdminLearningDashboard(
    organizationId: string,
    filters: {
      search?: string;
      department?: string;
      employeeId?: string;
      skill?: string;
      level?: string;
      status?: string;
      sort?: string;
    },
  ) {
    const [allRows, employees] = await Promise.all([
      this.db().employeeLearning.findMany({
        where: { organizationId },
        orderBy: [{ updatedAt: 'desc' }],
      }),
      this.prisma.employee.findMany({
        where: { organizationId },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          email: true,
          department: true,
          designation: true,
        },
        orderBy: { fullName: 'asc' },
      }),
    ]);

    const empMap = new Map(employees.map((e) => [e.id, e]));

    // Org-wide analytics computed from all database records
    const techCounts = new Map<string, { skillName: string; count: number; employees: Set<string> }>();
    const levelCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const uniqueLearningEmployees = new Set<string>();
    let completedSkills = 0;
    let ongoingSkills = 0;
    let notStartedSkills = 0;

    for (const row of allRows) {
      uniqueLearningEmployees.add(row.employeeId);
      if (row.status === 'COMPLETED') completedSkills += 1;
      else if (row.status === 'IN_PROGRESS') ongoingSkills += 1;
      else notStartedSkills += 1;

      const lvl = Math.min(5, Math.max(1, row.level));
      levelCounts[lvl] = (levelCounts[lvl] ?? 0) + 1;

      const entry = techCounts.get(row.skillKey) ?? {
        skillName: row.skillName,
        count: 0,
        employees: new Set<string>(),
      };
      entry.count += 1;
      entry.employees.add(row.employeeId);
      techCounts.set(row.skillKey, entry);
    }

    const topTechnologies = Array.from(techCounts.values())
      .map((t) => ({ skillName: t.skillName, employeeCount: t.employees.size, count: t.count }))
      .sort((a, b) => b.employeeCount - a.employeeCount || a.skillName.localeCompare(b.skillName));

    const countForSkill = (key: string) => techCounts.get(key)?.employees.size ?? 0;

    // Apply filters
    const search = (filters.search ?? '').trim().toLowerCase();
    const dept = (filters.department ?? '').trim().toLowerCase();
    const skillFilter = (filters.skill ?? '').trim().toLowerCase();
    const levelFilter = filters.level && filters.level !== 'ALL' ? Number(filters.level) : null;
    const statusFilter =
      filters.status && filters.status !== 'ALL' ? filters.status.toUpperCase() : null;

    const filteredRows = allRows.filter((row) => {
      const emp = empMap.get(row.employeeId);
      if (!emp) return false;
      if (filters.employeeId && row.employeeId !== filters.employeeId) return false;
      if (dept && dept !== 'all' && emp.department.toLowerCase() !== dept) return false;
      if (skillFilter && skillFilter !== 'all' && row.skillKey !== skillFilter) return false;
      if (levelFilter && row.level !== levelFilter) return false;
      if (statusFilter && row.status !== statusFilter) return false;
      if (search) {
        const hay =
          `${emp.fullName} ${emp.employeeCode} ${emp.department} ${emp.designation} ${row.skillName} ${row.goal ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    // Group filtered rows by employee
    const grouped = new Map<
      string,
      {
        employee: {
          id: string;
          employeeCode: string;
          fullName: string;
          email: string;
          department: string;
          designation: string;
        };
        skills: ReturnType<typeof serializeLearning>[];
        completedCount: number;
        ongoingCount: number;
        avgProgress: number;
        lastUpdatedAt: string;
      }
    >();

    for (const row of filteredRows) {
      const emp = empMap.get(row.employeeId);
      if (!emp) continue;
      const serialized = serializeLearning(row);
      const existing = grouped.get(emp.id);
      if (!existing) {
        grouped.set(emp.id, {
          employee: emp,
          skills: [serialized],
          completedCount: serialized.status === 'COMPLETED' ? 1 : 0,
          ongoingCount: serialized.status === 'IN_PROGRESS' ? 1 : 0,
          avgProgress: serialized.progress,
          lastUpdatedAt: serialized.updatedAt,
        });
      } else {
        existing.skills.push(serialized);
        if (serialized.status === 'COMPLETED') existing.completedCount += 1;
        if (serialized.status === 'IN_PROGRESS') existing.ongoingCount += 1;
        if (serialized.updatedAt > existing.lastUpdatedAt) {
          existing.lastUpdatedAt = serialized.updatedAt;
        }
      }
    }

    const employeeProfiles = Array.from(grouped.values()).map((g) => ({
      ...g,
      avgProgress:
        g.skills.length > 0
          ? Math.round(g.skills.reduce((s, sk) => s + sk.progress, 0) / g.skills.length)
          : 0,
    }));

    const sort = filters.sort ?? 'recent';
    employeeProfiles.sort((a, b) => {
      if (sort === 'skills') return b.skills.length - a.skills.length;
      if (sort === 'progress') return b.avgProgress - a.avgProgress;
      return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
    });

    const departments = Array.from(new Set(employees.map((e) => e.department))).sort();

    return {
      analytics: {
        totalEmployeesLearning: uniqueLearningEmployees.size,
        totalSkills: allRows.length,
        completedSkills,
        ongoingSkills,
        notStartedSkills,
        javaEmployees: countForSkill('java'),
        pythonEmployees: countForSkill('python'),
        reactEmployees: countForSkill('react'),
        topTechnologies: topTechnologies.slice(0, 12),
        levelDistribution: [1, 2, 3, 4, 5].map((level) => ({
          level,
          count: levelCounts[level] ?? 0,
        })),
      },
      availableSkills: topTechnologies.map((t) => t.skillName),
      departments,
      employeesList: employees,
      employees: employeeProfiles,
    };
  }
}
