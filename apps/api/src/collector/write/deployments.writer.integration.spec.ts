import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../db/testing';
import type {
  DeploymentRow,
  FetchedDeployment,
} from '../fetch/deployments.fetcher';
import type { FetchedTraceability } from '../fetch/traceability.fetcher';
import {
  type DeploymentsAndTraceability,
  writeDeploymentsAndTraceability,
} from './deployments.writer';

/** The time of everything in the tests whose time does not matter. */
const AT = new Date('2026-12-01T12:00:00Z');

/** A later time than {@link AT}. */
const LATER = new Date('2026-12-02T12:00:00Z');

/** The row of a planned deployment with a valid record. */
function deploymentRow(
  runNumber: number,
  overrides: Partial<DeploymentRow> = {},
): DeploymentRow {
  return {
    run_number: runNumber,
    run_id: runNumber * 100,
    sha: `head-${runNumber}`,
    deployed_at: AT,
    record_status: 'valid',
    type: 'planned',
    resolves_incident_number: null,
    ...overrides,
  };
}

/** The row of a deployment without a readable record. */
function unreadableRow(
  runNumber: number,
  overrides: Partial<DeploymentRow> = {},
): DeploymentRow {
  return deploymentRow(runNumber, {
    record_status: 'missing',
    type: null,
    ...overrides,
  });
}

/** A new deployment with its commits. */
function added(
  row: DeploymentRow,
  commitShas: readonly string[] = [],
): FetchedDeployment {
  return { row, commitShas };
}

/** A row as the database returns it: `bigint` values are strings. */
function stored(row: DeploymentRow) {
  return { ...row, run_id: String(row.run_id) };
}

/** A new report with one scenario per ID; only the first one is covered. */
function report(
  commitSha: string,
  scenarioIds: readonly string[],
): Extract<FetchedTraceability, { status: 'read' }> {
  return {
    status: 'read',
    snapshot: {
      id: 1,
      commit_sha: commitSha,
      generated_at: AT,
      unknown_scenario_ids: ['001/US9-AS9'],
      report_available: true,
    },
    scenarios: scenarioIds.map((id, index) => ({
      scenario_id: id,
      spec_id: id.slice(0, 3),
      covering_tests: index === 0 ? [`suite > ${id} works`] : [],
    })),
  };
}

