import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { SessionsModule } from '../sessions/sessions.module';
import { EmployeePortalController } from './employee-portal.controller';
import { EmployeePortalService } from './employee-portal.service';
import { SessionIntelligenceService } from './session-intelligence.service';

@Module({
  imports: [SessionsModule, ReportsModule],
  controllers: [EmployeePortalController],
  providers: [EmployeePortalService, SessionIntelligenceService],
  exports: [EmployeePortalService, SessionIntelligenceService],
})
export class EmployeePortalModule {}
