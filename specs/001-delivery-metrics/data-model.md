# Data Model: Delivery and AI-Workflow Metrics Dashboard

**Feature**: `001-delivery-metrics` | **Date**: 2026-12-13 | **Plan**: [plan.md](./plan.md)

The database stores **facts** collected from GitHub and **operational records** of the application. Metric values are not stored; `libs/metrics` calculates them from the facts on request ([research.md R15](./research.md#r15-where-metrics-are-calculated)).

Rules that apply to every table:

- All timestamps are `timestamptz` in UTC.
- Fact tables hold no login, user ID, name, avatar, pull request title, or comment text ([research.md R12](./research.md#r12-author-type-only)).
- Fact tables are written only by the collector, inside the single transaction of a run.
- A column whose description lists a closed set of values (for example `valid`, `missing`, or `invalid`) accepts only these values. The migration states this as a `CHECK` constraint, like the rules in the "Validation" lines.

## Overview

```text
change 1 ──< ai_review_round 1 ──< review_finding (source = ai)
change 1 ──< review_finding (source = human)
change 1 ──< change_fix_link            (this change fixes or reverts another change)
change >── 0..1 deployment              (first production deployment)
deployment 1 ──< deployment_commit
incident >── 0..1 deployment            (caused by; by run number, not enforced)
deployment >── 0..1 incident            (resolves; by issue number, not enforced)
acceptance_scenario                     (snapshot of main)
traceability_snapshot                   (one row: which commit the snapshot describes)
collection_run                          (one row per run)
audit_record                            (one row per administrative action or refused attempt)
```

The two "not enforced" links are stored as plain numbers. The other side may be missing (a broken link is a data-quality warning, not an error), so there is no foreign key.

## Spec entities and where they live

| Spec entity | Realized as |
|---|---|
| Tracked Repository | Environment configuration (`GITHUB_REPOSITORY`, `COLLECT_INTERVAL_MINUTES`); no table, because version 1 tracks one repository |
| Change | `change` |
| Review Finding | `review_finding`, with `ai_review_round` for the round an AI finding belongs to |
| Deployment | `deployment`, `deployment_commit` |
| Incident | `incident` |
| Acceptance Scenario | `acceptance_scenario`, `traceability_snapshot` |
| Collection Run | `collection_run` |
| Audit Record | `audit_record` |
| Metric Definition | Constants in `libs/metrics`; no table |

## Fact tables

### `change`

One row per merged pull request into the main branch. Open and closed-unmerged pull requests are not stored.

| Column | Type | Null | Description |
|---|---|---|---|
| `pr_number` | integer | no | Primary key. Pull request number. |
| `opened_at` | timestamptz | no | Pull request creation time. |
| `merged_at` | timestamptz | no | Merge time. |
| `first_commit_authored_at` | timestamptz | no | Earliest author date among the pull request's commits. Start of change lead time. |
| `merge_commit_sha` | text | no | Commit on main created by the merge. Used to link the change to deployments and to resolve reverts. |
| `author_type` | text | no | `person`, `agent`, or `bot`. |
| `ai_assisted` | boolean | no | True if the pull request has the `ai-assisted` label or any commit has an `Assisted-by:` trailer. |
| `workflow_version` | text | yes | From the trailer (`workflow=<version>`); if several commits name one, the latest commit wins. |
| `spec_refs` | text[] | no | Spec IDs named in the description, for example `{001/FR-003,001/US2}`. Empty if none. |
| `first_deployment_run_number` | integer | yes | Foreign key to `deployment`. Earliest deployment whose commit set contains `merge_commit_sha`. Null means "awaiting deployment". |
| `source_updated_at` | timestamptz | no | The pull request's update time at GitHub when it was read. |

Validation: `merged_at >= opened_at`; `author_type` is one of the three values; `workflow_version` matches `^[A-Za-z0-9._-]{1,32}$`; each entry of `spec_refs` matches the pattern in [contracts/repository-conventions.md](./contracts/repository-conventions.md).

Indexes: `merged_at`; `merge_commit_sha` (unique); `first_deployment_run_number`.

### `ai_review_round`

One row per commit of a change on which the AI reviewer account submitted a review. Several reviews on the same commit give one row: the result and the findings come from the latest review, the time from the first.

| Column | Type | Null | Description |
|---|---|---|---|
| `pr_number` | integer | no | Foreign key to `change`, delete cascades. |
| `commit_sha` | text | no | Reviewed commit. Primary key together with `pr_number`. |
| `first_submitted_at` | timestamptz | no | Submission time of the first AI review on this commit. A later review on the same commit replaces the result and the findings, but not this time. |
| `result_status` | text | no | `valid`, `missing` (no block or more than one), or `invalid` (block fails validation). Taken from the latest review on this commit. |

The number of rounds of a change is its number of rows.

### `review_finding`

| Column | Type | Null | Description |
|---|---|---|---|
| `id` | bigint, generated | no | Primary key. Has no meaning outside the database. |
| `pr_number` | integer | no | Foreign key to `change`, delete cascades. |
| `source` | text | no | `ai` or `human`. |
| `commit_sha` | text | yes | The revision the finding was raised on. For `ai`: the commit of the round the finding belongs to. For `human`: the commit the review was submitted on (the review's `commit_id` at GitHub); null if GitHub no longer reports it. |
| `severity` | text | yes | `high`, `medium`, `low`, or null if none was given. Always null for `human`. |
| `attached_to_line` | boolean | no | For `ai`: the block entry has a path and a line. For `human`: true for an inline comment, false for a review without inline comments. |
| `raised_at` | timestamptz | no | Submission time of the review the finding belongs to. |

Validation: `source = 'ai'` requires `commit_sha` and an existing `ai_review_round` of the same change and commit with `result_status = 'valid'`; `source = 'human'` requires `severity` to be null. A human finding needs no round on its commit, so `commit_sha` is not a foreign key.

Index: `pr_number`.

### `change_fix_link`

A statement by one merged change that it fixes or reverts another.

| Column | Type | Null | Description |
|---|---|---|---|
| `fixing_pr_number` | integer | no | Foreign key to `change`, delete cascades. |
| `fixed_pr_number` | integer | no | Number of the change that is fixed. Not a foreign key: the target may be older than the collection horizon. |
| `kind` | text | no | `fixes_change` (a `Fixes-change:` line) or `revert`. |

Primary key: all three columns. Validation: `fixing_pr_number <> fixed_pr_number`.

### `deployment`

One row per successful run of the production deploy workflow that `workflow_dispatch` started on `main` of the tracked repository ([deployment-record.md](./contracts/deployment-record.md), "Consumer behavior").

| Column | Type | Null | Description |
|---|---|---|---|
| `run_number` | integer | no | Primary key. The deployment ID shown everywhere is `deploy-<run_number>`. |
| `run_id` | bigint | no | GitHub's ID of the workflow run. Unique. |
| `sha` | text | no | Deployed commit. |
| `deployed_at` | timestamptz | no | `deployedAt` from the record; the run's last update time if the record is not valid. |
| `record_status` | text | no | `valid`, `missing`, or `invalid`. |
| `type` | text | yes | `planned` or `unplanned`. Null unless `record_status = 'valid'`. |
| `resolves_incident_number` | integer | yes | Issue number from the record. Set only for `unplanned`. |

Validation: `type` is set if and only if `record_status = 'valid'`; `type = 'unplanned'` requires `resolves_incident_number`; any other `type`, including null, requires it to be null.

A stored deployment with `record_status = 'valid'` is never read from GitHub again. One with `missing` or `invalid` is retried on later runs while it is inside the collection horizon.

A stored deployment is never deleted, also when GitHub no longer lists its run. A deployment older than the horizon is never in the list, and a run that is deleted does not undo what reached production. The deployment is also the start of the commit range of the next one ([research.md R17](./research.md#r17-linking-changes-to-deployments)), and changes and incidents link to it.

Index: `deployed_at`.

### `deployment_commit`

The commits a deployment brought to production for the first time.

| Column | Type | Null | Description |
|---|---|---|---|
| `run_number` | integer | no | Foreign key to `deployment`, delete cascades. |
| `sha` | text | no | Commit on main. Primary key together with `run_number`. |

A deployment of an older commit (a rollback) has no rows.

### `incident`

One row per incident ([repository-conventions.md, "Incident"](./contracts/repository-conventions.md#incident)).

| Column | Type | Null | Description |
|---|---|---|---|
| `issue_number` | integer | no | Primary key. |
| `opened_at` | timestamptz | no | Start of the incident. |
| `closed_at` | timestamptz | yes | Resolution time. Null while the issue is open. |
| `caused_by_run_number` | integer | yes | Parsed from the "Caused by deployment" field. Null if the field is missing or unreadable. |

An issue that loses the `incident` label is deleted on the next run: removing the label updates the issue, so the list of issues of the run holds it without the label. A stored incident whose issue a run reads and that is no longer an incident because of its author is deleted too. A change of the author's association does not update the issue, so the list holds such an issue only if it was updated in the horizon for another reason; the table below says when a run reads it otherwise. An incident whose issue GitHub no longer returns is deleted too ([repository-conventions.md, "Incident"](./contracts/repository-conventions.md#incident)). The list holds the issues updated in the collection horizon, counted back from the start of the run, so it does not prove that an issue is gone. An issue created in the horizon was also updated in it, but it can still be missing: a page of the list skips an issue when an issue before it is deleted or transferred while the list is read. A stored incident that is missing from the list is therefore handled by when it was opened and whether it is open:

| Stored incident missing from the list | Effect |
|---|---|
| Opened in the horizon, or open | Requested from GitHub by its number. Deleted if GitHub no longer returns the issue; otherwise handled like an issue of the list: written if it is an incident, deleted if it is not. |
| Opened before the horizon, and closed | Kept as it is. It counts for a metric only through a link to a deployment of the horizon, and checking it would cost one request for every incident ever stored. |

### `acceptance_scenario`

Snapshot of the acceptance scenarios on main. The whole table is replaced whenever a newer traceability report is read.

| Column | Type | Null | Description |
|---|---|---|---|
| `scenario_id` | text | no | Primary key, for example `001/US1-AS3`. |
| `spec_id` | text | no | For example `001`. |
| `covering_tests` | text[] | no | Names of passed tests that contain the scenario ID. Empty means not covered. |

### `traceability_snapshot`

One row (`id = 1`).

| Column | Type | Null | Description |
|---|---|---|---|
| `id` | smallint | no | Primary key, always 1. |
| `commit_sha` | text | no | Commit of main the report describes. |
| `generated_at` | timestamptz | no | Creation time of the report. |
| `unknown_scenario_ids` | text[] | no | Scenario IDs found in test names that match no scenario in any spec. |
| `report_available` | boolean | no | False if the latest successful CI run on main had no readable report; the other columns then describe the last report that was read. |

## Operational tables

### `collection_run`

| Column | Type | Null | Description |
|---|---|---|---|
| `id` | bigint, generated | no | Primary key. |
| `trigger` | text | no | `scheduled` or `manual`. |
| `started_at` | timestamptz | no | |
| `finished_at` | timestamptz | yes | Null while running. |
| `outcome` | text | no | `running`, `succeeded`, or `failed`. |
| `item_counts` | jsonb | yes | For a succeeded run: `{ "changes", "aiReviewRounds", "findings", "deployments", "incidents", "scenarios" }`. Each count is the number of items of its kind that the run wrote ([write strategy](#write-strategy-of-a-collection-run)): every change of the horizon with its rounds and findings, because each run writes them again; every incident that the run read, from its list of issues or by its number ([`incident`](#incident)); only the deployments that were new or whose record became readable; and the scenarios only of a newer report that the run read. `deployments` and `scenarios` are therefore 0 for a run that found nothing new. |
| `error_summary` | text | yes | For a failed run: error class and a short message. Never a token, header, or response body. |

State transitions:

```text
(insert) ──> running ──> succeeded      set inside the data transaction
                    └──> failed         set after rollback, or by the next run for an orphaned row
```

`asOf` for all metrics is `max(finished_at)` over rows with `outcome = 'succeeded'`.

Index: `(outcome, finished_at desc)`.

### `audit_record`

| Column | Type | Null | Description |
|---|---|---|---|
| `id` | bigint, generated | no | Primary key. |
| `occurred_at` | timestamptz | no | |
| `action` | text | no | `auth.login`, `auth.logout`, `collection.trigger`, or `admin.access` (a request to a maintainer endpoint that was refused). |
| `actor` | text | no | `maintainer:<github user id>`, `github:<github user id>` (signed in at GitHub but not on the allowlist), or `anonymous`. |
| `outcome` | text | no | `allowed` or `refused`. |
| `detail` | text | yes | Short reason, for example `not_on_allowlist`, `no_session`, `run_already_in_progress`, `collector_disabled`, `run_not_started`, or the ID of the run that was started. |

Rows are only inserted, never updated or deleted. This table is never joined with fact tables.

**Retention**: version 1 deletes neither collection runs nor audit records, which meets the 90-day minimum of FR-025.

## Write strategy of a collection run

Inside the one transaction ([research.md R2](./research.md#r2-collector-placement-overlap-protection-atomic-runs)):

1. For each merged pull request in the horizon: upsert `change` by `pr_number`; delete and re-insert its `ai_review_round`, `review_finding`, and `change_fix_link` rows.
2. Upsert `incident` by `issue_number`; delete the stored incidents whose issue the run reads and that are no longer incidents, and incidents whose issue GitHub no longer returns ([`incident`](#incident)).
3. Insert new `deployment` rows with their `deployment_commit` rows; update deployments whose record was `missing` or `invalid` and is now readable. No deployment is deleted ([`deployment`](#deployment)).
4. Replace `acceptance_scenario` and update `traceability_snapshot` if a newer report was read.
5. Set `first_deployment_run_number` for every change that has none, using `deployment_commit`.
6. Update the `collection_run` row to `succeeded` with its counts.

Because step 1 replaces child rows and steps 2 to 4 upsert by natural keys, running the same collection again produces the same rows (FR-018, SC-005).

## Facts read for the dashboard

The API reads `asOf` and the facts in one read-only transaction, so that both describe the same completed collection run. The **horizon** is the 120 days before `asOf`: every timestamp at or after `asOf − 120 days` ([research.md R15](./research.md#r15-where-metrics-are-calculated)). The facts are the rows of the horizon plus the rows that the context values and the link checks need from before it:

| Table | Rows read |
|---|---|
| `deployment` | Deployed in the horizon; also every deployment that a change read below names as its first deployment, or that an incident read below names as its cause. |
| `deployment_commit` | The rows of the deployments read. |
| `incident` | Opened in the horizon; also every incident that is open, every incident caused by a deployment of the horizon, and every incident that a deployment of the horizon resolves. |
| `change` | Merged in the horizon; also every change awaiting deployment, and every change whose first deployment is in the horizon. |
| `ai_review_round`, `review_finding`, `change_fix_link` | The rows of the changes read. |
| `acceptance_scenario`, `traceability_snapshot` | All rows: they describe one snapshot. |

The additional rows keep the values that do not follow the window correct: `awaitingDeployment` and `openIncidents` count items of any age, a change merged before the horizon can be deployed in the window, and a broken link is a link to a deployment or incident that is not stored, not one that is older than the horizon. Before the first succeeded run there is no `asOf`, and no facts are read.

## Derived values

Calculated in `libs/metrics`, not stored:

| Value | Rule |
|---|---|
| Deployment is **failed** | At least one incident has `caused_by_run_number` equal to its run number. |
| Incident link is **broken** | `caused_by_run_number` is null, or names no stored deployment. The incident is excluded from change fail rate and recovery time. |
| Unplanned deployment link is **broken** | `resolves_incident_number` names no stored incident. The deployment is excluded from deployment rework rate. |
| Change is **reviewed** | It has at least one `ai_review_round`, and its `author_type` is not `bot`. |
| Change has **incomplete AI review data** | It is reviewed, and at least one of its rounds has a `result_status` other than `valid`. Excluded from the findings average. |
| Finding is **escaped** | `source = 'human'`, and the change has an `ai_review_round` with the same `commit_sha` whose `first_submitted_at` is earlier than the finding's `raised_at`. The round's `result_status` does not matter. A finding with a null `commit_sha` is never escaped. |
| Change is **followed by a fix** | Another change has a `change_fix_link` to it and was merged no more than 14 days after it. |
| Change is **under observation** | `merged_at + 14 days` is later than `asOf`. |
| Change is **awaiting deployment** | `first_deployment_run_number` is null. |
| Scenario is **covered** | `covering_tests` is not empty. |

Changes with `author_type = 'bot'` are left out of every metric and reported as one count (FR-021).

## Metric inputs

| Metric | Value | Sample |
|---|---|---|
| Change lead time | Median of `deployed_at − first_commit_authored_at` | Non-bot changes whose first deployment is in the window |
| Deployment frequency | Deployments per week: count × 7 ÷ window days | Deployments in the window |
| Failed deployment recovery time | Median of `closed_at − opened_at` | Closed incidents with a valid link to a deployment in the window |
| Change fail rate | Failed deployments ÷ deployments | Deployments in the window |
| Deployment rework rate | Unplanned deployments ÷ deployments | Deployments in the window with a valid record and, if unplanned, a valid incident link |
| AI-assisted share | AI-assisted changes ÷ changes | Non-bot changes merged in the window |
| AI review findings per change | Mean of AI findings per change; counts by severity | Reviewed changes merged in the window with complete AI review data |
| Review–fix rounds | Mean and maximum of rounds per change | Reviewed changes merged in the window |
| AI review escape rate | Changes with at least one escaped finding ÷ changes; number of escaped findings | Reviewed changes merged in the window |
| Follow-up fix rate | Changes followed by a fix ÷ changes | Non-bot changes whose observation period ended in the window |
| Spec reference share | Changes with at least one spec reference ÷ changes | Non-bot changes merged in the window |
| Scenario coverage | Covered scenarios ÷ scenarios | All acceptance scenarios in the snapshot |

Every value comes with its sample size and one of the statuses `ok`, `insufficient_data` (sample below 5), or `no_data` (sample of 0). See [contracts/dashboard-api.md](./contracts/dashboard-api.md).
