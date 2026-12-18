import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { InsightsService } from './insights.service';

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get('insights')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  getInsights(@Req() req: AuthenticatedRequest) {
    return this.insights.getWorkforceInsights(req.user);
  }

  @Get('employee-home')
  @Roles(UserRole.EMPLOYEE)
  getEmployeeHome(@Req() req: AuthenticatedRequest) {
    return this.insights.getEmployeeHomeSummary(req.user);
  }
}
