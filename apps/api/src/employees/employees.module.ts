import { Module } from '@nestjs/common';
import { InvitationsModule } from '../invitations/invitations.module';
import { WorkforceModule } from '../workforce/workforce.module';
import { EmployeesController } from './employees.controller';
import { EmployeesService } from './employees.service';

@Module({
  imports: [InvitationsModule, WorkforceModule],
  controllers: [EmployeesController],
  providers: [EmployeesService],
  exports: [EmployeesService],
})
export class EmployeesModule {}
