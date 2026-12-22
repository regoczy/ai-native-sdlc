import type {
  AcceptanceScenarioFact,
  AiReviewRoundFact,
  AuthorType,
  ChangeFact,
  ChangeFixLinkFact,
  DeploymentCommitFact,
  DeploymentFact,
  Facts,
  FindingSeverity,
  IncidentFact,
  RecordStatus,
  ReviewFindingFact,
  TraceabilitySnapshotFact,
} from '@ai-native-sdlc/metrics';

/**
 * A change of the golden dataset: the facts of a `change` row and the
 * collector's bookkeeping column `source_updated_at`.
 */
export interface GoldenChange extends ChangeFact {
  /** The pull request's update time at GitHub when it was read. */
  readonly sourceUpdatedAt: Date;
}

/**
 * A deployment of the golden dataset: the facts of a `deployment` row and
 * GitHub's ID of the workflow run (`run_id`).
 */
export type GoldenDeployment = DeploymentFact & {
  /** GitHub's ID of the workflow run. */
  readonly runId: number;
};

/** The number of items a succeeded collection run wrote, per kind. */
export interface GoldenItemCounts {
  readonly changes: number;
  readonly aiReviewRounds: number;
  readonly findings: number;
  readonly deployments: number;
  readonly incidents: number;
  readonly scenarios: number;
}

/**
 * A `collection_run` row of the golden dataset, without its generated ID.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/data-model.md, `collection_run`.
 */
export interface GoldenCollectionRun {
  readonly trigger: 'scheduled' | 'manual';
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
  readonly outcome: 'running' | 'succeeded' | 'failed';
  /** Set for a succeeded run. */
  readonly itemCounts: GoldenItemCounts | null;
  /** Set for a failed run. */
  readonly errorSummary: string | null;
}

/**
 * The rows of a golden dataset: every fact table of data-model.md and
 * `collection_run`.
 *
 * @remarks
 * It is a {@link Facts} value, so the metric calculations can read it as it
 * is. The seed loader writes it to the database.
 */
