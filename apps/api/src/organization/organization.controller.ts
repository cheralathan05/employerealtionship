import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { updateSettingsSchema } from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { OrganizationService } from './organization.service';

@Controller('organization')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Get('settings')
  async getSettings(@Req() req: AuthenticatedRequest) {
    return this.organizationService.getSettings(req.user.organizationId);
  }

  @Patch('settings')
  @Roles(UserRole.ADMIN)
  async updateSettings(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(updateSettingsSchema)) body: Record<string, unknown>,
  ) {
    return this.organizationService.updateSettings(req.user.organizationId, req.user.userId, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get('health')
  @Roles(UserRole.ADMIN)
  async getOperationalHealth(@Req() req: AuthenticatedRequest) {
    return this.organizationService.getOperationalHealth(req.user.organizationId);
  }
}
