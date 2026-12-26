import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  breakTransitionSchema,
  clockInSchema,
  clockOutSchema,
  heartbeatSchema,
  submitActivityBatchesSchema,
} from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TrackingService } from './tracking.service';

@Controller('tracking')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class TrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  @Get('my-status')
  async myStatus(@Req() req: AuthenticatedRequest) {
    return this.trackingService.getMyStatus(req.user);
  }

  @Get('current-session')
  async currentSession(@Req() req: AuthenticatedRequest) {
    const status = await this.trackingService.getMyStatus(req.user);
    return {
      status: status.openSession?.status ?? 'NOT_CLOCKED_IN',
      openSession: status.openSession,
      todaySummary: status.todaySummary,
      serverNow: status.serverNow,
    };
  }

  @Get('breaks')
  async myBreaks(@Req() req: AuthenticatedRequest) {
    const status = await this.trackingService.getMyStatus(req.user);
    const activeBreak =
      status.openSession?.breaks.find((b) => !b.endedAt) ?? null;
    const recentBreaks = status.recentSessions.flatMap((s) =>
      s.breaks.map((b) => ({
        ...b,
        sessionStatus: s.status,
      })),
    );
    return {
      activeBreak,
      breaks: recentBreaks,
      serverNow: status.serverNow,
    };
  }

  @Get('activity/summary')
  async activitySummary(@Req() req: AuthenticatedRequest) {
    return this.trackingService.getActivitySummary(req.user);
  }

  @Post('clock-in')
  @HttpCode(HttpStatus.OK)
  async clockIn(
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(clockInSchema))
    body: { deviceId: string; monitoringAcknowledged: boolean; clientClockInAt?: string },
  ) {
    return this.trackingService.clockIn(req.user, deviceCredential, body, req.ip);
  }

  @Post('clock-out')
  @HttpCode(HttpStatus.OK)
  async clockOut(
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Headers('x-device-id') deviceIdHeader: string | undefined,
    @Body(new ZodValidationPipe(clockOutSchema)) body: { sessionId?: string },
  ) {
    return this.trackingService.clockOut(req.user, deviceCredential, body, deviceIdHeader);
  }

  @Post('break/start')
  @HttpCode(HttpStatus.OK)
  async startBreak(
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Headers('x-device-id') deviceIdHeader: string | undefined,
    @Body(new ZodValidationPipe(breakTransitionSchema))
    body: { sessionId?: string; note?: string },
  ) {
    return this.trackingService.startBreak(req.user, deviceCredential, body, deviceIdHeader);
  }

  @Post('break/end')
  @HttpCode(HttpStatus.OK)
  async endBreak(
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Headers('x-device-id') deviceIdHeader: string | undefined,
    @Body(new ZodValidationPipe(breakTransitionSchema)) body: { sessionId?: string },
  ) {
    return this.trackingService.endBreak(req.user, deviceCredential, body, deviceIdHeader);
  }

  @Post('activity')
  @HttpCode(HttpStatus.OK)
  async submitActivity(
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Headers('x-device-id') deviceIdHeader: string | undefined,
    @Body(new ZodValidationPipe(submitActivityBatchesSchema))
    body: { batches: any[] },
  ) {
    return this.trackingService.submitActivityBatches(
      req.user,
      deviceCredential,
      deviceIdHeader,
      body.batches,
    );
  }

  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  async heartbeat(
    @Req() req: AuthenticatedRequest,
    @Headers('x-device-credential') deviceCredential: string | undefined,
    @Body(new ZodValidationPipe(heartbeatSchema))
    body: {
      deviceId: string;
      sessionId?: string | null;
      syncPendingCount?: number;
      batteryPercent?: number | null;
      isCharging?: boolean | null;
      powerStatus?: string | null;
      monitorCount?: number;
      systemUptimeSeconds?: number | null;
      isDisplaySleeping?: boolean;
      isScreenLocked?: boolean;
      clockDriftMs?: number;
      activeAppName?: string | null;
      secondsSinceLastInput?: number | null;
      lastInputAt?: string | null;
      isIdle?: boolean | null;
    },
  ) {
    return this.trackingService.heartbeat(req.user, deviceCredential, body);
  }
}
