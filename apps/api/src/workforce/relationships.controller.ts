import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  createDepartmentSchema,
  createTeamSchema,
  updateRelationshipSchema,
  updateTeamMembersSchema,
} from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RelationshipsService } from './relationships.service';

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RelationshipsController {
  constructor(private readonly relationships: RelationshipsService) {}

  @Get('departments')
  listDepartments(@Req() req: AuthenticatedRequest) {
    return this.relationships.listDepartments(req.user.organizationId);
  }

  @Post('departments')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  createDepartment(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createDepartmentSchema)) body: any,
  ) {
    return this.relationships.createDepartment(req.user, body);
  }

  @Get('teams')
  listTeams(@Req() req: AuthenticatedRequest) {
    return this.relationships.listTeams(req.user);
  }

  @Post('teams')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  createTeam(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createTeamSchema)) body: any,
  ) {
    return this.relationships.createTeam(req.user, body);
  }

  @Patch('teams/:id/members')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  updateTeamMembers(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateTeamMembersSchema)) body: any,
  ) {
    return this.relationships.updateTeamMembers(req.user, id, body);
  }

  @Get('my-relationship')
  getMyRelationship(@Req() req: AuthenticatedRequest) {
    return this.relationships.getRelationshipProfile(req.user, req.user.employeeId ?? '');
  }

  @Get('employees/:id/relationship')
  getEmployeeRelationship(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.relationships.getRelationshipProfile(req.user, id);
  }

  @Patch('employees/:id/relationship')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER)
  updateEmployeeRelationship(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateRelationshipSchema)) body: any,
  ) {
    return this.relationships.updateEmployeeRelationship(req.user, id, body);
  }
}
