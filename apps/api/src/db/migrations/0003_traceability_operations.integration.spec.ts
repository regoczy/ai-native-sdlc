import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  AcceptanceScenarioTable,
  AuditRecordTable,
  CollectionRunTable,
  TraceabilitySnapshotTable,
} from '../tables';
import { createTestDatabase, type TestDatabase } from '../testing';

type NewScenario = Insertable<AcceptanceScenarioTable>;
type NewSnapshot = Insertable<TraceabilitySnapshotTable>;
type NewRun = Insertable<CollectionRunTable>;
type NewAuditRecord = Insertable<AuditRecordTable>;

/** Column values of a row, not type-checked, so that a test can break a rule. */
type Loose<T> = Partial<Record<keyof T, unknown>>;

/** A scenario covered by one test. */
const SCENARIO: NewScenario = {
  scenario_id: '001/US1-AS1',
  spec_id: '001',
  covering_tests: [
    'dashboard > 001/US1-AS1 shows the five delivery metrics with sample sizes',
  ],
};

/** The snapshot of a report that was read. */
const SNAPSHOT: NewSnapshot = {
  id: 1,
  commit_sha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
  generated_at: '2026-12-29T13:52:40Z',
  unknown_scenario_ids: ['001/US7-AS1'],
  report_available: true,
};

/** A scheduled run that succeeded. */
const SUCCEEDED_RUN: NewRun = {
  trigger: 'scheduled',
  started_at: '2026-12-01T12:00:00Z',
  finished_at: '2026-12-01T12:01:30Z',
  outcome: 'succeeded',
  item_counts: {
    changes: 4,
    aiReviewRounds: 6,
    findings: 9,
    deployments: 2,
    incidents: 1,
    scenarios: 30,
  },
  error_summary: null,
};

/** A manual run that is still running. */
const RUNNING_RUN: NewRun = {
  trigger: 'manual',
  started_at: '2026-12-01T13:00:00Z',
  finished_at: null,
  outcome: 'running',
  item_counts: null,
  error_summary: null,
};

/** A refused sign-in of a GitHub user who is not on the allowlist. */
const AUDIT_RECORD: NewAuditRecord = {
  occurred_at: '2026-12-01T14:00:00Z',
  action: 'auth.login',
  actor: 'github:583231',
  outcome: 'refused',
  detail: 'not_on_allowlist',
};

