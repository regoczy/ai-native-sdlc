import type { ColumnType } from 'kysely';

/**
 * A `bigint` column.
 *
 * @remarks
 * The `pg` driver returns `bigint` values as strings, because they can exceed
 * the safe integer range of a JavaScript number.
 */
export type Int8 = ColumnType<string, string | number | bigint>;

/**
 * A `timestamptz` column.
 *
 * @remarks
 * The `pg` driver returns it as a `Date`. An ISO 8601 string is also accepted
 * on write.
 */
export type Timestamp = ColumnType<Date, Date | string>;

/**
 * The table `deployment`: one row per successful run of the production deploy
 * workflow.
 *
 * @remarks
 * `data-model.md` defines the fields and their rules.
 */
export interface DeploymentTable {
  run_number: number;
  run_id: Int8;
  sha: string;
  deployed_at: Timestamp;
  record_status: 'valid' | 'missing' | 'invalid';
  type: 'planned' | 'unplanned' | null;
  resolves_incident_number: number | null;
}

/**
 * The table `deployment_commit`: the commits a deployment brought to
 * production for the first time.
 */
export interface DeploymentCommitTable {
  run_number: number;
  sha: string;
}

/** The table `incident`: one row per issue labelled `incident`. */
export interface IncidentTable {
  issue_number: number;
  opened_at: Timestamp;
  closed_at: Timestamp | null;
  caused_by_run_number: number | null;
}

/**
 * The Kysely table types of the database, one property per table.
 *
 * @remarks
 * The migrations in `./migrations` create the tables; `data-model.md` defines
 * their fields.
 */
export interface Database {
  deployment: DeploymentTable;
  deployment_commit: DeploymentCommitTable;
  incident: IncidentTable;
}
