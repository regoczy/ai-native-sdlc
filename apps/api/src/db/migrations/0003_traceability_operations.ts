import { type Kysely, sql } from 'kysely';

/**
 * Creates the fact tables `acceptance_scenario` and `traceability_snapshot`,
 * and the operational tables `collection_run` and `audit_record`.
 *
 * @remarks
 * `data-model.md` defines the columns and the rules; the `CHECK` constraints
 * state its closed sets of values, the single row of `traceability_snapshot`,
 * the state rule of `collection_run` (`finished_at` is null exactly while the
 * run is `running`), and the three forms of `audit_record.actor`.
 *
 * `audit_record` is the one table that stores an actor, as a GitHub user ID
 * and never as a login or name (ADR-0005).
 *
 * @param db - The database to migrate.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('acceptance_scenario')
    .addColumn('scenario_id', 'text', (col) => col.primaryKey())
    .addColumn('spec_id', 'text', (col) => col.notNull())
    .addColumn('covering_tests', sql`text[]`, (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('traceability_snapshot')
    .addColumn('id', 'smallint', (col) => col.primaryKey())
    .addColumn('commit_sha', 'text', (col) => col.notNull())
    .addColumn('generated_at', 'timestamptz', (col) => col.notNull())
    .addColumn('unknown_scenario_ids', sql`text[]`, (col) => col.notNull())
    .addColumn('report_available', 'boolean', (col) => col.notNull())
    .addCheckConstraint('traceability_snapshot_single_row_check', sql`id = 1`)
    .execute();

  await db.schema
    .createTable('collection_run')
    .addColumn('id', 'bigint', (col) =>
      col.primaryKey().generatedAlwaysAsIdentity(),
    )
    .addColumn('trigger', 'text', (col) => col.notNull())
    .addColumn('started_at', 'timestamptz', (col) => col.notNull())
    .addColumn('finished_at', 'timestamptz')
    .addColumn('outcome', 'text', (col) => col.notNull())
    .addColumn('item_counts', 'jsonb')
    .addColumn('error_summary', 'text')
    .addCheckConstraint(
      'collection_run_trigger_check',
      sql`trigger in ('scheduled', 'manual')`,
    )
    .addCheckConstraint(
      'collection_run_outcome_check',
      sql`outcome in ('running', 'succeeded', 'failed')`,
    )
    .addCheckConstraint(
      'collection_run_finished_iff_ended_check',
      sql`(outcome = 'running') = (finished_at is null)`,
    )
    .execute();

  // `asOf` of every metric is the latest finish of a succeeded run.
  await db.schema
    .createIndex('collection_run_outcome_finished_at_idx')
    .on('collection_run')
    .columns(['outcome', 'finished_at desc'])
    .execute();

  await db.schema
    .createTable('audit_record')
    .addColumn('id', 'bigint', (col) =>
      col.primaryKey().generatedAlwaysAsIdentity(),
    )
    .addColumn('occurred_at', 'timestamptz', (col) => col.notNull())
    .addColumn('action', 'text', (col) => col.notNull())
    .addColumn('actor', 'text', (col) => col.notNull())
    .addColumn('outcome', 'text', (col) => col.notNull())
    .addColumn('detail', 'text')
    .addCheckConstraint(
      'audit_record_action_check',
      sql`action in ('auth.login', 'auth.logout', 'collection.trigger', 'admin.access')`,
    )
    .addCheckConstraint(
      'audit_record_actor_check',
      sql`actor ~ '^((maintainer|github):[0-9]+|anonymous)$'`,
    )
    .addCheckConstraint(
      'audit_record_outcome_check',
      sql`outcome in ('allowed', 'refused')`,
    )
    .execute();
}
