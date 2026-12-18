import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  deviceCapabilitiesSchema,
  deviceInventorySchema,
  deviceSystemEventsSchema,
  deviceTelemetrySchema,
  heartbeatSchema,
  registerDeviceSchema,
  submitActivityBatchesSchema,
} from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TrackingService } from '../tracking/tracking.service';
import { DevicesService } from './devices.service';
import { HardwareTelemetryService } from './hardware-telemetry.service';

@Controller('devices')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DevicesController {
  constructor(
    private readonly devicesService: DevicesService,
    private readonly hwService: HardwareTelemetryService,
    private readonly trackingService: TrackingService,
  ) {}

  @Post('register')
  @Roles(UserRole.EMPLOYEE)
  async register(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(registerDeviceSchema))
    body: { deviceName: string; platform: string; osVersion?: string; appVersion?: string },
  ) {
    return this.devicesService.register(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.devicesService.list(req.user, { employeeId, status });
  }

  @Get('me')
  @Roles(UserRole.EMPLOYEE)
  async myDevices(@Req() req: AuthenticatedRequest) {
    return this.devicesService.list(req.user, {});
  }

  @Get(':id')
  async getById(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.devicesService.getById(id, req.user);
  }

  @Get(':id/status')
  async getStatus(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.hwService.getDeviceHealth(id, req.user);
  }

  @Post(':id/inventory')
  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  async upsertInventory(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(deviceInventorySchema)) body: any,
  ) {
    return this.hwService.upsertInventory(id, req.user, deviceCredential, body);
  }

  @Get(':id/inventory')
  async getInventory(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.hwService.getInventory(id, req.user);
  }

  @Post(':id/telemetry')
  @Roles(UserRole.EMPLOYEE)
  async recordTelemetry(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(deviceTelemetrySchema)) body: any,
  ) {
    return this.hwService.recordTelemetry(id, req.user, deviceCredential, body);
  }

  @Get(':id/telemetry')
  async listTelemetry(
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

  @Get(':id/telemetry/latest')
  async latestTelemetry(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.hwService.getLatestTelemetry(id, req.user);
  }

  @Post(':id/system-events')
  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  async recordSystemEvents(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(deviceSystemEventsSchema)) body: { events: any[] },
  ) {
    return this.hwService.recordSystemEvents(id, req.user, deviceCredential, body.events);
  }

  @Get(':id/system-events')
  async listSystemEvents(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Query('limit') limit?: string,
  ) {
    return this.hwService.listSystemEvents(id, req.user, limit ? Number(limit) : 50);
  }

  @Post(':id/capabilities')
  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  async upsertCapabilities(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(deviceCapabilitiesSchema)) body: any,
  ) {
    return this.hwService.upsertCapabilities(id, req.user, deviceCredential, body);
  }

  @Post(':id/heartbeat')
  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  async deviceHeartbeat(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(heartbeatSchema)) body: any,
  ) {
    return this.trackingService.heartbeat(req.user, deviceCredential, {
      ...body,
      deviceId: id,
    });
  }

  @Get(':id/health')
  async getHealth(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.hwService.getDeviceHealth(id, req.user);
  }

  @Post(':id/sync')
  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  async syncBatches(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(submitActivityBatchesSchema)) body: { batches: any[] },
  ) {
    return this.trackingService.submitActivityBatches(req.user, deviceCredential, id, body.batches);
  }

  @Get(':id/sync-status')
  async syncStatus(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.hwService.getDeviceSyncStatus(id, req.user);
  }

  @Post(':id/revoke')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async revoke(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.devicesService.revoke(id, req.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }
}
