import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import type { CollectorConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import {
  CollectionRunService,
  type CollectionRunStart,
} from './collection-run.service';

const ENABLED: CollectorConfig = {
  enabled: true,
  githubAppId: 1,
  githubAppInstallationId: 2,
  githubAppPrivateKey: 'unused',
  agentAccountId: 3,
  aiReviewerAccountId: 4,
  deployWorkflowFile: 'deploy.yml',
  ciWorkflowFile: 'ci.yml',
};

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe('CollectorScheduler', () => {
  const start = vi.fn<CollectionRunService['start']>();
  let app: INestApplication | undefined;
  const logError = vi.fn<(...args: unknown[]) => void>();

  beforeEach(() => {
    start.mockReset().mockResolvedValue({
      status: 'started',
      runId: 1,
      finished: Promise.resolve('succeeded'),
    } satisfies CollectionRunStart);
    logError.mockReset();
    vi.spyOn(Logger.prototype, 'log').mockReturnValue(undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(logError);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Starts the whole application with the fake run service and fake timers. */
  async function startApp(
    collector: CollectorConfig,
    collectIntervalMinutes = 15,
  ): Promise<INestApplication> {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...TEST_CONFIG, collectIntervalMinutes, collector })
      .overrideProvider(CollectionRunService)
      .useValue({ start })
      .compile();
    app = module.createNestApplication({ logger: false });
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    await app.init();
    return app;
  }

  it('starts the first scheduled run 30 seconds after startup (FR-017)', async () => {
    await startApp(ENABLED);

    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    expect(start).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(start.mock.calls).toEqual([['scheduled']]);
  });

  it('starts the later runs at the configured interval (FR-017)', async () => {
    await startApp(ENABLED, 15);
    await vi.advanceTimersByTimeAsync(30 * SECOND);

    await vi.advanceTimersByTimeAsync(15 * MINUTE - 1);
    expect(start).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    expect(start.mock.calls).toEqual([
      ['scheduled'],
      ['scheduled'],
      ['scheduled'],
    ]);
  });

  it('schedules nothing when the collector is switched off', async () => {
    await startApp({ enabled: false });

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE);
    expect(start).not.toHaveBeenCalled();
  });

  it('goes on with the schedule after a run that could not start, and logs no foreign message (FR-023)', async () => {
    start.mockRejectedValueOnce(
      Object.assign(new Error('postgres://user:secret@host'), {
        code: 'ECONNREFUSED',
      }),
    );
    await startApp(ENABLED, 15);

    await vi.advanceTimersByTimeAsync(30 * SECOND);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0]).toBe(
      'The scheduled collection run could not start: Error (code ECONNREFUSED)',
    );
    expect(JSON.stringify(logError.mock.calls)).not.toContain('secret');

    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('goes on with the schedule after a run that was refused', async () => {
    start.mockResolvedValueOnce({ status: 'already_running' });
    await startApp(ENABLED, 15);

    await vi.advanceTimersByTimeAsync(30 * SECOND + 15 * MINUTE);
    expect(start).toHaveBeenCalledTimes(2);
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    ['before the first run', 0],
    ['after the first run', 30 * SECOND],
  ])('starts no run once the application closed %s', async (_, elapsed) => {
    const running = await startApp(ENABLED);
    await vi.advanceTimersByTimeAsync(elapsed);
    start.mockClear();

    await running.close();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(start).not.toHaveBeenCalled();
  });
});
