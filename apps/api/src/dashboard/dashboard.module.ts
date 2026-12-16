import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { FactsRepository } from './facts.repository';

/**
 * The public dashboard endpoint and what it reads (contracts/dashboard-api.md).
 */
@Module({
  controllers: [DashboardController],
  providers: [DashboardService, FactsRepository],
})
export class DashboardModule {}
