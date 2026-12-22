# Contract: Dashboard HTTP API

**Provider**: `apps/api` | **Consumers**: `apps/web`, and anyone who reads the public endpoints | **Schemas**: `libs/contracts` (request and response DTOs as Zod schemas)

All endpoints are under `/api` on the same origin as the dashboard. Responses are JSON. Times are ISO 8601 in UTC. Shapes below are written as TypeScript types; the Zod schemas in `libs/contracts` are the source of truth once they exist.

No endpoint returns a login, user ID, name, or any other per-person field in a public response (FR-026).

## Endpoints

| Method and path | Access | Purpose | Requirements |
|---|---|---|---|
| `GET /api/v1/dashboard?window=7\|30\|90` | Public | Everything the dashboard page shows | FR-001 to FR-014, FR-016, FR-019 to FR-021 |
| `GET /api/v1/workflow-versions?window=7\|30\|90` | Public | Workflow version comparison (US4, optional) | FR-015, FR-016 |
| `GET /api/health` | Public | Liveness for the container platform | — |
| `GET /api/auth/login` | Public | Starts the GitHub sign-in | FR-024 |
| `GET /api/auth/callback` | Public | Finishes the sign-in, sets the session cookie | FR-024, FR-025 |
| `GET /api/auth/session` | Public | Tells the page whether a maintainer is signed in | — |
| `POST /api/auth/logout` | Maintainer | Clears the session cookie | FR-025 |
| `POST /api/admin/collection-runs` | Maintainer | Starts a manual collection run | FR-024, FR-025 |
| `GET /api/admin/collection-runs?limit=` | Maintainer | Recent collection runs | FR-025 |
| `GET /api/admin/audit-records?limit=` | Maintainer | Recent audit records | FR-025 |

Common rules:

- An invalid `window` gives `400`. A missing `window` means 30 (FR-002).
- Errors have the shape `{ "error": { "code": string, "message": string } }`. Messages never contain credentials, stack traces, or upstream response bodies (FR-023).
- A successful response (`200`, or `304` for a matching `If-None-Match`) of `GET /api/v1/dashboard` and `GET /api/v1/workflow-versions` carries an `ETag` and `Cache-Control: public, max-age=60`. An error response of these endpoints carries `Cache-Control: no-store`. The rule does not apply to the other endpoints.

## `GET /api/v1/dashboard`

Always answers `200`, also when collection is failing: it returns the last successfully collected data with `stale: true` (FR-020, SC-004). Before the first successful run, `asOf` is `null`, `stale` is `false` (there is no collected data that could be out of date; the page shows its own text for this state), the window ends at the request time, and all metrics have status `no_data`.

