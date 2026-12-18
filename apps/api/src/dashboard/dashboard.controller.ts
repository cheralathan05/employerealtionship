import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  async overview(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.dashboardService.getOverview(req.user.organizationId, {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('live')
  async live(@Req() req: AuthenticatedRequest) {
    return this.dashboardService.getLiveWorkforce(req.user.organizationId);
  }

  @Get('search')
  async search(@Req() req: AuthenticatedRequest, @Query('q') q: string = '') {
    return this.dashboardService.globalSearch(req.user.organizationId, q);
  }

  @Get('data-quality')
  async dataQuality(@Req() req: AuthenticatedRequest) {
    return this.dashboardService.getDataQualityCenter(req.user.organizationId);
  }
}
