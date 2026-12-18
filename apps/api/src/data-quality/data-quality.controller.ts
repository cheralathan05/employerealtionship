import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  DataQualityIssueType,
  DataQualitySeverity,
  DataQualityStatus,
  UserRole,
} from '@prisma/client';
import { resolveDataQualityIssueSchema } from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DataQualityService } from './data-quality.service';

@Controller('data-quality')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class DataQualityController {
  constructor(private readonly dataQualityService: DataQualityService) {}

  @Get('issues')
  async listIssues(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: DataQualityStatus,
    @Query('severity') severity?: DataQualitySeverity,
    @Query('issueType') issueType?: DataQualityIssueType,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.dataQualityService.listIssues(req.user.organizationId, {
      status,
      severity,
      issueType,
      employeeId,
    });
  }

  @Get('issues/:id')
  async getIssue(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.dataQualityService.getIssueById(id, req.user.organizationId);
  }

  @Post('issues/:id/resolve')
  @HttpCode(HttpStatus.OK)
  async resolveIssue(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(resolveDataQualityIssueSchema))
    body: { status: 'ACKNOWLEDGED' | 'RESOLVED'; resolutionNote: string },
  ) {
    return this.dataQualityService.resolveIssue(id, req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  async scan(@Req() req: AuthenticatedRequest) {
    return this.dataQualityService.scanOrganization(req.user.organizationId);
  }
}
