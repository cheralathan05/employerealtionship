import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionStatus, UserRole } from '@prisma/client';
import { employeeCorrectionRequestSchema, sessionCorrectionSchema } from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SessionsService } from './sessions.service';

@Controller('sessions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('employeeId') employeeId?: string,
    @Query('department') department?: string,
    @Query('status') status?: SessionStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.sessionsService.list(req.user, {
      employeeId,
      department,
      status,
      from,
      to,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Get('correction-requests')
  async listCorrectionRequests(@Req() req: AuthenticatedRequest) {
    return this.sessionsService.listPendingCorrections(req.user);
  }

  @Post('correction-requests')
  @Roles(UserRole.EMPLOYEE)
  async submitCorrectionRequest(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(employeeCorrectionRequestSchema)) body: any,
  ) {
    return this.sessionsService.requestCorrection(req.user, body);
  }

  @Post('correction-requests/:correctionId/review')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async reviewCorrection(
    @Param('correctionId') correctionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { decision: 'APPROVE' | 'REJECT' },
  ) {
    return this.sessionsService.reviewCorrectionRequest(
      correctionId,
      req.user,
      body.decision === 'REJECT' ? 'REJECT' : 'APPROVE',
      { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null },
    );
  }

  @Get(':id')
  async getById(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.sessionsService.getById(id, req.user);
  }

  @Post(':id/correction')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async applyCorrection(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(sessionCorrectionSchema)) body: any,
  ) {
    return this.sessionsService.applyCorrection(id, req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }
}
