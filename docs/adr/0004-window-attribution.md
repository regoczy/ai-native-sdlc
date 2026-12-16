# ADR-0004: Attribute each metric to a window by one point in time, and count a follow-up fix only after its observation period

- Status: Accepted
- Date: 2026-12-16

## Context

The dashboard shows every metric for a window of 7, 30, or 90 days (FR-002), with a trend inside the window (FR-003) and an "insufficient data" flag below a sample of 5 (FR-005). The windows end at `asOf`, the completion time of the last successful collection run, and cover whole UTC days ([research.md R4](../../specs/001-delivery-metrics/research.md#r4-time-zone-trend-buckets-insufficient-data)).

A change has several points in time: its first commit, its merge, its first production deployment, and the end of the 14 days in which a follow-up fix can still arrive. A deployment can cause an incident that closes days later. Which of these points decides the window changes the values, and it changes them differently for each metric:

- The spec fixes the rule for the delivery metrics: a change counts in the window in which it was deployed ([spec.md](../../specs/001-delivery-metrics/spec.md), "Window attribution").
- The review metrics describe what happened before the merge. Most changes are merged long before they are deployed, and some are never deployed.
- A change merged three days ago with no fix is not yet known to be good. Counted as "no fix", it lowers the follow-up fix rate, and most strongly in the shortest window.

## Decision

Each metric is attributed to a window by exactly one point in time ([research.md R9](../../specs/001-delivery-metrics/research.md#r9-window-attribution), [plan.md "Window attribution"](../../specs/001-delivery-metrics/plan.md#window-attribution)):

| Metric | Attributed by | `attribution` in the response |
|---|---|---|
| Change lead time | Time of the change's first production deployment | `deployment_time` |
| Deployment frequency, change fail rate, deployment rework rate | Deployment time | `deployment_time` |
| Failed deployment recovery time | Deployment time of the deployment that caused the incident | `deployment_time` |
| AI-assisted share, AI review findings, review–fix rounds, AI review escape rate, spec reference share | Merge time | `merge_time` |
| Follow-up fix rate | End of the observation period: merge time + 14 days | `observation_end` |
| Scenario coverage | None: a snapshot of `main` | `snapshot` |

- The deployment time is `deployedAt` of the deployment record, or the last update time of the run if the record is missing.
- The follow-up fix rate is calculated only over changes whose observation period has ended, in the window that contains the end of that period ([research.md R10](../../specs/001-delivery-metrics/research.md#r10-follow-up-fix-rate-while-the-observation-period-is-open)). A 30-day window therefore covers changes merged between 44 and 14 days before `asOf`. Changes still under observation are reported as a count, with the number of them that already have a fix, and are never part of the rate.
- An item belongs to a window when its point in time lies between 00:00 UTC of the first day and `asOf`, both included. The same point in time places the item in a trend bucket. `libs/metrics/src/lib/windows.ts` implements the window, the buckets, and the status rule once for all metrics.
- Every metric shows its own sample size, and its definition states its rule (FR-006).

## Consequences

- The same change can be in different windows for different metrics: in the 7-day window for the AI workflow metrics because it was merged there, and in no window for change lead time because it is not deployed yet. The sample sizes of two metrics in one window can therefore differ.
- The failures behind the change fail rate and the recoveries behind the recovery time are the same set of deployments, because both use the time of the deployment that failed. An incident that is still open is not in the recovery time of its window until it closes.
- The review metrics do not depend on the release rhythm and do not disappear for changes that are merged but not deployed.
- The follow-up fix rate lags the other metrics by 14 days, and its definition says so. In return, every window, the 7-day one included, has a full set of changes whose outcome is known. Recent problems stay visible in the "under observation" count.
- A value depends only on the stored facts and `asOf`, never on the time of the request. Values do not drift while collection is down; the staleness warning tells the visitor which moment they describe.
- A comparison of groups (FR-014, FR-015) keeps the rule of each metric, so each group of a comparison has its own sample size per metric.
- Alternatives that were not chosen: everything by deployment time (review metrics lag and disappear for changes that are not deployed), everything by merge time (contradicts the spec and DORA's deployment-based view), recovery time by the closing time of the incident (the failures would not be the ones of the change fail rate), and the follow-up fix rate over all merged changes by merge time (biased low for recent periods) or only over finished changes by merge time (the 7-day window would always be empty).
