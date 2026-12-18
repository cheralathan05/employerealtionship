import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  acknowledgeReviewSchema,
  createEvaluationSchema,
  createPerformanceFrameworkSchema,
  createPerformanceReviewSchema,
  createRankingPeriodSchema,
  createRankingReviewRequestSchema,
  disputeEvaluationSchema,
  rankingActionSchema,
  submitManagerReviewSchema,
  submitSelfAssessmentSchema,
  updateRankingConfigSchema,
} from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PerformanceService } from './performance.service';
import { SmartRankingService } from './smart-ranking.service';

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PerformanceController {
  constructor(
    private readonly performance: PerformanceService,
    private readonly smartRanking: SmartRankingService,
  ) {}

  @Get('performance/frameworks')
  listFrameworks(@Req() req: AuthenticatedRequest) {
    return this.performance.listFrameworks(req.user.organizationId);
  }

  @Post('performance/frameworks')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  createFramework(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createPerformanceFrameworkSchema)) body: any,
  ) {
    return this.performance.createFramework(req.user, body);
  }

  @Get('performance/evaluations')
  listEvaluations(@Req() req: AuthenticatedRequest, @Query('employeeId') employeeId?: string) {
    return this.performance.listEvaluations(req.user, employeeId);
  }

  @Post('performance/evaluations')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  createEvaluation(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createEvaluationSchema)) body: any,
  ) {
    return this.performance.createEvaluation(req.user, body);
  }

  @Post('performance/evaluations/:id/dispute')
  disputeEvaluation(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(disputeEvaluationSchema)) body: { reason: string },
  ) {
    return this.performance.disputeEvaluation(req.user, id, body.reason);
  }

  @Get('performance/reviews')
  listReviews(@Req() req: AuthenticatedRequest, @Query('employeeId') employeeId?: string) {
    return this.performance.listReviews(req.user, employeeId);
  }

  @Post('performance/reviews')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  createReview(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createPerformanceReviewSchema)) body: any,
  ) {
    return this.performance.createReview(req.user, body);
  }

  @Post('performance/reviews/:id/self-assessment')
  submitSelfAssessment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(submitSelfAssessmentSchema)) body: any,
  ) {
    return this.performance.submitSelfAssessment(req.user, id, body);
  }

  @Post('performance/reviews/:id/manager-review')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  submitManagerReview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(submitManagerReviewSchema)) body: any,
  ) {
    return this.performance.submitManagerReview(req.user, id, body);
  }

  @Post('performance/reviews/:id/acknowledge')
  acknowledgeReview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(acknowledgeReviewSchema)) body: { disagreementNote?: string | null },
  ) {
    return this.performance.acknowledgeReview(req.user, id, body.disagreementNote);
  }

  @Get('rankings/live')
  getLiveRankings(
    @Req() req: AuthenticatedRequest,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
  ) {
    return this.smartRanking.getLiveRankings(req.user, { period, from, to, department });
  }

  @Get('activity-matrix')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  getActivityMatrix(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
  ) {
    return this.smartRanking.getAdminActivityMatrix(req.user, { from, to, department });
  }

  @Get('rankings/config')
  getRankingConfig(@Req() req: AuthenticatedRequest) {
    return this.smartRanking.getOrCreateConfig(req.user.organizationId);
  }

  @Patch('rankings/config')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  updateRankingConfig(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(updateRankingConfigSchema)) body: any,
  ) {
    return this.smartRanking.updateConfig(req.user, body);
  }

  @Post('rankings/live/recalculate')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  recalculateLiveRankings(@Req() req: AuthenticatedRequest) {
    return this.smartRanking.recalculateAndBroadcast(req.user.organizationId, 'MANUAL_RECALCULATE', true);
  }

  @Get('rankings')
  listRankings(@Req() req: AuthenticatedRequest) {
    return this.performance.listRankings(req.user);
  }

  @Post('rankings')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  createRankingPreview(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createRankingPeriodSchema)) body: any,
  ) {
    return this.performance.createRankingPreview(req.user, body);
  }

  @Post('rankings/:id/action')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  actOnRankingPeriod(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rankingActionSchema))
    body: { action: 'APPROVE' | 'PUBLISH' | 'REOPEN'; reason?: string },
  ) {
    return this.performance.actOnRankingPeriod(req.user, id, body.action, body.reason);
  }

  @Post('rankings/:id/review-request')
  requestRankingReview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createRankingReviewRequestSchema)) body: { reason: string },
  ) {
    return this.performance.requestRankingReview(req.user, id, body.reason);
  }
}
