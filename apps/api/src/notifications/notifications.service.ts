import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(params: {
    organizationId: string;
    recipientUserId?: string | null;
    type: NotificationType;
    title: string;
    message: string;
    entityType?: string;
    entityId?: string;
  }) {
    return this.prisma.notification.create({
      data: {
        organizationId: params.organizationId,
        recipientUserId: params.recipientUserId ?? null,
        type: params.type,
        title: params.title,
        message: params.message,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
      },
    });
  }

  async listForUser(params: {
    organizationId: string;
    userId: string;
    isAdmin: boolean;
    unreadOnly?: boolean;
    limit?: number;
  }) {
    const limit = Math.min(100, Math.max(1, params.limit ?? 30));
    const where = {
      organizationId: params.organizationId,
      ...(params.isAdmin
        ? { OR: [{ recipientUserId: null }, { recipientUserId: params.userId }] }
        : { recipientUserId: params.userId }),
      ...(params.unreadOnly ? { isRead: false } : {}),
    };

    const [items, unreadCount] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      this.prisma.notification.count({
        where: { ...where, isRead: false },
      }),
    ]);

    return { items, unreadCount };
  }

  async markRead(id: string, organizationId: string, userId: string, isAdmin: boolean) {
    const notif = await this.prisma.notification.findFirst({
      where: {
        id,
        organizationId,
        ...(isAdmin
          ? { OR: [{ recipientUserId: null }, { recipientUserId: userId }] }
          : { recipientUserId: userId }),
      },
    });
    if (!notif) {
      throw new NotFoundException('Notification not found');
    }
    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
  }

  async markAllRead(organizationId: string, userId: string, isAdmin: boolean) {
    await this.prisma.notification.updateMany({
      where: {
        organizationId,
        isRead: false,
        ...(isAdmin
          ? { OR: [{ recipientUserId: null }, { recipientUserId: userId }] }
          : { recipientUserId: userId }),
      },
      data: { isRead: true },
    });
    return { success: true };
  }
}
