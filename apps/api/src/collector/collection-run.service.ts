import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import { RequestError } from 'octokit';
import type { AppConfig, CollectorConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import type { Db } from '../db/db';
import { DB } from '../db/db.module';
import type {
  CollectionRunItemCounts,
  CollectionRunTable,
  Database,
} from '../db/tables';
import { SafeMessageError, toLoggableError } from '../http/logger';
import { fetchChanges } from './fetch/changes.fetcher';
import { fetchDeployments } from './fetch/deployments.fetcher';
import { fetchIncidents } from './fetch/incidents.fetcher';
import { fetchReviews } from './fetch/reviews.fetcher';
import { fetchTraceability } from './fetch/traceability.fetcher';
import { createGitHubClient } from './github/github.client';
import { acquireRunLock, type RunLock } from './run-lock';
import {
  type ChangesAndIncidents,
  writeChangesAndIncidents,
} from './write/changes.writer';
import {
  type DeploymentsAndTraceability,
  writeDeploymentsAndTraceability,
} from './write/deployments.writer';

/** The overall time limit of a run in milliseconds (research.md R2). */
const TIME_LIMIT_MS = 10 * 60 * 1000;

/** The time between two attempts to cancel the write of an aborted run. */
const CANCEL_INTERVAL_MS = 500;

/** Injection token of the optional {@link CollectionRunOptions}. */
export const COLLECTION_RUN_OPTIONS = Symbol('COLLECTION_RUN_OPTIONS');

/** Settings of {@link CollectionRunService} that only tests change. */
export interface CollectionRunOptions {
  /** The `fetch` function of the requests to GitHub; the global one by default. */
  readonly fetch?: typeof fetch;
  /** The length of one second of a wait before a retry, in milliseconds. */
  readonly waitUnitMs?: number;
  /** The overall time limit of a run in milliseconds; 10 minutes by default. */
  readonly timeLimitMs?: number;
}

/** How a collection run ended. */
export type CollectionRunOutcome = Exclude<
  CollectionRunTable['outcome'],
  'running'
>;

/** The answer to the request to start a collection run. */
export type CollectionRunStart =
  | {
      readonly status: 'started';
      /** The ID of the row in the table `collection_run`. */
      readonly runId: number;
      /** Resolves when the run has ended and its lock is released; never rejects. */
      readonly finished: Promise<CollectionRunOutcome>;
    }
  /** Another run is in progress, so none was started. */
  | { readonly status: 'already_running' };

/** A run was requested although the collector is switched off. */
export class CollectorDisabledError extends SafeMessageError {
  override readonly name = 'CollectorDisabledError';
}

/** The run did not end within its time limit. */
export class CollectionTimeoutError extends SafeMessageError {
  override readonly name = 'CollectionTimeoutError';
}

/** A request to GitHub failed; the message holds only the status. */
export class GitHubRequestError extends SafeMessageError {
  override readonly name = 'GitHubRequestError';
}

/** The row of the run is not `running` any more when the run wants to succeed. */
export class CollectionRunSupersededError extends SafeMessageError {
  override readonly name = 'CollectionRunSupersededError';
}

/** The settings of the collector when it is enabled. */
type EnabledCollectorConfig = Extract<CollectorConfig, { enabled: true }>;

/** Everything a run read from GitHub, before any of it is written. */
type FetchedData = ChangesAndIncidents & DeploymentsAndTraceability;

/** A run in progress. */
interface ActiveRun {
  /** The ID of the row in the table `collection_run`. */
  readonly id: string;
  readonly startedAt: Date;
  /** The end of the time limit. */
  readonly deadline: Date;
}

/**
 * Runs the collector: one run at a time, all data or none (plan.md,
 * "Collection run", and docs/adr/0001-collector-in-api.md).
 */
@Injectable()
export class CollectionRunService {
  private readonly logger = new Logger(CollectionRunService.name);

  /**
   * @param config - The configuration of the application.
   * @param db - The database of the application.
   * @param options - The settings that tests change.
   */
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DB) private readonly db: Db,
    @Optional()
    @Inject(COLLECTION_RUN_OPTIONS)
    private readonly options: CollectionRunOptions = {},
  ) {}

  /**
   * Starts a collection run, unless one is in progress.
   *
   * @remarks
   * Returns as soon as the run is recorded; the run itself goes on in the
   * background. A run that fails is recorded as `failed` and logged, and
   * leaves the collected data as it was (FR-020).
   *
   * @param trigger - What started the run.
   * @returns The ID of the started run and its end, or that another run is in
   * progress.
   * @throws {@link CollectorDisabledError} if the collector is switched off, and
   * the error of the database if the run cannot be recorded.
   */
  async start(
    trigger: CollectionRunTable['trigger'],
  ): Promise<CollectionRunStart> {
    const { collector } = this.config;
    if (!collector.enabled) {
      throw new CollectorDisabledError('The collector is switched off');
    }
    const lock = await acquireRunLock(this.config.databaseUrl);
    if (!lock) {
      return { status: 'already_running' };
    }
    let run: ActiveRun;
    try {
      await this.failOrphanedRuns(lock);
      run = await this.recordStart(lock, trigger);
    } catch (error) {
      await lock.release();
      throw error;
    }
    return {
      status: 'started',
      runId: Number(run.id),
      finished: this.execute(run, collector, lock),
    };
  }

  /**
   * Marks the runs that a crashed process left `running` as failed.
   *
   * @remarks
   * No other run is in progress while the lock is held. The update runs on the
   * connection of the lock: if the lock is lost, it fails, and does not mark the
   * run that took the lock over.
   */
  private async failOrphanedRuns(lock: RunLock): Promise<void> {
    const query = this.db
      .updateTable('collection_run')
      .set({
        outcome: 'failed',
        finished_at: new Date(),
        error_summary: 'The run was interrupted before it ended',
      })
      .where('outcome', '=', 'running')
      .returning('id')
      .compile();
    for (const { id } of await lock.execute(query)) {
      this.logger.warn(
        `Collection run ${id} was interrupted; marked as failed`,
      );
    }
  }

  /** Inserts the row of a new run, on the connection of the lock. */
  private async recordStart(
    lock: RunLock,
    trigger: CollectionRunTable['trigger'],
  ): Promise<ActiveRun> {
    const startedAt = new Date();
    const query = this.db
      .insertInto('collection_run')
      .values({ trigger, started_at: startedAt, outcome: 'running' })
      .returning('id')
      .compile();
    const [{ id }] = await lock.execute(query);
    const timeLimitMs = this.options.timeLimitMs ?? TIME_LIMIT_MS;
    return {
      id,
      startedAt,
      deadline: new Date(startedAt.getTime() + timeLimitMs),
    };
  }

  /** Fetches, then writes, and records how the run ended; never rejects. */
  private async execute(
    run: ActiveRun,
    collector: EnabledCollectorConfig,
    lock: RunLock,
  ): Promise<CollectionRunOutcome> {
    const timeout = new AbortController();
    const timer = setTimeout(
      () =>
        timeout.abort(
          new CollectionTimeoutError(
            'The run did not end within its time limit',
          ),
        ),
      run.deadline.getTime() - Date.now(),
    );
    const signal = AbortSignal.any([timeout.signal, lock.lost]);
    try {
      const data = await untilAborted(
        this.fetchAll(run, collector, signal),
        signal,
      );
      const counts = await this.write(run, data, signal);
      this.logger.log(
        `Collection run ${run.id} succeeded: ${JSON.stringify(counts)}`,
      );
      return 'succeeded';
    } catch (error) {
      // After an abort, the error is only that of the interrupted step.
      await this.recordFailure(run, signal.aborted ? signal.reason : error);
      return 'failed';
    } finally {
      clearTimeout(timer);
      await lock.release();
    }
  }

  /** Reads everything from GitHub into memory; writes nothing. */
  private async fetchAll(
    { startedAt: now, deadline }: ActiveRun,
    collector: EnabledCollectorConfig,
    signal: AbortSignal,
  ): Promise<FetchedData> {
    const storedDeployments = await this.db
      .selectFrom('deployment')
      .select(['run_number', 'sha', 'deployed_at', 'record_status'])
      .execute();
    const storedCommits = await this.db
      .selectFrom('deployment_commit')
      .select('sha')
      .execute();
    const storedIncidents = await this.db
      .selectFrom('incident')
      .select(['issue_number', 'opened_at', 'closed_at'])
      .orderBy('issue_number')
      .execute();
    const storedSnapshot = await this.db
      .selectFrom('traceability_snapshot')
      .select('commit_sha')
      .executeTakeFirst();

    const baseFetch = this.options.fetch ?? fetch;
    const client = await createGitHubClient({
      appId: collector.githubAppId,
      installationId: collector.githubAppInstallationId,
      privateKey: collector.githubAppPrivateKey,
      repository: this.config.githubRepository,
      deadline,
      // Ends the open request, and every later one, when the run is aborted.
      fetch: (input, init) => baseFetch(input, { ...init, signal }),
      waitUnitMs: this.options.waitUnitMs,
    });
    const accounts = {
      agentAccountId: collector.agentAccountId,
      aiReviewerAccountId: collector.aiReviewerAccountId,
    };
    // One after another, as GitHub asks of its clients.
    const changes = await fetchChanges({ client, accounts, now });
    const reviews = await fetchReviews({
      client,
      accounts,
      prNumbers: changes.map(({ row }) => row.pr_number),
    });
    const incidents = await fetchIncidents({ client, now, storedIncidents });
    const deployments = await fetchDeployments({
      client,
      workflowFile: collector.deployWorkflowFile,
      storedDeployments,
      storedCommitShas: storedCommits.map(({ sha }) => sha),
      now,
    });
    const traceability = await fetchTraceability({
      client,
      workflowFile: collector.ciWorkflowFile,
      storedCommitSha: storedSnapshot?.commit_sha ?? null,
    });
    return { changes, reviews, incidents, deployments, traceability };
  }

  /**
   * Writes the facts and the success of the run in one transaction
   * (data-model.md, "Write strategy of a collection run").
   *
   * @returns The item counts of the run.
   */
  private async write(
    { id }: ActiveRun,
    data: FetchedData,
    signal: AbortSignal,
  ): Promise<CollectionRunItemCounts> {
    const counts = countItems(data);
    await this.db.transaction().execute(async (trx) => {
      await this.cancelOnAbort(trx, signal, async () => {
        await writeChangesAndIncidents(trx, data);
        await writeDeploymentsAndTraceability(trx, data);
        const { numUpdatedRows } = await trx
          .updateTable('collection_run')
          .set({
            outcome: 'succeeded',
            finished_at: new Date(),
            item_counts: counts,
          })
          .where('id', '=', id)
          .where('outcome', '=', 'running')
          .executeTakeFirstOrThrow();
        if (numUpdatedRows !== 1n) {
          // The lock was lost, and the next run marked this one as failed.
          throw new CollectionRunSupersededError(
            'The run was marked as ended before it had written its data',
          );
        }
      });
    });
    return counts;
  }

  /**
   * Does the work of a transaction, and cancels it in the database once the
   * signal aborts.
   *
   * @remarks
   * The work is not just left behind, because it could still commit later. A
   * timeout of the database would not do: it applies to each statement and
   * not to all of them together.
   *
   * @throws The error of the cancelled statement or the reason of the signal if
   * the signal aborts, and any error of the work.
   */
  private async cancelOnAbort(
    trx: Transaction<Database>,
    signal: AbortSignal,
    work: () => Promise<void>,
  ): Promise<void> {
    const { rows } = await sql<{
      pid: number;
    }>`select pg_backend_pid() as pid`.execute(trx);
    signal.throwIfAborted();
    const [{ pid }] = rows;

    let cancelling: Promise<unknown> = Promise.resolve();
    let timer: NodeJS.Timeout | undefined;
    const cancel = (): void => {
      cancelling = cancelling
        .then(() => sql`select pg_cancel_backend(${pid})`.execute(this.db))
        // A failed attempt is repeated.
        .catch(() => undefined);
    };
    const startCancelling = (): void => {
      cancel();
      // An attempt between two statements has no effect, so it is repeated.
      timer = setInterval(cancel, CANCEL_INTERVAL_MS);
    };
    signal.addEventListener('abort', startCancelling, { once: true });
    try {
      await work();
      signal.throwIfAborted();
    } finally {
      signal.removeEventListener('abort', startCancelling);
      clearInterval(timer);
      // No attempt may reach the next user of the connection.
      await cancelling;
    }
  }

  /** Logs the failure and marks the run as failed; never rejects. */
  private async recordFailure(
    { id }: ActiveRun,
    error: unknown,
  ): Promise<void> {
    // Only the classes and codes of the errors and the messages that the API
    // writes itself, never a token, a header, or a response body (FR-023).
    const { summary, stack } = toLoggableError(describeRequestError(error));
    this.logger.error(`Collection run ${id} failed: ${summary}`, stack);
    try {
      await this.db
        .updateTable('collection_run')
        .set({
          outcome: 'failed',
          finished_at: new Date(),
          error_summary: summary,
        })
        .where('id', '=', id)
        .where('outcome', '=', 'running')
        .execute();
    } catch (updateError) {
      // The next run finds the row and marks it.
      const { summary: reason, stack: frames } = toLoggableError(updateError);
      this.logger.error(
        `The failure of collection run ${id} could not be recorded: ${reason}`,
        frames,
      );
    }
  }
}

