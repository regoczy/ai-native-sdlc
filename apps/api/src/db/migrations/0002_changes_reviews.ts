import { type Kysely, sql } from 'kysely';

/**
 * Creates the fact tables `change`, `ai_review_round`, `review_finding`, and
 * `change_fix_link`.
 *
 * @remarks
 * `data-model.md` defines the columns and the rules; the `CHECK` constraints
 * state its "Validation" lines and its closed sets of values. The patterns of
 * `workflow_version` and of the entries of `spec_refs` come from
 * `contracts/repository-conventions.md`.
 *
 * Two rules need a look-up in another table's data and are left to the write
 * step of the collector: an AI finding belongs to a stored round of the same
 * change and commit, and that round has a valid result.
 *
 * No table has a column for a login, user ID, name, avatar, title, or comment
 * text (ADR-0005).
 *
 * @param db - The database to migrate.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // A CHECK constraint cannot hold a subquery, so the rule for the entries of
  // `spec_refs` is a function. It is immutable: its result depends on its
  // argument only.
  await sql`
    create function change_spec_refs_valid(refs text[]) returns boolean
    language sql immutable strict
    return coalesce(
      (select bool_and(
        ref is not null
        and ref ~ '^[0-9]{3}/(US[0-9]+(-AS[0-9]+)?|FR-[0-9]{3}|SC-[0-9]{3})$'
      ) from unnest(refs) as ref),
      true
    )
  `.execute(db);

  await db.schema
    .createTable('change')
    .addColumn('pr_number', 'integer', (col) => col.primaryKey())
    .addColumn('opened_at', 'timestamptz', (col) => col.notNull())
    .addColumn('merged_at', 'timestamptz', (col) => col.notNull())
    .addColumn('first_commit_authored_at', 'timestamptz', (col) =>
      col.notNull(),
    )
    .addColumn('merge_commit_sha', 'text', (col) => col.notNull())
    .addColumn('author_type', 'text', (col) => col.notNull())
    .addColumn('ai_assisted', 'boolean', (col) => col.notNull())
    .addColumn('workflow_version', 'text')
    .addColumn('spec_refs', sql`text[]`, (col) => col.notNull())
    .addColumn('first_deployment_run_number', 'integer', (col) =>
      col.references('deployment.run_number'),
    )
    .addColumn('source_updated_at', 'timestamptz', (col) => col.notNull())
    .addUniqueConstraint('change_merge_commit_sha_key', ['merge_commit_sha'])
    .addCheckConstraint(
      'change_merged_after_opened_check',
      sql`merged_at >= opened_at`,
    )
    .addCheckConstraint(
      'change_author_type_check',
      sql`author_type in ('person', 'agent', 'bot')`,
    )
    .addCheckConstraint(
      'change_workflow_version_check',
      sql`workflow_version ~ '^[A-Za-z0-9._-]{1,32}$'`,
    )
    .addCheckConstraint(
      'change_spec_refs_check',
      sql`change_spec_refs_valid(spec_refs)`,
    )
    .execute();

  await db.schema
    .createIndex('change_merged_at_idx')
    .on('change')
    .column('merged_at')
    .execute();

  await db.schema
    .createIndex('change_first_deployment_run_number_idx')
    .on('change')
    .column('first_deployment_run_number')
    .execute();

  await db.schema
    .createTable('ai_review_round')
    .addColumn('pr_number', 'integer', (col) =>
      col.notNull().references('change.pr_number').onDelete('cascade'),
    )
    .addColumn('commit_sha', 'text', (col) => col.notNull())
    .addColumn('first_submitted_at', 'timestamptz', (col) => col.notNull())
    .addColumn('result_status', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('ai_review_round_pkey', [
      'pr_number',
      'commit_sha',
    ])
    .addCheckConstraint(
      'ai_review_round_result_status_check',
      sql`result_status in ('valid', 'missing', 'invalid')`,
    )
    .execute();

  await db.schema
    .createTable('review_finding')
    .addColumn('id', 'bigint', (col) =>
      col.primaryKey().generatedAlwaysAsIdentity(),
    )
    .addColumn('pr_number', 'integer', (col) =>
      col.notNull().references('change.pr_number').onDelete('cascade'),
    )
    .addColumn('source', 'text', (col) => col.notNull())
    .addColumn('commit_sha', 'text')
    .addColumn('severity', 'text')
    .addColumn('attached_to_line', 'boolean', (col) => col.notNull())
    .addColumn('raised_at', 'timestamptz', (col) => col.notNull())
    .addCheckConstraint(
      'review_finding_source_check',
      sql`source in ('ai', 'human')`,
    )
    .addCheckConstraint(
      'review_finding_severity_check',
      sql`severity in ('high', 'medium', 'low')`,
    )
    // An AI finding names the commit of its round. The round itself, and
    // its valid result, are checked by the collector.
    .addCheckConstraint(
      'review_finding_ai_commit_check',
      sql`source <> 'ai' or commit_sha is not null`,
    )
    .addCheckConstraint(
      'review_finding_human_severity_check',
      sql`source <> 'human' or severity is null`,
    )
    .execute();

  await db.schema
    .createIndex('review_finding_pr_number_idx')
    .on('review_finding')
    .column('pr_number')
    .execute();

  await db.schema
    .createTable('change_fix_link')
    .addColumn('fixing_pr_number', 'integer', (col) =>
      col.notNull().references('change.pr_number').onDelete('cascade'),
    )
    // Not a foreign key: the fixed change may be older than the collection
    // horizon.
    .addColumn('fixed_pr_number', 'integer', (col) => col.notNull())
    .addColumn('kind', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('change_fix_link_pkey', [
      'fixing_pr_number',
      'fixed_pr_number',
      'kind',
    ])
    .addCheckConstraint(
      'change_fix_link_kind_check',
      sql`kind in ('fixes_change', 'revert')`,
    )
    .addCheckConstraint(
      'change_fix_link_not_self_check',
      sql`fixing_pr_number <> fixed_pr_number`,
    )
    .execute();
}
