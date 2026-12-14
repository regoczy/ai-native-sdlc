import type { AiReviewFinding } from '@ai-native-sdlc/contracts';

/**
 * Who opened a change: a person, an agent account, or a bot.
 *
 * @remarks
 * The author's identity is not stored, only this type (research.md R12,
 * FR-026). Bot changes are left out of every metric (FR-021).
 */
export type AuthorType = 'person' | 'agent' | 'bot';

/**
 * Whether a workflow record could be read: `valid`, `missing`, or `invalid`.
 *
 * @remarks
 * Used for the AI review result block of a review round and for the
 * deployment record of a deployment.
 */
export type RecordStatus = 'valid' | 'missing' | 'invalid';

/** The severity of an AI review finding: `high`, `medium`, or `low`. */
export type FindingSeverity = NonNullable<AiReviewFinding['severity']>;

/**
 * A merged pull request into the main branch (data-model.md `change`).
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `change`. The
 * collector's bookkeeping column `source_updated_at` is not part of the facts.
 */
export interface ChangeFact {
  /** The pull request number. */
  readonly prNumber: number;
  /** The creation time of the pull request. */
  readonly openedAt: Date;
  /** The merge time. */
  readonly mergedAt: Date;
  /** The earliest author date among the commits; start of change lead time. */
  readonly firstCommitAuthoredAt: Date;
  /** The commit on main that the merge created. */
  readonly mergeCommitSha: string;
  /** Who opened the change. */
  readonly authorType: AuthorType;
  /** Whether the change carries the AI-assistance marker. */
  readonly aiAssisted: boolean;
  /** The workflow version from the `Assisted-by:` trailer, if any. */
  readonly workflowVersion: string | null;
  /** The spec IDs named in the description, for example `001/FR-003`. */
  readonly specRefs: readonly string[];
  /** The run number of the first deployment; `null` while awaiting deployment. */
  readonly firstDeploymentRunNumber: number | null;
}

/**
 * The AI reviews of one commit of a change (data-model.md `ai_review_round`).
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `ai_review_round`.
 * The number of rounds of a change is its number of rounds.
 */
export interface AiReviewRoundFact {
  /** The pull request number of the change. */
  readonly prNumber: number;
  /** The reviewed commit. */
  readonly commitSha: string;
  /** The submission time of the first AI review on this commit. */
  readonly firstSubmittedAt: Date;
  /** Whether the result block of the latest review on this commit was readable. */
  readonly resultStatus: RecordStatus;
}

/** The fields that every review finding has, whatever its source. */
interface ReviewFindingBase {
  /** The pull request number of the change. */
  readonly prNumber: number;
  /** For an AI finding: it has a path and a line. For a human finding: it is an inline comment. */
  readonly attachedToLine: boolean;
  /** The submission time of the review the finding belongs to. */
  readonly raisedAt: Date;
}

/**
 * A finding of the AI reviewer, from the result block of a valid round.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `review_finding`.
 */
export interface AiReviewFindingFact extends ReviewFindingBase {
  /** The source of the finding. */
  readonly source: 'ai';
  /** The commit of the round the finding belongs to. */
  readonly commitSha: string;
  /** The severity, or `null` if the reviewer gave none. */
  readonly severity: FindingSeverity | null;
}

/**
 * A finding of a human reviewer: a review comment or an inline comment.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `review_finding`. A
 * human finding has no severity.
 */
export interface HumanReviewFindingFact extends ReviewFindingBase {
  /** The source of the finding. */
  readonly source: 'human';
  /** The commit the review was submitted on; `null` if GitHub no longer reports it. */
  readonly commitSha: string | null;
  /** Always `null`: a human finding has no severity. */
  readonly severity: null;
}

/**
 * A review finding on a change (data-model.md `review_finding`).
 *
 * @remarks
 * The generated database ID has no meaning outside the database and is not
 * part of the facts.
 */
export type ReviewFindingFact = AiReviewFindingFact | HumanReviewFindingFact;

/**
 * A statement by one merged change that it fixes or reverts another
 * (data-model.md `change_fix_link`).
 */
export interface ChangeFixLinkFact {
  /** The pull request number of the change that fixes. */
  readonly fixingPrNumber: number;
  /** The pull request number of the change that is fixed; it may not be stored. */
  readonly fixedPrNumber: number;
  /** A `Fixes-change:` line or a revert. */
  readonly kind: 'fixes_change' | 'revert';
}

