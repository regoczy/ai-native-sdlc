# Review of phase 3 (T026 to T048)

- **Date of the review**: 2026-12-16 (UTC)
- **Reviewed commit**: `c5598084ae6f98bec8fecf146f272de7e9072935` (`origin/main`)
- **Phase diff**: `git diff d2b9bfb..c559808` (`d2b9bfb` is the commit that the review of phases 1 and 2 looked at)
- **Scope**: the code of the tasks T026 to T048 of spec 001 on main: `libs/metrics`, the dashboard response in `libs/contracts`, `apps/api/src/dashboard/`, `apps/web/`, `apps/web-e2e/`, the expected values in `tools/seed/golden/`, and ADR-0004.
- **Also in the phase diff, read for security only**: the changes to the AI review workflow (#37 to #39, #59, #65, #66, #73, #74). The fixes of the first review (#41 to #46) were checked only for being in place.
- **Not in scope**: `specs/002-*`, the wording of the documents of spec 001, and anything that is missing because a later task adds it.
- **Rules reviewed against**: [AGENTS.md](../../AGENTS.md), the [constitution](../../.specify/memory/constitution.md), [docs/adr/](../adr/), and the documents under [specs/001-delivery-metrics/](../../specs/001-delivery-metrics/).
- **Already known, not reported again**: the open entries of `TODO.yaml` (TODO-1 to TODO-6, TODO-8). Three of them have a trigger that names this checkpoint; see [Entries of TODO.yaml that are due at this checkpoint](#entries-of-todoyaml-that-are-due-at-this-checkpoint).

This review changed no file of the code. At the request of the maintainer it also extended the entry TODO-6 of `TODO.yaml` (text only, checked with `offscope check`); that edit travels with the pull request of this report. Every finding below was checked in the code at the reviewed commit, and the first one also against the running application.

## Pull requests of the phase

| Pull request | Task | Content |
|---|---|---|
| #48 | T026 | Windows, trend buckets, status rule, ADR-0004 |
| #49 | T027 | Derived delivery values |
| #50 to #54 | T028 to T032 | The five delivery metrics |
| #55 | T033 | First part of `DashboardResponse` |
| #56 | T034 | `computeDashboard` and the definition registry |
| #57 | T035 | Facts repository |
| #58 | T036 | `GET /api/v1/dashboard` |
| #60 | T037 | Dashboard page shell |
| #62 | T038 | Window selector |
| #63 | T039 | Metric card |
| #64 | T040 | Trend chart |
| #75 | T041 | Definition panel |
| #76 | T042 | Delivery section |
| #77 | T043 | Context panel |
| #78 | — | Fix of the partial band of the trend chart (`Fixes-change: #64`) |
| #79 | T044 | Hand-calculated delivery values |
| #80 to #83 | T045 to T048 | End-to-end tests of `001/US1-AS1` to `AS4` |

## Summary

| ID | Title | Severity | Proposed disposition | Decision |
|---|---|---|---|---|
| 001/PH3-1 | Error responses of the dashboard endpoint are marked as publicly cacheable for 60 seconds | low | fix | fix |
| 001/PH3-2 | No end-to-end test shows the context panel with the golden dataset | low | todo | fix |

2 findings: 0 high, 0 medium, 2 low.

A finding ID has the form `001/PH3-1`: spec 001, the review that closes the checkpoint of phase 3, finding 1. It is not a spec ID.

The maintainer decided on 2026-12-16: both findings are fixed now, and so are the entries TODO-2 and TODO-6 of `TODO.yaml`. For 001/PH3-2 the decision differs from the proposal: the test is added now and not with T063. The section [Hand-over to the fixing session](#hand-over-to-the-fixing-session) lists the four pull requests.

Security findings reported to the maintainer: 0.

## Findings

### 001/PH3-1: Error responses of the dashboard endpoint are marked as publicly cacheable for 60 seconds

- **Severity**: low
- **Location**: `apps/api/src/dashboard/dashboard.controller.ts:37-45` (the `@Header` decorator on the handler); `specs/001-delivery-metrics/contracts/dashboard-api.md:28` (the common rule)
- **Introduced by**: #58 (T036)
- **Violates**: No written rule names this case, and that is part of the problem. The contract says "Public `GET` responses carry an `ETag` and `Cache-Control: public, max-age=60`" and does not say which responses it means. The same contract promises that the endpoint "always answers `200`, also when collection is failing" (FR-020, SC-004): the dashboard is meant to be there whenever the API is. HTTP caching ([RFC 9111, section 3](https://www.rfc-editor.org/rfc/rfc9111#section-3)) allows a browser or a shared cache to store and reuse any final response that has `public` or `max-age`, whatever its status code.
- **Finding**: NestJS sets the headers of `@Header` before it runs the handler (`node_modules/@nestjs/core/router/router-execution-context.js`, version 12.6.3: `setHeaders` is called before `interceptorsConsumer.intercept`). The error filter then replies on the same response object. So every answer of this route has `Cache-Control: public, max-age=60`: the `200`, the `400` for an invalid `window`, and the `500` when the handler throws, for example because the database cannot be reached. A cached `400` does no harm. A cached `500` does: a failure of one second can be shown for up to 60 seconds, by the browser on reload and by any cache between the visitor and the API. No test looks at the headers of an error response. T124 builds `GET /api/v1/workflow-versions` "with the same `window` rules and cache headers as the dashboard endpoint", so the pattern is about to be copied.

  The common rule of the contract is also wider than what is built and than what is safe:
  - `GET /api/health` is a public `GET` and has no `Cache-Control` (it should have none: a cached liveness answer is wrong).
  - `GET /api/auth/session` (T095) is listed as "Public". Its answer differs for each visitor. If T095 follows the common rule literally, a shared cache may give one visitor the session answer of another.
- **How to verify**:
  - With the API running locally: `curl -si 'http://localhost:3000/api/v1/dashboard?window=14' | grep -i -E '^HTTP|cache-control'` prints `HTTP/1.1 400 Bad Request` and `Cache-Control: public, max-age=60`. Checked in this review.
  - The `500` case was checked by reading the framework source named above, not by a request. In a test: replace `FactsRepository.read` by a function that rejects, request the endpoint, and read the `cache-control` header of the `500`.
  - `curl -si http://localhost:3000/api/health | grep -i cache-control` prints nothing.
- **Proposed disposition**: fix. It is wrong behavior on the error path, so it is a bug, and a bug does not outlive its phase (AGENTS.md, "Out-of-scope findings"). It is cheapest now, before T124 copies the handler and before T095 reads the common rule.
- **Decision**: fix.
- **Fix direction**: Spec first: change the common rule of `contracts/dashboard-api.md` so that it names the responses it covers. The wording below is the default of this review; the maintainer has not confirmed it yet, so the description of the pull request quotes the sentence it used:

  > A successful response (`200`, or `304` for a matching `If-None-Match`) of `GET /api/v1/dashboard` and `GET /api/v1/workflow-versions` carries an `ETag` and `Cache-Control: public, max-age=60`. An error response of these endpoints carries `Cache-Control: no-store`. The rule does not apply to the other endpoints.

  Then set the header only when the handler has succeeded, in one place that T124 can reuse (an interceptor, or the handler itself through the response object), set `no-store` on the error responses of these routes, and add an integration test for the headers of a `400` and of a `500`. Leave `GET /api/health` as it is. The pull request has the line `Fixes-change: #58`.

### 001/PH3-2: No end-to-end test shows the context panel with the golden dataset

- **Severity**: low
- **Location**: `apps/web-e2e/src/` (no file names the context panel); `specs/001-delivery-metrics/quickstart.md:61` (V1, step 6); `tools/seed/golden/README.md:61` and `:108-116` (the rows that exist to produce these display states)
- **Introduced by**: #77 (T043) together with #80 to #83 (T045 to T048); the gap is in the task list, which gives T043 no end-to-end test
- **Violates**: The checkpoint of phase 3: "quickstart.md V1 passes on seeded data". Step 6 of V1 expects that the page "shows the 'awaiting deployment' list". research.md R7 builds the golden dataset "so that every display state occurs", among them "changes awaiting deployment" and "each data-quality warning"; nothing checks that these states reach the page.
- **Finding**: The four end-to-end tests of phase 3 cover the delivery section, and `app-shell.spec.ts` covers the header with the UTC statement. No end-to-end test opens the context panel: `grep -rn -i "awaiting\|context-panel\|open incidents\|data-quality\|warning" apps/web-e2e/src` finds nothing. The panel is tested with made-up values in `context-panel.component.spec.ts`, and `dashboard.page.spec.ts` checks that the page passes `context` and `dataQuality` to it. What no test proves is the whole path on the golden dataset: that the page shows #132 and #133 as awaiting deployment, one excluded bot change in the 30-day window, one open incident, and the five warnings with `deploy-62`, `deploy-66`, `deploy-67`, #149, and #150. The path works today: it was checked by hand in this review (see the checkpoint table). T059 and T063 extend the same panel with three more warnings and two more counts, again without an end-to-end test of their own.
- **How to verify**: Run the `grep` above. Then change `formatAwaitingDeployment` in `apps/web/src/app/dashboard/context-panel.component.ts` so that it drops the last number, and run `pnpm nx e2e web-e2e`: the suite stays green (the component test fails, the end-to-end tests do not). The second step was not run in this review, because the review changes no file; it follows from the `grep`.
- **Proposed disposition**: todo. It is a missing test, not wrong behavior, and the manual check of V1 covers step 6 for this checkpoint. Trigger: T063, the next task that changes the context panel; at that point the panel has its final content of phase 4, and one test can cover all of it.
- **Decision**: fix. The maintainer wants the test now, so that the checkpoint of phase 3 rests on an automated check of every step of V1.
- **Fix direction**: One end-to-end test on `base` that reads the context panel in the 30-day window: the awaiting deployment list, the bot count, the open incident count, and each of the five warnings with its count and its references, compared with constants that are written by hand from `tools/seed/golden/README.md` (as `expected-delivery.ts` does for the metrics). The bot count follows the window (1 in 30 days: #117), so one more window is worth a check: 2 in 90 days (#108 and #117), 0 in 7 days. The test names no scenario ID, because no acceptance scenario of spec 001 describes the panel. If the constants live under `tools/seed/golden/`, the import needs an `allow` entry in `eslint.config.mjs`, like the one for `expected-delivery`. In the same pull request, add one sentence to T063 in `tasks.md`: T063 extends this test with the two counts and the three warnings it adds. The pull request has the line `Fixes-change: #77`.

## Entries of TODO.yaml that are due at this checkpoint

These entries are known and are not findings. Their own triggers name this checkpoint, so the maintainer decides for each: fix it before the checkpoint is passed, or change its trigger.

| Entry | Trigger | State at the reviewed commit | Proposal | Decision |
|---|---|---|---|---|
| TODO-2: the pnpm release-age exception for offscope 0.2.0 | "Any time after 2026-12-16 18:27 UTC; at the latest at the next phase checkpoint" | The trigger time has passed. `pnpm-workspace.yaml:22-23` still lists `offscope@0.2.0` under `minimumReleaseAgeExclude`. | Fix now in a small pull request, as the notes of the entry describe, and run `offscope resolve TODO-2` in it. | fix now |
| TODO-6: the production build of `web` exceeds its 500 kB warning budget | "Before the checkpoint of phase 3 (US1), or the first change that makes the build exceed the error budget of 1 MB" | `pnpm nx build web` passes with the warning. The initial total is 730.22 kB raw (151.25 kB transfer size), up from the 692 kB that the entry named; the error budget is 1 MB. | Fix before the checkpoint: the fix touches the import pattern that the seven metric files and the three page sections of phase 4 would copy, so it gets more expensive with every task of phase 4. | fix now |
| TODO-8: the trend of deployment frequency reads as a zigzag | "The next change to the trend chart, or before the checkpoint of phase 3 (US1) if the 30-second check of quickstart.md finds the chart hard to read" | Unchanged; the 30-day chart of the golden dataset still jumps between 0 and 1. | No fix at this checkpoint; see below. | not decided |

TODO-6: this review rewrote the finding and the notes of the entry, at the request of the maintainer. When T037 logged the entry, the page imported one constant, and the entry called the schemas "dead code in the browser". Since #62 (T038) the page uses Zod at run time: `apps/web/src/app/dashboard/window-selector.component.ts:30` calls `windowQuerySchema.safeParse`, and lines 59 and 60 read `windowDaysSchema.options`. Moving the plain constants out of the Zod modules was therefore no longer enough. The entry now lists every value that the page and `libs/metrics` import from `libs/contracts`, and a direction in four steps. The entry is the source for the fix; this report does not repeat it. One point of the entry stays open on purpose: no CI job builds the production bundle (`ci.yml` runs `lint`, `typecheck`, `test`, and the end-to-end tests against the development server), and whether one should is a separate decision of the maintainer, not part of the fix.

TODO-8: no action for the fixing session. The recommendation of this review is to leave the chart as it is at this checkpoint and to widen the entry before it is fixed. The zigzag is not special to deployment frequency: in the 30-day window the charts of change fail rate and deployment rework rate jump between 0% and 100% in the same way, because a daily bucket usually holds one deployment. The cause is the daily bucket at this volume of data, not the line. Drawing only the counts as bars would leave the other charts as they are. Phase 4 adds about six more trend charts on the same component and does not change it, so the cost of the fix does not grow. A decision on research.md R4 and R16 for all charts together (for example weekly buckets for the 30-day window, or bars for counts) is better made after the checkpoint of phase 4, when every chart can be seen, and at the latest before T120. The condition in the trigger of the entry ("if the 30-second check ... finds the chart hard to read") cannot be checked: SC-001 is about change lead time and its definition, not about this chart.

TODO-1, TODO-3, TODO-4, and TODO-5 have triggers that phase 3 did not reach.

## Hand-over to the fixing session

Four pull requests, each small and of its own (AGENTS.md, "Phase review": only fixes of comments, documents, or test titles share a pull request, and none of these is such a fix). They do not depend on each other. The pull request of this report is merged first, because it carries the new text of TODO-6.

| Pull request | Fixes | Content | Markers in the description |
|---|---|---|---|
| 1 | 001/PH3-1 | The common rule of `contracts/dashboard-api.md`, the header on successful responses only, `no-store` on errors, and the integration test of the headers of a `400` and a `500` | `Fixes-change: #58` |
| 2 | 001/PH3-2 | The end-to-end test of the context panel on `base`, its hand-written constants, and the sentence in T063 of `tasks.md` | `Fixes-change: #77` |
| 3 | TODO-2 | Remove `offscope@0.2.0` from `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` with its comment, confirm that `pnpm install --frozen-lockfile` passes, bring the sentence about the exception in ADR-0007 "Consequences" up to date, and run `offscope resolve TODO-2` | No `Fixes-change:` line: the exception was a planned, time-limited step and not a problem that a pull request introduced |
| 4 | TODO-6 | The four steps in the notes of the entry, the measured size of the bundle before and after in the description, and `offscope resolve TODO-6` | `Fixes-change: #60` and `Fixes-change: #62`: #60 brought Zod into the bundle, and #62 added the use of two schemas at run time |

For every pull request:

- The description names the ID of the finding or of the entry. It names a spec ID only if the fix restores a behavior that the spec describes (AGENTS.md, "Phase review"); none of the four does, so each says that it implements no spec ID.
- The `Fixes-change:` lines above follow the field "Introduced by" of the findings. They decide which changes the follow-up fix rate counts as fixed, so the maintainer may strike one; the lines of pull requests 2 and 4 are the ones open to judgement, because #77, #60, and #62 each did what their task asked.
- Pull requests 3 and 4 both delete an entry of `TODO.yaml`. The one that merges later is rebased.
- Open for pull request 1: the wording of the cache rule (see the fix direction of 001/PH3-1). Open for pull request 4: nothing; the CI job for the production build is not part of it.

After the four pull requests are merged, the checkpoint of phase 3 has no open item of this review. TODO-8 stays open with its trigger.

## Claims of the phase 3 checkpoint

The checkpoint line of tasks.md: "quickstart.md V1 passes on seeded data. This is the MVP."

V1 has six steps. "CI" below is the run of the workflow "CI" on the reviewed commit, run 49883832585 (push to main): both jobs, "Lint, type check, test" and "End-to-end tests", passed. The workflow "Security" passed on the same commit (run 49883832304). "By hand" is a walk through the page in Chrome in this review, against the API and web development servers that were already running on the maintainer's machine, with `base` loaded at 2026-12-16 19:19 UTC. The working tree was clean and at the reviewed commit; that the running servers had built exactly this tree was assumed, not checked.

| Step of V1 | Holds | Evidence and limits |
|---|---|---|
| 1. The page opens at `http://localhost:4200` | yes | By hand. CI: every end-to-end test starts there. |
| 2. Five delivery metrics, grouped as throughput and instability, for the last 30 days, each with its sample size; the values match the golden dataset (`001/US1-AS1`) | yes | CI: `us1-as1-delivery-metrics.spec.ts`. By hand: 34.5 h (18 changes), 3.3 per week (14 deployments), 28 h (5 incidents), 35.7% (14 deployments), 36.4% (11 deployments), which are the values of `tools/seed/golden/README.md`. The values of the README were recalculated in this review; see below. |
| 3. 7 and 90 days change all values and trends; the URL has `?window=`; the 90-day trend has weekly buckets (`001/US1-AS2`) | yes | CI: `us1-as2-window-selection.spec.ts` compares every headline, every row of every trend table, and the shapes of every chart for 7 and 90 days. By hand: only the 7-day window, opened through `?window=7`: 34.5 h (8), 5 per week (5), insufficient data (1 incident), 40% (5), 20% (5). The 30-day trends are checked against the expectation by `expected-delivery.spec.ts` at the level of the library, not on the page. |
| 4. The definition of change lead time shows calculation, counted events, attribution rule, and limitations, without leaving the page (`001/US1-AS3`, SC-001) | yes | CI: `us1-as3-metric-definition.spec.ts`, for all five metrics. Limit: the end-to-end test does not read the attribution rule (T047 does not ask for it); `definition-panel.component.spec.ts` does. The texts are compared with the constants that the page itself imports, so the end-to-end test proves that the page shows the definition, and the unit tests of each metric prove what the definition says. Not opened by hand. |
| 5. In the 7-day window, failed deployment recovery time shows "insufficient data" with the sample size and no value (`001/US1-AS4`) | yes | CI: `us1-as4-insufficient-data.spec.ts`. By hand: "insufficient data", "Sample size: 1 incident", no value. |
| 6. The page states that all times are UTC and shows the "awaiting deployment" list | yes, the list by hand only | UTC: CI, `app-shell.spec.ts`. The list: by hand, "Changes awaiting deployment (2): #132, #133"; also one excluded bot change, one open incident, and the five data-quality warnings with `deploy-62`, `deploy-66`, `deploy-67`, #149, and #150. No automated end-to-end test covers this part at the reviewed commit; the fix of 001/PH3-2 adds it. |

Not run in this review: `pnpm nx run-many -t lint typecheck test` and `pnpm nx e2e web-e2e` locally (the CI run on the reviewed commit stands for them). Run locally: `pnpm nx build web` (passes, with the budget warning of TODO-6).

### The expected values, recalculated

T044 requires that the expected values are not produced by `libs/metrics` (SC-002). This review recalculated them a third way: a script of about 70 lines, written for the review from data-model.md "Metric inputs" and "Derived values" and research.md R4, that imports `tools/seed/golden/base.ts` and neither `libs/metrics` nor `libs/contracts`. For four load times (00:01, 12:34, and 23:59 UTC of one day, and a day in another month) it calculated the five metrics for 7, 30, and 90 days: sample size, status, value, the number of buckets, and the first day, last day, sample size, and value of every bucket that has items. All of it equals `EXPECTED_DELIVERY` and `EXPECTED_TREND_BUCKETS` of `tools/seed/golden/expected-delivery.ts`; there was no difference. The script is not part of the repository.

### The pull requests of the phase as data

The dashboard measures these pull requests, so their markers were checked for #46 to #83 with read-only `gh` calls:

- Every merged pull request has an AI review with a result block on its final head commit, and the human approval came after that review and on the same commit. The problem of 001/PH2-1 did not occur again; the branch protection of main now requires all eight jobs, the two of the AI review included.
- Every finding of the AI reviewer that has an inline comment has a written answer. The task pull requests of phase 3 got three findings (#58, #79, #81). The one of #81 named a line outside the diff, has no inline comment, and was answered in the conversation (TODO-3 describes this case).
- All 65 commits of the phase diff that are not merge commits have the trailer `Assisted-by: claude-code; workflow=v1` or `workflow=v2`.
- Every pull request of a task names at least one spec ID in its description; #78 names none and has `Fixes-change: #64`, as a fix that restores no described behavior should.

## Notes on the method

How the review was done: one session read the rules and the design documents first (constitution, AGENTS.md, spec.md, data-model.md, contracts/dashboard-api.md, research.md, plan.md, quickstart.md, ADR-0004 and ADR-0008), then every non-test source file of T026 to T048, then the end-to-end tests and the API integration tests in full, and the unit tests by their titles with samples. Candidates were checked in the code, in the source of NestJS and Kysely under `node_modules`, with read-only requests to the running API, in the browser, and against the live repository with read-only `gh` calls. The skills `/code-review` and `/security-review` and subagents were not used.

What produced findings:

- **Asking what a decorator does on the path that no test takes.** 001/PH3-1 came from reading where the framework applies `@Header`, then one request with an invalid `window`.
- **Walking the validation scenario by hand and asking for each step which test would notice if it broke.** 001/PH3-2: five of the six steps of V1 have an end-to-end test, the sixth does not.
- **Reading the open `TODO.yaml` entries against the code as it is now.** The direction of TODO-6 was right when T037 wrote it and was overtaken by T038 two pull requests later.

What produced nothing:

- Recalculating the expected values independently: no difference (see above).
- Comparing each calculation with its published definition, sentence by sentence: the five definitions say what the code does, the limitations included (the partial last day of deployment frequency, the open incidents of change fail rate, the later closing of an incident).
- Comparing `facts.repository.ts` row rule by row rule with data-model.md "Facts read for the dashboard", including the two rules that refer to each other (the deployments that an incident names, the incidents that a deployment resolves): no deviation, and the integration test has a row for each rule and for each side of the horizon.
- Comparing the pairs of tasks that share a format: the window in T026 and in `meta` of T036 (one function), the `window` parameter in T018, T036, and T038 (one schema), the `no_data` texts of the contract in T042, the bucket flags in T026, T040, and T044.
- A suspected problem that the dependency source disproved: `readFacts` starts six queries with `Promise.all` on one transaction. Kysely 0.29.9 runs them one after another on the connection of the transaction (`SingleConnectionProvider`), so nothing overlaps.

Considered and not reported, with the reason:

- T035 says that a change is read "with ... the fix links that name them"; the code reads the links by the change that fixes (`fixing_pr_number`), which is the foreign key and the reading of data-model.md ("the rows of the changes read"). For every change that can be in a window of the follow-up fix rate the two readings give the same links, because a fixing change is merged after the change it fixes and the horizon has 16 days of margin. T054 should still check this when it uses the links.
- Before the first successful collection run the five cards say "no deployments in this period". The text for that state belongs to T091.
- While the data of another window loads, the page replaces the sections with the loading text, so the cards disappear for a moment. No requirement says otherwise.
- In the 7- and 30-day windows almost every bucket has fewer than 5 items, so almost every point of a trend is drawn hollow. That follows from research.md R4 at this volume of data.
- The trend chart has no value axis; the values are in the table under each chart. research.md R16 asks for the series and the table only.
- The end-to-end tests are linted, but without type-aware rules, so a missing `await` before a Playwright assertion would not be reported. All assertions of the four tests were read: each is awaited.
- `apps/web-e2e/src/support/delivery-page.ts` repeats the number formats of the metric card instead of importing them. That is right for a test that must not inherit a mistake of the page.
- `tools/seed/src/loggable-error.ts` is a copy of the rule of `apps/api/src/http/logger.ts`. Its TSDoc gives the reason (T022 allows only type imports from the API).

For the review at the end of the next phase:

- Review `git diff c559808..origin/main`.
- Phase 4 adds seven metrics on the same pattern. The pattern itself (window, buckets, status, definition next to the calculation) held up in this review; spend the time on what is new: the escape rule, the observation period of the follow-up fix rate with the facts that the repository reads for it, and the comparison.
- Recalculate the values of T064 independently again, including `mixed`. It took less than an hour here and is the strongest evidence for SC-002.
- Walk V2 by hand and ask for each step which test would notice. Check that T063 extended the end-to-end test of the context panel (001/PH3-2).
- Check again that every pull request got its AI review before the approval; the script of this review needs only the reviews and the review comments of each pull request.
