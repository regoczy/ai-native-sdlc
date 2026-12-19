import type { Transaction } from 'kysely';
import type { Database } from '../../db/tables';
import type { FetchedDeployments } from '../fetch/deployments.fetcher';
import type { FetchedTraceability } from '../fetch/traceability.fetcher';
import { batches } from './batches';

/** What {@link writeDeploymentsAndTraceability} writes, as the fetchers return it. */
export interface DeploymentsAndTraceability {
  /** The new deployments of the horizon and the repaired ones. */
  readonly deployments: FetchedDeployments;
  /** The new traceability report, or why there is none. */
  readonly traceability: FetchedTraceability;
}

/**
 * Writes the deployments and the scenario snapshot of a collection run, and
 * links the changes to their first deployment: steps 3 to 5 of data-model.md,
 * "Write strategy of a collection run".
 *
 * @remarks
 * Runs after the changes of the run are written, so that a new change is linked
 * in the same run. Writing the same data again leaves the same rows (FR-018).
 *
 * @param trx - The open transaction of the run; the caller commits it or rolls
 * it back.
 * @param data - The fetched deployments and the fetched traceability report.
 * @throws The error of the database if a statement fails.
 */
export async function writeDeploymentsAndTraceability(
  trx: Transaction<Database>,
  { deployments, traceability }: DeploymentsAndTraceability,
): Promise<void> {
  await writeDeployments(trx, deployments);
  await writeTraceability(trx, traceability);
  await linkFirstDeployments(trx);
}

/**
 * Inserts the new deployments with their commits, and updates the stored ones
 * whose record is readable now.
 *
 * @remarks
 * A stored deployment with a valid record is never changed, and one without a
 * valid record is changed only by a valid one.
 */
async function writeDeployments(
  trx: Transaction<Database>,
  { added, repaired }: FetchedDeployments,
): Promise<void> {
  const rows = [...added.map(({ row }) => row), ...repaired];
  for (const batch of batches(rows)) {
    await trx
      .insertInto('deployment')
      .values(batch)
      .onConflict((conflict) =>
        conflict
          .column('run_number')
          .doUpdateSet(({ ref }) => ({
            run_id: ref('excluded.run_id'),
            sha: ref('excluded.sha'),
            deployed_at: ref('excluded.deployed_at'),
            record_status: ref('excluded.record_status'),
            type: ref('excluded.type'),
            resolves_incident_number: ref('excluded.resolves_incident_number'),
          }))
          .where('deployment.record_status', '<>', 'valid')
          .where('excluded.record_status', '=', 'valid'),
      )
      .execute();
  }

  const commits = added.flatMap(({ row, commitShas }) =>
    commitShas.map((sha) => ({ run_number: row.run_number, sha })),
  );
  for (const batch of batches(commits)) {
    await trx
      .insertInto('deployment_commit')
      .values(batch)
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}

/**
 * Replaces the scenarios and their snapshot if a new report was read.
 *
 * @remarks
 * Otherwise only `traceability_snapshot.report_available` follows the result
 * (contracts/traceability-report.md, "Consumer behavior"). Before the first
 * report there is no row, and none is created.
 */
async function writeTraceability(
  trx: Transaction<Database>,
  traceability: FetchedTraceability,
): Promise<void> {
  if (traceability.status !== 'read') {
    await trx
      .updateTable('traceability_snapshot')
      .set({ report_available: traceability.status === 'stored' })
      .execute();
    return;
  }

  await trx.deleteFrom('acceptance_scenario').execute();
  for (const batch of batches(traceability.scenarios)) {
    await trx.insertInto('acceptance_scenario').values(batch).execute();
  }
  await trx
    .insertInto('traceability_snapshot')
    .values(traceability.snapshot)
    .onConflict((conflict) =>
      conflict.column('id').doUpdateSet(({ ref }) => ({
        commit_sha: ref('excluded.commit_sha'),
        generated_at: ref('excluded.generated_at'),
        unknown_scenario_ids: ref('excluded.unknown_scenario_ids'),
        report_available: ref('excluded.report_available'),
      })),
    )
    .execute();
}

/**
 * Sets the first deployment of every stored change that has none, if a
 * deployment contains its merge commit.
 *
 * @remarks
 * The earliest deployment is the one with the earliest deployment time, not
 * the lowest run number (research.md R17); the run number decides between equal
 * times.
 */
async function linkFirstDeployments(trx: Transaction<Database>): Promise<void> {
  await trx
    .updateTable('change')
    .from((from) =>
      from
        .selectFrom('deployment_commit')
        .innerJoin(
          'deployment',
          'deployment.run_number',
          'deployment_commit.run_number',
        )
        .distinctOn('deployment_commit.sha')
        .select(['deployment_commit.sha', 'deployment.run_number'])
        .orderBy('deployment_commit.sha')
        .orderBy('deployment.deployed_at')
        .orderBy('deployment.run_number')
        .as('first_deployment'),
    )
    .set(({ ref }) => ({
      first_deployment_run_number: ref('first_deployment.run_number'),
    }))
    .whereRef('change.merge_commit_sha', '=', 'first_deployment.sha')
    .where('change.first_deployment_run_number', 'is', null)
    .execute();
}
