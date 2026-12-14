import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DeploymentTable } from '../tables';
import { createTestDatabase, type TestDatabase } from '../testing';

type NewDeployment = Insertable<DeploymentTable>;

/** A deployment that meets every rule of the table. */
const PLANNED: NewDeployment = {
  run_number: 1,
  run_id: '9000000001',
  sha: 'a'.repeat(40),
  deployed_at: '2026-12-01T10:00:00Z',
  record_status: 'valid',
  type: 'planned',
  resolves_incident_number: null,
};

describe('migration 0001_deployments_incidents', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    // Cascades to the changes, which reference deployments.
    await sql`truncate deployment, deployment_commit, incident cascade`.execute(
      database.db,
    );
  });

  /**
   * Inserts {@link PLANNED} with the given columns replaced. The values are
   * not type-checked, so that a test can break a rule of the table.
   */
  async function insertDeployment(
    overrides: Partial<Record<keyof NewDeployment, unknown>> = {},
  ): Promise<void> {
    await database.db
      .insertInto('deployment')
      .values({ ...PLANNED, ...overrides } as NewDeployment)
      .execute();
  }

  describe('deployment', () => {
    it.each<[string, Partial<NewDeployment>]>([
      ['a planned deployment', {}],
      [
        'an unplanned deployment that names its incident',
        { type: 'unplanned', resolves_incident_number: 7 },
      ],
      [
        'a deployment with a missing record',
        { record_status: 'missing', type: null },
      ],
      [
        'a deployment with an invalid record',
        { record_status: 'invalid', type: null },
      ],
    ])('accepts %s', async (_name, overrides) => {
      await insertDeployment(overrides);

      const row = await database.db
        .selectFrom('deployment')
        .selectAll()
        .executeTakeFirstOrThrow();
      expect(row).toEqual({
        ...PLANNED,
        ...overrides,
        deployed_at: new Date('2026-12-01T10:00:00Z'),
      });
    });

    it.each<[string, Partial<Record<keyof NewDeployment, unknown>>, string]>([
      [
        'a record status outside the closed set',
        { record_status: 'unknown', type: null },
        'deployment_record_status_check',
      ],
      [
        'a type outside the closed set',
        { type: 'hotfix' },
        'deployment_type_check',
      ],
      [
        'a type on a missing record',
        { record_status: 'missing' },
        'deployment_type_iff_valid_check',
      ],
      [
        'a type on an invalid record',
        { record_status: 'invalid' },
        'deployment_type_iff_valid_check',
      ],
      [
        'a valid record without a type',
        { type: null },
        'deployment_type_iff_valid_check',
      ],
      [
        'an unplanned deployment that names no incident',
        { type: 'unplanned' },
        'deployment_resolves_incident_iff_unplanned_check',
      ],
      [
        'a planned deployment that names an incident',
        { resolves_incident_number: 7 },
        'deployment_resolves_incident_iff_unplanned_check',
      ],
      [
        'a deployment without a type that names an incident',
        { record_status: 'missing', type: null, resolves_incident_number: 7 },
        'deployment_resolves_incident_iff_unplanned_check',
      ],
    ])('rejects %s', async (_name, overrides, constraint) => {
      await expect(insertDeployment(overrides)).rejects.toMatchObject({
        constraint,
      });
    });

    it.each<keyof NewDeployment>([
      'run_number',
      'run_id',
      'sha',
      'deployed_at',
      'record_status',
    ])('rejects a row without %s', async (column) => {
      await expect(insertDeployment({ [column]: null })).rejects.toMatchObject({
        column,
      });
    });

    it('rejects a second deployment with the same run number', async () => {
      await insertDeployment();

      await expect(
        insertDeployment({ run_id: '9000000002' }),
      ).rejects.toMatchObject({ constraint: 'deployment_pkey' });
    });

    it('rejects a second deployment with the same run ID', async () => {
      await insertDeployment();

      await expect(insertDeployment({ run_number: 2 })).rejects.toMatchObject({
        constraint: 'deployment_run_id_key',
      });
    });

    it('stores a run ID above the 32-bit integer range', async () => {
      await insertDeployment({ run_id: '9007199254740993' });

      const row = await database.db
        .selectFrom('deployment')
        .select('run_id')
        .executeTakeFirstOrThrow();
      expect(row.run_id).toBe('9007199254740993');
    });

    it('has an index on deployed_at', async () => {
      const indexes = await sql<{ indexdef: string }>`
        select indexdef from pg_indexes
        where tablename = 'deployment' and indexname = 'deployment_deployed_at_idx'
      `.execute(database.db);

      expect(indexes.rows).toHaveLength(1);
      expect(indexes.rows[0]?.indexdef).toContain('(deployed_at)');
    });
  });

  describe('deployment_commit', () => {
    beforeEach(async () => {
      await insertDeployment();
    });

    it('accepts the commits of a stored deployment', async () => {
      await database.db
        .insertInto('deployment_commit')
        .values([
          { run_number: 1, sha: 'a'.repeat(40) },
          { run_number: 1, sha: 'b'.repeat(40) },
        ])
        .execute();

      const rows = await database.db
        .selectFrom('deployment_commit')
        .selectAll()
        .orderBy('sha')
        .execute();
      expect(rows).toEqual([
        { run_number: 1, sha: 'a'.repeat(40) },
        { run_number: 1, sha: 'b'.repeat(40) },
      ]);
    });

    it('rejects the same commit twice for one deployment', async () => {
      const commit = { run_number: 1, sha: 'a'.repeat(40) };
      await database.db
        .insertInto('deployment_commit')
        .values(commit)
        .execute();

      await expect(
        database.db.insertInto('deployment_commit').values(commit).execute(),
      ).rejects.toMatchObject({ constraint: 'deployment_commit_pkey' });
    });

    it('rejects a commit of a deployment that is not stored', async () => {
      await expect(
        database.db
          .insertInto('deployment_commit')
          .values({ run_number: 2, sha: 'a'.repeat(40) })
          .execute(),
      ).rejects.toMatchObject({
        constraint: 'deployment_commit_run_number_fkey',
      });
    });

    it('deletes the commits together with their deployment', async () => {
      await database.db
        .insertInto('deployment_commit')
        .values({ run_number: 1, sha: 'a'.repeat(40) })
        .execute();

      await database.db
        .deleteFrom('deployment')
        .where('run_number', '=', 1)
        .execute();

      expect(
        await database.db.selectFrom('deployment_commit').selectAll().execute(),
      ).toEqual([]);
    });
  });

  describe('incident', () => {
    it('accepts an open incident without a readable deployment link', async () => {
      await database.db
        .insertInto('incident')
        .values({ issue_number: 7, opened_at: '2026-12-02T08:00:00Z' })
        .execute();

      expect(
        await database.db.selectFrom('incident').selectAll().execute(),
      ).toEqual([
        {
          issue_number: 7,
          opened_at: new Date('2026-12-02T08:00:00Z'),
          closed_at: null,
          caused_by_run_number: null,
        },
      ]);
    });

    it('accepts a closed incident whose deployment is not stored', async () => {
      await database.db
        .insertInto('incident')
        .values({
          issue_number: 7,
          opened_at: '2026-12-02T08:00:00Z',
          closed_at: '2026-12-02T09:30:00Z',
          caused_by_run_number: 99,
        })
        .execute();

      expect(
        await database.db.selectFrom('incident').selectAll().execute(),
      ).toEqual([
        {
          issue_number: 7,
          opened_at: new Date('2026-12-02T08:00:00Z'),
          closed_at: new Date('2026-12-02T09:30:00Z'),
          caused_by_run_number: 99,
        },
      ]);
    });

    it('rejects a second incident with the same issue number', async () => {
      const incident = { issue_number: 7, opened_at: '2026-12-02T08:00:00Z' };
      await database.db.insertInto('incident').values(incident).execute();

      await expect(
        database.db.insertInto('incident').values(incident).execute(),
      ).rejects.toMatchObject({ constraint: 'incident_pkey' });
    });

    it('rejects an incident without an opening time', async () => {
      await expect(
        sql`insert into incident (issue_number) values (7)`.execute(
          database.db,
        ),
      ).rejects.toMatchObject({ column: 'opened_at' });
    });
  });
});