```ts
type DashboardResponse = {
  meta: {
    productName: string;
    repository: string;               // "owner/name"
    timezone: "UTC";
    asOf: string | null;              // completion time of the last successful collection run
    stale: boolean;                   // asOf older than 2 × refreshIntervalMinutes
    refreshIntervalMinutes: number;
    minSampleSize: 5;
    window: { days: 7 | 30 | 90; from: string; to: string };
    bucket: "day" | "week";           // "week" for the 90-day window
  };
  delivery: {
    changeLeadTime: Metric;                 // unit "hours", median
    deploymentFrequency: Metric;            // unit "per_week"
    failedDeploymentRecoveryTime: Metric;   // unit "hours", median
    changeFailRate: Metric;                 // unit "ratio"
    deploymentReworkRate: Metric;           // unit "ratio"
  };
  aiWorkflow: {
    aiAssistedShare: Metric & { count: number };
    aiReviewFindings: Metric & {            // unit "per_change", mean
      bySeverity: { high: number; medium: number; low: number; unspecified: number };
    };
    reviewFixRounds: Metric & { max: number | null };   // unit "per_change", mean
    aiReviewEscapeRate: Metric & { findingCount: number };   // findingCount: escaped findings
    followUpFixRate: Metric & {
      underObservation: { count: number; alreadyFixed: number };
    };
  };
  traceability: {
    specReferenceShare: Metric;
    scenarioCoverage: Metric & {            // trend is always null: snapshot of main
      snapshot: { commitSha: string; generatedAt: string } | null;
      uncoveredScenarioIds: string[];
    };
  };
  comparison: {                             // AI-assisted and other changes (FR-014)
    changeLeadTime: Comparison;
    followUpFixRate: Comparison;
    note: string;                           // correlation, not cause (FR-016)
  };
  context: {
    botChangesExcluded: number;             // merged in the window
    awaitingDeployment: number[];           // pull request numbers of all non-bot changes awaiting deployment at asOf; not windowed
    changesWithoutAiReview: number;         // non-bot changes merged in the window that are not reviewed
    changesWithIncompleteAiReviewData: number;   // reviewed changes merged in the window
    openIncidents: number;                  // all incidents open at asOf; not windowed
  };
  dataQuality: Array<{
    code: DataQualityCode;
    count: number;
    refs: string[];                         // for example ["deploy-57", "#142"], at most 20
  }>;
};

type Metric = {
  status: "ok" | "insufficient_data" | "no_data";
  value: number | null;                     // null unless status is "ok"
  unit: "hours" | "per_week" | "ratio" | "per_change";
  sampleSize: number;
  sampleOf: "changes" | "deployments" | "incidents" | "scenarios";
  attribution: "deployment_time" | "merge_time" | "observation_end" | "snapshot";
  trend: TrendBucket[] | null;              // oldest first
};

type TrendBucket = {
  from: string;                             // first day of the bucket (date)
  to: string;                               // last day of the bucket (date)
  value: number | null;                     // null: no items in the bucket
  sampleSize: number;
  lowSample: boolean;                       // sampleSize below minSampleSize; drawn de-emphasized
  partial: boolean;                         // bucket shorter than the others, or still in progress
};

type Comparison =
  | { status: "available"; aiAssisted: Group; other: Group }
  | { status: "no_comparison_group"; reason: string; sampleSizes: { aiAssisted: number; other: number } };

type Group = { value: number; sampleSize: number };

type DataQualityCode =
  | "deployment_record_missing"
  | "deployment_record_invalid"
  | "unplanned_deployment_not_incident"
  | "incident_missing_deployment"
  | "incident_unknown_deployment"
  | "ai_review_result_unreadable"
  | "traceability_report_unavailable"
  | "unknown_scenario_id_in_tests";
```

Rules:

- **Status** (FR-005): `sampleSize` 0 gives `no_data`; 1 to 4 gives `insufficient_data`; 5 or more gives `ok`. `value` is `null` unless the status is `ok`.
- **Text for `no_data` in the delivery section**: the page chooses the text; the response carries no text.

  | Situation | Shown as |
  |---|---|
  | The window has no deployments (`deploymentFrequency.sampleSize` is 0) | All five metrics: "no deployments in this period" |
  | Deployments exist, `changeLeadTime` is `no_data` | "no changes deployed in this period" |
  | Deployments exist, `failedDeploymentRecoveryTime` is `no_data` | "no resolved incidents in this period" |
  | Deployments exist, `deploymentReworkRate` is `no_data` | "no deployments with complete deployment data in this period" |

  `deploymentFrequency` and `changeFailRate` count all deployments, so they are `no_data` only in the first situation.
- **Text for `no_data` in the AI workflow section**: the page chooses the text; the response carries no text. Each metric names what its own sample is missing, whatever the other metrics show.

  | Metric | Shown as |
  |---|---|
  | `aiAssistedShare` | "no changes merged in this period" |
  | `aiReviewFindings` | "no reviewed changes with complete AI review data in this period" |
  | `reviewFixRounds`, `aiReviewEscapeRate` | "no reviewed changes in this period" |
  | `followUpFixRate` | "no changes whose observation period ended in this period" |

- **Details of the AI workflow metrics**: `aiAssistedShare.count`, `aiReviewFindings.bySeverity`, `aiReviewEscapeRate.findingCount`, and `followUpFixRate.underObservation` are counts, not metric values, so the page shows them whatever the status of the metric. `reviewFixRounds.max` is shown unless it is `null`.
- **Text for `no_data` in the traceability section**: the page chooses the text; the response carries no text.

  | Situation | Shown as |
  |---|---|
  | `specReferenceShare` is `no_data` | "no changes merged in this period" |
  | `scenarioCoverage` is `no_data` and `snapshot` is `null` | "no traceability report read yet" |
  | `scenarioCoverage` is `no_data` and `snapshot` is not `null` | "no acceptance scenarios in the traceability report" |

