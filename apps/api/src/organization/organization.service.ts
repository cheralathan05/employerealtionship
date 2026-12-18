import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, OpenBreakRecoveryPolicy } from '@prisma/client';
import { WS_EVENTS } from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { SmartRankingService } from '../workforce/smart-ranking.service';

@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly notificationsService: NotificationsService,
    private readonly smartRanking: SmartRankingService,
  ) {}

  async getSettings(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { settings: true },
    });
    if (!org || !org.settings) {
      throw new NotFoundException('Organization settings not found');
    }
    return {
      id: org.settings.id,
      organizationId: org.id,
      organizationName: org.name,
      timezone: org.settings.timezone,
      defaultDailyTargetMinutes: org.settings.defaultDailyTargetMinutes,
      defaultWeeklyTargetMinutes: org.settings.defaultWeeklyTargetMinutes,
      idleThresholdSeconds: org.settings.idleThresholdSeconds,
      activityBucketSeconds: org.settings.activityBucketSeconds,
      heartbeatIntervalSeconds: org.settings.heartbeatIntervalSeconds,
      dataRetentionDays: org.settings.dataRetentionDays,
      openBreakRecoveryPolicy: org.settings.openBreakRecoveryPolicy,
      notifyOnSyncFailure: org.settings.notifyOnSyncFailure,
      notifyOnIncompleteSession: org.settings.notifyOnIncompleteSession,
      notifyOnDeviceDisconnect: org.settings.notifyOnDeviceDisconnect,
    };
  }

  async updateSettings(
    organizationId: string,
    actorUserId: string,
    input: {
      organizationName?: string;
      timezone?: string;
      defaultDailyTargetMinutes?: number;
      defaultWeeklyTargetMinutes?: number;
      idleThresholdSeconds?: number;
      activityBucketSeconds?: number;
      heartbeatIntervalSeconds?: number;
      dataRetentionDays?: number;
      openBreakRecoveryPolicy?: OpenBreakRecoveryPolicy;
      notifyOnSyncFailure?: boolean;
      notifyOnIncompleteSession?: boolean;
      notifyOnDeviceDisconnect?: boolean;
    },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const current = await this.getSettings(organizationId);
    const { organizationName, ...settingsFields } = input;

    await this.prisma.$transaction(async (tx) => {
      if (organizationName) {
        await tx.organization.update({
          where: { id: organizationId },
          data: { name: organizationName },
        });
      }
      await tx.organizationSettings.update({
        where: { organizationId },
        data: settingsFields,
      });
    });

    await this.auditService.record({
      organizationId,
      actorUserId,
      action: 'ORGANIZATION_SETTINGS_UPDATED',
      entityType: 'organization_settings',
      entityId: current.id,
      details: { previous: current, updated: input },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.notificationsService.create({
      organizationId,
      type: NotificationType.SETTINGS_CHANGED,
      title: 'Organization settings updated',
      message: 'Working targets, timezone, or tracking intervals were updated.',
      entityType: 'organization_settings',
      entityId: current.id,
    });

    const next = await this.getSettings(organizationId);
    this.realtimeGateway.emitToOrg(organizationId, WS_EVENTS.SETTINGS_CHANGED, next);
    void this.smartRanking.recalculateAndBroadcast(organizationId, 'SETTINGS_UPDATED');
    return next;
  }

  async getOperationalHealth(organizationId: string) {
    const dbStart = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    const [
      openSessionsCount,
      interruptedSessionsCount,
      syncFailuresLast24h,
      syncSuccessLast24h,
      activeDevicesCount,
      staleDevicesCount,
    ] = await this.prisma.$transaction([
      this.prisma.workSession.count({
        where: { organizationId, clockOutAt: null },
      }),
      this.prisma.workSession.count({
        where: { organizationId, status: 'INTERRUPTED' },
      }),
      this.prisma.synchronizationBatch.count({
        where: {
          employee: { organizationId },
          status: 'FAILED',
          receivedAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) },
        },
      }),
      this.prisma.synchronizationBatch.count({
        where: {
          employee: { organizationId },
          status: 'ACKNOWLEDGED',
          receivedAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) },
        },
      }),
      this.prisma.device.count({
        where: { organizationId, isActive: true },
      }),
      this.prisma.device.count({
        where: {
          organizationId,
          isActive: true,
          lastSeenAt: { lt: new Date(Date.now() - 120 * 1000) },
        },
      }),
    ]);

    const emailStatus = this.emailService.getStatus();

    return {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      api: {
        status: 'online',
        uptimeSeconds: Math.floor(process.uptime()),
      },
      database: {
        status: 'connected',
        latencyMs: dbLatencyMs,
      },
      websocket: {
        status: 'online',
        connectedClients: this.realtimeGateway.getConnectedClientCount(),
      },
      email: emailStatus,
      synchronization: {
        acknowledgedLast24h: syncSuccessLast24h,
        failedLast24h: syncFailuresLast24h,
      },
      sessions: {
        openCount: openSessionsCount,
        interruptedCount: interruptedSessionsCount,
      },
      devices: {
        activeCount: activeDevicesCount,
        staleCount: staleDevicesCount,
      },
    };
  }
}
