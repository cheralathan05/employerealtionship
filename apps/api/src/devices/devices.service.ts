import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { NotificationType, UserRole } from '@prisma/client';
import { WS_EVENTS } from '@tekzow/shared';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUserContext } from '../auth/auth.guards';
import { generateOpaqueToken, hashOpaqueToken } from '../common/crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../websocket/realtime.gateway';

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly notificationsService: NotificationsService,
  ) {}

  async register(
    user: AuthenticatedUserContext,
    input: { deviceName: string; platform: string; osVersion?: string; appVersion?: string },
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    if (!user.employeeId) {
      throw new ForbiddenException('Only employee profiles can register tracking devices');
    }

    const rawCredential = generateOpaqueToken(32);
    const credentialHash = hashOpaqueToken(rawCredential);

    const device = await this.prisma.device.create({
      data: {
        organizationId: user.organizationId,
        employeeId: user.employeeId,
        deviceName: input.deviceName,
        platform: input.platform,
        osVersion: input.osVersion ?? null,
        appVersion: input.appVersion ?? null,
        deviceCredentialHash: credentialHash,
        lastSeenAt: new Date(),
        isActive: true,
      },
      include: {
        employee: {
          select: { id: true, fullName: true, employeeCode: true, department: true },
        },
      },
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'DEVICE_REGISTERED',
      entityType: 'device',
      entityId: device.id,
      details: {
        employeeId: user.employeeId,
        deviceName: device.deviceName,
        platform: device.platform,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    this.realtimeGateway.emitToAdmins(user.organizationId, WS_EVENTS.DEVICE_CONNECTED, {
      deviceId: device.id,
      employeeId: user.employeeId,
      deviceName: device.deviceName,
      platform: device.platform,
      lastSeenAt: device.lastSeenAt,
    });

    return {
      device: this.sanitizeDevice(device),
      deviceCredential: rawCredential,
    };
  }

  async list(user: AuthenticatedUserContext, query?: { employeeId?: string; status?: string }) {
    const where = {
      organizationId: user.organizationId,
      ...(user.role === UserRole.EMPLOYEE
        ? { employeeId: user.employeeId ?? '__none__' }
        : query?.employeeId
          ? { employeeId: query.employeeId }
          : {}),
      ...(query?.status === 'active'
        ? { isActive: true }
        : query?.status === 'revoked'
          ? { isActive: false }
          : {}),
    };

    const devices = await this.prisma.device.findMany({
      where,
      include: {
        employee: {
          select: { id: true, fullName: true, employeeCode: true, department: true, status: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return devices.map((d) => this.sanitizeDevice(d));
  }

  async getById(id: string, user: AuthenticatedUserContext) {
    const device = await this.prisma.device.findFirst({
      where: { id, organizationId: user.organizationId },
      include: {
        employee: {
          select: { id: true, fullName: true, employeeCode: true, department: true, status: true },
        },
      },
    });
    if (!device) {
      throw new NotFoundException('Device not found');
    }
    if (user.role === UserRole.EMPLOYEE && device.employeeId !== user.employeeId) {
      throw new ForbiddenException('Access denied to another employee device');
    }
    return this.sanitizeDevice(device);
  }

  async revoke(
    id: string,
    user: AuthenticatedUserContext,
    meta: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const device = await this.prisma.device.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!device) {
      throw new NotFoundException('Device not found');
    }

    const updated = await this.prisma.device.update({
      where: { id },
      data: {
        isActive: false,
        revokedAt: new Date(),
        revokedByUserId: user.userId,
      },
      include: {
        employee: {
          select: { id: true, fullName: true, employeeCode: true, department: true },
        },
      },
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      action: 'DEVICE_REVOKED',
      entityType: 'device',
      entityId: device.id,
      details: { employeeId: device.employeeId, deviceName: device.deviceName },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.notificationsService.create({
      organizationId: user.organizationId,
      type: NotificationType.DEVICE_REVOKED,
      title: 'Device credentials revoked',
      message: `Device "${device.deviceName}" was revoked and can no longer submit tracking data.`,
      entityType: 'device',
      entityId: device.id,
    });

    this.realtimeGateway.emitEmployeeAndAdmins(
      user.organizationId,
      device.employeeId,
      WS_EVENTS.DEVICE_DISCONNECTED,
      {
        deviceId: device.id,
        employeeId: device.employeeId,
        revoked: true,
      },
    );

    return this.sanitizeDevice(updated);
  }

  async verifyActiveDeviceCredential(
    employeeId: string,
    deviceId: string,
    deviceCredential: string | undefined,
  ) {
    const device = await this.prisma.device.findFirst({
      where: { id: deviceId, employeeId },
    });
    if (!device || !device.isActive || device.revokedAt) {
      throw new UnauthorizedException('Device is revoked or unauthorized');
    }
    if (!deviceCredential) {
      throw new UnauthorizedException('Missing X-Device-Credential header');
    }
    const providedHash = hashOpaqueToken(deviceCredential.trim());
    if (providedHash !== device.deviceCredentialHash) {
      throw new UnauthorizedException('Invalid device credential');
    }
    return device;
  }

  private sanitizeDevice<T extends { deviceCredentialHash?: string }>(device: T) {
    const { deviceCredentialHash: _removed, ...rest } = device;
    return rest;
  }
}
