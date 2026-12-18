import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { AnalyticsService } from './analytics.service';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('daily')
  async daily(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.analyticsService.getPeriodAnalytics(req.user.organizationId, 'daily', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('weekly')
  async weekly(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.analyticsService.getPeriodAnalytics(req.user.organizationId, 'weekly', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('monthly')
  async monthly(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.analyticsService.getPeriodAnalytics(req.user.organizationId, 'monthly', {
      from,
      to,
      department,
      employeeId,
    });
  }
}
