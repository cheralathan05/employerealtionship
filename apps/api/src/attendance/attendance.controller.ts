import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { AttendanceService } from './attendance.service';

@Controller('attendance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get()
  @Roles(UserRole.ADMIN)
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
