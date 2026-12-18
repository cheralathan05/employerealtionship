import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { WS_EVENTS } from '@tekzow/shared';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';
import { DevicesService } from './devices.service';

@Injectable()
export class HardwareTelemetryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devicesService: DevicesService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  private async verifyReadableDevice(deviceId: string, user: AuthenticatedUserContext) {
    const device = await this.prisma.device.findFirst({
      where: { id: deviceId, organizationId: user.organizationId },
      include: {
        employee: {
          select: { id: true, fullName: true, employeeCode: true, department: true },
        },
      },
    });
    if (!device) throw new NotFoundException('Device not found');
    if (user.role === UserRole.EMPLOYEE && device.employeeId !== user.employeeId) {
      throw new ForbiddenException('You cannot access another employee device');
    }
    return device;
  }

  private async verifyWritableEmployeeDevice(
    deviceId: string,
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
  ) {
    if (user.role !== UserRole.EMPLOYEE || !user.employeeId) {
      throw new ForbiddenException('Only authenticated employees can submit device telemetry');
    }
    if (deviceCredential) {
      return this.devicesService.verifyActiveDeviceCredential(
        user.employeeId,
        deviceId,
        deviceCredential,
      );
    }
    const dev = await this.prisma.device.findFirst({
      where: {
        id: deviceId,
        employeeId: user.employeeId,
        isActive: true,
        revokedAt: null,
      },
    });
    if (!dev) throw new ForbiddenException('Active employee device ownership required');
    return dev;
  }

  async upsertInventory(
    deviceId: string,
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: {
      hostname: string;
      manufacturer?: string | null;
      model?: string | null;
      windowsEdition?: string | null;
      windowsVersion?: string | null;
      windowsBuild?: string | null;
      architecture: string;
      cpuManufacturer?: string | null;
      cpuModel?: string | null;
      cpuCores?: number | null;
      logicalProcessors: number;
      ramTotalMb?: number | null;
      displayCount: number;
      primaryResolution?: string | null;
      refreshRateHz?: number | null;
      batteryPresent?: boolean | null;
      batteryHealthPct?: number | null;
      networkAdapters?: Array<{ name: string; type: string; status: string }> | null;
      activeInterface?: string | null;
      bootTimeAt?: string | null;
      appVersion?: string | null;
      source: string;
    },
  ) {
    await this.verifyWritableEmployeeDevice(deviceId, user, deviceCredential);

    const payload = {
      hostname: input.hostname,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      windowsEdition: input.windowsEdition ?? null,
      windowsVersion: input.windowsVersion ?? null,
      windowsBuild: input.windowsBuild ?? null,
      architecture: input.architecture,
      cpuManufacturer: input.cpuManufacturer ?? null,
      cpuModel: input.cpuModel ?? null,
      cpuCores: input.cpuCores ?? null,
      logicalProcessors: input.logicalProcessors,
      ramTotalMb: input.ramTotalMb ?? null,
      displayCount: input.displayCount,
      primaryResolution: input.primaryResolution ?? null,
      refreshRateHz: input.refreshRateHz ?? null,
      batteryPresent: input.batteryPresent ?? null,
      batteryHealthPct: input.batteryHealthPct ?? null,
      networkAdapters: (input.networkAdapters ?? []) as unknown as Prisma.InputJsonValue,
      activeInterface: input.activeInterface ?? null,
      bootTimeAt: input.bootTimeAt ? new Date(input.bootTimeAt) : null,
      appVersion: input.appVersion ?? null,
      source: input.source,
    };

    const inventory = await this.prisma.deviceHardwareInventory.upsert({
      where: { deviceId },
      update: payload,
      create: {
        deviceId,
        ...payload,
      },
    });

    await this.prisma.device.update({
      where: { id: deviceId },
      data: {
        lastSeenAt: new Date(),
        monitorCount: input.displayCount,
        ...(input.windowsVersion ? { osVersion: `${input.windowsVersion}${input.windowsBuild ? ` (${input.windowsBuild})` : ''}` } : {}),
        ...(input.appVersion ? { appVersion: input.appVersion } : {}),
      },
    });

    return inventory;
  }

  async getInventory(deviceId: string, user: AuthenticatedUserContext) {
    await this.verifyReadableDevice(deviceId, user);
    return this.prisma.deviceHardwareInventory.findUnique({ where: { deviceId } });
  }

  async recordTelemetry(
    deviceId: string,
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: {
      sessionId?: string | null;
      cpuUsagePct?: number | null;
      ramTotalMb?: number | null;
      ramAvailableMb?: number | null;
      ramUsedMb?: number | null;
      ramUsagePct?: number | null;
      systemUptimeSeconds?: number | null;
      batteryPresent?: boolean | null;
      batteryPercent?: number | null;
      batteryHealthPct?: number | null;
      isCharging?: boolean | null;
      acConnected?: boolean | null;
      powerStatus: string;
      remainingBatteryMin?: number | null;
      displayCount: number;
      primaryResolution?: string | null;
      refreshRateHz?: number | null;
      isDisplaySleeping: boolean;
      isScreenLocked: boolean;
      networkConnected: boolean;
      internetReachable: boolean;
      activeInterface?: string | null;
      connectionType: string;
      backendLatencyMs?: number | null;
      clockDriftMs: number;
      timezoneName?: string | null;
      activeAppName?: string | null;
      status: string;
      source: string;
      collectedAt: string;
    },
  ) {
    const dev = await this.verifyWritableEmployeeDevice(deviceId, user, deviceCredential);

    let verifiedSessionId: string | null = null;
    if (input.sessionId) {
      const sess = await this.prisma.workSession.findFirst({
        where: { id: input.sessionId, employeeId: dev.employeeId },
      });
      if (!sess) throw new ForbiddenException('Session does not belong to employee');
      verifiedSessionId = sess.id;
    }

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.deviceTelemetry.create({
        data: {
          deviceId,
          sessionId: verifiedSessionId,
          cpuUsagePct: input.cpuUsagePct ?? null,
          ramTotalMb: input.ramTotalMb ?? null,
          ramAvailableMb: input.ramAvailableMb ?? null,
          ramUsedMb: input.ramUsedMb ?? null,
          ramUsagePct: input.ramUsagePct ?? null,
          systemUptimeSeconds: input.systemUptimeSeconds ?? null,
          batteryPresent: input.batteryPresent ?? null,
          batteryPercent: input.batteryPercent ?? null,
          batteryHealthPct: input.batteryHealthPct ?? null,
          isCharging: input.isCharging ?? null,
          acConnected: input.acConnected ?? null,
          powerStatus: input.powerStatus,
          remainingBatteryMin: input.remainingBatteryMin ?? null,
          displayCount: input.displayCount,
          primaryResolution: input.primaryResolution ?? null,
          refreshRateHz: input.refreshRateHz ?? null,
          isDisplaySleeping: input.isDisplaySleeping,
          isScreenLocked: input.isScreenLocked,
          networkConnected: input.networkConnected,
          internetReachable: input.internetReachable,
          activeInterface: input.activeInterface ?? null,
          connectionType: input.connectionType,
          backendLatencyMs: input.backendLatencyMs ?? null,
          clockDriftMs: input.clockDriftMs,
          timezoneName: input.timezoneName ?? null,
          activeAppName: input.activeAppName ?? null,
          status: input.status,
          source: input.source,
          collectedAt: new Date(input.collectedAt),
        },
      });

      await tx.device.update({
        where: { id: deviceId },
        data: {
          lastSeenAt: new Date(),
          batteryPercent: input.batteryPercent ?? null,
          isCharging: input.isCharging ?? null,
          powerStatus: input.powerStatus,
          monitorCount: input.displayCount,
          systemUptimeSeconds: input.systemUptimeSeconds ?? null,
          isDisplaySleeping: input.isDisplaySleeping,
          isScreenLocked: input.isScreenLocked,
          lastClockDriftMs: input.clockDriftMs,
          ...(input.activeAppName ? { lastActiveApp: input.activeAppName } : {}),
        },
      });

      return created;
    });

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      dev.employeeId,
      WS_EVENTS.DEVICE_CONNECTED,
      {
        deviceId,
        employeeId: dev.employeeId,
        telemetry: row,
      },
    );

    return row;
  }

  async listTelemetry(
    deviceId: string,
    user: AuthenticatedUserContext,
    query: { limit?: number; from?: string; to?: string },
  ) {
    await this.verifyReadableDevice(deviceId, user);
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const where: Prisma.DeviceTelemetryWhereInput = {
      deviceId,
      ...(query.from || query.to
        ? {
            collectedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    return this.prisma.deviceTelemetry.findMany({
      where,
      orderBy: { collectedAt: 'desc' },
      take: limit,
    });
  }

  async getLatestTelemetry(deviceId: string, user: AuthenticatedUserContext) {
    await this.verifyReadableDevice(deviceId, user);
    return this.prisma.deviceTelemetry.findFirst({
      where: { deviceId },
      orderBy: { collectedAt: 'desc' },
    });
  }

  async recordSystemEvents(
    deviceId: string,
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    events: Array<{
      sessionId?: string | null;
      eventType: string;
      source: string;
      details?: Record<string, unknown> | null;
      occurredAt: string;
    }>,
  ) {
    const dev = await this.verifyWritableEmployeeDevice(deviceId, user, deviceCredential);

    const created = await this.prisma.deviceSystemEvent.createMany({
      data: events.map((ev) => ({
        deviceId,
        sessionId: ev.sessionId ?? null,
        eventType: ev.eventType,
        source: ev.source,
        details: (ev.details ?? {}) as unknown as Prisma.InputJsonValue,
        occurredAt: new Date(ev.occurredAt),
      })),
    });

    await this.prisma.device.update({
      where: { id: deviceId },
      data: { lastSeenAt: new Date() },
    });

    this.realtimeGateway.emitToAdmins(user.organizationId, WS_EVENTS.DEVICE_CONNECTED, {
      deviceId,
      employeeId: dev.employeeId,
      eventsCount: created.count,
    });

    return { recordedCount: created.count };
  }

  async listSystemEvents(deviceId: string, user: AuthenticatedUserContext, limit = 50) {
    await this.verifyReadableDevice(deviceId, user);
    return this.prisma.deviceSystemEvent.findMany({
      where: { deviceId },
      orderBy: { occurredAt: 'desc' },
      take: Math.min(200, Math.max(1, limit)),
    });
  }

  async upsertCapabilities(
    deviceId: string,
    user: AuthenticatedUserContext,
    deviceCredential: string | undefined,
    input: {
      capabilities: Array<{
        capability: string;
        status: string;
        detail?: string | null;
        checkedAt: string;
      }>;
      errors?: Array<{
        component: string;
        severity?: string;
        message: string;
      }>;
    },
  ) {
    await this.verifyWritableEmployeeDevice(deviceId, user, deviceCredential);

    await this.prisma.$transaction(async (tx) => {
      for (const c of input.capabilities) {
        await tx.deviceMonitoringCapability.upsert({
          where: {
            deviceId_capability: { deviceId, capability: c.capability },
          },
          update: {
            status: c.status,
            detail: c.detail ?? null,
            checkedAt: new Date(c.checkedAt),
          },
          create: {
            deviceId,
            capability: c.capability,
            status: c.status,
            detail: c.detail ?? null,
            checkedAt: new Date(c.checkedAt),
          },
        });
      }

      if (input.errors && input.errors.length > 0) {
        await tx.deviceErrorLog.createMany({
          data: input.errors.map((err) => ({
            deviceId,
            component: err.component,
            severity: err.severity ?? 'WARNING',
            message: err.message,
          })),
        });
      }
    });

    return this.prisma.deviceMonitoringCapability.findMany({
      where: { deviceId },
      orderBy: { capability: 'asc' },
    });
  }

  async getDeviceHealth(deviceId: string, user: AuthenticatedUserContext) {
    const dev = await this.verifyReadableDevice(deviceId, user);
    const { deviceCredentialHash: _omit, ...safeDevice } = dev;
    const [inventory, latestTelemetry, capabilities, errorLogs, recentEvents] =
      await this.prisma.$transaction([
        this.prisma.deviceHardwareInventory.findUnique({ where: { deviceId } }),
        this.prisma.deviceTelemetry.findFirst({
          where: { deviceId },
          orderBy: { collectedAt: 'desc' },
        }),
        this.prisma.deviceMonitoringCapability.findMany({
          where: { deviceId },
          orderBy: { capability: 'asc' },
        }),
        this.prisma.deviceErrorLog.findMany({
          where: { deviceId },
          orderBy: { occurredAt: 'desc' },
          take: 25,
        }),
        this.prisma.deviceSystemEvent.findMany({
          where: { deviceId },
          orderBy: { occurredAt: 'desc' },
          take: 25,
        }),
      ]);

    return {
      device: safeDevice,
      inventory,
      latestTelemetry,
      capabilities,
      errorLogs,
      recentEvents,
      serverNow: new Date().toISOString(),
    };
  }

  async getDeviceSyncStatus(deviceId: string, user: AuthenticatedUserContext) {
    const dev = await this.verifyReadableDevice(deviceId, user);
    const [recentBatches, failedCount] = await this.prisma.$transaction([
      this.prisma.synchronizationBatch.findMany({
        where: { deviceId },
        orderBy: { receivedAt: 'desc' },
        take: 20,
      }),
      this.prisma.synchronizationBatch.count({
        where: { deviceId, status: 'FAILED' },
      }),
    ]);

    return {
      deviceId: dev.id,
      lastSeenAt: dev.lastSeenAt,
      lastSyncAt: dev.lastSyncAt,
      syncPendingCount: dev.syncPendingCount,
      failedCount,
      recentBatches,
    };
  }

  async adminGetEmployeeHardware(employeeId: string, organizationId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, organizationId },
      select: { id: true, fullName: true, employeeCode: true, department: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    const devices = await this.prisma.device.findMany({
      where: { employeeId, organizationId },
      include: {
        hardwareInventory: true,
        capabilities: { orderBy: { capability: 'asc' } },
        telemetryRecords: { orderBy: { collectedAt: 'desc' }, take: 20 },
        systemEvents: { orderBy: { occurredAt: 'desc' }, take: 20 },
        errorLogs: { orderBy: { occurredAt: 'desc' }, take: 15 },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedDevices = devices.map(({ deviceCredentialHash: _omit, ...rest }) => rest);
    return {
      employee,
      devices: sanitizedDevices,
    };
  }
}
