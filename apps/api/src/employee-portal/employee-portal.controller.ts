import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { UserRole } from '@prisma/client';
import {
  createSupportRequestSchema,
  employeeCorrectionRequestSchema,
  monitoringAckSchema,
  updateEmployeeProfileSchema,
  updateEmployeeSettingsSchema,
} from '@tekzow/shared';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { NotificationsService } from '../notifications/notifications.service';
import { ReportsService, ReportType } from '../reports/reports.service';
import { SessionsService } from '../sessions/sessions.service';
import { EmployeePortalService } from './employee-portal.service';
import { SessionIntelligenceService } from './session-intelligence.service';

const ALLOWED_EMPLOYEE_REPORT_TYPES = new Set<ReportType>([
  'daily',
  'weekly',
  'monthly',
  'activity',
  'attendance',
  'data-quality',
]);

@Controller('employee')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeePortalController {
  constructor(
    private readonly portalService: EmployeePortalService,
    private readonly intelligenceService: SessionIntelligenceService,
    private readonly sessionsService: SessionsService,
    private readonly notificationsService: NotificationsService,
    private readonly reportsService: ReportsService,
  ) {}

  private normalizeReportType(raw?: string): ReportType {
    return raw && ALLOWED_EMPLOYEE_REPORT_TYPES.has(raw as ReportType)
      ? (raw as ReportType)
      : 'weekly';
  }

  private requireEmployeeId(req: AuthenticatedRequest): string {
    if (!req.user.employeeId) {
      throw new ForbiddenException('Employee profile is required');
    }
    return req.user.employeeId;
  }

  @Get('onboarding')
  async getOnboarding(@Req() req: AuthenticatedRequest) {
    return this.portalService.getOnboarding(req.user);
  }

  @Post('onboarding/complete')
  @HttpCode(HttpStatus.OK)
  async completeOnboarding(@Req() req: AuthenticatedRequest) {
    return this.portalService.completeOnboarding(req.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get('me')
  async getProfile(@Req() req: AuthenticatedRequest) {
    return this.portalService.getProfile(req.user);
  }

  @Patch('me')
  async updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(updateEmployeeProfileSchema)) body: { phone?: string | null },
  ) {
    return this.portalService.updateProfile(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get('dashboard')
  async getDashboard(@Req() req: AuthenticatedRequest) {
    return this.portalService.getDashboard(req.user);
  }

  @Get('attendance')
  async getAttendance(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.portalService.getAttendance(req.user, { from, to });
  }

  @Get('attendance/:date')
  async getAttendanceByDate(
    @Param('date') date: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.portalService.getAttendanceByDate(req.user, date);
  }

  @Get('sessions')
  async listSessions(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.portalService.listSessions(req.user, {
      from,
      to,
      status,
      search,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 15,
    });
  }

  @Get('sessions/:id')
  async getSessionDetail(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.getSessionOverview(req.user, id);
  }

  @Get('sessions/:sessionId/timeline')
  async getSessionTimeline(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Query('category') category?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.intelligenceService.getSessionTimeline(req.user, sessionId, { category, from, to });
  }

  @Get('sessions/:sessionId/activity')
  async getSessionActivity(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.intelligenceService.getSessionActivity(req.user, sessionId, { from, to });
  }

  @Get('sessions/:sessionId/breaks')
  async getSessionBreaks(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.getSessionBreaks(req.user, sessionId);
  }

  @Get('sessions/:sessionId/device')
  async getSessionDevice(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.getSessionDevice(req.user, sessionId);
  }

  @Get('sessions/:sessionId/telemetry')
  async getSessionTelemetry(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Query('interval') interval?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.intelligenceService.getSessionTelemetry(req.user, sessionId, { interval, from, to });
  }

  @Get('sessions/:sessionId/data-quality')
  async getSessionDataQuality(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.getSessionDataQuality(req.user, sessionId);
  }

  @Get('sessions/:sessionId/audit')
  async getSessionAudit(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.getSessionAudit(req.user, sessionId);
  }

  @Get('sessions/:sessionId/export/activity')
  async exportSessionActivityCsv(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.intelligenceService.exportSessionCsv(req.user, sessionId, 'activity');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
    return csv.content;
  }

  @Get('sessions/:sessionId/export/attendance')
  async exportSessionAttendanceCsv(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.intelligenceService.exportSessionCsv(req.user, sessionId, 'attendance');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
    return csv.content;
  }

  @Post('sessions/:sessionId/reports/pdf')
  async generateSessionPdf(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.generateSessionPdfReport(req.user, sessionId, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Get('reports/preview')
  async previewComprehensiveReport(
    @Req() req: AuthenticatedRequest,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const employeeId = this.requireEmployeeId(req);
    return this.reportsService.generateComprehensiveReport(
      req.user.organizationId,
      this.normalizeReportType(type),
      { from, to, employeeId },
      { name: req.user.fullName, email: req.user.email, scope: 'EMPLOYEE' },
    );
  }

  @Get('reports/comprehensive')
  async getComprehensiveReport(
    @Req() req: AuthenticatedRequest,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const employeeId = this.requireEmployeeId(req);
    return this.reportsService.generateComprehensiveReport(
      req.user.organizationId,
      this.normalizeReportType(type),
      { from, to, employeeId },
      { name: req.user.fullName, email: req.user.email, scope: 'EMPLOYEE' },
    );
  }

  @Get('reports/export/csv')
  async exportComprehensiveCsv(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('bundle') bundle?: string,
  ) {
    const employeeId = this.requireEmployeeId(req);
    const safeType = this.normalizeReportType(type);
    const meta = { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null };

    if (bundle === 'zip') {
      const zip = await this.reportsService.exportCsvZipBundle(
        req.user,
        safeType,
        { from, to, employeeId },
        meta,
      );
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="personal-${zip.filename}"`);
      res.setHeader('X-Report-Id', zip.reportId);
      res.setHeader('X-Export-Count', String(zip.recordCount));
      res.send(zip.buffer);
      return;
    }

    const csv = await this.reportsService.exportCsv(
      req.user,
      safeType,
      { from, to, employeeId },
      meta,
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="personal-${csv.filename}"`);
    res.setHeader('X-Report-Id', csv.reportId);
    res.setHeader('X-Export-Count', String(csv.recordCount));
    res.send(csv.content);
  }

  @Get('reports/export/pdf')
  async exportComprehensivePdf(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const employeeId = this.requireEmployeeId(req);
    const safeType = this.normalizeReportType(type);
    const pdf = await this.reportsService.exportPdf(
      req.user,
      safeType,
      { from, to, employeeId },
      { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null },
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="personal-${pdf.filename}"`);
    res.setHeader('X-Report-Id', pdf.reportId);
    res.setHeader('X-Export-Count', String(pdf.recordCount));
    res.setHeader('Content-Length', String(pdf.buffer.length));
    res.send(pdf.buffer);
  }

  @Get('reports/:reportId')
  async getReportStatus(
    @Param('reportId', ParseUUIDPipe) reportId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligenceService.getReportStatus(req.user, reportId);
  }

  @Get('reports/:reportId/download')
  async downloadSessionPdf(
    @Param('reportId', ParseUUIDPipe) reportId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const file = await this.intelligenceService.downloadReport(req.user, reportId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Content-Length', String(file.buffer.length));
    res.send(file.buffer);
  }

  @Get('analytics')
  async getAnalyticsDefault(
    @Req() req: AuthenticatedRequest,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const safePeriod =
      period === 'weekly' || period === 'monthly' ? period : 'daily';
    return this.portalService.getAnalytics(req.user, safePeriod, { from, to });
  }

  @Get('analytics/:period')
  async getAnalytics(
    @Param('period') period: string,
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const safePeriod =
      period === 'weekly' || period === 'monthly' ? period : 'daily';
    return this.portalService.getAnalytics(req.user, safePeriod, { from, to });
  }

  @Get('reports')
  async getReports(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('format') format?: string,
  ) {
    if (format === 'zip' || format === 'pdf') {
      const employeeId = this.requireEmployeeId(req);
      const safeType = this.normalizeReportType(period);
      const meta = { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null };
      if (format === 'zip') {
        const zip = await this.reportsService.exportCsvZipBundle(
          req.user,
          safeType,
          { from, to, employeeId },
          meta,
        );
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="personal-${zip.filename}"`);
        res.setHeader('X-Report-Id', zip.reportId);
        res.setHeader('X-Export-Count', String(zip.recordCount));
        return new StreamableFile(zip.buffer);
      }
      const pdf = await this.reportsService.exportPdf(
        req.user,
        safeType,
        { from, to, employeeId },
        meta,
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="personal-${pdf.filename}"`);
      res.setHeader('X-Report-Id', pdf.reportId);
      res.setHeader('X-Export-Count', String(pdf.recordCount));
      return new StreamableFile(pdf.buffer);
    }

    const report = await this.portalService.getReport(req.user, { period, from, to });
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="tekzow-attendance-${report.range.from}-to-${report.range.to}.csv"`,
      );
      return report.csv;
    }
    return {
      range: report.range,
      timezone: report.timezone,
      summary: report.summary,
      analyticsTotals: report.analyticsTotals,
      days: report.days,
    };
  }

  @Get('devices')
  async listDevices(@Req() req: AuthenticatedRequest) {
    return this.portalService.listDevices(req.user);
  }

  @Get('notifications')
  async listNotifications(
    @Req() req: AuthenticatedRequest,
    @Query('unreadOnly') unreadOnly?: string,
  ) {
    return this.portalService.listNotifications(req.user, unreadOnly === 'true');
  }

  @Patch('notifications/:id/read')
  async markNotificationRead(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.notificationsService.markRead(
      id,
      req.user.organizationId,
      req.user.userId,
      false,
    );
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  async markAllNotificationsRead(@Req() req: AuthenticatedRequest) {
    return this.notificationsService.markAllRead(
      req.user.organizationId,
      req.user.userId,
      false,
    );
  }

  @Get('correction-requests')
  async listCorrections(@Req() req: AuthenticatedRequest) {
    return this.sessionsService.listPendingCorrections(req.user);
  }

  @Post('correction-requests')
  async submitCorrection(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(employeeCorrectionRequestSchema)) body: any,
  ) {
    return this.sessionsService.requestCorrection(req.user, body);
  }

  @Get('privacy')
  async getPrivacy(@Req() req: AuthenticatedRequest) {
    return this.portalService.getPrivacyInfo(req.user);
  }

  @Get('monitoring-acknowledgement')
  async getMonitoringAck(@Req() req: AuthenticatedRequest) {
    return this.portalService.getPrivacyInfo(req.user);
  }

  @Post('monitoring-acknowledgement')
  @HttpCode(HttpStatus.OK)
  async ackMonitoring(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(monitoringAckSchema))
    body: { deviceId?: string | null; version: string },
  ) {
    return this.portalService.acknowledgeMonitoring(req.user, body, req.ip);
  }

  @Get('privacy/acknowledgement')
  async getPrivacyAckAlias(@Req() req: AuthenticatedRequest) {
    return this.portalService.getPrivacyInfo(req.user);
  }

  @Post('privacy/acknowledgement')
  @HttpCode(HttpStatus.OK)
  async postPrivacyAckAlias(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(monitoringAckSchema))
    body: { deviceId?: string | null; version: string },
  ) {
    return this.portalService.acknowledgeMonitoring(req.user, body, req.ip);
  }

  @Get('settings')
  async getSettings(@Req() req: AuthenticatedRequest) {
    return this.portalService.getSettings(req.user);
  }

  @Patch('settings')
  async updateSettings(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(updateEmployeeSettingsSchema))
    body: { preferredTheme?: 'dark' | 'light'; notifyOnCorrectionDecision?: boolean },
  ) {
    return this.portalService.updateSettings(req.user, body);
  }

  @Get('support')
  async listSupport(@Req() req: AuthenticatedRequest) {
    return this.portalService.listSupportRequests(req.user);
  }

  @Post('support')
  async createSupport(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createSupportRequestSchema))
    body: { category: string; subject: string; description: string; sessionId?: string | null },
  ) {
    return this.portalService.createSupportRequest(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }
}
