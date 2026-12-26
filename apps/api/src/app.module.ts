import { Module } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AnalyticsModule } from './analytics/analytics.module';
import { AttendanceModule } from './attendance/attendance.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DataQualityModule } from './data-quality/data-quality.module';
import { DevicesModule } from './devices/devices.module';
import { EmailModule } from './email/email.module';
import { EmployeePortalModule } from './employee-portal/employee-portal.module';
import { EmployeesModule } from './employees/employees.module';
import { InvitationsModule } from './invitations/invitations.module';
import { LearningModule } from './learning/learning.module';
import { LeaveModule } from './leave/leave.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrganizationModule } from './organization/organization.module';
import { PrismaModule } from './prisma/prisma.module';
import { PublicModule } from './public/public.module';
import { ReportsModule } from './reports/reports.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { SessionsModule } from './sessions/sessions.module';
import { TrackingModule } from './tracking/tracking.module';
import { WebSocketModule } from './websocket/websocket.module';
import { WorkforceModule } from './workforce/workforce.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 600,
      },
    ]),
    PrismaModule,
    AuditModule,
    DataQualityModule,
    EmailModule,
    NotificationsModule,
    WebSocketModule,
    AuthModule,
    OrganizationModule,
    PublicModule,
    EmployeesModule,
    InvitationsModule,
    LearningModule,
    LeaveModule,
    DevicesModule,
    EmployeePortalModule,
    TrackingModule,
    SessionsModule,
    DashboardModule,
    AttendanceModule,
    AnalyticsModule,
    ReportsModule,
    SchedulerModule,
    WorkforceModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
