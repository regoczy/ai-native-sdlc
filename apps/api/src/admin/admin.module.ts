import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CollectorModule } from '../collector/collector.module';
import { AdminController } from './admin.controller';
import { AdminRepository } from './admin.repository';

/**
 * The maintainer endpoints: the manual refresh and the lists of collection runs
 * and audit records (contracts/dashboard-api.md, "Maintainer endpoints").
 */
@Module({
  imports: [AuthModule, CollectorModule],
  controllers: [AdminController],
  providers: [AdminRepository],
})
export class AdminModule {}
