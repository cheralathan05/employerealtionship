import { forwardRef, Global, Module } from '@nestjs/common';
import { TrackingModule } from '../tracking/tracking.module';
import { AdminHardwareController } from './admin-hardware.controller';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { HardwareTelemetryService } from './hardware-telemetry.service';

@Global()
@Module({
  imports: [forwardRef(() => TrackingModule)],
  controllers: [DevicesController, AdminHardwareController],
  providers: [DevicesService, HardwareTelemetryService],
  exports: [DevicesService, HardwareTelemetryService],
})
export class DevicesModule {}
