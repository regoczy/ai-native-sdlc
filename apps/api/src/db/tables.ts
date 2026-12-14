import type { ColumnType, GeneratedAlways } from 'kysely';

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
 * The table `change`: one row per pull request merged into the main branch.
 *
 * @remarks
 * `data-model.md` defines the fields and their rules. The author is stored as
 * a type only (ADR-0005).
 */
export interface ChangeTable {
  pr_number: number;
  opened_at: Timestamp;
  merged_at: Timestamp;
  first_commit_authored_at: Timestamp;
  merge_commit_sha: string;
  author_type: 'person' | 'agent' | 'bot';
  ai_assisted: boolean;
  workflow_version: string | null;
  spec_refs: string[];
  first_deployment_run_number: number | null;
  source_updated_at: Timestamp;
}

/**
 * The table `ai_review_round`: one row per commit of a change on which the AI
 * reviewer submitted a review.
 */
export interface AiReviewRoundTable {
  pr_number: number;
  commit_sha: string;
  first_submitted_at: Timestamp;
  result_status: 'valid' | 'missing' | 'invalid';
}

/**
 * The table `review_finding`: one row per finding of the AI reviewer or of a
 * human review.
 *
 * @remarks
 * The finding's text is not stored (ADR-0005).
 */
export interface ReviewFindingTable {
  id: GeneratedAlways<string>;
  pr_number: number;
  source: 'ai' | 'human';
  commit_sha: string | null;
  severity: 'high' | 'medium' | 'low' | null;
  attached_to_line: boolean;
  raised_at: Timestamp;
}

/**
 * The table `change_fix_link`: a statement by one merged change that it fixes
 * or reverts another.
 */
export interface ChangeFixLinkTable {
  fixing_pr_number: number;
  fixed_pr_number: number;
  kind: 'fixes_change' | 'revert';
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
  change: ChangeTable;
  ai_review_round: AiReviewRoundTable;
  review_finding: ReviewFindingTable;
  change_fix_link: ChangeFixLinkTable;
}