describe('migration 0003_traceability_operations', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await sql`
      truncate acceptance_scenario, traceability_snapshot, collection_run,
        audit_record
    `.execute(database.db);
  });

  async function insertScenario(
    overrides: Loose<NewScenario> = {},
  ): Promise<void> {
    await database.db
      .insertInto('acceptance_scenario')
      .values({ ...SCENARIO, ...overrides } as NewScenario)
      .execute();
  }

  async function insertSnapshot(
    overrides: Loose<NewSnapshot> = {},
  ): Promise<void> {
    await database.db
      .insertInto('traceability_snapshot')
      .values({ ...SNAPSHOT, ...overrides } as NewSnapshot)
      .execute();
  }

  async function insertRun(
    base: NewRun,
    overrides: Loose<NewRun> = {},
  ): Promise<void> {
    await database.db
      .insertInto('collection_run')
      .values({ ...base, ...overrides } as NewRun)
      .execute();
  }

  async function insertAuditRecord(
    overrides: Loose<NewAuditRecord> = {},
  ): Promise<void> {
    await database.db
      .insertInto('audit_record')
      .values({ ...AUDIT_RECORD, ...overrides } as NewAuditRecord)
      .execute();
  }

  describe('acceptance_scenario', () => {
    it.each<[string, Partial<NewScenario>]>([
      ['a covered scenario', {}],
      ['a scenario that no test covers', { covering_tests: [] }],
    ])('accepts %s', async (_name, overrides) => {
      await insertScenario(overrides);

      expect(
        await database.db
          .selectFrom('acceptance_scenario')
          .selectAll()
          .execute(),
      ).toEqual([{ ...SCENARIO, ...overrides }]);
    });

    it.each<keyof NewScenario>(['scenario_id', 'spec_id', 'covering_tests'])(
      'rejects a row without %s',
      async (column) => {
        await expect(insertScenario({ [column]: null })).rejects.toMatchObject({
          column,
        });
      },
    );

    it('rejects a second row with the same scenario ID', async () => {
      await insertScenario();

      await expect(insertScenario()).rejects.toMatchObject({
        constraint: 'acceptance_scenario_pkey',
      });
    });
  });

  describe('traceability_snapshot', () => {
    it.each<[string, Partial<NewSnapshot>]>([
      ['the snapshot of a report that was read', {}],
      [
        'a snapshot whose latest report was unreadable and without unknown IDs',
        { report_available: false, unknown_scenario_ids: [] },
      ],
    ])('accepts %s', async (_name, overrides) => {
      await insertSnapshot(overrides);

      expect(
        await database.db
          .selectFrom('traceability_snapshot')
          .selectAll()
          .execute(),
      ).toEqual([
        {
          ...SNAPSHOT,
          ...overrides,
          generated_at: new Date(String(SNAPSHOT.generated_at)),
        },
      ]);
    });

    it('rejects a row with an ID other than 1', async () => {
      await expect(insertSnapshot({ id: 2 })).rejects.toMatchObject({
        constraint: 'traceability_snapshot_single_row_check',
      });
    });

    it('rejects a second row', async () => {
      await insertSnapshot();

      await expect(insertSnapshot()).rejects.toMatchObject({
        constraint: 'traceability_snapshot_pkey',
      });
    });

    it.each<keyof NewSnapshot>([
      'id',
      'commit_sha',
      'generated_at',
      'unknown_scenario_ids',
      'report_available',
    ])('rejects a row without %s', async (column) => {
      await expect(insertSnapshot({ [column]: null })).rejects.toMatchObject({
        column,
      });
    });
  });

  describe('collection_run', () => {
    it.each<[string, NewRun]>([
      ['a scheduled run that succeeded', SUCCEEDED_RUN],
      ['a manual run that is still running', RUNNING_RUN],
      [
        'a run that failed',
        {
          ...RUNNING_RUN,
          finished_at: '2026-12-01T13:00:10Z',
          outcome: 'failed',
          error_summary: 'HttpError: GitHub answered 502',
        },
      ],
    ])('accepts %s', async (_name, run) => {
      await insertRun(run);

      const rows = await database.db
        .selectFrom('collection_run')
        .selectAll()
        .execute();
      expect(rows).toEqual([
        {
          ...run,
          id: expect.any(String),
          started_at: new Date(String(run.started_at)),
          finished_at:
            run.finished_at === null || run.finished_at === undefined
              ? null
              : new Date(String(run.finished_at)),
        },
      ]);
    });

    it('gives each run its own generated ID', async () => {
      await insertRun(SUCCEEDED_RUN);
      await insertRun(RUNNING_RUN);

      const rows = await database.db
        .selectFrom('collection_run')
        .select('id')
        .execute();
      expect(new Set(rows.map((row) => row.id)).size).toBe(2);
    });

    it.each<[string, NewRun, Loose<NewRun>, string]>([
      [
        'a trigger outside the closed set',
        SUCCEEDED_RUN,
        { trigger: 'webhook' },
        'collection_run_trigger_check',
      ],
      [
        'an outcome outside the closed set',
        SUCCEEDED_RUN,
        { outcome: 'cancelled' },
        'collection_run_outcome_check',
      ],
      [
        'a running run with a finish time',
        RUNNING_RUN,
        { finished_at: '2026-12-01T13:00:10Z' },
        'collection_run_finished_iff_ended_check',
      ],
      [
        'a succeeded run without a finish time',
        SUCCEEDED_RUN,
        { finished_at: null },
        'collection_run_finished_iff_ended_check',
      ],
      [
        'a failed run without a finish time',
        RUNNING_RUN,
        { outcome: 'failed' },
        'collection_run_finished_iff_ended_check',
      ],
    ])('rejects %s', async (_name, base, overrides, constraint) => {
      await expect(insertRun(base, overrides)).rejects.toMatchObject({
        constraint,
      });
    });

    it.each<keyof NewRun>(['trigger', 'started_at', 'outcome'])(
      'rejects a row without %s',
      async (column) => {
        await expect(
          insertRun(SUCCEEDED_RUN, { [column]: null }),
        ).rejects.toMatchObject({ column });
      },
    );

    it('has an index on outcome and the latest finish first', async () => {
      const indexes = await sql<{ indexdef: string }>`
        select indexdef from pg_indexes
        where indexname = 'collection_run_outcome_finished_at_idx'
      `.execute(database.db);

      expect(indexes.rows).toHaveLength(1);
      expect(indexes.rows[0]?.indexdef).toContain(
        '(outcome, finished_at DESC)',
      );
    });
  });

  describe('audit_record', () => {
    it.each<[string, Partial<NewAuditRecord>]>([
      ['a refused sign-in of a GitHub user', {}],
      [
        'a sign-in of a maintainer',
        { actor: 'maintainer:41898282', outcome: 'allowed', detail: null },
      ],
      ['a sign-out', { action: 'auth.logout', actor: 'maintainer:41898282' }],
      [
        'a manual collection run',
        {
          action: 'collection.trigger',
          actor: 'maintainer:41898282',
          outcome: 'allowed',
          detail: '17',
        },
      ],
      [
        'a refused anonymous request to a maintainer endpoint',
        { action: 'admin.access', actor: 'anonymous', detail: 'no_session' },
      ],
    ])('accepts %s', async (_name, overrides) => {
      await insertAuditRecord(overrides);

      const rows = await database.db
        .selectFrom('audit_record')
        .selectAll()
        .execute();
      expect(rows).toEqual([
        {
          ...AUDIT_RECORD,
          ...overrides,
          id: expect.any(String),
          occurred_at: new Date(String(AUDIT_RECORD.occurred_at)),
        },
      ]);
    });

    it.each<[string, Loose<NewAuditRecord>, string]>([
      [
        'an action outside the closed set',
        { action: 'admin.delete' },
        'audit_record_action_check',
      ],
      [
        'an outcome outside the closed set',
        { outcome: 'failed' },
        'audit_record_outcome_check',
      ],
      [
        'an actor named by login',
        { actor: 'github:octocat' },
        'audit_record_actor_check',
      ],
      [
        'an actor of an unknown kind',
        { actor: 'admin:583231' },
        'audit_record_actor_check',
      ],
      [
        'an actor without a user ID',
        { actor: 'maintainer:' },
        'audit_record_actor_check',
      ],
      [
        'an actor with text around it',
        { actor: 'anonymous user' },
        'audit_record_actor_check',
      ],
    ])('rejects %s', async (_name, overrides, constraint) => {
      await expect(insertAuditRecord(overrides)).rejects.toMatchObject({
        constraint,
      });
    });

    it.each<keyof NewAuditRecord>([
      'occurred_at',
      'action',
      'actor',
      'outcome',
    ])('rejects a row without %s', async (column) => {
      await expect(insertAuditRecord({ [column]: null })).rejects.toMatchObject(
        { column },
      );
    });
  });
});
