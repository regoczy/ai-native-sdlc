import { Module } from '@nestjs/common';
import { CollectorModule } from './collector/collector.module';
import { ConfigModule } from './config/config.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DbModule } from './db/db.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [ConfigModule, DbModule, DashboardModule, CollectorModule],
  controllers: [HealthController],
})
export class AppModule {}
