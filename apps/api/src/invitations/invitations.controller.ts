import {
  BadRequestException,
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
import { Throttle } from '@nestjs/throttler';
import { InvitationStatus, UserRole } from '@prisma/client';
import { acceptInvitationSchema, createInvitationSchema } from '@tekzow/shared';
import { Request } from 'express';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { InvitationsService } from './invitations.service';

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async create(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: any,
  ) {
    return this.invitationsService.create(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: InvitationStatus,
  ) {
    return this.invitationsService.list(req.user, status);
  }

  @Get('verify')
  async verify(@Query('token') token?: string) {
    if (!token || token.length < 20) {
      throw new BadRequestException('Valid invitation token is required');
    }
    return this.invitationsService.verifyToken(token);
  }

  @Get('validate')
  async validate(@Query('token') token?: string) {
    if (!token || token.length < 20) {
      throw new BadRequestException('Valid invitation token is required');
    }
    return this.invitationsService.verifyToken(token);
  }

  @Post(':id/resend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async resend(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.invitationsService.resend(id, req.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post(':id/revoke')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async revoke(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.invitationsService.revoke(id, req.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  async accept(
    @Body(new ZodValidationPipe(acceptInvitationSchema))
    body: { token: string; password: string; confirmPassword: string },
    @Req() req: Request,
  ) {
    return this.invitationsService.accept(body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('activate')
  @HttpCode(HttpStatus.OK)
  async activate(
    @Body(new ZodValidationPipe(acceptInvitationSchema))
    body: { token: string; password: string; confirmPassword: string },
    @Req() req: Request,
  ) {
    return this.invitationsService.accept(body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }
}