/** The fields that every deployment has, whatever its record. */
interface DeploymentBase {
  /** The run number; the deployment ID is `deploy-<runNumber>`. */
  readonly runNumber: number;
  /** The deployed commit. */
  readonly sha: string;
  /** The deployment time from the record, or the run's last update time without a valid record. */
  readonly deployedAt: Date;
}

/**
 * A successful run of the production deploy workflow (data-model.md
 * `deployment`).
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `deployment`. The type
 * is known only with a valid deployment record, and only an unplanned
 * deployment names the incident it resolves. GitHub's run ID is the
 * collector's bookkeeping and not part of the facts.
 */
export type DeploymentFact = DeploymentBase &
  (
    | {
        readonly recordStatus: 'valid';
        readonly type: 'planned';
        readonly resolvesIncidentNumber: null;
      }
    | {
        readonly recordStatus: 'valid';
        readonly type: 'unplanned';
        readonly resolvesIncidentNumber: number;
      }
    | {
        readonly recordStatus: 'missing' | 'invalid';
        readonly type: null;
        readonly resolvesIncidentNumber: null;
      }
  );

/**
 * A commit that a deployment brought to production for the first time
 * (data-model.md `deployment_commit`).
 */
export interface DeploymentCommitFact {
  /** The run number of the deployment. */
  readonly runNumber: number;
  /** The commit on main. */
  readonly sha: string;
}

/**
 * An issue labelled `incident` (data-model.md `incident`).
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `incident`. The run
 * number of the causing deployment is not checked against the stored
 * deployments; a missing or unknown one is a broken link.
 */
export interface IncidentFact {
  /** The issue number. */
  readonly issueNumber: number;
  /** The start of the incident. */
  readonly openedAt: Date;
  /** The resolution time; `null` while the issue is open. */
  readonly closedAt: Date | null;
  /** The run number of the deployment that caused it; `null` if unreadable. */
  readonly causedByRunNumber: number | null;
}

/**
 * An acceptance scenario on main and the passed tests that cover it
 * (data-model.md `acceptance_scenario`).
 */
export interface AcceptanceScenarioFact {
  /** The scenario ID, for example `001/US1-AS3`. */
  readonly scenarioId: string;
  /** The spec ID, for example `001`. */
  readonly specId: string;
  /** The names of the passed tests that contain the scenario ID; empty if not covered. */
  readonly coveringTests: readonly string[];
}

/**
 * The commit of main that the scenario snapshot describes (data-model.md
 * `traceability_snapshot`).
 */
export interface TraceabilitySnapshotFact {
  /** The commit of main the report describes. */
  readonly commitSha: string;
  /** The creation time of the report. */
  readonly generatedAt: Date;
  /** Scenario IDs in test names that match no scenario in any spec. */
  readonly unknownScenarioIds: readonly string[];
  /** False if the latest successful CI run on main had no readable report. */
  readonly reportAvailable: boolean;
}

/**
 * The facts that the metric calculations read: one list per fact table of
 * data-model.md.
 *
 * @remarks
 * The API loads them from the database (research.md R15). All times are UTC.
 * `traceabilitySnapshot` is `null` before the first traceability report has
 * been read.
 */
export interface Facts {
  /** The merged changes. */
  readonly changes: readonly ChangeFact[];
  /** The AI review rounds of the changes. */
  readonly aiReviewRounds: readonly AiReviewRoundFact[];
  /** The AI and human review findings of the changes. */
  readonly reviewFindings: readonly ReviewFindingFact[];
  /** The fix and revert links between changes. */
  readonly changeFixLinks: readonly ChangeFixLinkFact[];
  /** The production deployments. */
  readonly deployments: readonly DeploymentFact[];
  /** The commits each deployment brought to production. */
  readonly deploymentCommits: readonly DeploymentCommitFact[];
  /** The incidents. */
  readonly incidents: readonly IncidentFact[];
  /** The acceptance scenarios of the snapshot. */
  readonly acceptanceScenarios: readonly AcceptanceScenarioFact[];
  /** The commit the scenario snapshot describes, or `null` before the first report. */
  readonly traceabilitySnapshot: TraceabilitySnapshotFact | null;
}
