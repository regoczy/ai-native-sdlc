import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { toLoggableError } from '../http/logger';
import { CollectionRunService } from './collection-run.service';

/** The time between the start of the application and the first run (research.md R2). */
const FIRST_RUN_DELAY_MS = 30 * 1000;

const MINUTE_MS = 60 * 1000;

/** The name of the timers in the registry of `@nestjs/schedule`. */
const TIMER_NAME = 'collection-run';

/**
 * Starts the scheduled collection runs: the first one 30 seconds after the
 * application starts, the later ones at the configured interval (FR-017,
 * research.md R2).
 *
 * @remarks
 * The interval comes from the configuration, so the timers are added to the
 * registry here and not with the decorators of `@nestjs/schedule`, which take
 * only constants. The registry clears them when the application closes.
 */
@Injectable()
export class CollectorScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(CollectorScheduler.name);

  /**
   * @param config - The configuration of the application.
   * @param runs - The service that does a collection run.
   * @param registry - The registry that owns the timers.
   */
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly runs: CollectionRunService,
    private readonly registry: SchedulerRegistry,
  ) {}

  /** Schedules the runs, or nothing if the collector is switched off. */
  onApplicationBootstrap(): void {
    const { collector, collectIntervalMinutes } = this.config;
    if (!collector.enabled) {
      this.logger.log('The collector is switched off; no runs are scheduled');
      return;
    }
    const firstRun = setTimeout(() => {
      // The interval counts from the first run.
      const laterRuns = setInterval(
        () => void this.startRun(),
        collectIntervalMinutes * MINUTE_MS,
      );
      this.registry.addInterval(TIMER_NAME, laterRuns);
      void this.startRun();
    }, FIRST_RUN_DELAY_MS);
    this.registry.addTimeout(TIMER_NAME, firstRun);
  }

  /**
   * Starts one scheduled run; never rejects.
   *
   * @remarks
   * A run that cannot start, for example because the database does not answer,
   * must not end the process: the next one follows at the interval.
   */
  private async startRun(): Promise<void> {
    try {
      const { status } = await this.runs.start('scheduled');
      if (status === 'already_running') {
        this.logger.log(
          'The scheduled collection run was skipped: another run is in progress',
        );
      }
    } catch (error) {
      // The message of a foreign error can hold a credential (FR-023).
      const { summary, stack } = toLoggableError(error);
      this.logger.error(
        `The scheduled collection run could not start: ${summary}`,
        stack,
      );
    }
  }
}
