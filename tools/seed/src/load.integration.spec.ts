import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '../../../apps/api/src/db/testing';
import { buildBaseDataset, type GoldenDataset } from '../golden/base';
import { buildMixedDataset, MIXED_OTHER_CHANGES } from '../golden/variants';
import { loadDataset, REPLACED_TABLES } from './load';

const LOAD_TIME = new Date('2026-12-14T10:30:00Z');

describe('loadDataset', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  /** Returns the number of rows of every replaced table. */
  async function rowCounts(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const table of REPLACED_TABLES) {
      const row = await database.db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .executeTakeFirstOrThrow();
      counts[table] = Number(row.count);
    }
    return counts;
  }

  /** Returns the number of rows each replaced table must hold for a dataset. */
  function expectedCounts(dataset: GoldenDataset): Record<string, number> {
    return {
      deployment: dataset.deployments.length,
      deployment_commit: dataset.deploymentCommits.length,
      incident: dataset.incidents.length,
      change: dataset.changes.length,
      ai_review_round: dataset.aiReviewRounds.length,
      review_finding: dataset.reviewFindings.length,
      change_fix_link: dataset.changeFixLinks.length,
      acceptance_scenario: dataset.acceptanceScenarios.length,
      traceability_snapshot: 1,
      collection_run: dataset.collectionRuns.length,
    };
  }

  it('writes every row of base', async () => {
    const dataset = buildBaseDataset(LOAD_TIME);

    await loadDataset(database.db, dataset);

    expect(await rowCounts()).toEqual(expectedCounts(dataset));
  });

  it('writes the values of the dataset unchanged', async () => {
    const dataset = buildBaseDataset(LOAD_TIME);
    await loadDataset(database.db, dataset);

    const change = await database.db
      .selectFrom('change')
      .selectAll()
      .where('pr_number', '=', 114)
      .executeTakeFirstOrThrow();
    const expected = dataset.changes.find((row) => row.prNumber === 114);
    expect(change).toEqual({
      pr_number: expected?.prNumber,
      opened_at: expected?.openedAt,
      merged_at: expected?.mergedAt,
      first_commit_authored_at: expected?.firstCommitAuthoredAt,
      merge_commit_sha: expected?.mergeCommitSha,
      author_type: expected?.authorType,
      ai_assisted: expected?.aiAssisted,
      workflow_version: expected?.workflowVersion,
      spec_refs: expected?.specRefs,
      first_deployment_run_number: expected?.firstDeploymentRunNumber,
      source_updated_at: expected?.sourceUpdatedAt,
    });

    const snapshot = await database.db
      .selectFrom('traceability_snapshot')
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(snapshot).toEqual({
      id: 1,
      commit_sha: dataset.traceabilitySnapshot.commitSha,
      generated_at: dataset.traceabilitySnapshot.generatedAt,
      unknown_scenario_ids: dataset.traceabilitySnapshot.unknownScenarioIds,
      report_available: dataset.traceabilitySnapshot.reportAvailable,
    });

    const runs = await database.db
      .selectFrom('collection_run')
      .selectAll()
      .orderBy('id')
      .execute();
    expect(
      runs.map((run) => ({
        trigger: run.trigger,
        startedAt: run.started_at,
        finishedAt: run.finished_at,
        outcome: run.outcome,
        itemCounts: run.item_counts,
        errorSummary: run.error_summary,
      })),
    ).toEqual(dataset.collectionRuns);
  });

  it('replaces the previous content instead of adding to it', async () => {
    await loadDataset(database.db, buildBaseDataset(LOAD_TIME));
    const mixed = buildMixedDataset(LOAD_TIME);

    await loadDataset(database.db, mixed);

    expect(await rowCounts()).toEqual(expectedCounts(mixed));
    const others = await database.db
      .selectFrom('change')
      .select('pr_number')
      .where('ai_assisted', '=', false)
      .where('author_type', '!=', 'bot')
      .orderBy('pr_number')
      .execute();
    expect(others.map((row) => row.pr_number)).toEqual(
      expect.arrayContaining([...MIXED_OTHER_CHANGES]),
    );
  });

  it('starts the generated IDs at 1 on every load', async () => {
    await loadDataset(database.db, buildBaseDataset(LOAD_TIME));
    await loadDataset(database.db, buildBaseDataset(LOAD_TIME));

    const runs = await database.db
      .selectFrom('collection_run')
      .select('id')
      .orderBy('id')
      .execute();
    expect(runs.map((run) => run.id)).toEqual(['1', '2', '3']);
  });

  it('leaves the audit records unchanged', async () => {
    await database.db
      .insertInto('audit_record')
      .values({
        occurred_at: LOAD_TIME,
        action: 'admin.access',
        actor: 'anonymous',
        outcome: 'refused',
        detail: null,
      })
      .execute();

    await loadDataset(database.db, buildBaseDataset(LOAD_TIME));

    const audit = await database.db
      .selectFrom('audit_record')
      .select('action')
      .execute();
    expect(audit).toEqual([{ action: 'admin.access' }]);
  });

  it('keeps the previous content when a row is rejected', async () => {
    const base = buildBaseDataset(LOAD_TIME);
    await loadDataset(database.db, base);
    const broken: GoldenDataset = {
      ...base,
      // The changes are written after the deployments, so the load fails
      // halfway, after the tables were emptied and partly written.
      changes: base.changes.map((change, index) =>
        index === base.changes.length - 1
          ? { ...change, firstDeploymentRunNumber: 999 }
          : change,
      ),
    };

    await expect(loadDataset(database.db, broken)).rejects.toThrow();

    expect(await rowCounts()).toEqual(expectedCounts(base));
  });
});
