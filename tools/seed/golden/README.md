# Golden dataset

The golden dataset is a fixed set of rows for every fact table and for `collection_run` ([data-model.md](../../../specs/001-delivery-metrics/data-model.md)). Local development and the end-to-end tests load it into the database, so that every display state of the dashboard occurs and every metric value can be checked against a hand-calculated value ([research.md R7](../../../specs/001-delivery-metrics/research.md#r7-seed-and-fixture-data), SC-002).

| File                                                           | Content                                                                                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [base.ts](./base.ts)                                           | `buildBaseDataset(loadTime)`: the dataset `base`                                                                                                        |
| [base.spec.ts](./base.spec.ts)                                 | Checks the anchoring, the rules of data-model.md, and that every display state below occurs                                                             |
| [variants.ts](./variants.ts)                                   | `buildMixedDataset(loadTime)` and `buildStaleDataset(loadTime)`: the [variants](#variants)                                                              |
| [variants.spec.ts](./variants.spec.ts)                         | Checks that each variant differs from `base` only as described below, and the comparison groups of `mixed`                                              |
| [expected-delivery.ts](./expected-delivery.ts)                 | The hand-calculated [delivery values](#expected-delivery-values) as constants for tests                                                                 |
| [expected-delivery.spec.ts](./expected-delivery.spec.ts)       | Checks that `libs/metrics` calculates the same delivery values from `base`, `mixed`, and `stale`                                                        |
| [expected-ai-workflow.ts](./expected-ai-workflow.ts)           | The hand-calculated [AI workflow, traceability, and comparison values](#expected-ai-workflow-traceability-and-comparison-values) as constants for tests |
| [expected-ai-workflow.spec.ts](./expected-ai-workflow.spec.ts) | Checks that `libs/metrics` calculates the same values from `base` and `stale`, and the same comparison from `mixed`                                     |
| [expect-metric.ts](./expect-metric.ts)                         | The check of one metric against its expected values, shared by the two specs                                                                            |

The hand-calculated values of the version comparison are added by a later task of spec 001 (T126).

## Loading

```bash
pnpm nx run seed:load                      # base
pnpm nx run seed:load -- --variant=mixed   # or --variant=stale
```

The loader ([src/load.ts](../src/load.ts)) builds the dataset for the current time and replaces the content of every fact table and of `collection_run` in one transaction; `audit_record` stays unchanged. It reads `APP_ENV` and `DATABASE_URL`, and refuses to run when `APP_ENV` is `production`. The database must be migrated first (`pnpm nx run api:migrate`).

## Anchoring

The dates are offsets from the **load day**, UTC midnight of the day the dataset is loaded (day 0). In `base.ts` a time is written as `[day offset, 'HH:MM']`, for example `[-3, '14:00']` for 14:00 UTC three days before the load day.

`asOf`, and with it the end of every window, is the completion time of the last successful collection run. That run finishes at the load time, so `asOf` lies somewhere on day 0. A window of N days covers the N UTC calendar days that end with day 0 ([research.md R4](../../../specs/001-delivery-metrics/research.md#r4-time-zone-trend-buckets-insufficient-data)), so the first day of the 7-, 30-, and 90-day windows is day -6, -29, and -89. The dataset is built so that no value depends on where:

- No fact lies on day 0. None lies on day -7, -30, or -90 either, the day before the first day of each window: these days are a safety margin, so that the values also hold for a reader who counts a window from `asOf` minus N days.
- No change is merged on day -14, -21, -44, or -104, the days on which its 14-day observation period would end on day 0 or on one of the margin days.
- The daily trend buckets are calendar days, and the weekly buckets of the 90-day window are counted back from day 0. Both are fixed by the load day.

Loading at 00:01 or at 23:59 therefore gives the same metric values. The only row that depends on the load time is the last successful collection run, so that the data is not stale ([T100](../../../specs/001-delivery-metrics/tasks.md)).

## Numbering

| Item                      | Numbers                                              |
| ------------------------- | ---------------------------------------------------- |
| Changes (pull requests)   | #101 to #133                                         |
| Incidents (issues)        | #141 to #150                                         |
| Deployments               | `deploy-51` to `deploy-73`                           |
| Merge commit of change #N | N, then `a`, then zeros up to 40 characters          |
| Commit k of change #N     | 10 × N + k, then `b`, then zeros up to 40 characters |

Pull requests and issues share one number range at GitHub, so no change has the number of an incident. Three numbers are named but not stored: change #87 (older than the collection horizon), issue #160 (not an incident), and `deploy-99`.

## Rows and the display states they produce

### Changes and windows

A change can be in different windows for different metrics ([research.md R9](../../../specs/001-delivery-metrics/research.md#r9-window-attribution)). The column "Merged in" gives the windows by merge time, which the AI workflow and traceability metrics use. The two other rules are in the next table.

| Rows                               | Merged in                          | Display state                                                                                                                                            |
| ---------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #101                               | none (day -97)                     | Merged before the 90-day window and before the AI review existed, so it has no review round; it still counts for follow-up fix rate in the 90-day window |
| #102 to #112                       | 90 days                            | Values that differ between the 30- and 90-day windows                                                                                                    |
| #113 to #122                       | 30 days                            | The normal values of the default view                                                                                                                    |
| #123 to #133                       | 30 days; #126 to #133 also 7 days  | Changes under observation (merged after day -14)                                                                                                         |
| #132, #133                         | 7 days                             | Awaiting deployment                                                                                                                                      |
| #108, #117                         | 90 days; #117 also 30 days         | Bot changes, excluded from every metric and counted                                                                                                      |
| #103, #110, #124                   | 90 days; #124 also 30 days         | The only changes that are not AI-assisted: fewer than 5, so "no comparison group available" in every window                                              |
| #114                               | 30 days                            | AI-assisted by label only: no workflow version (`unversioned` in the version comparison)                                                                 |
| #125, #127, #128                   | 30 days; #127 and #128 also 7 days | Workflow version `v2`: 3 changes, below the minimum sample size in the version comparison; every other AI-assisted change has `v1`                       |
| #103, #110, #121, #124, #130, bots | various                            | No spec reference                                                                                                                                        |

The changes that are not bots, by the attribution rules that do not use the merge time:

| Rule                                                                        | 90 days      | 30 days      | 7 days       |
| --------------------------------------------------------------------------- | ------------ | ------------ | ------------ |
| Change lead time: first deployment in the window                            | #102 to #131 | #113 to #131 | #124 to #131 |
| Follow-up fix rate: observation period (merge + 14 days) ends in the window | #101 to #122 | #109 to #122 | #119 to #122 |

#101 is deployed by `deploy-51` on day -95, so it is in no window for change lead time, but its observation period ends on day -83. #123 to #133 are still under observation and in no window for follow-up fix rate; #132 and #133 await deployment and are in no window for change lead time.

### Review rounds and findings

| Rows                                                                         | Display state                                                               |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Every AI-assisted change from #102                                           | Reviewed; 1 to 3 rounds (#118 has 3, the maximum)                           |
| #101, #103, #110, #124                                                       | Changes without an AI review (#124 in the 30-day window)                    |
| #116 (second round `missing`), #122 (only round `invalid`)                   | Incomplete AI review data and the warning `ai_review_result_unreadable`     |
| AI findings `high`, `medium`, `low`, and without severity (#111, #121, #128) | Every bar of the severity distribution                                      |
| #118: human finding on commit 1, raised after the AI round on it             | An escaped finding; its fix, commit 2, is reviewed by the AI reviewer again |
| #118: human finding on commit 3, raised before the AI round on it            | Not escaped: the AI reviewer had not yet reviewed that revision             |
| #113: human finding without a commit                                         | Never escaped                                                               |

### Fix links

| Link                                                               | Display state                                                  |
| ------------------------------------------------------------------ | -------------------------------------------------------------- |
| #106 fixes #105, #115 fixes #113, #120 fixes #119, #121 fixes #120 | Followed by a fix within 14 days                               |
| #110 reverts #109                                                  | A revert counts as a fix                                       |
| #115 fixes #107                                                    | Merged 25 days later: not a follow-up fix                      |
| #127 fixes #126                                                    | Under observation and already fixed                            |
| #104 fixes #87                                                     | Names a change that is not stored; it affects no stored change |

### Deployments and incidents

| Rows                                                          | Display state                                                                                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `deploy-51`                                                   | Older than the 90-day window                                                                                                       |
| `deploy-54` → #141, `deploy-57` → #142                        | Failures and recoveries in the 90-day window only                                                                                  |
| `deploy-60` → #143 and #144                                   | One failed deployment with two incidents                                                                                           |
| `deploy-63` → #145; `deploy-64` resolves #145 and causes #146 | A deployment that fixes an incident and then fails itself: unplanned and failed                                                    |
| `deploy-55`, `-58`, `-61`, `-64`, `-65`, `-70`                | Unplanned deployments with a valid incident link                                                                                   |
| `deploy-62`                                                   | Record missing: warning `deployment_record_missing`                                                                                |
| `deploy-66`                                                   | Record invalid: warning `deployment_record_invalid`                                                                                |
| `deploy-67`                                                   | Unplanned, names issue #160: warning `unplanned_deployment_not_incident`                                                           |
| `deploy-68`                                                   | A rollback to the merge commit of #118: it brings no commit to production for the first time                                       |
| `deploy-69` to `deploy-73`                                    | Five deployments in the 7-day window                                                                                               |
| `deploy-69` → #147                                            | The only resolved incident of a deployment in the 7-day window: recovery time shows "insufficient data" for 7 days (`001/US1-AS4`) |
| `deploy-71` → #148                                            | An open incident: counts as a failure, not as a recovery, and in the open-incident count                                           |
| #149                                                          | No causing deployment: warning `incident_missing_deployment`                                                                       |
| #150                                                          | Names `deploy-99`: warning `incident_unknown_deployment`                                                                           |

### Scenario snapshot

| Rows                                                          | Display state                                                                                      |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 18 scenarios of spec 001, 13 covered                          | Scenario coverage, with the uncovered IDs `001/US2-AS6`, `001/US3-AS2`, and `001/US4-AS1` to `AS3` |
| Snapshot of the merge commit of #130, `reportAvailable` false | The commit of the snapshot, and the warning `traceability_report_unavailable`                      |
| Unknown scenario ID `001/US2-AS9`                             | Warning `unknown_scenario_id_in_tests`                                                             |

### Collection runs

| Row                                                 | Display state                                                  |
| --------------------------------------------------- | -------------------------------------------------------------- |
| Manual run on day -1, succeeded                     | A manual run in the list of recent runs                        |
| Scheduled run on day -1, failed                     | A failed run with its error summary; it does not change `asOf` |
| Scheduled run finishing at the load time, succeeded | `asOf`, within the refresh interval: the data is not stale     |

The item counts of the two succeeded runs are those that the collector would record from this dataset, as [data-model.md](../../../specs/001-delivery-metrics/data-model.md) `collection_run.item_counts` defines them. A run writes every change of the horizon again with its review rounds and findings, and every incident, but only the deployments that are new and the scenarios of a newer report that it read. The manual run is the first run of the dataset, so every deployment and the report of the snapshot are new to it. No record of a deployment becomes valid later, so no run repairs one. The dataset has no CI runs; the last run finds no newer report that it can read, which is why the snapshot has `reportAvailable` false.

| Run                            | Changes | AI review rounds | Findings | Deployments                    | Incidents | Scenarios              |
| ------------------------------ | ------- | ---------------- | -------- | ------------------------------ | --------- | ---------------------- |
| Manual run on day -1, 06:00    | 31      | 33               | 28       | 22: `deploy-51` to `deploy-72` | 10        | 18: the report of #130 |
| Scheduled run at the load time | 33      | 36               | 30       | 1: `deploy-73`                 | 10        | 0                      |

The manual run started before #132 and #133 were merged, which have together 3 review rounds and 2 findings, and before `deploy-73`.

## Variants

Two display states exclude states of `base`, so they come from variants ([research.md R7](../../../specs/001-delivery-metrics/research.md#r7-seed-and-fixture-data)). Each variant is `base` with one small difference; every row not named here is the same as in `base`.

### mixed

The comparison of AI-assisted and other changes (FR-014, `001/US2-AS6`). The changes #115, #116, #119, and #121 are written by a person without AI assistance: author type `person`, not AI-assisted, and no workflow version. Their AI review rounds and findings stay, because the AI reviewer reviews every pull request.

The non-bot changes in the sample of each comparison metric, by group:

| Comparison metric  | Window  | Not AI-assisted                          | AI-assisted |
| ------------------ | ------- | ---------------------------------------- | ----------- |
| Change lead time   | 30 days | #115, #116, #119, #121, #124             | 13          |
| Change lead time   | 90 days | #103, #110, #115, #116, #119, #121, #124 | 21          |
| Follow-up fix rate | 30 days | #110, #115, #116, #119, #121             | 8           |
| Follow-up fix rate | 90 days | #103, #110, #115, #116, #119, #121       | 14          |

Both groups reach the minimum sample size of 5 in both comparison metrics in the 30- and 90-day windows. In the 30-day window, the default view, the changes that are not AI-assisted are exactly at the minimum. The 7-day window still shows "no comparison group available": its change lead time sample has one change that is not AI-assisted (#124), and its follow-up fix rate sample has only 4 changes. Workflow version `v1` keeps at least 5 changes.

### stale

The staleness warning (FR-019, `001/US3-AS2`). Every timestamp of `base` is moved back by 24 hours, the last successful collection run included: the variant is `base` built for a load time 24 hours earlier. The last successful run is then older than twice any refresh interval below 12 hours (the default is 60 minutes), so the data is stale. Every fact keeps its distance to `asOf`, so every metric value equals that of `base`.

## Expected delivery values

The values of the five delivery metrics of `base`, calculated by hand from the rows of [base.ts](./base.ts) with the rules of [data-model.md](../../../specs/001-delivery-metrics/data-model.md) "Metric inputs" and "Derived values" and [contracts/dashboard-api.md](../../../specs/001-delivery-metrics/contracts/dashboard-api.md) "Rules" (SC-002). They were not produced by running `libs/metrics`. [expected-delivery.ts](./expected-delivery.ts) holds the same values as constants, and [expected-delivery.spec.ts](./expected-delivery.spec.ts) checks that the library gives the same.

The variants have the same delivery values. `mixed` changes the author type of four changes to `person`, which is not a bot, and changes no deployment or incident. `stale` moves every fact together with `asOf`.

Days are offsets from the load day, as in [Anchoring](#anchoring). The windows start on day -6, -29, and -89. A time in hours is a whole number of hours, because every timestamp is on the full hour. A median of an even sample is the mean of the two middle values.

### Deployments

| Run | Day | Record and type          | Failed by   | In the rework sample              |
| --- | --- | ------------------------ | ----------- | --------------------------------- |
| 51  | -95 | planned                  |             | yes; before the 90-day window     |
| 52  | -85 | planned                  |             | yes                               |
| 53  | -75 | planned                  |             | yes                               |
| 54  | -62 | planned                  | #141        | yes                               |
| 55  | -61 | unplanned, resolves #141 |             | yes                               |
| 56  | -50 | planned                  |             | yes                               |
| 57  | -40 | planned                  | #142        | yes                               |
| 58  | -39 | unplanned, resolves #142 |             | yes                               |
| 59  | -33 | planned                  |             | yes                               |
| 60  | -28 | planned                  | #143, #144  | yes                               |
| 61  | -27 | unplanned, resolves #143 |             | yes                               |
| 62  | -24 | record missing           |             | no                                |
| 63  | -20 | planned                  | #145        | yes                               |
| 64  | -19 | unplanned, resolves #145 | #146        | yes                               |
| 65  | -18 | unplanned, resolves #146 |             | yes                               |
| 66  | -15 | record invalid           |             | no                                |
| 67  | -12 | unplanned, names #160    |             | no: #160 is not a stored incident |
| 68  | -10 | planned (rollback)       |             | yes                               |
| 69  | -6  | planned                  | #147        | yes                               |
| 70  | -5  | unplanned, resolves #147 |             | yes                               |
| 71  | -3  | planned                  | #148 (open) | yes                               |
| 72  | -2  | planned                  |             | yes                               |
| 73  | -1  | planned                  |             | yes                               |

#149 names no deployment and #150 names `deploy-99`, which is not stored: neither marks a deployment as failed.

### Change lead times

Lead time is the deployment time of the first deployment minus the author time of the first commit. #108 and #117 are bots, #101 is deployed before the 90-day window, and #132 and #133 await deployment.

| Change | First commit | First deployment | Hours |
| ------ | ------------ | ---------------- | ----- |
| #102   | -89 14:00    | 52, -85 10:00    | 92    |
| #103   | -87 09:00    | 52, -85 10:00    | 49    |
| #104   | -80 10:00    | 53, -75 10:00    | 120   |
| #105   | -65 08:00    | 54, -62 10:00    | 74    |
| #106   | -61 08:00    | 55, -61 15:00    | 7     |
| #107   | -54 10:00    | 56, -50 10:00    | 96    |
| #109   | -43 09:00    | 57, -40 10:00    | 73    |
| #110   | -39 07:00    | 58, -39 09:00    | 2     |
| #111   | -37 09:00    | 59, -33 10:00    | 97    |
| #112   | -35 14:00    | 59, -33 10:00    | 44    |
| #113   | -31 09:00    | 60, -28 10:00    | 73    |
| #114   | -29 13:00    | 60, -28 10:00    | 21    |
| #115   | -27 09:00    | 61, -27 14:00    | 5     |
| #116   | -26 09:00    | 62, -24 10:00    | 49    |
| #118   | -24 08:00    | 63, -20 10:00    | 98    |
| #119   | -21 09:00    | 63, -20 10:00    | 25    |
| #120   | -19 12:00    | 64, -19 16:00    | 4     |
| #121   | -18 07:00    | 65, -18 11:00    | 4     |
| #122   | -17 09:00    | 66, -15 10:00    | 49    |
| #123   | -15 09:00    | 67, -12 10:00    | 73    |
| #124   | -12 09:00    | 69, -6 10:00     | 145   |
| #125   | -10 09:00    | 69, -6 10:00     | 97    |
| #126   | -8 14:00     | 69, -6 10:00     | 44    |
| #127   | -5 10:00     | 70, -5 15:00     | 5     |
| #128   | -5 09:00     | 71, -3 10:00     | 49    |
| #129   | -4 11:00     | 71, -3 10:00     | 23    |
| #130   | -3 10:00     | 72, -2 10:00     | 24    |
| #131   | -2 09:00     | 73, -1 10:00     | 25    |

### Recovery times

Recovery time is the closing time minus the opening time of a closed incident with a valid link. The incident counts in the window of the deployment that caused it. #148 is open; #149 and #150 have a broken link.

| Incident | Opened    | Closed    | Hours | Caused by   |
| -------- | --------- | --------- | ----- | ----------- |
| #141     | -62 14:00 | -61 16:00 | 26    | 54, day -62 |
| #142     | -40 15:00 | -39 10:00 | 19    | 57, day -40 |
| #143     | -28 13:00 | -27 15:00 | 26    | 60, day -28 |
| #144     | -28 18:00 | -26 09:00 | 39    | 60, day -28 |
| #145     | -20 12:00 | -19 17:00 | 29    | 63, day -20 |
| #146     | -19 20:00 | -18 12:00 | 16    | 64, day -19 |
| #147     | -6 12:00  | -5 16:00  | 28    | 69, day -6  |

### Headline values

| Metric                          | 7 days                   | 30 days                             | 90 days                             |
| ------------------------------- | ------------------------ | ----------------------------------- | ----------------------------------- |
| Change lead time                | 34.5 h, n = 8            | 34.5 h, n = 18                      | 49 h, n = 28                        |
| Deployment frequency            | 5 per week, n = 5        | 14 × 7 ÷ 30 ≈ 3.27 per week, n = 14 | 22 × 7 ÷ 90 ≈ 1.71 per week, n = 22 |
| Failed deployment recovery time | insufficient data, n = 1 | 28 h, n = 5                         | 26 h, n = 7                         |
| Change fail rate                | 2 ÷ 5 = 0.4, n = 5       | 5 ÷ 14 ≈ 0.357, n = 14              | 7 ÷ 22 ≈ 0.318, n = 22              |
| Deployment rework rate          | 1 ÷ 5 = 0.2, n = 5       | 4 ÷ 11 ≈ 0.364, n = 11              | 6 ÷ 19 ≈ 0.316, n = 19              |

Every status is `ok` except the recovery time of the 7-day window, which is `insufficient_data` with no value (`001/US1-AS4`).

The working:

- **Change lead time.** 7 days: #124 to #131 sorted are 5, 23, 24, 25, 44, 49, 97, 145; the middle two are 25 and 44. 30 days: #113 to #131 without the bot #117 sorted are 4, 4, 5, 5, 21, 23, 24, 25, 25, 44, 49, 49, 49, 73, 73, 97, 98, 145; the middle two are 25 and 44. 90 days: the 28 changes from #102 to #131 without the bots; the 14th and 15th sorted values are both 49 (2, 4, 4, 5, 5, 7, 21, 23, 24, 25, 25, 44, 44, 49, 49, 49, 49, 73, …).
- **Deployment frequency.** 7 days: runs 69 to 73. 30 days: runs 60 to 73. 90 days: runs 52 to 73.
- **Recovery time.** 7 days: #147 only. 30 days: #143 to #147, sorted 16, 26, 28, 29, 39. 90 days: #141 to #147, sorted 16, 19, 26, 26, 28, 29, 39.
- **Change fail rate.** Failed in the window: 7 days 69 and 71; 30 days 60, 63, 64, 69, and 71; 90 days also 54 and 57.
- **Deployment rework rate.** The sample leaves out 62, 66, and 67. Unplanned in the sample: 7 days 70; 30 days 61, 64, 65, and 70; 90 days also 55 and 58.

### Trends

The 7- and 30-day windows have 7 and 30 daily buckets. Only the buckets with items are listed. Every other bucket has the value `null`, or 0 for deployment frequency, and a sample of 0. A bucket below 5 items is `lowSample`, the empty buckets included, except for deployment frequency, whose buckets are never `lowSample`. A deployment frequency bucket is the number of deployments. Day 0 has no items, so the last bucket of the 7- and 30-day windows, which is `partial`, is empty.

The 7-day trends are the buckets of the 30-day trends from day -6 on:

| Day | Lead time        | Frequency | Recovery time | Fail rate | Rework rate |
| --- | ---------------- | --------- | ------------- | --------- | ----------- |
| -28 | 47 (73, 21)      | 1         | 32.5 (26, 39) | 1 ÷ 1     | 0 ÷ 1       |
| -27 | 5                | 1         |               | 0 ÷ 1     | 1 ÷ 1       |
| -24 | 49               | 1         |               | 0 ÷ 1     |             |
| -20 | 61.5 (98, 25)    | 1         | 29            | 1 ÷ 1     | 0 ÷ 1       |
| -19 | 4                | 1         | 16            | 1 ÷ 1     | 1 ÷ 1       |
| -18 | 4                | 1         |               | 0 ÷ 1     | 1 ÷ 1       |
| -15 | 49               | 1         |               | 0 ÷ 1     |             |
| -12 | 73               | 1         |               | 0 ÷ 1     |             |
| -10 |                  | 1         |               | 0 ÷ 1     | 0 ÷ 1       |
| -6  | 97 (145, 97, 44) | 1         | 28            | 1 ÷ 1     | 0 ÷ 1       |
| -5  | 5                | 1         |               | 0 ÷ 1     | 1 ÷ 1       |
| -3  | 36 (49, 23)      | 1         |               | 1 ÷ 1     | 0 ÷ 1       |
| -2  | 24               | 1         |               | 0 ÷ 1     | 0 ÷ 1       |
| -1  | 25               | 1         |               | 0 ÷ 1     | 0 ÷ 1       |

Run 68 on day -10 is a rollback: it brings no change, so day -10 has no lead time.

The 90-day trend has 13 weekly buckets counted back from day 0; the oldest, -89 to -84, covers six days and is `partial`, and so is the last, -6 to 0. The buckets -83 to -77, -69 to -63, and -48 to -42 have no deployments and are empty for every metric.

| Bucket     | Lead time                        | Frequency | Recovery time | Fail rate | Rework rate |
| ---------- | -------------------------------- | --------- | ------------- | --------- | ----------- |
| -89 to -84 | 70.5 (92, 49)                    | 1         |               | 0 ÷ 1     | 0 ÷ 1       |
| -76 to -70 | 120                              | 1         |               | 0 ÷ 1     | 0 ÷ 1       |
| -62 to -56 | 40.5 (74, 7)                     | 2         | 26            | 1 ÷ 2     | 1 ÷ 2       |
| -55 to -49 | 96                               | 1         |               | 0 ÷ 1     | 0 ÷ 1       |
| -41 to -35 | 37.5 (73, 2)                     | 2         | 19            | 1 ÷ 2     | 1 ÷ 2       |
| -34 to -28 | 58.5 (97, 44, 73, 21)            | 2         | 32.5 (26, 39) | 1 ÷ 2     | 0 ÷ 2       |
| -27 to -21 | 27 (5, 49)                       | 2         |               | 0 ÷ 2     | 1 ÷ 1       |
| -20 to -14 | 25 (98, 25, 4, 4, 49)            | 4         | 22.5 (29, 16) | 2 ÷ 4     | 2 ÷ 3       |
| -13 to -7  | 73                               | 2         |               | 0 ÷ 2     | 0 ÷ 1       |
| -6 to 0    | 34.5 (the 8 of the 7-day window) | 5         | 28            | 2 ÷ 5     | 1 ÷ 5       |

A lead time or recovery time bucket gives its median and, where it has more than one item, the items; its sample is the number of items. A rate bucket gives its count over its sample.

## Expected AI workflow, traceability, and comparison values

The values of the AI workflow metrics, the spec reference share, and the scenario coverage of `base`, and the comparison of AI-assisted and other changes of `mixed`, calculated by hand from the rows of [base.ts](./base.ts) and [variants.ts](./variants.ts) with the rules of [data-model.md](../../../specs/001-delivery-metrics/data-model.md) "Metric inputs" and "Derived values" and [contracts/dashboard-api.md](../../../specs/001-delivery-metrics/contracts/dashboard-api.md) "Rules" (SC-002). They were not produced by running `libs/metrics`. [expected-ai-workflow.ts](./expected-ai-workflow.ts) holds the same values as constants, and [expected-ai-workflow.spec.ts](./expected-ai-workflow.spec.ts) checks that the library gives the same.

`stale` has the same values as `base`, because it moves every fact together with `asOf`. `mixed` changes the AI-assisted share, so only its comparison is recorded; its spec reference share and scenario coverage equal those of `base`.

### Changes by merge time

Every metric except the follow-up fix rate attributes a change by its merge time. The bots #108 and #117 are left out. "Reviewed" and "incomplete" are the derived values of data-model.md; a change with incomplete AI review data stays in the samples of review–fix rounds and escape rate and leaves only the findings sample.

| Change | Merged | AI-assisted | Spec reference | Rounds        | AI findings (severity)  | Escaped findings |
| ------ | ------ | ----------- | -------------- | ------------- | ----------------------- | ---------------- |
| #102   | -88    | yes         | yes            | 1             | 1 (low)                 |                  |
| #103   | -86    | no          | no             | not reviewed  |                         |                  |
| #104   | -78    | yes         | yes            | 2             | 2 (medium, low)         |                  |
| #105   | -64    | yes         | yes            | 1             | 1 (high)                |                  |
| #106   | -61    | yes         | yes            | 1             | 0                       |                  |
| #107   | -52    | yes         | yes            | 1             | 1 (medium)              |                  |
| #109   | -42    | yes         | yes            | 2             | 2 (low, low)            |                  |
| #110   | -39    | no          | no             | not reviewed  |                         |                  |
| #111   | -35    | yes         | yes            | 1             | 1 (unspecified)         |                  |
| #112   | -34    | yes         | yes            | 1             | 0                       |                  |
| #113   | -29    | yes         | yes            | 2             | 2 (high, low)           | 0: no commit     |
| #114   | -28    | yes         | yes            | 1             | 1 (medium)              |                  |
| #115   | -27    | yes         | yes            | 1             | 1 (low)                 |                  |
| #116   | -25    | yes         | yes            | 2, incomplete | left out                |                  |
| #118   | -22    | yes         | yes            | 3             | 3 (high, medium, low)   | 1                |
| #119   | -20    | yes         | yes            | 1             | 0                       |                  |
| #120   | -19    | yes         | yes            | 1             | 1 (high)                |                  |
| #121   | -18    | yes         | no             | 1             | 1 (unspecified)         |                  |
| #122   | -16    | yes         | yes            | 1, incomplete | left out                |                  |
| #123   | -13    | yes         | yes            | 2             | 2 (medium, low)         |                  |
| #124   | -11    | no          | no             | not reviewed  |                         |                  |
| #125   | -8     | yes         | yes            | 1             | 1 (low)                 |                  |
| #126   | -6     | yes         | yes            | 2             | 1 (high)                |                  |
| #127   | -5     | yes         | yes            | 1             | 0                       |                  |
| #128   | -4     | yes         | yes            | 1             | 2 (medium, unspecified) |                  |
| #129   | -3     | yes         | yes            | 1             | 0                       |                  |
| #130   | -2     | yes         | no             | 1             | 1 (low)                 |                  |
| #131   | -2     | yes         | yes            | 1             | 0                       |                  |
| #132   | -1     | yes         | yes            | 2             | 1 (medium)              |                  |
| #133   | -1     | yes         | yes            | 1             | 1 (low)                 |                  |

#101 is merged on day -97, before every window by merge time. The one escaped finding is the human finding of #118 on commit 1, raised at -23 14:00 after the AI round on that commit at -23 10:00. The human finding of #118 on commit 3, raised at -22 08:00, comes before the AI round on commit 3 at -22 08:30, so it is not escaped.

The samples by merge time: 7 days #126 to #133, 8 changes; 30 days #113 to #133 without #117, 20 changes; 90 days #102 to #133 without #108 and #117, 30 changes.

### Follow-up fixes

A change is followed by a fix if a link names it and the fixing change is merged no more than 14 days after it. The links of [Fix links](#fix-links) give the fixed changes #105, #109, #113, #119, #120, and #126. #107 is fixed by #115 only 25 days later, and #87 is not stored.

The sample of the follow-up fix rate is the changes whose observation period, merge time plus 14 days, ends in the window. The observation period ends on the merge day plus 14, at the time of the merge.

| Change | Observation ends | Followed by a fix |
| ------ | ---------------- | ----------------- |
| #101   | -83              | no                |
| #102   | -74              | no                |
| #103   | -72              | no                |
| #104   | -64              | no                |
| #105   | -50              | yes, #106         |
| #106   | -47              | no                |
| #107   | -38              | no                |
| #109   | -28              | yes, #110         |
| #110   | -25              | no                |
| #111   | -21              | no                |
| #112   | -20              | no                |
| #113   | -15              | yes, #115         |
| #114   | -14              | no                |
| #115   | -13              | no                |
| #116   | -11              | no                |
| #118   | -8               | no                |
| #119   | -6               | yes, #120         |
| #120   | -5               | yes, #121         |
| #121   | -4               | no                |
| #122   | -2               | no                |

#123 to #133 are under observation at `asOf`: 11 changes, of which #126 already has a fix. This count does not depend on the window.

### Headline values

| Metric                | 7 days                                 | 30 days                                   | 90 days                                   |
| --------------------- | -------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| AI-assisted share     | 8 ÷ 8 = 1, n = 8; count 8              | 19 ÷ 20 = 0.95, n = 20; count 19          | 27 ÷ 30 = 0.9, n = 30; count 27           |
| AI review findings    | 6 ÷ 8 = 0.75, n = 8                    | 18 ÷ 17 ≈ 1.059, n = 17                   | 26 ÷ 25 = 1.04, n = 25                    |
| By severity           | high 1, medium 2, low 2, unspecified 1 | high 4, medium 5, low 7, unspecified 2    | high 5, medium 7, low 11, unspecified 3   |
| Review–fix rounds     | 10 ÷ 8 = 1.25, n = 8; maximum 2        | 26 ÷ 19 ≈ 1.368, n = 19; maximum 3        | 36 ÷ 27 ≈ 1.333, n = 27; maximum 3        |
| AI review escape rate | 0 ÷ 8 = 0, n = 8; 0 escaped findings   | 1 ÷ 19 ≈ 0.053, n = 19; 1 escaped finding | 1 ÷ 27 ≈ 0.037, n = 27; 1 escaped finding |
| Follow-up fix rate    | insufficient data, n = 4               | 4 ÷ 13 ≈ 0.308, n = 13                    | 5 ÷ 20 = 0.25, n = 20                     |
| Under observation     | 11, 1 already fixed                    | 11, 1 already fixed                       | 11, 1 already fixed                       |
| Spec reference share  | 7 ÷ 8 = 0.875, n = 8                   | 17 ÷ 20 = 0.85, n = 20                    | 25 ÷ 30 ≈ 0.833, n = 30                   |
| Scenario coverage     | 13 ÷ 18 ≈ 0.722, n = 18                | the same                                  | the same                                  |

Every status is `ok` except the follow-up fix rate of the 7-day window, which is `insufficient_data` with no value.

The working:

- **AI-assisted share.** The changes that are not AI-assisted: #124 in the 30-day window; #103, #110, and #124 in the 90-day window.
- **AI review findings.** The sample is the reviewed changes without #116 and #122: 8, 17, and 25 changes. 7 days: 1 + 0 + 2 + 0 + 1 + 0 + 1 + 1 = 6. 30 days: the 6 of the 7-day window and 2 + 1 + 1 + 3 + 0 + 1 + 1 + 2 + 1 = 12 of #113 to #125. 90 days: the 18 of the 30-day window and 1 + 2 + 1 + 0 + 1 + 2 + 1 + 0 = 8 of #102 to #112. The counts by severity add up to the same totals. The medium finding of #116 is left out with its change.
- **Review–fix rounds.** The sample is every reviewed change: 8, 19, and 27. 7 days: 2 + 1 + 1 + 1 + 1 + 1 + 2 + 1 = 10. 30 days: 10 and 2 + 1 + 1 + 2 + 3 + 1 + 1 + 1 + 1 + 2 + 1 = 16 of #113 to #125. 90 days: 26 and 1 + 2 + 1 + 1 + 1 + 2 + 1 + 1 = 10 of #102 to #112. The maximum is #118 with 3 rounds, or #126 and #132 with 2 in the 7-day window.
- **AI review escape rate.** #118 is the only change with an escaped finding, and it is merged in the 30- and 90-day windows.
- **Follow-up fix rate.** Observation ends in the window: 7 days #119 to #122, fixed #119 and #120; 30 days #109 to #122 without #117, fixed #109, #113, #119, and #120; 90 days #101 to #122 without the bots, fixed also #105.
- **Spec reference share.** The changes without a spec reference: #130 in the 7-day window; #121, #124, and #130 in the 30-day window; also #103 and #110 in the 90-day window.
- **Scenario coverage.** The snapshot has 18 scenarios. 13 are covered: `001/US1-AS1` to `AS4`, `001/US2-AS1` to `AS5`, `001/US2-AS7`, and `001/US3-AS1`, `AS3`, and `AS4`. The uncovered IDs, in character code order, are `001/US2-AS6`, `001/US3-AS2`, `001/US4-AS1`, `001/US4-AS2`, and `001/US4-AS3`. The snapshot describes the merge commit of #130 and was generated on day -2 at 09:00. It has no window and no trend.

### Trends

The buckets are those of [Trends](#trends) of the delivery values. Only the buckets with items are listed; every other bucket has the value `null` and a sample of 0. Every bucket below 5 items is `lowSample`. A bucket gives its value and, in brackets, its sample where it has more than one item. A rate or mean is written as the count over the sample.

The 7-day trends are the buckets of the 30-day trends from day -6 on. The bucket of a change is its merge day; for the follow-up fix rate it is the day its observation period ends.

| Day | AI-assisted share | Findings | Rounds | Escape rate | Spec reference share |
| --- | ----------------- | -------- | ------ | ----------- | -------------------- |
| -29 | 1                 | 2        | 2      | 0           | 1                    |
| -28 | 1                 | 1        | 1      | 0           | 1                    |
| -27 | 1                 | 1        | 1      | 0           | 1                    |
| -25 | 1                 |          | 2      | 0           | 1                    |
| -22 | 1                 | 3        | 3      | 1           | 1                    |
| -20 | 1                 | 0        | 1      | 0           | 1                    |
| -19 | 1                 | 1        | 1      | 0           | 1                    |
| -18 | 1                 | 1        | 1      | 0           | 0                    |
| -16 | 1                 |          | 1      | 0           | 1                    |
| -13 | 1                 | 2        | 2      | 0           | 1                    |
| -11 | 0                 |          |        |             | 0                    |
| -8  | 1                 | 1        | 1      | 0           | 1                    |
| -6  | 1                 | 1        | 2      | 0           | 1                    |
| -5  | 1                 | 0        | 1      | 0           | 1                    |
| -4  | 1                 | 2        | 1      | 0           | 1                    |
| -3  | 1                 | 0        | 1      | 0           | 1                    |
| -2  | 2 ÷ 2             | 1 ÷ 2    | 2 ÷ 2  | 0 ÷ 2       | 1 ÷ 2                |
| -1  | 2 ÷ 2             | 2 ÷ 2    | 3 ÷ 2  | 0 ÷ 2       | 2 ÷ 2                |

Day -25 is #116 and day -16 is #122: both have incomplete AI review data, so the findings trend has no item on these days. Day -11 is #124, which is not reviewed.

The follow-up fix rate by the day its observation period ends, one change per day: -28 1, -25 0, -21 0, -20 0, -15 1, -14 0, -13 0, -11 0, -8 0, -6 1, -5 1, -4 0, -2 0. The 7-day trend has the days from -6 on.

The 90-day trends have 13 weekly buckets, as for the delivery values. By merge time, the bucket -76 to -70 has no change and is empty in the first four columns.

| Bucket     | AI-assisted share | Findings | Rounds | Escape rate | Spec reference share | Follow-up fix rate |
| ---------- | ----------------- | -------- | ------ | ----------- | -------------------- | ------------------ |
| -89 to -84 | 1 ÷ 2             | 1        | 1      | 0           | 1 ÷ 2                |                    |
| -83 to -77 | 1                 | 2        | 2      | 0           | 1                    | 0                  |
| -76 to -70 |                   |          |        |             |                      | 0 ÷ 2              |
| -69 to -63 | 1                 | 1        | 1      | 0           | 1                    | 0                  |
| -62 to -56 | 1                 | 0        | 1      | 0           | 1                    |                    |
| -55 to -49 | 1                 | 1        | 1      | 0           | 1                    | 1                  |
| -48 to -42 | 1                 | 2        | 2      | 0           | 1                    | 0                  |
| -41 to -35 | 1 ÷ 2             | 1        | 1      | 0           | 1 ÷ 2                | 0                  |
| -34 to -28 | 3 ÷ 3             | 3 ÷ 3    | 4 ÷ 3  | 0 ÷ 3       | 3 ÷ 3                | 1                  |
| -27 to -21 | 3 ÷ 3             | 4 ÷ 2    | 6 ÷ 3  | 1 ÷ 3       | 3 ÷ 3                | 0 ÷ 2              |
| -20 to -14 | 4 ÷ 4             | 2 ÷ 3    | 4 ÷ 4  | 0 ÷ 4       | 3 ÷ 4                | 1 ÷ 3              |
| -13 to -7  | 2 ÷ 3             | 3 ÷ 2    | 3 ÷ 2  | 0 ÷ 2       | 2 ÷ 3                | 0 ÷ 3              |
| -6 to 0    | 8 ÷ 8             | 6 ÷ 8    | 10 ÷ 8 | 0 ÷ 8       | 7 ÷ 8                | 2 ÷ 4              |

The buckets of the share and the spec reference share count every non-bot change, those of the rounds and the escape rate the reviewed changes, and those of the findings the reviewed changes with complete AI review data. The bucket -89 to -84 of the follow-up fix rate is empty, because #101 ends its observation on day -83.

### Comparison in mixed

In `mixed`, #103, #110, #115, #116, #119, #121, and #124 are not AI-assisted. Each comparison metric uses its own sample, as in the table of [mixed](#mixed). The lead times are those of [Change lead times](#change-lead-times), and a change is followed by a fix as in [Follow-up fixes](#follow-up-fixes).

| Metric             | Window  | AI-assisted                             | Other changes                           |
| ------------------ | ------- | --------------------------------------- | --------------------------------------- |
| Change lead time   | 7 days  | n = 7: no comparison group              | n = 1 (#124): no comparison group       |
| Change lead time   | 30 days | 44 h, n = 13                            | 25 h, n = 5                             |
| Change lead time   | 90 days | 49 h, n = 21                            | 25 h, n = 7                             |
| Follow-up fix rate | 7 days  | n = 2 (#120, #122): no comparison group | n = 2 (#119, #121): no comparison group |
| Follow-up fix rate | 30 days | 3 ÷ 8 = 0.375, n = 8                    | 1 ÷ 5 = 0.2, n = 5                      |
| Follow-up fix rate | 90 days | 4 ÷ 14 ≈ 0.286, n = 14                  | 1 ÷ 6 ≈ 0.167, n = 6                    |

The working:

- **Change lead time, 30 days.** Other changes sorted: 4 (#121), 5 (#115), 25 (#119), 49 (#116), 145 (#124); the median is 25. AI-assisted, #113, #114, #118, #120, #122, #123, and #125 to #131, sorted: 4, 5, 21, 23, 24, 25, 44, 49, 49, 73, 73, 97, 98; the 7th value is 44.
- **Change lead time, 90 days.** Other changes add 49 (#103) and 2 (#110): 2, 4, 5, 25, 49, 49, 145; the median is 25. AI-assisted changes add #102, #104 to #107, #109, #111, and #112 with 92, 120, 74, 7, 96, 73, 97, and 44: 4, 5, 7, 21, 23, 24, 25, 44, 44, 49, 49, 73, 73, 73, 74, 92, 96, 97, 97, 98, 120; the 11th value is 49.
- **Follow-up fix rate, 30 days.** Other changes #110, #115, #116, #119, and #121: #119 is fixed. AI-assisted #109, #111, #112, #113, #114, #118, #120, and #122: #109, #113, and #120 are fixed.
- **Follow-up fix rate, 90 days.** Other changes add #103, none fixed. AI-assisted changes add #101, #102, and #104 to #107: #105 is fixed.
