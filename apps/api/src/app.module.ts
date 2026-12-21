import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CollectorModule } from './collector/collector.module';
import { ConfigModule } from './config/config.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DbModule } from './db/db.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    DashboardModule,
    CollectorModule,
    AuthModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
