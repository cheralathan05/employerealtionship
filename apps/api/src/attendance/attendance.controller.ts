import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import { Readable } from 'stream';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { AttendanceConfig, AttendanceService } from './attendance.service';

@Controller('attendance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.attendanceService.getOrganizationAttendance(req.user.organizationId, {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('live')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async live(
    @Req() req: AuthenticatedRequest,
    @Query('date') date?: string,
    @Query('department') department?: string,
    @Query('shiftId') shiftId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.attendanceService.getLiveAttendance(req.user.organizationId, {
      date,
      department,
      shiftId,
      status,
      search,
    });
  }

  @Get('calendar')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async calendar(
    @Req() req: AuthenticatedRequest,
    @Query('month') month?: string,
    @Query('department') department?: string,
    @Query('shiftId') shiftId?: string,
    @Query('search') search?: string,
  ) {
    return this.attendanceService.getMonthlyCalendar(req.user.organizationId, {
      month,
      department,
      shiftId,
      search,
    });
  }

  @Get('timeline/:employeeId/:date')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async timeline(
    @Req() req: AuthenticatedRequest,
    @Param('employeeId') employeeId: string,
    @Param('date') date: string,
  ) {
    return this.attendanceService.getEmployeeDailyTimeline(
      req.user.organizationId,
      employeeId,
      date,
    );
  }

  @Get('review-queue')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async reviewQueue(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.getReviewQueue(req.user.organizationId);
  }

  @Post('review-queue/:correctionId/decision')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async decideCorrection(
    @Req() req: AuthenticatedRequest,
    @Param('correctionId') correctionId: string,
    @Body() body: { decision: 'APPROVE' | 'REJECT'; reviewReason: string },
  ) {
    return this.attendanceService.decideCorrection(req.user, correctionId, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('review-queue/issues/:issueId/resolve')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async resolveIssue(
    @Req() req: AuthenticatedRequest,
    @Param('issueId') issueId: string,
    @Body() body: { resolutionNote: string },
  ) {
    return this.attendanceService.resolveAttendanceIssue(req.user, issueId, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get('settings')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async getSettings(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.getSettings(req.user.organizationId);
  }

  @Patch('settings')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  async updateSettings(
    @Req() req: AuthenticatedRequest,
    @Body() body: Partial<AttendanceConfig>,
  ) {
    return this.attendanceService.updateSettings(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get('export')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  async export(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('format') format: 'csv' | 'excel' = 'csv',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    const result = await this.attendanceService.exportAttendance(
      req.user,
      { format, from, to, department, employeeId },
      { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null },
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    Readable.from([result.content]).pipe(res);
  }

  @Get(':employeeId')
  async byEmployee(
    @Param('employeeId') employeeId: string,
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.attendanceService.getEmployeeAttendance(employeeId, req.user, { from, to });
  }
}
