import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { EmployeeRequestStatus, UserRole } from '@prisma/client';
import {
  createEmployeeRequestSchema,
  createRequestCommentSchema,
  sendMessageSchema,
  startConversationSchema,
  updateEmployeeRequestSchema,
} from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CollaborationService } from './collaboration.service';

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CollaborationController {
  constructor(private readonly collaboration: CollaborationService) {}

  @Get('conversations')
  listConversations(@Req() req: AuthenticatedRequest) {
    return this.collaboration.listConversations(req.user);
  }

  @Post('conversations')
  startConversation(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(startConversationSchema)) body: any,
  ) {
    return this.collaboration.startConversation(req.user, body);
  }

  @Post('conversations/:id/messages')
  sendMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sendMessageSchema)) body: { body: string },
  ) {
    return this.collaboration.sendMessage(req.user, id, body.body);
  }

  @Get('requests')
  listRequests(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: EmployeeRequestStatus,
    @Query('category') category?: string,
  ) {
    return this.collaboration.listRequests(req.user, { status, category });
  }

  @Post('requests')
  createRequest(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createEmployeeRequestSchema)) body: any,
  ) {
    return this.collaboration.createRequest(req.user, body);
  }

  @Patch('requests/:id')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  updateRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateEmployeeRequestSchema)) body: any,
  ) {
    return this.collaboration.updateRequest(req.user, id, body);
  }

  @Post('requests/:id/comments')
  addComment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createRequestCommentSchema)) body: { body: string },
  ) {
    return this.collaboration.addComment(req.user, id, body.body);
  }

  @Post('requests/:id/internal-notes')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  addInternalNote(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createRequestCommentSchema)) body: { body: string },
  ) {
    return this.collaboration.addInternalNote(req.user, id, body.body);
  }
}
