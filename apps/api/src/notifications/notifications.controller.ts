import { Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard } from '../auth/auth.guards';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('unreadOnly') unreadOnly?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationsService.listForUser({
      organizationId: req.user.organizationId,
      userId: req.user.userId,
      isAdmin: req.user.role === UserRole.ADMIN,
      unreadOnly: unreadOnly === 'true',
      limit: limit ? Number(limit) : 30,
    });
  }

  @Patch(':id/read')
  async markRead(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.notificationsService.markRead(
      id,
      req.user.organizationId,
      req.user.userId,
      req.user.role === UserRole.ADMIN,
    );
  }

  @Post('read-all')
  async markAllRead(@Req() req: AuthenticatedRequest) {
    return this.notificationsService.markAllRead(
      req.user.organizationId,
      req.user.userId,
      req.user.role === UserRole.ADMIN,
    );
  }
}