- **Details of scenario coverage**: while `snapshot` is not `null`, the page shows, whatever the status of the metric, the commit of the snapshot by the first 7 characters of its SHA, the creation time of the report in UTC, and `uncoveredScenarioIds` as plain text in the order of the response, or "none" when the list is empty. Before the first report (`snapshot` is `null`) the page shows none of them. Scenario coverage has no trend chart, and its card always states that it is a snapshot of main, not limited to the selected period.
- **Trend**: daily buckets for 7 and 30 days; 7-day buckets counted back from the window end for 90 days (13 buckets, the oldest marked `partial`). The bucket that contains `asOf` is `partial`. For `deploymentFrequency` the bucket value is the number of deployments and `lowSample` is always `false`.
- **Context**: "reviewed" and "incomplete AI review data" are the derived values of [data-model.md](../data-model.md#derived-values). `changesWithoutAiReview` counts the non-bot changes merged in the window that are not reviewed. `changesWithIncompleteAiReviewData` counts the reviewed changes merged in the window that have incomplete AI review data. A bot change is in neither count; it is in `botChangesExcluded`.
- **Data quality**: a warning exists only for a problem that occurs, and the warnings are in the order of `DataQualityCode`. `refs` stops at 20.
  - The warnings about deployment records and links follow the window: `deployment_record_missing`, `deployment_record_invalid`, and `unplanned_deployment_not_incident` count the deployments whose deployment time is in the window, and `incident_missing_deployment` and `incident_unknown_deployment` count the incidents opened in the window. `refs` names the affected items oldest first (`deploy-<run number>` for a deployment, `#<issue number>` for an incident).
  - `ai_review_result_unreadable` follows the window: it counts the changes that `changesWithIncompleteAiReviewData` counts, each change once, however many of its rounds have a missing or unreadable result block. `refs` names these changes (`#<pull request number>`) by merge time, oldest first.
  - For every warning, `count` is the number of affected items and `refs` names the first of them, so `count` minus the length of `refs` is the number of items that are not named.
  - The warnings about the traceability report describe the stored snapshot and do not follow the window. `traceability_report_unavailable` exists while the latest successful CI run on main has no readable report, so that `scenarioCoverage` describes an older commit; the affected item is the stored snapshot, so its count is 1 and `refs` names the commit that the snapshot describes, by the first 7 characters of its SHA. `unknown_scenario_id_in_tests` counts the unknown scenario IDs of the snapshot, and `refs` names them in character code order. Before the first report is read there is no snapshot and neither warning exists.
- **Comparison** (FR-014): a metric is `available` only if both groups have a sample of at least 5 under that metric's own attribution rule; otherwise it is `no_comparison_group` and the page draws no chart for it.
- **Display of the comparison**: the page shows the two metrics side by side, each under its name, and `note` below them whatever the status of the two comparisons (FR-016). Each metric follows its own status:

  | Status | Shown as |
  |---|---|
  | `available` | The comparison chart: one horizontal bar per group, AI-assisted first, labelled "AI-assisted" and "Other changes", each with its value in the unit of the metric (hours for `changeLeadTime`, a percentage for `followUpFixRate`) and its sample size in changes. The bars of change lead time are scaled to the larger of the two values, the bars of the follow-up fix rate to 100%. |
  | `no_comparison_group` | "no comparison group available", `reason` as the explanation, and the sample sizes of both groups in changes; no chart. |

  The bars are drawn in HTML and CSS and only repeat the values that are shown as text.
- **Attribution** follows [plan.md](../plan.md#window-attribution).
- Metric definitions (FR-006) are not part of the response. They are constants in `libs/metrics` that the page imports, keyed by the same metric names.

## `GET /api/v1/workflow-versions` (US4, optional)

```ts
type WorkflowVersionsResponse = {
  meta: DashboardResponse["meta"];
  versions: Array<{
    workflowVersion: string;                // "unversioned" for AI-assisted changes without a version
    aiReviewFindings: VersionValue;
    reviewFixRounds: VersionValue;
    aiReviewEscapeRate: VersionValue;
    followUpFixRate: VersionValue;
    changeLeadTime: VersionValue;
  }>;
  note: string;                             // correlation, not cause (FR-016)
};

type VersionValue = {
  status: "ok" | "insufficient_data" | "no_data";
  value: number | null;
  sampleSize: number;
};
```

Each value uses the attribution rule of its metric. The main dashboard response does not change when this endpoint is added.

## Authentication

Design: [research.md R1](../research.md#r1-maintainer-authentication).

| Step | Behavior |
|---|---|
| `GET /api/auth/login` | Sets the `state` cookie (10 minutes) and redirects to GitHub's authorization page with no scopes. |
| `GET /api/auth/callback?code&state` | Checks `state`; exchanges the code; reads the user's numeric ID; discards the GitHub token. On the allowlist: sets `__Host-session` (30 minutes) and redirects to `/admin`. Not on the allowlist, or any failure: no session, redirect to `/admin?error=access_denied`. Both outcomes write an audit record. |
| `GET /api/auth/session` | `200 { "authenticated": boolean, "expiresAt": string \| null }`. Never returns an identity. |
| `POST /api/auth/logout` | Clears the cookie; `204`; audit record. |

What happens when the audit record of a step cannot be stored is defined in [Audit records that cannot be stored](#audit-records-that-cannot-be-stored).

## Maintainer endpoints

Every request to `/api/admin/*`, and `POST /api/auth/logout`, needs a valid session cookie. Every one of these requests except `GET` and `HEAD` also needs an `Origin` header equal to the origin (scheme, host, and port) of the public base URL. The rule names the methods that need no `Origin`, so that an endpoint with another changing method is protected from the start.

The checks run in this order: the session, then the `Origin` header where it is needed, then the parameters. The first check that fails decides the answer, so a request without a valid session gets `401` and its audit record also when a parameter is invalid.

| Situation | Response | Audit record |
|---|---|---|
| No session, or an expired or invalid one | `401` | `admin.access`, `anonymous`, `refused` |
| `Origin` missing or different on a request that needs it | `403` | `admin.access`, `refused` |
| `POST /api/admin/collection-runs`, collector switched on, no run in progress | `202 { "runId": number }` | `collection.trigger`, `allowed` |
| `POST /api/admin/collection-runs`, collector switched on, a run is in progress | `409` | `collection.trigger`, `refused`, `run_already_in_progress` |
| `POST /api/admin/collection-runs`, collector switched off (`COLLECTOR_ENABLED=false`) | `503` | `collection.trigger`, `refused`, `collector_disabled` |
| `POST /api/admin/collection-runs`, collector switched on, the run cannot be started for another reason (for example a database error) | `500` | `collection.trigger`, `allowed`, `run_not_started` |

The outcome of the last row is `allowed` because the request passed every check; the detail says that no run was started.

In production the proxy in front of the application rate-limits `/api/auth/*` and `/api/admin/*` ([research.md R20](../research.md#r20-deployment-of-the-application)). A request it rejects gets `429` from the proxy, does not reach the application, and writes no audit record; it appears in the access log of the proxy.

```ts
type CollectionRun = {
  id: number;
  trigger: "scheduled" | "manual";
  startedAt: string;
  finishedAt: string | null;
  outcome: "running" | "succeeded" | "failed";
  itemCounts: {                             // what the run wrote: data-model.md, collection_run.item_counts
    changes: number; aiReviewRounds: number; findings: number;
    deployments: number; incidents: number; scenarios: number;
  } | null;
  errorSummary: string | null;
};

type AuditRecord = {
  id: number;
  occurredAt: string;
  action: "auth.login" | "auth.logout" | "collection.trigger" | "admin.access";
  actor: string;                            // "maintainer:<id>", "github:<id>", or "anonymous"
  outcome: "allowed" | "refused";
  detail: string | null;
};
```

`GET /api/admin/collection-runs` and `GET /api/admin/audit-records` return `{ "items": [...] }`, newest first. `limit` is a whole number from 1 to 200 in plain decimal text; a missing `limit` means 50. In a request with a valid session, any other value gives `400`, without an audit record.

## Audit records that cannot be stored

Nobody gets access without an audit record: a sign-in whose record cannot be stored sets no session, and a refused request stays refused. A sign-out and a manual refresh come from a maintainer who already has access; they keep their effect, and the answer reports the error:

| Request | Response | Effect |
|---|---|---|
| `GET /api/auth/callback` | Redirect to `/admin?error=access_denied`, as for every other failure | No session is set. The error is logged, because the redirect does not show it. |
| A request that would get `401` or `403` | `500` instead | The request stays refused. |
| `POST /api/auth/logout` | `500` | The cookie is cleared all the same. |
| `POST /api/admin/collection-runs`, a run was started | `500` | The run goes on: the audit record holds the ID of the run, so the run starts before the record is written. The run is still visible in `collection_run` with the trigger `manual`. |
| `POST /api/admin/collection-runs` whose record would be `run_not_started` | `500` | Nothing is started. The error that kept the run from starting is logged, so that the error of the audit record does not hide it. |
