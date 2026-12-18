import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  createBonusDecisionSchema,
  createBonusProgrammeSchema,
  createRecognitionSchema,
  decideBonusSchema,
  sendBonusPayoutSchema,
} from '@tekzow/shared';
import { Request } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RewardsService } from './rewards.service';

const clarifySchema = z.object({ question: z.string().trim().min(5).max(1000) });
const publishRecSchema = z.object({ approve: z.boolean() });

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  // -------------------------------------------------------------------------
  // Direct Multi-Employee Bonus Payouts, Real Payment Provider & Emails
  // -------------------------------------------------------------------------

  @Get('bonuses/provider-status')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  getProviderStatus() {
    return this.rewards.getBonusProviderStatus();
  }

  @Get('bonuses/overview')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  getAdminBonusOverview(@Req() req: AuthenticatedRequest) {
    return this.rewards.getAdminBonusOverview(req.user);
  }

  @Get('bonuses/my-summary')
  getMyBonusSummary(@Req() req: AuthenticatedRequest) {
    return this.rewards.getEmployeeBonusSummary(req.user);
  }

  @Post('bonuses/payouts')
  @Roles(UserRole.ADMIN)
  sendBonusPayouts(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(sendBonusPayoutSchema)) body: any,
  ) {
    return this.rewards.initiateBonusPayoutBatch(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? null,
    });
  }

  @Post('bonuses/payouts/:batchId/verify')
  @Roles(UserRole.ADMIN)
  verifyBonusPayout(
    @Req() req: AuthenticatedRequest,
    @Param('batchId', ParseUUIDPipe) batchId: string,
  ) {
    return this.rewards.verifyBatchPaymentWithProvider(req.user, batchId, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? null,
    });
  }

  @Post('bonuses/transactions/:id/resend-email')
  @Roles(UserRole.ADMIN)
  resendFailedBonusEmail(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.rewards.resendFailedBonusEmail(req.user, id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? null,
    });
  }

  // -------------------------------------------------------------------------
  // Legacy Bonus Programmes & Decisions (preserved for API compatibility)
  // -------------------------------------------------------------------------

  @Get('bonuses/programmes')
  listProgrammes(@Req() req: AuthenticatedRequest) {
    return this.rewards.listProgrammes(req.user);
  }

  @Post('bonuses/programmes')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  createProgramme(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createBonusProgrammeSchema)) body: any,
  ) {
    return this.rewards.createProgramme(req.user, body);
  }

  @Get('bonuses/decisions')
  listDecisions(@Req() req: AuthenticatedRequest) {
    return this.rewards.listBonusDecisions(req.user);
  }

  @Post('bonuses/decisions')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  createDecision(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createBonusDecisionSchema)) body: any,
  ) {
    return this.rewards.createBonusProposal(req.user, body);
  }

  @Post('bonuses/decisions/:id/action')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  actOnDecision(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(decideBonusSchema)) body: any,
  ) {
    return this.rewards.actOnBonusDecision(req.user, id, body);
  }

  @Post('bonuses/decisions/:id/clarify')
  clarifyDecision(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(clarifySchema)) body: { question: string },
  ) {
    return this.rewards.clarifyBonusDecision(req.user, id, body.question);
  }

  // -------------------------------------------------------------------------
  // Recognitions
  // -------------------------------------------------------------------------

  @Get('recognitions')
  listRecognitions(@Req() req: AuthenticatedRequest) {
    return this.rewards.listRecognitionsAndBadges(req.user);
  }

  @Post('recognitions')
  createRecognition(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createRecognitionSchema)) body: any,
  ) {
    return this.rewards.createRecognition(req.user, body);
  }

  @Post('recognitions/:id/publish')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  publishRecognition(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(publishRecSchema)) body: { approve: boolean },
  ) {
    return this.rewards.publishRecognition(req.user, id, body.approve);
  }
}

@Controller('workforce/bonuses/webhook')
export class BonusWebhookController {
  constructor(private readonly rewards: RewardsService) {}

  @Post('stripe')
  stripeWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('stripe-signature') signature?: string,
  ) {
    const raw = req.rawBody ?? JSON.stringify(req.body ?? {});
    return this.rewards.handleStripeWebhook(raw, signature);
  }

  @Post('razorpay')
  razorpayWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature?: string,
  ) {
    const raw = req.rawBody ?? JSON.stringify(req.body ?? {});
    return this.rewards.handleRazorpayWebhook(raw, signature);
  }
}
