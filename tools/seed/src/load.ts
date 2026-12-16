import {
  type Insertable,
  Kysely,
  PostgresDialect,
  sql,
  type Transaction,
} from 'kysely';
import { Pool } from 'pg';
import type { Database } from '../../../apps/api/src/db/tables';
import { buildBaseDataset, type GoldenDataset } from '../golden/base';
import { buildMixedDataset, buildStaleDataset } from '../golden/variants';
import { LoadError } from './loggable-error';

/** The name of a golden dataset: `base` or one of its variants. */
export type Variant = 'base' | 'mixed' | 'stale';

/** The datasets the loader can load, by name. */
const BUILDERS: Readonly<Record<Variant, (loadTime: Date) => GoldenDataset>> = {
  base: buildBaseDataset,
  mixed: buildMixedDataset,
  stale: buildStaleDataset,
};

/**
 * The tables the loader replaces: every fact table of data-model.md and
 * `collection_run`.
 *
 * @remarks
 * `audit_record` is not among them: the loader never changes the audit trail.
 */
export const REPLACED_TABLES = [
  'deployment',
  'deployment_commit',
  'incident',
  'change',
  'ai_review_round',
  'review_finding',
  'change_fix_link',
  'acceptance_scenario',
  'traceability_snapshot',
  'collection_run',
] as const satisfies readonly (keyof Database)[];

/** A table the loader replaces. */
type ReplacedTable = (typeof REPLACED_TABLES)[number];

/** The options of the `seed:load` command. */
export interface LoadOptions {
  /** The dataset to load. */
  readonly variant: Variant;
  /** The PostgreSQL connection URL of the database to load it into. */
  readonly databaseUrl: string;
}

/**
 * Reads the options of the `seed:load` command from its arguments and its
 * environment.
 *
 * @remarks
 * The loader refuses to run when `APP_ENV` is `production`, so production
 * shows only real data (research.md R7). The check comes before any
 * connection to the database.
 *
 * @param args - The command-line arguments: nothing, or `--variant=<name>`.
 * @param env - The environment: `APP_ENV` and `DATABASE_URL`.
 * @returns The options; the variant is `base` if the arguments name none.
 * @throws A {@link LoadError} if `APP_ENV` is `production` or not set to a known
 * value, if `DATABASE_URL` is missing, or if an argument is not known. The
 * message never contains the value of an environment variable.
 */
export function parseLoadOptions(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): LoadOptions {
  if (env.APP_ENV === 'production') {
    throw new LoadError(
      'The seed loader refuses to run when APP_ENV is "production".',
    );
  }
  if (env.APP_ENV !== 'development') {
    throw new LoadError('APP_ENV must be "development" or "production".');
  }
  if (!env.DATABASE_URL) {
    throw new LoadError('DATABASE_URL is not set.');
  }

  let variant: Variant = 'base';
  for (const arg of args) {
    const value = arg.startsWith('--variant=')
      ? arg.slice('--variant='.length)
      : undefined;
    if (value === undefined) {
      throw new LoadError(
        `Unknown argument "${arg}". Usage: seed:load [--variant=base|mixed|stale]`,
      );
    }
    if (!isVariant(value)) {
      throw new LoadError(
        `Unknown variant "${value}". Known variants: base, mixed, stale.`,
      );
    }
    variant = value;
  }
  return { variant, databaseUrl: env.DATABASE_URL };
}

/**
 * Tells whether a name is one of the golden datasets.
 *
 * @param name - The name to check.
 */
function isVariant(name: string): name is Variant {
  return Object.hasOwn(BUILDERS, name);
}

/**
 * Builds a golden dataset for a load at `loadTime`.
 *
 * @param variant - The dataset to build.
 * @param loadTime - The time the dataset is loaded.
 */
export function buildDataset(variant: Variant, loadTime: Date): GoldenDataset {
  return BUILDERS[variant](loadTime);
}

/**
 * Replaces the content of every fact table and of `collection_run` with a
 * golden dataset.
 *
 * @remarks
 * One transaction empties the tables and writes the rows, so the database
 * holds either the old content or the whole dataset, never a part of it. The
 * generated IDs of `review_finding` and `collection_run` start at 1 again.
 *
 * @param db - The database, migrated to the latest schema.
 * @param dataset - The rows to write.
 */
export async function loadDataset(
  db: Kysely<Database>,
  dataset: GoldenDataset,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await sql`truncate table ${sql.join(
      REPLACED_TABLES.map((table) => sql.table(table)),
    )} restart identity`.execute(trx);
    await writeDataset(trx, dataset);
  });
}

