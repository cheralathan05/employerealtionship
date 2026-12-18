import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DataQualityIssueType,
  DataQualitySeverity,
  DataQualityStatus,
  Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DataQualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async recordIssueIfMissing(params: {
    organizationId: string;
    employeeId?: string | null;
    sessionId?: string | null;
    deviceId?: string | null;
    issueType: DataQualityIssueType;
    severity: DataQualitySeverity;
    title: string;
    explanation: string;
    recommendedAction: string;
  }) {
    if (params.sessionId) {
      const existing = await this.prisma.dataQualityIssue.findFirst({
        where: {
          organizationId: params.organizationId,
          sessionId: params.sessionId,
          issueType: params.issueType,
          status: { not: DataQualityStatus.RESOLVED },
        },
      });
      if (existing) return existing;
    }

    return this.prisma.dataQualityIssue.create({
      data: {
        organizationId: params.organizationId,
        employeeId: params.employeeId ?? null,
        sessionId: params.sessionId ?? null,
        deviceId: params.deviceId ?? null,
        issueType: params.issueType,
        severity: params.severity,
        status: DataQualityStatus.OPEN,
        title: params.title,
        explanation: params.explanation,
        recommendedAction: params.recommendedAction,
      },
    });
  }

  async scanOrganization(organizationId: string) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const hbInterval = settings?.heartbeatIntervalSeconds ?? 30;
    const staleCutoff = new Date(Date.now() - hbInterval * 4 * 1000);

    const [staleOpenSessions, flaggedSessions, failedBatches] = await this.prisma.$transaction([
      this.prisma.workSession.findMany({
        where: {
          organizationId,
          clockOutAt: null,
          lastHeartbeatAt: { lt: staleCutoff },
        },
        include: { employee: true },
      }),
      this.prisma.workSession.findMany({
        where: {
          organizationId,
          OR: [{ hasDataQualityWarning: true }, { unclassifiedSeconds: { gt: 0 } }],
        },
        include: { employee: true },
        take: 100,
      }),
      this.prisma.synchronizationBatch.findMany({
        where: { employee: { organizationId }, status: 'FAILED' },
        include: { employee: true },
        take: 50,
      }),
    ]);

    let createdCount = 0;

    for (const s of staleOpenSessions) {
      const before = await this.prisma.dataQualityIssue.findFirst({
        where: {
          organizationId,
          sessionId: s.id,
          issueType: DataQualityIssueType.HEARTBEAT_GAP,
          status: { not: DataQualityStatus.RESOLVED },
        },
      });
      if (!before) {
        await this.recordIssueIfMissing({
          organizationId,
          employeeId: s.employeeId,
          sessionId: s.id,
          deviceId: s.deviceId,
          issueType: DataQualityIssueType.HEARTBEAT_GAP,
          severity: DataQualitySeverity.HIGH,
          title: `Stale heartbeat for ${s.employee.fullName}`,
          explanation: `Open session has not received a desktop heartbeat since ${s.lastHeartbeatAt?.toISOString() ?? 'clock-in'}.`,
          recommendedAction:
            'Verify employee connectivity or review session for incomplete clock-out recovery.',
        });
        createdCount += 1;
      }
    }

    for (const s of flaggedSessions) {
      for (const flag of s.dataQualityFlags) {
        const mappedType = this.mapFlagToIssueType(flag);
        if (!mappedType) continue;
        const existing = await this.prisma.dataQualityIssue.findFirst({
          where: {
            organizationId,
            sessionId: s.id,
            issueType: mappedType,
            status: { not: DataQualityStatus.RESOLVED },
          },
        });
        if (!existing) {
          await this.recordIssueIfMissing({
            organizationId,
            employeeId: s.employeeId,
            sessionId: s.id,
            deviceId: s.deviceId,
            issueType: mappedType,
            severity:
              mappedType === DataQualityIssueType.OPEN_BREAK_RECOVERED ||
              mappedType === DataQualityIssueType.PERMISSION_LOST
                ? DataQualitySeverity.MEDIUM
                : DataQualitySeverity.LOW,
            title: `${mappedType.replace(/_/g, ' ')} — ${s.employee.fullName}`,
            explanation: `Session starting ${s.clockInAt.toISOString()} recorded data-quality flag ${flag}.`,
            recommendedAction:
              'Inspect session timeline and apply an audited correction only if timestamps require adjustment.',
          });
          createdCount += 1;
        }
      }
    }

    for (const b of failedBatches) {
      const existing = await this.prisma.dataQualityIssue.findFirst({
        where: {
          organizationId,
          employeeId: b.employeeId,
          sessionId: b.sessionId,
          issueType: DataQualityIssueType.SYNC_FAILURE,
          status: { not: DataQualityStatus.RESOLVED },
        },
      });
      if (!existing) {
        await this.recordIssueIfMissing({
          organizationId,
          employeeId: b.employeeId,
          sessionId: b.sessionId,
          deviceId: b.deviceId,
          issueType: DataQualityIssueType.SYNC_FAILURE,
          severity: DataQualitySeverity.HIGH,
          title: `Sync failure — ${b.employee.fullName}`,
          explanation: b.errorMessage ?? `Batch ${b.batchId} failed server validation.`,
          recommendedAction:
            'Verify device authorization status and ask the desktop client to resynchronize.',
        });
        createdCount += 1;
      }
    }

    return { scanned: true, createdCount };
  }

  async listIssues(
    organizationId: string,
    query: {
      status?: DataQualityStatus;
      severity?: DataQualitySeverity;
      issueType?: DataQualityIssueType;
      employeeId?: string;
    },
  ) {
    const where: Prisma.DataQualityIssueWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.severity ? { severity: query.severity } : {}),
      ...(query.issueType ? { issueType: query.issueType } : {}),
      ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    };

    const [items, openCount, highCount, resolvedCount] = await this.prisma.$transaction([
      this.prisma.dataQualityIssue.findMany({
        where,
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
          session: { select: { id: true, clockInAt: true, clockOutAt: true, status: true } },
          resolvedBy: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: [{ status: 'asc' }, { detectedAt: 'desc' }],
        take: 100,
      }),
      this.prisma.dataQualityIssue.count({
        where: { organizationId, status: DataQualityStatus.OPEN },
      }),
      this.prisma.dataQualityIssue.count({
        where: {
          organizationId,
          status: { not: DataQualityStatus.RESOLVED },
          severity: DataQualitySeverity.HIGH,
        },
      }),
      this.prisma.dataQualityIssue.count({
        where: { organizationId, status: DataQualityStatus.RESOLVED },
      }),
    ]);

    return {
      items,
      summary: { openCount, highCount, resolvedCount },
    };
  }

  async getIssueById(id: string, organizationId: string) {
    const issue = await this.prisma.dataQualityIssue.findFirst({
      where: { id, organizationId },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true, department: true } },
        session: {
          include: {
            breaks: true,
            corrections: true,
          },
        },
        resolvedBy: { select: { id: true, fullName: true, email: true } },
      },
    });
    if (!issue) {
      throw new NotFoundException('Data-quality issue not found');
    }
    return issue;
  }

  async resolveIssue(
    id: string,
    actor: AuthenticatedUserContext,
    input: { status: 'ACKNOWLEDGED' | 'RESOLVED'; resolutionNote: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const issue = await this.prisma.dataQualityIssue.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!issue) {
      throw new NotFoundException('Data-quality issue not found');
    }
    if (issue.status === DataQualityStatus.RESOLVED) {
      throw new BadRequestException('Issue is already resolved');
    }

    const nextStatus =
      input.status === 'ACKNOWLEDGED'
        ? DataQualityStatus.ACKNOWLEDGED
        : DataQualityStatus.RESOLVED;

    const updated = await this.prisma.dataQualityIssue.update({
      where: { id },
      data: {
        status: nextStatus,
        resolutionNote: input.resolutionNote,
        resolvedByUserId: actor.userId,
        resolvedAt: nextStatus === DataQualityStatus.RESOLVED ? new Date() : null,
      },
      include: {
        employee: { select: { id: true, fullName: true, employeeCode: true } },
        resolvedBy: { select: { id: true, fullName: true, email: true } },
      },
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: 'DATA_QUALITY_ISSUE_UPDATED',
      entityType: 'data_quality_issue',
      entityId: id,
      details: { status: nextStatus, resolutionNote: input.resolutionNote },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return updated;
  }

  private mapFlagToIssueType(flag: string): DataQualityIssueType | null {
    if (flag === 'OPEN_BREAK_RECOVERED') return DataQualityIssueType.OPEN_BREAK_RECOVERED;
    if (flag === 'HEARTBEAT_GAP') return DataQualityIssueType.HEARTBEAT_GAP;
    if (flag === 'PERMISSION_LOST') return DataQualityIssueType.PERMISSION_LOST;
    if (flag === 'DEVICE_LOCKED') return DataQualityIssueType.DEVICE_LOCKED;
    if (flag === 'UNCLASSIFIED_INTERVAL') return DataQualityIssueType.UNCLASSIFIED_INTERVAL;
    if (flag === 'CLIENT_CLOCK_DRIFT') return DataQualityIssueType.CLIENT_CLOCK_DRIFT;
    if (flag === 'SYSTEM_SUSPENDED') return DataQualityIssueType.SYSTEM_SUSPENDED;
    if (flag === 'LOW_BATTERY') return DataQualityIssueType.LOW_BATTERY;
    return null;
  }
}
