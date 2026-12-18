import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  acknowledgeSopSchema,
  createGoalSchema,
  createLearningPlanSchema,
  createSkillSchema,
  createSopSchema,
  reviewGoalSchema,
  submitLearningEvidenceSchema,
  updateGoalProgressSchema,
  updateSopVersionSchema,
  verifyLearningSchema,
} from '@tekzow/shared';
import { z } from 'zod';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { GrowthService } from './growth.service';

const milestoneToggleSchema = z.object({ isCompleted: z.boolean() });
const submitGoalSchema = z.object({ evidenceNote: z.string().trim().max(2000).optional().nullable() });

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GrowthController {
  constructor(private readonly growth: GrowthService) {}

  @Get('sops')
  listSops(@Req() req: AuthenticatedRequest) {
    return this.growth.listSops(req.user);
  }

  @Post('sops')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  createSop(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createSopSchema)) body: any,
  ) {
    return this.growth.createSop(req.user, body);
  }

  @Post('sops/:id/versions')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  publishVersion(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateSopVersionSchema)) body: any,
  ) {
    return this.growth.publishSopNewVersion(req.user, id, body);
  }

  @Post('sops/:id/acknowledge')
  acknowledgeSop(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(acknowledgeSopSchema)) body: { completedSteps: string[] },
  ) {
    return this.growth.acknowledgeSop(req.user, id, body.completedSteps);
  }

  @Get('goals')
  listGoals(@Req() req: AuthenticatedRequest, @Query('employeeId') employeeId?: string) {
    return this.growth.listGoals(req.user, employeeId);
  }

  @Get('goals/achievements')
  listAchievements(@Req() req: AuthenticatedRequest, @Query('employeeId') employeeId?: string) {
    return this.growth.listEmployeeAchievements(req.user, employeeId);
  }

  @Get('goals/email-logs')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  listGoalEmailLogs(@Req() req: AuthenticatedRequest) {
    return this.growth.listGoalEmailLogs(req.user);
  }

  @Post('goals/email-logs/:id/resend')
  @Roles(UserRole.ADMIN)
  resendGoalEmail(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.growth.resendGoalEmail(req.user, id);
  }

  @Post('goals')
  createGoal(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createGoalSchema)) body: any,
  ) {
    return this.growth.createGoal(req.user, body);
  }

  @Patch('goals/:id/progress')
  updateGoalProgress(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateGoalProgressSchema)) body: any,
  ) {
    return this.growth.updateGoalProgress(req.user, id, body);
  }

  @Post('goals/:id/submit')
  submitGoalCompletion(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(submitGoalSchema)) body: { evidenceNote?: string | null },
  ) {
    return this.growth.submitGoalCompletion(req.user, id, body.evidenceNote);
  }

  @Patch('goals/milestones/:milestoneId')
  toggleMilestone(
    @Req() req: AuthenticatedRequest,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body(new ZodValidationPipe(milestoneToggleSchema)) body: { isCompleted: boolean },
  ) {
    return this.growth.toggleMilestone(req.user, milestoneId, body.isCompleted);
  }

  @Post('goals/:id/review')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  reviewGoal(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewGoalSchema)) body: any,
  ) {
    return this.growth.reviewGoal(req.user, id, body);
  }

  @Get('learning')
  listLearning(@Req() req: AuthenticatedRequest, @Query('employeeId') employeeId?: string) {
    return this.growth.listSkillsAndLearning(req.user, employeeId);
  }

  @Post('learning/skills')
  upsertSkill(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createSkillSchema)) body: any,
  ) {
    return this.growth.upsertSkill(req.user, body);
  }

  @Post('learning/plans')
  createLearningPlan(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createLearningPlanSchema)) body: any,
  ) {
    return this.growth.createLearningPlan(req.user, body);
  }

  @Post('learning/plans/:id/evidence')
  submitEvidence(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(submitLearningEvidenceSchema)) body: { evidenceNote: string },
  ) {
    return this.growth.submitLearningEvidence(req.user, id, body.evidenceNote);
  }

  @Post('learning/plans/:id/verify')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  verifyLearningPlan(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(verifyLearningSchema)) body: { approved: boolean },
  ) {
    return this.growth.verifyLearningPlan(req.user, id, body.approved);
  }
}
