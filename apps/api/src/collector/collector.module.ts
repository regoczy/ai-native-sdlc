import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CollectionRunService } from './collection-run.service';
import { CollectorScheduler } from './collector.scheduler';

/**
 * The collector and its schedule (docs/adr/0001-collector-in-api.md).
 */
@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [CollectionRunService, CollectorScheduler],
})
export class CollectorModule {}
