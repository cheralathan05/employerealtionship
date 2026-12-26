import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { LeaveService } from './leave.service';

@Controller('leave')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeaveController {
  constructor(private readonly leaveService: LeaveService) {}

  // Employee self-service
  @Get('my')
  @Roles(UserRole.EMPLOYEE)
  async myLeaves(@Req() req: AuthenticatedRequest) {
    return this.leaveService.getMyLeaves(req.user);
  }

  @Post('apply')
  @Roles(UserRole.EMPLOYEE)
  async apply(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      leaveType?: string;
      startDate: string;
      endDate: string;
      reason: string;
      attachmentUrl?: string | null;
    },
  ) {
    return this.leaveService.applyLeave(req.user, body);
  }

  @Post(':id/cancel')
  @Roles(UserRole.EMPLOYEE)
  async cancel(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.leaveService.cancelLeave(req.user, id);
  }

  // Admin / HR leave requests & direct assignment
  @Get('requests')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async listRequests(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('source') source?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
    @Query('search') search?: string,
  ) {
    return this.leaveService.listLeaveRequests(req.user.organizationId, {
      status,
      source,
      department,
      employeeId,
      search,
    });
  }

  @Post('requests/:id/decision')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async decide(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      decision: 'APPROVE' | 'REJECT';
      adminRemarks?: string | null;
      rejectionReason?: string | null;
    },
  ) {
    return this.leaveService.decideLeaveRequest(req.user, id, body);
  }

  @Post('assign')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async assign(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      employeeIds: string[];
      startDate: string;
      endDate: string;
      leaveType?: string;
      reason: string;
      adminRemarks?: string | null;
    },
  ) {
    return this.leaveService.assignLeave(req.user, body);
  }

  // Admin manual attendance management
  @Get('attendance')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async getAttendance(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('employeeId') employeeId?: string,
    @Query('department') department?: string,
    @Query('status') status?: string,
  ) {
    return this.leaveService.getManualAttendance(req.user.organizationId, {
      from,
      to,
      employeeId,
      department,
      status,
    });
  }

  @Post('attendance/mark')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async markAttendance(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      employeeId: string;
      date: string;
      status: string;
      remarks?: string | null;
      force?: boolean;
    },
  ) {
    return this.leaveService.markManualAttendance(req.user, body);
  }

  // Holiday Management
  @Get('holidays')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER, UserRole.EMPLOYEE)
  async listHolidays(
    @Req() req: AuthenticatedRequest,
    @Query('includeCancelled') includeCancelled?: string,
  ) {
    return this.leaveService.listHolidays(
      req.user.organizationId,
      includeCancelled === '1' || includeCancelled === 'true',
    );
  }

  @Post('holidays')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async createHoliday(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      name: string;
      date: string;
      description?: string | null;
      scope?: 'ALL' | 'DEPARTMENTS';
      departments?: string[];
    },
  ) {
    return this.leaveService.createHoliday(req.user, body);
  }

  @Patch('holidays/:id')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async updateHoliday(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      date?: string;
      description?: string | null;
      scope?: 'ALL' | 'DEPARTMENTS';
      departments?: string[];
    },
  ) {
    return this.leaveService.updateHoliday(req.user, id, body);
  }

  @Post('holidays/:id/cancel')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async cancelHoliday(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.leaveService.cancelHoliday(req.user, id);
  }
}
