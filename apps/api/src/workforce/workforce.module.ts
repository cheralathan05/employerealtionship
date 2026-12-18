import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { CollaborationController } from './collaboration.controller';
import { CollaborationService } from './collaboration.service';
import { GrowthController } from './growth.controller';
import { GrowthService } from './growth.service';
import { InsightsController } from './insights.controller';
import { InsightsService } from './insights.service';
import { PerformanceController } from './performance.controller';
import { PerformanceService } from './performance.service';
import { RelationshipsController } from './relationships.controller';
import { RelationshipsService } from './relationships.service';
import { BonusPaymentProviderService } from './bonus-payment-provider.service';
import { BonusWebhookController, RewardsController } from './rewards.controller';
import { RewardsService } from './rewards.service';
import { SmartRankingService } from './smart-ranking.service';
import { WorkforceScopeService } from './workforce-scope.service';

@Module({
  imports: [AuthModule],
  controllers: [
    RelationshipsController,
    CollaborationController,
    ChatController,
    PerformanceController,
    RewardsController,
    BonusWebhookController,
    GrowthController,
    InsightsController,
  ],
  providers: [
    WorkforceScopeService,
    RelationshipsService,
    CollaborationService,
    ChatService,
    PerformanceService,
    SmartRankingService,
    BonusPaymentProviderService,
    RewardsService,
    GrowthService,
    InsightsService,
  ],
  exports: [WorkforceScopeService, SmartRankingService],
})
export class WorkforceModule {}