/**
 * Counts the items that a run writes, per kind (data-model.md
 * `collection_run.item_counts`).
 */
function countItems({
  changes,
  reviews,
  incidents,
  deployments,
  traceability,
}: FetchedData): CollectionRunItemCounts {
  return {
    changes: changes.length,
    aiReviewRounds: reviews.reduce((sum, { rounds }) => sum + rounds.length, 0),
    findings: reviews.reduce((sum, { findings }) => sum + findings.length, 0),
    deployments: deployments.added.length + deployments.repaired.length,
    incidents: incidents.incidents.length,
    scenarios:
      traceability.status === 'read' ? traceability.scenarios.length : 0,
  };
}

/**
 * Wraps an error of a GitHub request, so that its summary names the status.
 *
 * @remarks
 * The message of the original error holds text of the response, so it is not
 * used.
 */
function describeRequestError(error: unknown): unknown {
  if (!(error instanceof RequestError)) {
    return error;
  }
  return new GitHubRequestError(
    // Without a response, the status of the error is not one of GitHub.
    error.response
      ? `GitHub answered a request with status ${error.status}`
      : 'A request to GitHub got no response',
    { cause: error },
  );
}

/** Waits for the work, but no longer than until the signal aborts. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(signal.reason);
    if (signal.aborted) {
      abort();
    }
    signal.addEventListener('abort', abort, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}
