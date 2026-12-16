# Golden dataset

The golden dataset is a fixed set of rows for every fact table and for `collection_run` ([data-model.md](../../../specs/001-delivery-metrics/data-model.md)). Local development and the end-to-end tests load it into the database, so that every display state of the dashboard occurs and every metric value can be checked against a hand-calculated value ([research.md R7](../../../specs/001-delivery-metrics/research.md#r7-seed-and-fixture-data), SC-002).

| File                                   | Content                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [base.ts](./base.ts)                   | `buildBaseDataset(loadTime)`: the dataset `base`                                                           |
| [base.spec.ts](./base.spec.ts)         | Checks the anchoring, the rules of data-model.md, and that every display state below occurs                |
| [variants.ts](./variants.ts)           | `buildMixedDataset(loadTime)` and `buildStaleDataset(loadTime)`: the [variants](#variants)                 |
| [variants.spec.ts](./variants.spec.ts) | Checks that each variant differs from `base` only as described below, and the comparison groups of `mixed` |

The hand-calculated values are added by later tasks of spec 001 (T044, T064, T126).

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

| Item                      | Numbers                                                         |
| ------------------------- | --------------------------------------------------------------- |
| Changes (pull requests)   | #101 to #133                                                    |
| Incidents (issues)        | #141 to #150                                                    |
| Deployments               | `deploy-51` to `deploy-73`                                      |
| Merge commit of change #N | `a0` followed by N, padded with zeros to 40 characters          |
| Commit k of change #N     | `b0` followed by 10 × N + k, padded with zeros to 40 characters |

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
