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
 * The table `acceptance_scenario`: the acceptance scenarios of the specs on
 * main, as the latest traceability report read describes them.
 *
 * @remarks
 * The collector replaces the whole table when it reads a newer report.
 */
export interface AcceptanceScenarioTable {
  scenario_id: string;
  spec_id: string;
  /** Names of passed tests that cover the scenario; empty if none. */
  covering_tests: string[];
}

/**
 * The table `traceability_snapshot`: one row (`id = 1`) that says which commit
 * of main {@link AcceptanceScenarioTable} describes.
 */
export interface TraceabilitySnapshotTable {
  id: 1;
  commit_sha: string;
  generated_at: Timestamp;
  unknown_scenario_ids: string[];
  /**
   * False if the latest successful CI run on main had no readable report; the
   * other columns then describe the last report that was read.
   */
  report_available: boolean;
}

/** The number of items a succeeded collection run wrote, per kind. */
export interface CollectionRunItemCounts {
  changes: number;
  aiReviewRounds: number;
  findings: number;
  deployments: number;
  incidents: number;
  scenarios: number;
}

/**
 * The table `collection_run`: one row per run of the collector.
 *
 * @remarks
 * `finished_at` is null exactly while `outcome` is `running`.
 */
export interface CollectionRunTable {
  id: GeneratedAlways<string>;
  trigger: 'scheduled' | 'manual';
  started_at: Timestamp;
  finished_at: Timestamp | null;
  outcome: 'running' | 'succeeded' | 'failed';
  /** Set for a succeeded run. */
  item_counts: CollectionRunItemCounts | null;
  /**
   * Set for a failed run: the error class and a short message, never a
   * token, header, or response body.
   */
  error_summary: string | null;
}

/**
 * The table `audit_record`: one row per administrative action or refused
 * attempt.
 *
 * @remarks
 * Rows are only inserted. The actor is stored as a GitHub user ID, never as a
 * login or name (ADR-0005).
 */
export interface AuditRecordTable {
  id: GeneratedAlways<string>;
  occurred_at: Timestamp;
  action: 'auth.login' | 'auth.logout' | 'collection.trigger' | 'admin.access';
  /** `maintainer:<github user id>`, `github:<github user id>`, or `anonymous`. */
  actor: string;
  outcome: 'allowed' | 'refused';
  /** A short reason or the ID of the run that was started. */
  detail: string | null;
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
  acceptance_scenario: AcceptanceScenarioTable;
  traceability_snapshot: TraceabilitySnapshotTable;
  collection_run: CollectionRunTable;
  audit_record: AuditRecordTable;
}
