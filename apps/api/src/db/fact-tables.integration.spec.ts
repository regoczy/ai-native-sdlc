import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './testing';

/**
 * Tables of the migrated schema that are not fact tables.
 *
 * @remarks
 * The two tables of the Kysely migrator, and the operational tables of
 * `data-model.md`. `audit_record` stores the actor of an administrative action
 * on purpose (ADR-0005).
 */
const NOT_FACT_TABLES = new Set([
  'kysely_migration',
  'kysely_migration_lock',
  'collection_run',
  'audit_record',
]);

/**
 * Parts of a column name, between underscores, that name a person or hold free
 * text: a login, user ID, name, avatar, e-mail address, title, or comment text.
 */
const FORBIDDEN_NAME_PARTS = new Set([
  'login',
  'user',
  'username',
  'name',
  'avatar',
  'email',
  'title',
  'comment',
  'body',
  'text',
  'message',
]);

/**
 * Column names that would hold the identity of a person. `author_type` and
 * `first_commit_authored_at` hold no identity, so a part alone is not enough.
 */
const FORBIDDEN_IDENTITY =
  /(^|_)(author|actor|reviewer|committer|assignee|owner)(_id)?$/;

describe('fact tables', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  /** Returns every column of every fact table as `table.column`. */
  async function factColumns(): Promise<string[]> {
    const columns = await sql<{ table_name: string; column_name: string }>`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'
      order by table_name, column_name
    `.execute(database.db);
    return columns.rows
      .filter((row) => !NOT_FACT_TABLES.has(row.table_name))
      .map((row) => `${row.table_name}.${row.column_name}`);
  }

  it('001/FR-026 no fact table has a column for a login, user ID, name, avatar, title, or comment text', async () => {
    const columns = await factColumns();

    // The check must not pass on an empty schema.
    expect(columns).toEqual(
      expect.arrayContaining([
        'change.author_type',
        'review_finding.source',
        'deployment.run_number',
        'incident.issue_number',
        'acceptance_scenario.scenario_id',
        'traceability_snapshot.commit_sha',
      ]),
    );
    const personal = columns.filter((qualified) => {
      const column = qualified.split('.')[1] ?? '';
      return (
        column.split('_').some((part) => FORBIDDEN_NAME_PARTS.has(part)) ||
        FORBIDDEN_IDENTITY.test(column)
      );
    });
    expect(personal).toEqual([]);
  });
});
