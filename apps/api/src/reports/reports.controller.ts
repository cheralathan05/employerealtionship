import { Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import { Readable } from 'stream';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ReportsService, ReportType } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('preview')
  async preview(
    @Req() req: AuthenticatedRequest,
    @Query('type') type: ReportType = 'daily',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateComprehensiveReport(
      req.user.organizationId,
      type,
      { from, to, department, employeeId },
      { name: req.user.fullName, email: req.user.email },
    );
  }

  @Get('daily')
  async daily(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateReportData(req.user.organizationId, 'daily', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('weekly')
  async weekly(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateReportData(req.user.organizationId, 'weekly', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('monthly')
  async monthly(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateReportData(req.user.organizationId, 'monthly', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('activity')
  async activity(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateReportData(req.user.organizationId, 'activity', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('attendance')
  async attendance(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateReportData(req.user.organizationId, 'attendance', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('data-quality')
  async dataQuality(
    @Req() req: AuthenticatedRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.reportsService.generateReportData(req.user.organizationId, 'data-quality', {
      from,
      to,
      department,
      employeeId,
    });
  }

  @Get('export/csv')
  async exportCsv(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('type') type: ReportType = 'daily',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
    @Query('bundle') bundle?: string,
  ) {
    const meta = { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null };
    if (bundle === 'zip') {
      const zip = await this.reportsService.exportCsvZipBundle(
        req.user,
        type,
        { from, to, department, employeeId },
        meta,
      );
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${zip.filename}"`);
      res.setHeader('X-Report-Id', zip.reportId);
      res.setHeader('X-Export-Count', String(zip.recordCount));
      res.send(zip.buffer);
      return;
    }

    const result = await this.reportsService.exportCsv(
      req.user,
      type,
      { from, to, department, employeeId },
      meta,
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Report-Id', result.reportId);
    res.setHeader('X-Export-Count', String(result.recordCount));
    Readable.from([result.content]).pipe(res);
  }

  @Get('export/pdf')
  async exportPdf(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('type') type: ReportType = 'daily',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    const result = await this.reportsService.exportPdf(
      req.user,
      type,
      { from, to, department, employeeId },
      { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null },
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Report-Id', result.reportId);
    res.setHeader('X-Export-Count', String(result.recordCount));
    res.send(result.buffer);
  }

  @Get('export/excel')
  async exportExcel(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('type') type: ReportType = 'daily',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('department') department?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    const result = await this.reportsService.exportExcel(
      req.user,
      type,
      { from, to, department, employeeId },
      { ipAddress: req.ip, userAgent: req.headers['user-agent'] ?? null },
    );

    res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Report-Id', result.reportId);
    res.setHeader('X-Export-Count', String(result.recordCount));
    Readable.from([result.content]).pipe(res);
  }
}
