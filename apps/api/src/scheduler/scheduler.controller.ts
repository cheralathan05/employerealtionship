import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { upsertWorkScheduleSchema } from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ScheduleUpsertPayload, SchedulerService } from './scheduler.service';

@Controller('employee/scheduler')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class SchedulerController {
  constructor(private readonly schedulerService: SchedulerService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.schedulerService.listSchedules(req.user);
  }

  @Post()
  async create(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(upsertWorkScheduleSchema)) body: ScheduleUpsertPayload,
  ) {
    return this.schedulerService.createSchedule(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(upsertWorkScheduleSchema)) body: ScheduleUpsertPayload,
  ) {
    return this.schedulerService.updateSchedule(req.user, id, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Delete(':id')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.schedulerService.deleteSchedule(req.user, id, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post(':id/sync')
  @HttpCode(HttpStatus.OK)
  async sync(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.schedulerService.syncForEmployeeSchedule(req.user, id);
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  async pause(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.schedulerService.pauseSchedule(req.user, id);
  }

  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  async resume(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.schedulerService.resumeSchedule(req.user, id);
  }

  @Post(':id/skip-break')
  @HttpCode(HttpStatus.OK)
  async skipBreak(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { slotId?: string } | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.schedulerService.skipBreak(req.user, id, body?.slotId);
  }

  @Post(':id/stop')
  @HttpCode(HttpStatus.OK)
  async stop(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.schedulerService.stopSchedule(req.user, id);
  }
}
