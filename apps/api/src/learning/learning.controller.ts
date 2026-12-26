import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { LearningService } from './learning.service';

@Controller('learning')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LearningController {
  constructor(private readonly learningService: LearningService) {}

  @Get('my')
  @Roles(UserRole.EMPLOYEE)
  async getMy(@Req() req: AuthenticatedRequest) {
    return this.learningService.getMyLearning(req.user);
  }

  @Post('my')
  @Roles(UserRole.EMPLOYEE)
  async createMy(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      skillName: string;
      level?: number;
      progress?: number;
      startDate?: string;
      goal?: string | null;
      description?: string | null;
      status?: string;
    },
  ) {
    return this.learningService.createMyLearning(req.user, body);
  }

  @Patch('my/:id')
  @Roles(UserRole.EMPLOYEE)
  async updateMy(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      skillName?: string;
      level?: number;
      progress?: number;
      startDate?: string;
      goal?: string | null;
      description?: string | null;
      status?: string;
    },
  ) {
    return this.learningService.updateMyLearning(req.user, id, body);
  }

  @Delete('my/:id')
  @Roles(UserRole.EMPLOYEE)
  async deleteMy(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.learningService.deleteMyLearning(req.user, id);
  }

  @Get('admin')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async getAdminDashboard(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
    @Query('skill') skill?: string,
    @Query('level') level?: string,
    @Query('status') status?: string,
    @Query('sort') sort?: string,
  ) {
    return this.learningService.getAdminLearningDashboard(req.user.organizationId, {
      search,
      department,
      employeeId,
      skill,
      level,
      status,
      sort,
    });
  }
}
