import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { DevicesService } from './devices.service';
import { HardwareTelemetryService } from './hardware-telemetry.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminHardwareController {
  constructor(
    private readonly devicesService: DevicesService,
    private readonly hwService: HardwareTelemetryService,
  ) {}

  @Get('devices')
  async listDevices(
    @Req() req: AuthenticatedRequest,
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.devicesService.list(req.user, { employeeId, status });
  }

  @Get('devices/:id/telemetry')
  async deviceTelemetry(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.hwService.listTelemetry(id, req.user, {
      limit: limit ? Number(limit) : 50,
      from,
      to,
    });
  }

  @Get('employees/:id/device')
  async employeeDevice(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.hwService.adminGetEmployeeHardware(id, req.user.organizationId);
  }

  @Get('employees/:id/hardware')
  async employeeHardware(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.hwService.adminGetEmployeeHardware(id, req.user.organizationId);
  }
}