export interface GoldenDataset extends Facts {
  readonly changes: readonly GoldenChange[];
  readonly deployments: readonly GoldenDeployment[];
  readonly traceabilitySnapshot: TraceabilitySnapshotFact;
  /** The collection runs, oldest first; the last one is the last successful run. */
  readonly collectionRuns: readonly GoldenCollectionRun[];
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * A point in time relative to the load day: a day offset and a UTC time of day.
 *
 * @remarks
 * `[-3, '14:00']` is 14:00 UTC three days before the load day.
 */
type When = readonly [dayOffset: number, time: `${number}:${number}`];

/** An AI finding of a review round: its severity and whether it has a line. */
interface FindingSpec {
  readonly severity: FindingSeverity | null;
  readonly attachedToLine: boolean;
}

/** An AI review round on commit number `commit` of the change. */
interface RoundSpec {
  readonly commit: number;
  readonly submitted: When;
  readonly status: RecordStatus;
  readonly findings?: readonly FindingSpec[];
}

/** A human finding on commit number `commit` of the change, or on no known commit. */
interface HumanFindingSpec {
  readonly commit: number | null;
  readonly raised: When;
  readonly attachedToLine: boolean;
}

/** A merged change and its reviews. */
interface ChangeSpec {
  readonly pr: number;
  readonly firstCommit: When;
  readonly opened: When;
  readonly merged: When;
  readonly author: AuthorType;
  readonly aiAssisted: boolean;
  readonly workflowVersion: string | null;
  readonly specRefs: readonly string[];
  /** The run number of the first deployment, or `null` while awaiting deployment. */
  readonly deployment: number | null;
  readonly rounds?: readonly RoundSpec[];
  readonly humanFindings?: readonly HumanFindingSpec[];
}

/** A deployment; a rollback deploys the merge commit of `rollbackTo` again. */
interface DeploymentSpec {
  readonly run: number;
  readonly deployed: When;
  readonly record: RecordStatus;
  readonly type?: 'planned' | 'unplanned';
  readonly resolves?: number;
  readonly rollbackTo?: number;
}

/** An incident and the run number of the deployment it names as its cause. */
interface IncidentSpec {
  readonly issue: number;
  readonly opened: When;
  readonly closed: When | null;
  readonly causedBy: number | null;
}

/** An AI finding with a path and a line. */
const onLine = (severity: FindingSeverity | null): FindingSpec => ({
  severity,
  attachedToLine: true,
});

/**
 * The merged changes.
 *
 * @remarks
 * `README.md` names the display state each group of rows is there to produce.
 */
const CHANGES: readonly ChangeSpec[] = [
  // Older than the 90-day window, and merged before the AI review existed.
  {
    pr: 101,
    firstCommit: [-99, '09:00'],
    opened: [-98, '10:00'],
    merged: [-97, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-001'],
    deployment: 51,
  },
  // In the 90-day window only.
  {
    pr: 102,
    firstCommit: [-89, '14:00'],
    opened: [-89, '16:00'],
    merged: [-88, '11:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-002'],
    deployment: 52,
    rounds: [
      {
        commit: 1,
        submitted: [-89, '17:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
  {
    pr: 103,
    firstCommit: [-87, '09:00'],
    opened: [-87, '10:00'],
    merged: [-86, '15:00'],
    author: 'person',
    aiAssisted: false,
    workflowVersion: null,
    specRefs: [],
    deployment: 52,
  },
  {
    pr: 104,
    firstCommit: [-80, '10:00'],
    opened: [-80, '12:00'],
    merged: [-78, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US1'],
    deployment: 53,
    rounds: [
      {
        commit: 1,
        submitted: [-80, '13:00'],
        status: 'valid',
        findings: [onLine('medium'), onLine('low')],
      },
      { commit: 2, submitted: [-79, '09:00'], status: 'valid' },
    ],
  },
  {
    pr: 105,
    firstCommit: [-65, '08:00'],
    opened: [-65, '09:00'],
    merged: [-64, '13:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-003'],
    deployment: 54,
    rounds: [
      {
        commit: 1,
        submitted: [-65, '10:00'],
        status: 'valid',
        findings: [onLine('high')],
      },
    ],
  },
  {
    pr: 106,
    firstCommit: [-61, '08:00'],
    opened: [-61, '09:00'],
    merged: [-61, '12:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-003'],
    deployment: 55,
    rounds: [{ commit: 1, submitted: [-61, '10:00'], status: 'valid' }],
  },
  {
    pr: 107,
    firstCommit: [-54, '10:00'],
    opened: [-53, '09:00'],
    merged: [-52, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US2'],
    deployment: 56,
    rounds: [
      {
        commit: 1,
        submitted: [-53, '10:00'],
        status: 'valid',
        findings: [onLine('medium')],
      },
    ],
  },
  {
    pr: 108,
    firstCommit: [-51, '06:00'],
    opened: [-51, '06:05'],
    merged: [-51, '16:00'],
    author: 'bot',
    aiAssisted: false,
    workflowVersion: null,
    specRefs: [],
    deployment: 56,
  },
  {
    pr: 109,
    firstCommit: [-43, '09:00'],
    opened: [-43, '11:00'],
    merged: [-42, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-005'],
    deployment: 57,
    rounds: [
      {
        commit: 1,
        submitted: [-43, '12:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
      {
        commit: 2,
        submitted: [-43, '16:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
  {
    pr: 110,
    firstCommit: [-39, '07:00'],
    opened: [-39, '07:10'],
    merged: [-39, '08:00'],
    author: 'person',
    aiAssisted: false,
    workflowVersion: null,
    specRefs: [],
    deployment: 58,
  },
  {
    pr: 111,
    firstCommit: [-37, '09:00'],
    opened: [-36, '10:00'],
    merged: [-35, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US1'],
    deployment: 59,
    rounds: [
      {
        commit: 1,
        submitted: [-36, '11:00'],
        status: 'valid',
        findings: [{ severity: null, attachedToLine: false }],
      },
    ],
  },
  {
    pr: 112,
    firstCommit: [-35, '14:00'],
    opened: [-35, '15:00'],
    merged: [-34, '09:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-004'],
    deployment: 59,
    rounds: [{ commit: 1, submitted: [-35, '16:00'], status: 'valid' }],
  },
  // In the 30-day window.
  {
    pr: 113,
    firstCommit: [-31, '09:00'],
    opened: [-31, '11:00'],
    merged: [-29, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-006'],
    deployment: 60,
    rounds: [
      {
        commit: 1,
        submitted: [-31, '12:00'],
        status: 'valid',
        findings: [onLine('high'), onLine('low')],
      },
      { commit: 2, submitted: [-29, '08:00'], status: 'valid' },
    ],
    // A review whose commit GitHub no longer reports: never escaped.
    humanFindings: [
      { commit: null, raised: [-29, '09:00'], attachedToLine: false },
    ],
  },
  {
    pr: 114,
    firstCommit: [-29, '13:00'],
    opened: [-29, '14:00'],
    merged: [-28, '08:00'],
    author: 'person',
    aiAssisted: true,
    workflowVersion: null,
    specRefs: ['001/US1'],
    deployment: 60,
    rounds: [
      {
        commit: 1,
        submitted: [-29, '15:00'],
        status: 'valid',
        findings: [onLine('medium')],
      },
    ],
  },
  {
    pr: 115,
    firstCommit: [-27, '09:00'],
    opened: [-27, '10:00'],
    merged: [-27, '12:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-006'],
    deployment: 61,
    rounds: [
      {
        commit: 1,
        submitted: [-27, '11:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
  {
    pr: 116,
    firstCommit: [-26, '09:00'],
    opened: [-26, '10:00'],
    merged: [-25, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US2'],
    deployment: 62,
    rounds: [
      {
        commit: 1,
        submitted: [-26, '11:00'],
        status: 'valid',
        findings: [onLine('medium')],
      },
      { commit: 2, submitted: [-25, '08:00'], status: 'missing' },
    ],
  },
  {
    pr: 117,
    firstCommit: [-25, '06:00'],
    opened: [-25, '06:05'],
    merged: [-25, '15:00'],
    author: 'bot',
    aiAssisted: false,
    workflowVersion: null,
    specRefs: [],
    deployment: 62,
  },
  {
    pr: 118,
    firstCommit: [-24, '08:00'],
    opened: [-24, '09:00'],
    merged: [-22, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-007'],
    deployment: 63,
    rounds: [
      {
        commit: 1,
        submitted: [-23, '10:00'],
        status: 'valid',
        findings: [onLine('high'), onLine('medium')],
      },
      // The fix of the escaped finding, reviewed by the AI reviewer again.
      {
        commit: 2,
        submitted: [-23, '18:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
      { commit: 3, submitted: [-22, '08:30'], status: 'valid' },
    ],
    humanFindings: [
      // Escaped: raised on commit 1 after the AI reviewer had reviewed it.
      { commit: 1, raised: [-23, '14:00'], attachedToLine: true },
      // Not escaped: raised on commit 3 before the AI reviewer reviewed it.
      { commit: 3, raised: [-22, '08:00'], attachedToLine: true },
    ],
  },
  {
    pr: 119,
    firstCommit: [-21, '09:00'],
    opened: [-21, '10:00'],
    merged: [-20, '08:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US3'],
    deployment: 63,
    rounds: [{ commit: 1, submitted: [-21, '11:00'], status: 'valid' }],
  },
  {
    pr: 120,
    firstCommit: [-19, '12:00'],
    opened: [-19, '12:30'],
    merged: [-19, '14:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-008'],
    deployment: 64,
    rounds: [
      {
        commit: 1,
        submitted: [-19, '13:00'],
        status: 'valid',
        findings: [onLine('high')],
      },
    ],
  },
  {
    pr: 121,
    firstCommit: [-18, '07:00'],
    opened: [-18, '07:30'],
    merged: [-18, '09:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: [],
    deployment: 65,
    rounds: [
      {
        commit: 1,
        submitted: [-18, '08:00'],
        status: 'valid',
        findings: [onLine(null)],
      },
    ],
  },
  {
    pr: 122,
    firstCommit: [-17, '09:00'],
    opened: [-17, '10:00'],
    merged: [-16, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US2'],
    deployment: 66,
    rounds: [{ commit: 1, submitted: [-17, '11:00'], status: 'invalid' }],
  },
  // Under observation: merged less than 14 days before the load day.
  {
    pr: 123,
    firstCommit: [-15, '09:00'],
    opened: [-15, '10:00'],
    merged: [-13, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-009'],
    deployment: 67,
    rounds: [
      {
        commit: 1,
        submitted: [-15, '11:00'],
        status: 'valid',
        findings: [onLine('medium')],
      },
      {
        commit: 2,
        submitted: [-14, '09:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
  {
    pr: 124,
    firstCommit: [-12, '09:00'],
    opened: [-12, '10:00'],
    merged: [-11, '10:00'],
    author: 'person',
    aiAssisted: false,
    workflowVersion: null,
    specRefs: [],
    deployment: 69,
  },
  {
    pr: 125,
    firstCommit: [-10, '09:00'],
    opened: [-9, '10:00'],
    merged: [-8, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v2',
    specRefs: ['001/US1'],
    deployment: 69,
    rounds: [
      {
        commit: 1,
        submitted: [-9, '11:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
  // In the 7-day window.
  {
    pr: 126,
    firstCommit: [-8, '14:00'],
    opened: [-8, '15:00'],
    merged: [-6, '08:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-010'],
    deployment: 69,
    rounds: [
      {
        commit: 1,
        submitted: [-8, '16:00'],
        status: 'valid',
        findings: [onLine('high')],
      },
      { commit: 2, submitted: [-6, '07:00'], status: 'valid' },
    ],
  },
  {
    pr: 127,
    firstCommit: [-5, '10:00'],
    opened: [-5, '11:00'],
    merged: [-5, '13:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v2',
    specRefs: ['001/FR-010'],
    deployment: 70,
    rounds: [{ commit: 1, submitted: [-5, '12:00'], status: 'valid' }],
  },
  {
    pr: 128,
    firstCommit: [-5, '09:00'],
    opened: [-5, '14:00'],
    merged: [-4, '10:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v2',
    specRefs: ['001/US2'],
    deployment: 71,
    rounds: [
      {
        commit: 1,
        submitted: [-5, '15:00'],
        status: 'valid',
        findings: [onLine('medium'), onLine(null)],
      },
    ],
  },
  {
    pr: 129,
    firstCommit: [-4, '11:00'],
    opened: [-4, '12:00'],
    merged: [-3, '08:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-011'],
    deployment: 71,
    rounds: [{ commit: 1, submitted: [-4, '13:00'], status: 'valid' }],
  },
  {
    pr: 130,
    firstCommit: [-3, '10:00'],
    opened: [-3, '11:00'],
    merged: [-2, '08:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: [],
    deployment: 72,
    rounds: [
      {
        commit: 1,
        submitted: [-3, '12:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
  {
    pr: 131,
    firstCommit: [-2, '09:00'],
    opened: [-2, '10:00'],
    merged: [-2, '15:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US3'],
    deployment: 73,
    rounds: [{ commit: 1, submitted: [-2, '11:00'], status: 'valid' }],
  },
  // Awaiting deployment.
  {
    pr: 132,
    firstCommit: [-2, '16:00'],
    opened: [-2, '17:00'],
    merged: [-1, '11:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/FR-012'],
    deployment: null,
    rounds: [
      {
        commit: 1,
        submitted: [-2, '18:00'],
        status: 'valid',
        findings: [onLine('medium')],
      },
      { commit: 2, submitted: [-1, '09:00'], status: 'valid' },
    ],
  },
  {
    pr: 133,
    firstCommit: [-1, '08:00'],
    opened: [-1, '09:00'],
    merged: [-1, '15:00'],
    author: 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: ['001/US2'],
    deployment: null,
    rounds: [
      {
        commit: 1,
        submitted: [-1, '10:00'],
        status: 'valid',
        findings: [onLine('low')],
      },
    ],
  },
];

/** The fix and revert links between changes. */
const CHANGE_FIX_LINKS: readonly ChangeFixLinkFact[] = [
  // Names a change older than the collection horizon, which is not stored.
  { fixingPrNumber: 104, fixedPrNumber: 87, kind: 'fixes_change' },
  { fixingPrNumber: 106, fixedPrNumber: 105, kind: 'fixes_change' },
  { fixingPrNumber: 110, fixedPrNumber: 109, kind: 'revert' },
  { fixingPrNumber: 115, fixedPrNumber: 113, kind: 'fixes_change' },
  // Merged 25 days after the fixed change: too late to count as its follow-up fix.
  { fixingPrNumber: 115, fixedPrNumber: 107, kind: 'fixes_change' },
  { fixingPrNumber: 120, fixedPrNumber: 119, kind: 'fixes_change' },
  { fixingPrNumber: 121, fixedPrNumber: 120, kind: 'fixes_change' },
  // The fixed change is still under observation.
  { fixingPrNumber: 127, fixedPrNumber: 126, kind: 'fixes_change' },
];

/** The production deployments, oldest first. */
const DEPLOYMENTS: readonly DeploymentSpec[] = [
  { run: 51, deployed: [-95, '10:00'], record: 'valid', type: 'planned' },
  { run: 52, deployed: [-85, '10:00'], record: 'valid', type: 'planned' },
  { run: 53, deployed: [-75, '10:00'], record: 'valid', type: 'planned' },
  { run: 54, deployed: [-62, '10:00'], record: 'valid', type: 'planned' },
  {
    run: 55,
    deployed: [-61, '15:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 141,
  },
  { run: 56, deployed: [-50, '10:00'], record: 'valid', type: 'planned' },
  { run: 57, deployed: [-40, '10:00'], record: 'valid', type: 'planned' },
  {
    run: 58,
    deployed: [-39, '09:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 142,
  },
  { run: 59, deployed: [-33, '10:00'], record: 'valid', type: 'planned' },
  { run: 60, deployed: [-28, '10:00'], record: 'valid', type: 'planned' },
  {
    run: 61,
    deployed: [-27, '14:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 143,
  },
  { run: 62, deployed: [-24, '10:00'], record: 'missing' },
  { run: 63, deployed: [-20, '10:00'], record: 'valid', type: 'planned' },
  // Resolves incident #145 and causes incident #146.
  {
    run: 64,
    deployed: [-19, '16:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 145,
  },
  {
    run: 65,
    deployed: [-18, '11:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 146,
  },
  { run: 66, deployed: [-15, '10:00'], record: 'invalid' },
  // Names issue #160, which is not an incident.
  {
    run: 67,
    deployed: [-12, '10:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 160,
  },
  // A rollback: it brings no commit to production for the first time.
  {
    run: 68,
    deployed: [-10, '10:00'],
    record: 'valid',
    type: 'planned',
    rollbackTo: 118,
  },
  { run: 69, deployed: [-6, '10:00'], record: 'valid', type: 'planned' },
  {
    run: 70,
    deployed: [-5, '15:00'],
    record: 'valid',
    type: 'unplanned',
    resolves: 147,
  },
  { run: 71, deployed: [-3, '10:00'], record: 'valid', type: 'planned' },
  { run: 72, deployed: [-2, '10:00'], record: 'valid', type: 'planned' },
  { run: 73, deployed: [-1, '10:00'], record: 'valid', type: 'planned' },
];

/** The incidents. */
const INCIDENTS: readonly IncidentSpec[] = [
  { issue: 141, opened: [-62, '14:00'], closed: [-61, '16:00'], causedBy: 54 },
  { issue: 142, opened: [-40, '15:00'], closed: [-39, '10:00'], causedBy: 57 },
  { issue: 143, opened: [-28, '13:00'], closed: [-27, '15:00'], causedBy: 60 },
  { issue: 144, opened: [-28, '18:00'], closed: [-26, '09:00'], causedBy: 60 },
  { issue: 145, opened: [-20, '12:00'], closed: [-19, '17:00'], causedBy: 63 },
  { issue: 146, opened: [-19, '20:00'], closed: [-18, '12:00'], causedBy: 64 },
  { issue: 147, opened: [-6, '12:00'], closed: [-5, '16:00'], causedBy: 69 },
  // Still open.
  { issue: 148, opened: [-3, '14:00'], closed: null, causedBy: 71 },
  // The "Caused by deployment" field is missing.
  {
    issue: 149,
    opened: [-16, '09:00'],
    closed: [-15, '12:00'],
    causedBy: null,
  },
  // Names deploy-99, which is not stored.
  { issue: 150, opened: [-9, '09:00'], closed: [-8, '11:00'], causedBy: 99 },
];

/** The acceptance scenarios of the snapshot and the passed tests that cover them. */
const SCENARIOS: Readonly<Record<string, readonly string[]>> = {
  '001/US1-AS1': [
    '001/US1-AS1 shows the five delivery metrics with sample sizes',
  ],
  '001/US1-AS2': [
    '001/US1-AS2 updates all metrics and trends for the selected window',
  ],
  '001/US1-AS3': [
    '001/US1-AS3 shows a metric definition without leaving the page',
  ],
  '001/US1-AS4': [
    '001/US1-AS4 flags a metric below the minimum sample size as insufficient data',
    '001/US1-AS4 returns insufficient_data below five items',
  ],
  '001/US2-AS1': [
    '001/US2-AS1 shows AI review findings per reviewed change and their severity distribution',
  ],
  '001/US2-AS2': [
    '001/US2-AS2 shows the average and maximum review-fix rounds with a trend',
  ],
  '001/US2-AS3': [
    '001/US2-AS3 shows the AI review escape rate and the number of escaped findings',
  ],
  '001/US2-AS4': [
    '001/US2-AS4 shows the spec reference share and the scenario coverage',
  ],
  '001/US2-AS5': [
    '001/US2-AS5 shows the share and count of AI-assisted changes as context',
  ],
  '001/US2-AS6': [],
  '001/US2-AS7': [
    '001/US2-AS7 shows no comparison group below the minimum sample size',
  ],
  '001/US3-AS1': ['001/US3-AS1 shows when the data was last updated'],
  '001/US3-AS2': [],
  '001/US3-AS3': ['001/US3-AS3 records a manual collection run'],
  '001/US3-AS4': [
    '001/US3-AS4 refuses an unauthenticated refresh and records it',
  ],
  '001/US4-AS1': [],
  '001/US4-AS2': [],
  '001/US4-AS3': [],
};

/** Scenario IDs in test names that match no scenario of any spec. */
const UNKNOWN_SCENARIO_IDS: readonly string[] = ['001/US2-AS9'];

/** The time the latest collection run started before it finished. */
const LAST_RUN_DURATION_MS = 2 * MINUTE_MS;

/**
 * Returns UTC midnight of the day that contains `time`.
 *
 * @param time - Any point in time.
 * @returns The start of its UTC day.
 */
export function startOfUtcDay(time: Date): Date {
  return new Date(Math.floor(time.getTime() / DAY_MS) * DAY_MS);
}

/**
 * Returns the 40-character SHA of the merge commit of a change.
 *
 * @remarks
 * The number comes first, so that the first 7 characters, which the page
 * shows, differ for every change.
 *
 * @param pr - The pull request number.
 */
export function mergeCommitSha(pr: number): string {
  return `${pr}a`.padEnd(40, '0');
}

/**
 * Returns the 40-character SHA of commit number `commit` of a change.
 *
 * @remarks
 * The number comes first, so that the first 7 characters differ for every
 * commit.
 *
 * @param pr - The pull request number.
 * @param commit - The number of the commit within the change, from 1.
 */
export function changeCommitSha(pr: number, commit: number): string {
  return `${pr * 10 + commit}b`.padEnd(40, '0');
}

/**
 * Builds the golden dataset `base` for a load at `loadTime`.
 *
 * @remarks
 * Every fact timestamp is an offset from UTC midnight of the load day, and no
 * fact lies on the load day itself, so the windows, trend buckets, and
 * observation states do not depend on the time of day of the load. The one
 * exception is the last successful collection run: it finishes at `loadTime`,
 * so that `asOf` is fresh. `README.md` describes the rows and the display
 * states they produce.
 *
 * @param loadTime - The time the dataset is loaded.
 * @returns The rows of every fact table and of `collection_run`.
 */
export function buildBaseDataset(loadTime: Date): GoldenDataset {
  const loadDay = startOfUtcDay(loadTime).getTime();
  const at = ([dayOffset, time]: When): Date => {
    const [hours, minutes] = time.split(':').map(Number);
    return new Date(
      loadDay + dayOffset * DAY_MS + (hours * 60 + minutes) * MINUTE_MS,
    );
  };

  const changes: GoldenChange[] = CHANGES.map((spec) => ({
    prNumber: spec.pr,
    openedAt: at(spec.opened),
    mergedAt: at(spec.merged),
    firstCommitAuthoredAt: at(spec.firstCommit),
    mergeCommitSha: mergeCommitSha(spec.pr),
    authorType: spec.author,
    aiAssisted: spec.aiAssisted,
    workflowVersion: spec.workflowVersion,
    specRefs: spec.specRefs,
    firstDeploymentRunNumber: spec.deployment,
    sourceUpdatedAt: new Date(at(spec.merged).getTime() + 5 * MINUTE_MS),
  }));

  const aiReviewRounds: AiReviewRoundFact[] = CHANGES.flatMap((spec) =>
    (spec.rounds ?? []).map((round) => ({
      prNumber: spec.pr,
      commitSha: changeCommitSha(spec.pr, round.commit),
      firstSubmittedAt: at(round.submitted),
      resultStatus: round.status,
    })),
  );

  const reviewFindings: ReviewFindingFact[] = CHANGES.flatMap((spec) => [
    ...(spec.rounds ?? []).flatMap((round) =>
      (round.findings ?? []).map((finding): ReviewFindingFact => ({
        prNumber: spec.pr,
        source: 'ai',
        commitSha: changeCommitSha(spec.pr, round.commit),
        severity: finding.severity,
        attachedToLine: finding.attachedToLine,
        raisedAt: at(round.submitted),
      })),
    ),
    ...(spec.humanFindings ?? []).map((finding): ReviewFindingFact => ({
      prNumber: spec.pr,
      source: 'human',
      commitSha:
        finding.commit === null
          ? null
          : changeCommitSha(spec.pr, finding.commit),
      severity: null,
      attachedToLine: finding.attachedToLine,
      raisedAt: at(finding.raised),
    })),
  ]);

  const deploymentCommits: DeploymentCommitFact[] = CHANGES.filter(
    (spec) => spec.deployment !== null,
  ).map((spec) => ({
    runNumber: spec.deployment as number,
    sha: mergeCommitSha(spec.pr),
  }));

  const deployments: GoldenDeployment[] = DEPLOYMENTS.map((spec) => {
    const base = {
      runNumber: spec.run,
      runId: 7_000_000_000 + spec.run,
      sha: mergeCommitSha(spec.rollbackTo ?? lastChangeDeployedBy(spec.run)),
      deployedAt: at(spec.deployed),
    };
    if (spec.record !== 'valid') {
      return {
        ...base,
        recordStatus: spec.record,
        type: null,
        resolvesIncidentNumber: null,
      };
    }
    if (spec.type === 'unplanned') {
      return {
        ...base,
        recordStatus: 'valid',
        type: 'unplanned',
        resolvesIncidentNumber: spec.resolves as number,
      };
    }
    return {
      ...base,
      recordStatus: 'valid',
      type: 'planned',
      resolvesIncidentNumber: null,
    };
  });

  const incidents: IncidentFact[] = INCIDENTS.map((spec) => ({
    issueNumber: spec.issue,
    openedAt: at(spec.opened),
    closedAt: spec.closed === null ? null : at(spec.closed),
    causedByRunNumber: spec.causedBy,
  }));

  const acceptanceScenarios: AcceptanceScenarioFact[] = Object.entries(
    SCENARIOS,
  ).map(([scenarioId, coveringTests]) => ({
    scenarioId,
    specId: scenarioId.slice(0, 3),
    coveringTests,
  }));

  const traceabilitySnapshot: TraceabilitySnapshotFact = {
    commitSha: mergeCommitSha(130),
    generatedAt: at([-2, '09:00']),
    unknownScenarioIds: UNKNOWN_SCENARIO_IDS,
    reportAvailable: false,
  };

  const facts = {
    changes,
    aiReviewRounds,
    reviewFindings,
    changeFixLinks: CHANGE_FIX_LINKS,
    deployments,
    deploymentCommits,
    incidents,
    acceptanceScenarios,
    traceabilitySnapshot,
  };

  const collectionRuns = withItemCounts(facts, [
    {
      trigger: 'manual',
      startedAt: at([-1, '06:00']),
      finishedAt: at([-1, '06:03']),
      outcome: 'succeeded',
      errorSummary: null,
    },
    {
      trigger: 'scheduled',
      startedAt: at([-1, '12:00']),
      finishedAt: at([-1, '12:10']),
      outcome: 'failed',
      errorSummary:
        'CollectionTimeoutError: the run did not finish within 10 minutes',
    },
    {
      trigger: 'scheduled',
      startedAt: new Date(loadTime.getTime() - LAST_RUN_DURATION_MS),
      finishedAt: loadTime,
      outcome: 'succeeded',
      errorSummary: null,
    },
  ]);

  return { ...facts, collectionRuns };
}

/**
 * Returns the change that a deployment brought to production last.
 *
 * @throws Error if the deployment brings no change; a rollback names its commit.
 */
function lastChangeDeployedBy(run: number): number {
  const deployed = CHANGES.filter((spec) => spec.deployment === run);
  const last = deployed.at(-1);
  if (last === undefined) {
    throw new Error(`deploy-${run} brings no change and is not a rollback`);
  }
  return last.pr;
}

/**
 * Adds to each succeeded run the item counts that the collector would have
 * recorded for it (data-model.md `collection_run.item_counts`).
 *
 * @remarks
 * The runs are oldest first. A failed run writes nothing and has no counts.
 *
 * @param facts - The rows of the fact tables.
 * @param runs - The collection runs, oldest first, without their counts.
 * @returns The runs with their counts.
 */
function withItemCounts(
  facts: Facts & { readonly traceabilitySnapshot: TraceabilitySnapshotFact },
  runs: readonly Omit<GoldenCollectionRun, 'itemCounts'>[],
): GoldenCollectionRun[] {
  let previousStartedAt: Date | null = null;
  return runs.map((run) => {
    if (run.outcome !== 'succeeded') {
      return { ...run, itemCounts: null };
    }
    const itemCounts = countItems(facts, run.startedAt, previousStartedAt);
    previousStartedAt = run.startedAt;
    return { ...run, itemCounts };
  });
}

/**
 * Counts the items that a succeeded collection run that started at
 * `startedAt` would have written, as the collector counts them
 * (data-model.md `collection_run.item_counts`).
 *
 * @remarks
 * Every fact of the dataset lies in the collection horizon of every run. A run
 * writes again every change merged before it started, with its review rounds
 * and findings, and every incident opened before it started. It writes only
 * the deployments made since the previous succeeded run started: no record of
 * the dataset becomes valid later, so no stored deployment is repaired. It
 * writes the scenarios of the snapshot only if the report was generated since
 * the previous succeeded run started; a later run finds no newer report that
 * it can read (`reportAvailable` is false), so it writes no scenario.
 *
 * @param facts - The rows of the fact tables.
 * @param startedAt - The start of the run.
 * @param previousStartedAt - The start of the previous succeeded run, or
 * `null` for the first run of the dataset, which writes every deployment and
 * the scenarios of the report it reads.
 * @returns The counts of the run.
 */
function countItems(
  facts: Facts & { readonly traceabilitySnapshot: TraceabilitySnapshotFact },
  startedAt: Date,
  previousStartedAt: Date | null,
): GoldenItemCounts {
  const before = (time: Date): boolean => time < startedAt;
  const isNew = (time: Date): boolean =>
    before(time) && (previousStartedAt === null || time >= previousStartedAt);
  const merged = new Set(
    facts.changes
      .filter((change) => before(change.mergedAt))
      .map((change) => change.prNumber),
  );
  return {
    changes: merged.size,
    aiReviewRounds: facts.aiReviewRounds.filter((round) =>
      merged.has(round.prNumber),
    ).length,
    findings: facts.reviewFindings.filter((finding) =>
      merged.has(finding.prNumber),
    ).length,
    deployments: facts.deployments.filter((deployment) =>
      isNew(deployment.deployedAt),
    ).length,
    incidents: facts.incidents.filter((incident) => before(incident.openedAt))
      .length,
    scenarios: isNew(facts.traceabilitySnapshot.generatedAt)
      ? facts.acceptanceScenarios.length
      : 0,
  };
}
