import { type Kysely, sql } from 'kysely';

/**
 * Creates the fact tables `deployment`, `deployment_commit`, and `incident`.
 *
 * @remarks
 * `data-model.md` defines the columns and the rules; the `CHECK` constraints
 * state its "Validation" lines and its closed sets of values.
 *
 * The links between incidents and deployments (`caused_by_run_number`,
 * `resolves_incident_number`) are plain numbers without a foreign key: the
 * other side may be missing.
 *
 * @param db - The database to migrate.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('deployment')
    .addColumn('run_number', 'integer', (col) => col.primaryKey())
    .addColumn('run_id', 'bigint', (col) => col.notNull())
    .addColumn('sha', 'text', (col) => col.notNull())
    .addColumn('deployed_at', 'timestamptz', (col) => col.notNull())
    .addColumn('record_status', 'text', (col) => col.notNull())
    .addColumn('type', 'text')
    .addColumn('resolves_incident_number', 'integer')
    .addUniqueConstraint('deployment_run_id_key', ['run_id'])
    .addCheckConstraint(
      'deployment_record_status_check',
      sql`record_status in ('valid', 'missing', 'invalid')`,
    )
    .addCheckConstraint(
      'deployment_type_check',
      sql`type in ('planned', 'unplanned')`,
    )
    // `type` is set if and only if the record is valid.
    .addCheckConstraint(
      'deployment_type_iff_valid_check',
      sql`(type is not null) = (record_status = 'valid')`,
    )
    // An unplanned deployment names the incident it resolves; any other
    // deployment, including one without a type, names none.
    .addCheckConstraint(
      'deployment_resolves_incident_iff_unplanned_check',
      sql`(resolves_incident_number is not null) = (type is not distinct from 'unplanned')`,
    )
    .execute();

  await db.schema
    .createIndex('deployment_deployed_at_idx')
    .on('deployment')
    .column('deployed_at')
    .execute();

  await db.schema
    .createTable('deployment_commit')
    .addColumn('run_number', 'integer', (col) =>
      col.notNull().references('deployment.run_number').onDelete('cascade'),
    )
    .addColumn('sha', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('deployment_commit_pkey', ['run_number', 'sha'])
    .execute();

  await db.schema
    .createTable('incident')
    .addColumn('issue_number', 'integer', (col) => col.primaryKey())
    .addColumn('opened_at', 'timestamptz', (col) => col.notNull())
    .addColumn('closed_at', 'timestamptz')
    .addColumn('caused_by_run_number', 'integer')
    .execute();
}