describe('writeDeploymentsAndTraceability', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    const { db } = database;
    await db.deleteFrom('change').execute();
    await db.deleteFrom('deployment').execute();
    await db.deleteFrom('acceptance_scenario').execute();
    await db.deleteFrom('traceability_snapshot').execute();
  });

  /** Writes the data in a transaction of its own. */
  async function write({
    deployments = {},
    traceability = { status: 'unavailable' },
  }: {
    deployments?: Partial<DeploymentsAndTraceability['deployments']>;
    traceability?: FetchedTraceability;
  }): Promise<void> {
    await database.db.transaction().execute((trx) =>
      writeDeploymentsAndTraceability(trx, {
        deployments: { added: [], repaired: [], ...deployments },
        traceability,
      }),
    );
  }

  /** Stores a change that awaits its deployment. */
  async function storeChange(
    prNumber: number,
    mergeCommitSha: string,
  ): Promise<void> {
    await database.db
      .insertInto('change')
      .values({
        pr_number: prNumber,
        opened_at: AT,
        merged_at: AT,
        first_commit_authored_at: AT,
        merge_commit_sha: mergeCommitSha,
        author_type: 'person',
        ai_assisted: false,
        workflow_version: null,
        spec_refs: [],
        first_deployment_run_number: null,
        source_updated_at: AT,
      })
      .execute();
  }

  /** The first deployment of every stored change, by pull request number. */
  async function firstDeployments(): Promise<Record<number, number | null>> {
    const rows = await database.db
      .selectFrom('change')
      .select(['pr_number', 'first_deployment_run_number'])
      .execute();
    return Object.fromEntries(
      rows.map((row) => [row.pr_number, row.first_deployment_run_number]),
    );
  }

  /** The stored rows of the four tables that the step writes. */
  async function storedRows() {
    const { db } = database;
    return {
      deployments: await db
        .selectFrom('deployment')
        .selectAll()
        .orderBy('run_number')
        .execute(),
      commits: await db
        .selectFrom('deployment_commit')
        .selectAll()
        .orderBy('run_number')
        .orderBy('sha')
        .execute(),
      scenarios: await db
        .selectFrom('acceptance_scenario')
        .selectAll()
        .orderBy('scenario_id')
        .execute(),
      snapshots: await db
        .selectFrom('traceability_snapshot')
        .selectAll()
        .execute(),
    };
  }

  it('001/FR-018 writes the same rows when the same data is written again', async () => {
    const planned = deploymentRow(1);
    const unplanned = deploymentRow(2, {
      deployed_at: LATER,
      type: 'unplanned',
      resolves_incident_number: 20,
    });
    const unreadable = unreadableRow(3);
    const traceability = report('c1', ['001/US1-AS1', '001/US1-AS2']);
    const data = {
      deployments: {
        added: [
          added(planned, ['a', 'b']),
          added(unplanned, ['c']),
          added(unreadable),
        ],
      },
      traceability,
    };
    await storeChange(10, 'b');
    await storeChange(11, 'z');

    await write(data);
    const first = await storedRows();

    expect(first).toEqual({
      deployments: [stored(planned), stored(unplanned), stored(unreadable)],
      commits: [
        { run_number: 1, sha: 'a' },
        { run_number: 1, sha: 'b' },
        { run_number: 2, sha: 'c' },
      ],
      scenarios: traceability.scenarios,
      snapshots: [traceability.snapshot],
    });
    expect(await firstDeployments()).toEqual({ 10: 1, 11: null });

    await write(data);

    expect(await storedRows()).toEqual(first);
    expect(await firstDeployments()).toEqual({ 10: 1, 11: null });
  });

  describe('deployments', () => {
    it.each(['missing', 'invalid'] as const)(
      'repairs a deployment whose record was %s and keeps its commits',
      async (recordStatus) => {
        await write({
          deployments: {
            added: [
              added(unreadableRow(1, { record_status: recordStatus }), ['a']),
              added(unreadableRow(2), ['b']),
            ],
          },
        });
        const repaired = deploymentRow(1, {
          deployed_at: LATER,
          type: 'unplanned',
          resolves_incident_number: 20,
        });

        await write({ deployments: { repaired: [repaired] } });

        const { deployments, commits } = await storedRows();
        expect(deployments).toEqual([
          stored(repaired),
          stored(unreadableRow(2)),
        ]);
        expect(commits).toEqual([
          { run_number: 1, sha: 'a' },
          { run_number: 2, sha: 'b' },
        ]);
      },
    );

    it('never changes a stored deployment with a valid record', async () => {
      await write({ deployments: { added: [added(deploymentRow(1))] } });

      await write({
        deployments: {
          added: [added(unreadableRow(1, { deployed_at: LATER }))],
        },
      });
      await write({
        deployments: { repaired: [deploymentRow(1, { deployed_at: LATER })] },
      });

      expect((await storedRows()).deployments).toEqual([
        stored(deploymentRow(1)),
      ]);
    });

    it('writes more commits than one statement can hold', async () => {
      const count = 33_000;
      const shas = Array.from({ length: count }, (_, index) => `c${index}`);

      await write({
        deployments: { added: [added(deploymentRow(1), shas)] },
      });

      expect((await storedRows()).commits).toHaveLength(count);
    });
  });

  describe('scenario snapshot', () => {
    it('replaces all scenarios and the snapshot when a new report was read', async () => {
      await write({
        traceability: report('c1', ['001/US1-AS1', '001/US1-AS2']),
      });
      const newer = report('c2', ['001/US1-AS2', '002/US1-AS1']);

      await write({ traceability: newer });

      const { scenarios, snapshots } = await storedRows();
      expect(scenarios).toEqual(newer.scenarios);
      expect(snapshots).toEqual([newer.snapshot]);
    });

    it('keeps the snapshot and marks whether the latest report is available', async () => {
      const first = report('c1', ['001/US1-AS1']);
      await write({ traceability: first });

      await write({ traceability: { status: 'unavailable' } });

      const unavailable = await storedRows();
      expect(unavailable.scenarios).toEqual(first.scenarios);
      expect(unavailable.snapshots).toEqual([
        { ...first.snapshot, report_available: false },
      ]);

      await write({ traceability: { status: 'stored' } });

      const available = await storedRows();
      expect(available.scenarios).toEqual(first.scenarios);
      expect(available.snapshots).toEqual([first.snapshot]);
    });

    it('creates no snapshot before the first report', async () => {
      await write({ traceability: { status: 'unavailable' } });

      expect((await storedRows()).snapshots).toEqual([]);
    });
  });

  describe('first deployment of a change', () => {
    it('is the earliest by deployment time, not by run number', async () => {
      await storeChange(10, 'a');
      await storeChange(11, 'b');

      await write({
        deployments: {
          added: [
            added(deploymentRow(1, { deployed_at: LATER }), ['a', 'b']),
            added(deploymentRow(2), ['a']),
            // The same time as run 2: the lower run number is the earlier one.
            added(deploymentRow(3), ['a']),
          ],
        },
      });

      expect(await firstDeployments()).toEqual({ 10: 2, 11: 1 });
    });

    it('is found for a change that is stored after its deployment', async () => {
      await write({ deployments: { added: [added(deploymentRow(1), ['a'])] } });
      await storeChange(10, 'a');

      await write({});

      expect(await firstDeployments()).toEqual({ 10: 1 });
    });

    it('stays as it is once it is set', async () => {
      await storeChange(10, 'a');
      await write({
        deployments: {
          added: [added(deploymentRow(1, { deployed_at: LATER }), ['a'])],
        },
      });

      await write({ deployments: { added: [added(deploymentRow(2), ['a'])] } });

      expect(await firstDeployments()).toEqual({ 10: 1 });
    });
  });
});