/**
 * Inserts the rows of a dataset into empty tables.
 *
 * @remarks
 * The order follows the foreign keys: deployments before the changes and
 * commits that name them, changes before their reviews and fix links.
 *
 * @param trx - The transaction of the load.
 * @param dataset - The rows to write.
 */
async function writeDataset(
  trx: Transaction<Database>,
  dataset: GoldenDataset,
): Promise<void> {
  await insertRows(
    trx,
    'deployment',
    dataset.deployments.map((row) => ({
      run_number: row.runNumber,
      run_id: row.runId,
      sha: row.sha,
      deployed_at: row.deployedAt,
      record_status: row.recordStatus,
      type: row.type,
      resolves_incident_number: row.resolvesIncidentNumber,
    })),
  );
  await insertRows(
    trx,
    'deployment_commit',
    dataset.deploymentCommits.map((row) => ({
      run_number: row.runNumber,
      sha: row.sha,
    })),
  );
  await insertRows(
    trx,
    'incident',
    dataset.incidents.map((row) => ({
      issue_number: row.issueNumber,
      opened_at: row.openedAt,
      closed_at: row.closedAt,
      caused_by_run_number: row.causedByRunNumber,
    })),
  );
  await insertRows(
    trx,
    'change',
    dataset.changes.map((row) => ({
      pr_number: row.prNumber,
      opened_at: row.openedAt,
      merged_at: row.mergedAt,
      first_commit_authored_at: row.firstCommitAuthoredAt,
      merge_commit_sha: row.mergeCommitSha,
      author_type: row.authorType,
      ai_assisted: row.aiAssisted,
      workflow_version: row.workflowVersion,
      spec_refs: [...row.specRefs],
      first_deployment_run_number: row.firstDeploymentRunNumber,
      source_updated_at: row.sourceUpdatedAt,
    })),
  );
  await insertRows(
    trx,
    'ai_review_round',
    dataset.aiReviewRounds.map((row) => ({
      pr_number: row.prNumber,
      commit_sha: row.commitSha,
      first_submitted_at: row.firstSubmittedAt,
      result_status: row.resultStatus,
    })),
  );
  await insertRows(
    trx,
    'review_finding',
    dataset.reviewFindings.map((row) => ({
      pr_number: row.prNumber,
      source: row.source,
      commit_sha: row.commitSha,
      severity: row.severity,
      attached_to_line: row.attachedToLine,
      raised_at: row.raisedAt,
    })),
  );
  await insertRows(
    trx,
    'change_fix_link',
    dataset.changeFixLinks.map((row) => ({
      fixing_pr_number: row.fixingPrNumber,
      fixed_pr_number: row.fixedPrNumber,
      kind: row.kind,
    })),
  );
  await insertRows(
    trx,
    'acceptance_scenario',
    dataset.acceptanceScenarios.map((row) => ({
      scenario_id: row.scenarioId,
      spec_id: row.specId,
      covering_tests: [...row.coveringTests],
    })),
  );
  const snapshot = dataset.traceabilitySnapshot;
  await insertRows(trx, 'traceability_snapshot', [
    {
      id: 1,
      commit_sha: snapshot.commitSha,
      generated_at: snapshot.generatedAt,
      unknown_scenario_ids: [...snapshot.unknownScenarioIds],
      report_available: snapshot.reportAvailable,
    },
  ]);
  await insertRows(
    trx,
    'collection_run',
    dataset.collectionRuns.map((row) => ({
      trigger: row.trigger,
      started_at: row.startedAt,
      finished_at: row.finishedAt,
      outcome: row.outcome,
      item_counts: row.itemCounts === null ? null : { ...row.itemCounts },
      error_summary: row.errorSummary,
    })),
  );
}

/**
 * Inserts rows into a table; does nothing if there are none.
 *
 * @param trx - The transaction of the load.
 * @param table - The table.
 * @param rows - The rows to insert.
 */
async function insertRows<T extends ReplacedTable>(
  trx: Transaction<Database>,
  table: T,
  rows: readonly Insertable<Database[T]>[],
): Promise<void> {
  if (rows.length > 0) {
    await trx
      .insertInto(table)
      .values([...rows])
      .execute();
  }
}

/**
 * Creates a Kysely instance on a `pg` connection pool.
 *
 * @param databaseUrl - The PostgreSQL connection URL.
 */
export function connect(databaseUrl: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: databaseUrl }),
    }),
  });
}
