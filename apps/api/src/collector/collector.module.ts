import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CollectionRunService } from './collection-run.service';
import { CollectorScheduler } from './collector.scheduler';

/**
 * The collector and its schedule (docs/adr/0001-collector-in-api.md).
 *
 * @remarks
 * The export is for the manual refresh of the maintainer endpoints.
 */
@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [CollectionRunService, CollectorScheduler],
  exports: [CollectionRunService],
})
export class CollectorModule {}
