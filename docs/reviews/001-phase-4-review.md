# Review of phase 4 (T049 to T071)

- **Date of the review**: 2026-12-18 (UTC)
- **Reviewed commit**: `9e93ba62b15c3a38ac20fa920375f123b311de2a` (`origin/main`)
- **Phase diff**: `git diff c559808..9e93ba6` (`c559808` is the commit that the review of phase 3 looked at)
- **Scope**: the code of the tasks T049 to T071 of spec 001 on main: the AI workflow, traceability, and comparison parts of `libs/metrics` and `libs/contracts`, the changes to `apps/api/src/dashboard/`, the three new sections and the context panel of `apps/web/`, the end-to-end tests of `apps/web-e2e/`, and the expected values in `tools/seed/golden/`.
- **Also in the phase diff**: the pull requests that the review of phase 3 handed over (#84 to #88) and the change of the database image in CI (#89). They were checked for being in place and read for security; see [The fixes of the review of phase 3](#the-fixes-of-the-review-of-phase-3).
- **Not in scope**: `specs/002-*`, the wording of the documents of spec 001, and anything that is missing because a later task adds it.
- **Rules reviewed against**: [AGENTS.md](../../AGENTS.md), the [constitution](../../.specify/memory/constitution.md), [docs/adr/](../adr/), and the documents under [specs/001-delivery-metrics/](../../specs/001-delivery-metrics/).
- **Already known, not reported again**: the open entries of `TODO.yaml` (TODO-1, TODO-3 to TODO-5, TODO-8 to TODO-12). Four of them are fixed at this checkpoint; see [Entries of TODO.yaml that are fixed at this checkpoint](#entries-of-todoyaml-that-are-fixed-at-this-checkpoint).

This review changed no file of the code and no existing entry of `TODO.yaml`. It logged one out-of-scope finding of its own, TODO-13, with `offscope add`: AGENTS.md, "Out-of-scope findings", asks every session to log such a finding in the pull request of the task in which it was noticed, and "Phase review" places the entries of a review in the pull request of its report. It started the API and the web development server locally and loaded the golden dataset into the local development database three times (`base`, `mixed`, `base`); the database holds `base`, loaded at 2026-12-18 07:48 UTC. Every finding below was checked in the code at the reviewed commit, and the first one against the running application.

## Pull requests of the phase

| Pull request | Task | Content |
|---|---|---|
| #84 | — | Report of the review of phase 3 |
| #85 | — | Fix of 001/PH3-1 (`Fixes-change: #58`) |
| #86 | — | Fix of 001/PH3-2 (`Fixes-change: #77`) |
| #87 | — | Fix of TODO-2 |
| #88 | — | Fix of TODO-6 (`Fixes-change: #60`, `#62`) |
| #89 | — | The database image of CI from the ECR Public mirror |
| #90 | T049 | Derived review values |
| #91 to #95 | T050 to T054 | The five AI workflow metrics |
| #96, #97 | T055, T056 | Spec reference share, scenario coverage |
| #98 | T057 | Comparison of AI-assisted and other changes |
| #99, #100 | T058, T059 | The schemas of the three sections, and the complete response |
| #101 to #103 | T060 to T062 | AI workflow, traceability, and comparison sections of the page |
| #104 | T063 | Context panel: two counts and three warnings |
| #105 | T064 | Hand-calculated AI workflow, traceability, and comparison values |
| #106 to #112 | T065 to T071 | End-to-end tests of `001/US2-AS1` to `AS7` |

## Summary

| ID | Title | Severity | Proposed disposition | Decision |
|---|---|---|---|---|
| 001/PH4-1 | The "reload" steps of quickstart.md show the dataset that was loaded before, for up to 60 seconds | low | fix | fix |
| 001/PH4-2 | Every commit of the golden dataset has the same short ID, so no end-to-end test can tell which commit the page shows | low | fix | fix |
| 001/PH4-3 | No end-to-end test shows the follow-up fix rate card with the golden dataset | low | fix | fix |
| 001/PH4-4 | The test `001/US1-AS2 updates all metrics and trends` checks the five delivery metrics only | low | todo | fix |

4 findings: 0 high, 0 medium, 4 low.

A finding ID has the form `001/PH4-1`: spec 001, the review that closes the checkpoint of phase 4, finding 1. It is not a spec ID.

None of the four findings is wrong behavior of the application: the calculations, the response, and the page do what the spec describes. Three findings are about what the tests prove, and one is about a step of the validation scenario that does not work as written.

The maintainer decided on 2026-12-18: all four findings are fixed now. For 001/PH4-4 the decision differs from the proposal: the test is extended now and not with the decision on TODO-8. The maintainer also asked the review to name the entries of `TODO.yaml` that are worth fixing now; four are, and the section [Hand-over to the fixing session](#hand-over-to-the-fixing-session) lists the eight pull requests.

Security findings reported to the maintainer: 0.

## Findings

### 001/PH4-1: The "reload" steps of quickstart.md show the dataset that was loaded before, for up to 60 seconds

- **Severity**: low
- **Location**: `specs/001-delivery-metrics/quickstart.md:69-75` (V2, step 5) and `:80-86` (V3, step 2); `specs/001-delivery-metrics/contracts/dashboard-api.md:28` (the cache rule); `apps/api/src/http/public-cache.interceptor.ts` (the header)
- **Introduced by**: No pull request of a task. Both documents come from the planning commit `2e93bba`. #58 (T036) built the cache rule, and #85 kept it for successful responses. Step 5 of V2 can be run since #103 (T062), which makes this checkpoint the first one that meets the problem.
- **Violates**: The checkpoint of phase 4: "quickstart.md V2 passes on seeded data". Step 5 says "Load the variant with a comparison group and reload" and expects the comparison. Followed as written, the step fails when the reload comes less than 60 seconds after the page last asked for the same window.
- **Finding**: A successful dashboard response carries `Cache-Control: public, max-age=60`. A reload of the page makes the browser ask for the document again, but the request that the page then sends for `/api/v1/dashboard?window=30` is an ordinary request, and Chrome answers it from its cache while the stored response is fresh. Loading a variant changes the database, not the URL, so the page shows the old dataset until the 60 seconds are over. The same holds when the visitor switches to a window that was shown less than 60 seconds ago.

  The step is done in exactly this order: step 4 looks at the comparison of `base`, step 5 loads `mixed`, which takes about two seconds, and reloads. The reader then sees "no comparison group available" where the document promises the comparison, and nothing on the page says that the data is from the cache. Step 2 of V3 (`--variant=stale`, "reload", expect the staleness warning) has the same form and will fail in the same way once T091 shows the warning.

  The end-to-end tests are not affected: every test starts with an empty browser cache.
- **How to verify**: With the API and the web server running and `base` loaded:
  1. Open `http://localhost:4200`. Run `pnpm nx run seed:load -- --variant=mixed`. Reload the page (F5) within a minute: the comparison section still says "no comparison group available".
  2. In the developer tools, the entry of `/api/v1/dashboard?window=30` in the network panel is served from the disk cache. In this review: `performance.getEntriesByType('resource')` gave `deliveryType: "cache"` and `transferSize: 0` for the request after `location.reload()`, while `curl` to the same URL already answered the other dataset.
  3. Wait until a minute has passed and reload again: the page shows the comparison (44 h for 13 changes and 25 h for 5 changes).

  Checked in this review in both directions (`base` to `mixed` through a change of the window, `mixed` to `base` through a reload).
- **Proposed disposition**: fix. It changes one document.
- **Decision**: fix.
- **Fix direction**: In `quickstart.md`, say at both steps how to get the new dataset onto the page. The cache rule itself is right for the public dashboard and stays. Two ways that follow from the header, neither tried in this review: wait 60 seconds before the reload, or open the page in a new private window. The fixing session tries the way it writes down. A sentence in the section "Setup" or at the head of "Validation scenarios" can serve both steps. The pull request implements no spec ID and has no `Fixes-change:` line: #58 built what the contract says, and the two documents disagreed before it.

### 001/PH4-2: Every commit of the golden dataset has the same short ID, so no end-to-end test can tell which commit the page shows

- **Severity**: low
- **Location**: `tools/seed/golden/base.ts:911-923` (`mergeCommitSha`, `changeCommitSha`); `tools/seed/golden/README.md:47-48` ("Numbering"); `apps/web-e2e/src/us2-as4-traceability.spec.ts:120`; `apps/web-e2e/src/context-panel.spec.ts:89` and `:97`
- **Introduced by**: #26 (T020) chose the form of the commit IDs. It became a problem with #100 (T059) and #102 (T061), which show a commit by the first 7 characters of its SHA. #109 (T068) and #104 (T063) wrote the tests that compare these 7 characters.
- **Violates**: T068: the end-to-end test of `001/US2-AS4` is "including the commit of the coverage snapshot". quickstart.md V2, step 2: "scenario coverage with the commit of its snapshot". research.md R7 builds the golden dataset so that every display state can be checked against a known value.
- **Finding**: The merge commit of change #N is `a0`, then N padded with zeros on the left to 38 characters: #130 is `a000000000000000000000000000000000000130`. The number is at the end, so the first 7 characters are `a000000` for every merge commit of the dataset, and `b000000` for every commit of a pull request. The page shows a commit by its first 7 characters in two places: the scenario coverage card ("Commit") and the warning `traceability_report_unavailable`.

  Both end-to-end tests compare the page with `a000000`. They pass for the merge commit of #130, which is the commit of the snapshot, and they would pass for the merge commit of any other change and for the commit of any deployment. The comment in `context-panel.spec.ts:89` names the value and does not see the consequence. A reader of the seeded page cannot tell the commit either: the dashboard of local development shows `a000000`.

  The parts are tested with commit IDs that differ: `scenario-coverage.spec.ts`, `dashboard.spec.ts`, the API integration test, and `traceability-section.component.spec.ts` use `3f9c2a7…` and `0123456…`. What no test proves is the whole path on the golden dataset, which is the reason T068 names the commit.
- **How to verify**: `node -e "console.log('a0' + String(130).padStart(38, '0'))"` prints the SHA above. Then change `mergeCommitSha(130)` in `tools/seed/golden/base.ts:1049` (the commit of the snapshot) to another change, for example `mergeCommitSha(131)`, and run `pnpm nx e2e web-e2e --skip-nx-cache`: the end-to-end tests stay green, while `expected-ai-workflow.spec.ts` fails at the level of the library. The second step was not run in this review, because the review changes no file; it follows from the first.
- **Proposed disposition**: fix. It is a change of test data in two functions, and it is cheapest now, while two tests compare a commit ID of the dataset with the page.
- **Decision**: fix.
- **Fix direction**: Put the number at the start of the SHA, so that the first 7 characters differ for every change: for example the number, then `a`, then zeros up to 40 characters (`130a000…` for #130), and the number, `b`, and zeros for the commits of a pull request. The value must stay 40 lowercase hexadecimal characters (`commitShaSchema`) and unique for each change (`merge_commit_sha` is unique). Bring `README.md` "Numbering", the comment and the constant in `context-panel.spec.ts`, and any assertion of `base.spec.ts` on the form up to date. No metric value changes. The pull request implements no spec ID and has the line `Fixes-change: #109`: #109 is the change whose test proves less than its task says, while #26 did what its task asked. The line is open to judgement.

### 001/PH4-3: No end-to-end test shows the follow-up fix rate card with the golden dataset

- **Severity**: low
- **Location**: `apps/web-e2e/src/` (no test opens the card); `specs/001-delivery-metrics/quickstart.md:67` (V2, step 3); `specs/001-delivery-metrics/spec.md:51-57` (the acceptance scenarios of User Story 2); `specs/001-delivery-metrics/tasks.md` (T065 to T071 and the scenario test map)
- **Introduced by**: #101 (T060) together with #106 to #112 (T065 to T071); the gap is in the spec and the task list, which give the card no scenario and no end-to-end test
- **Violates**: The checkpoint of phase 4: "quickstart.md V2 passes on seeded data". Step 3 of V2 expects that the "follow-up fix rate shows the number of changes still under observation, and its definition states the 14-day lag". FR-012 requires the display of the follow-up fix rate.
- **Finding**: The seven end-to-end tests of phase 4 follow the seven acceptance scenarios of User Story 2. The scenarios cover FR-009 (AS1), FR-010 (AS2), FR-011 (AS3), FR-013 (AS4), FR-008 (AS5), and FR-014 (AS6, AS7). No scenario is about FR-012 on its own, so no end-to-end test reads the follow-up fix rate card: `grep -rn -i "observation" apps/web-e2e/src` finds nothing, and `followUpFixRate` occurs only in the two tests of the comparison. The card is tested with made-up values in `ai-workflow-section.component.spec.ts`, the calculation against the golden dataset in `expected-ai-workflow.spec.ts`, and the text of the 14-day lag in `follow-up-fix-rate.spec.ts`. What no test proves is the whole path on the golden dataset: that the page shows 30.8% for 13 changes, 11 changes under observation, and 1 of them with a fix, and "insufficient data" for 4 changes in the 7-day window with the two counts still shown. The path works today: it was checked by hand in this review (see the checkpoint table).

  The same gap has a second side. No end-to-end test opens the definition of a project-specific metric: `us1-as3-metric-definition.spec.ts` opens the five delivery metrics. The panel is one component for all twelve metrics, so this is a smaller risk; the test of this finding can close it for the one definition that V2 names.

  This is the case of 001/PH3-2 again, for the next step of the quickstart. The maintainer decided there that a checkpoint rests on an automated check of every step.
- **How to verify**: Run the two `grep` commands. Then change `aiWorkflowDetails` in `apps/web/src/app/dashboard/ai-workflow-section.component.ts` so that the case `followUpFixRate` returns an empty list, and run `pnpm nx e2e web-e2e --skip-nx-cache`: the suite stays green (the component test fails, the end-to-end tests do not). The second step was not run in this review; it follows from the `grep`.
- **Proposed disposition**: fix. It is a missing test, not wrong behavior. The proposal follows the decision on 001/PH3-2.
- **Decision**: fix.
- **Fix direction**: One end-to-end test on `base` in a file of its own, compared with `EXPECTED_AI_WORKFLOW` of `tools/seed/golden/expected-ai-workflow.ts`: in the 30-day window the value, the sample size, and the two counts of the card; in the 7-day window "insufficient data", the sample size, no value, and the same two counts; and one click on "Definition" that shows the limitation with the 14-day lag (`followUpFixRateDefinition.limitations`). The title names no scenario ID, because no acceptance scenario describes the card; a comment says that the test covers quickstart.md V2, step 3, as `context-panel.spec.ts` does for V1. The pull request has the line `Fixes-change: #101`, by the reading of 001/PH3-2.

  One point for the maintainer, outside the fix: FR-012 is the only requirement of FR-008 to FR-014 without an acceptance scenario of its own. A new scenario in spec.md would give the test a scenario ID and would show in the scenario coverage, but it changes the spec, the scenario test map of tasks.md, and the count of scenarios that the golden snapshot copies (18). This review proposes the test without a scenario and leaves the spec as it is.

### 001/PH4-4: The test `001/US1-AS2 updates all metrics and trends` checks the five delivery metrics only

- **Severity**: low
- **Location**: `apps/web-e2e/src/us1-as2-window-selection.spec.ts:278` (the title) and `:300-307` (the loop over `DELIVERY_GROUPS`); `apps/web-e2e/src/us2-as1-…` to `us2-as7-…` (the windows they open)
- **Introduced by**: #81 (T046) wrote the test when the page had five metrics; #101 (T060) and #102 (T061) added seven metrics to the page and did not change it
- **Violates**: `001/US1-AS2`: "all metrics and trend charts update to that window". FR-003 says that the trend applies "to the delivery metrics and to the AI workflow and traceability metrics alike". ADR-0008 names this kind of problem as a reason for the phase review: "a test that proves less than its title says once the code around it has changed".
- **Finding**: The test selects 7 and 90 days and compares every headline, every row of every trend table, and the shapes of every chart, for the metrics of `DELIVERY_GROUPS`. Since phase 4 the page has twelve metrics, and the title still says "all". The tests of phase 4 open other windows in two places only: `us2-as4-traceability.spec.ts` reads the headline of the spec reference share for 7 days, and `context-panel.spec.ts` reads the panel for all three windows. So no end-to-end test reads an AI workflow card in the 7- or the 90-day window, and the only trend of the new sections that a test reads on the page is that of the review–fix rounds for 30 days (`us2-as2-review-fix-rounds.spec.ts`). A weekly bucket of an AI workflow metric is never read on the page.

  The risk is small: the page asks for one response per window, the trend chart is the component that `001/US1-AS2` already checks with weekly buckets, and `expected-ai-workflow.spec.ts` compares every value and every bucket of the three windows at the level of the library. In this review the seven cards were read by hand for 7 and 90 days and matched (see the checkpoint table).
- **How to verify**: `grep -n "DELIVERY_GROUPS\|\[7, 90\]" apps/web-e2e/src/us1-as2-window-selection.spec.ts` and `grep -n -E "window|days" apps/web-e2e/src/us2-*.spec.ts`.
- **Proposed disposition**: todo. Trigger: the change that settles TODO-8 (the buckets or the kind of chart for all trends), and T120 at the latest. That change rewrites the expected trends of every chart, and the test is best extended once, against the buckets that stay. Until then the title claims more than the test checks; if the maintainer does not want to carry that, the alternative is `fix` now.
- **Decision**: fix. The maintainer wants the test to prove now what its title says. The decision on TODO-8 will change the expected trends later, and the test changes with it then.
- **Fix direction**: Extend the loop of `us1-as2-window-selection.spec.ts` from `DELIVERY_GROUPS` to the five AI workflow metrics and the spec reference share, with `EXPECTED_AI_WORKFLOW` and `EXPECTED_SPEC_REFERENCE_SHARE` for 7 and 90 days; the functions of the file that build the expected buckets take an `ExpectedMetric`, which these constants are. Scenario coverage is checked for being the same in both windows. The import of `expected-ai-workflow` is already allowed for `apps/web-e2e` in `eslint.config.mjs`. The pull request has the line `Fixes-change: #81`.

## Entries of TODO.yaml that are fixed at this checkpoint

These entries are known and are not findings. The maintainer asked the review on 2026-12-18 to go through `TODO.yaml` and to name the entries that are worth fixing now; the column "Chosen" is that choice. Two entries are of the type `bug`, and "a `bug` entry does not outlive its phase" (AGENTS.md, "Out-of-scope findings"), so they are not a matter of choice.

| Entry | Type | State at the reviewed commit | Chosen | Reason |
|---|---|---|---|---|
| TODO-9: the delivery metrics of the response schema accept a null trend | bug | Its trigger is "T059, or the next change to `deliverySchema`". T059 is merged (#100) and did not fix it. `libs/contracts/src/lib/dashboard/dashboard-response.ts:56-78`: the five metrics of `deliverySchema` still take `trend` from `metricSchema`, which is nullable; the seven other windowed metrics override it with `windowedTrend` (line 97). | fix now | A `bug` entry, and its trigger has passed. |
| TODO-12: the Nx project graph has no dependency from the apps to the libraries | bug | Unchanged. `pnpm nx graph --file=…` in this review: `api`, `web`, `metrics`, `seed`, and `contracts` have no dependencies; only `web-e2e` depends on `web`. | fix now, first | A `bug` entry. CI restores no Nx cache, but every local gate and every local end-to-end run can be wrong until it is fixed, and the other pull requests of this hand-over are checked locally before they are pushed. |
| TODO-10: Nx stored a failed `web:typecheck` run in its cache as a success | improvement | Not seen in this review. The notes of TODO-12 name it as a possible consequence. | with TODO-12 | No pull request of its own. The pull request of TODO-12 checks whether the cause is the same, and resolves the entry or says in its notes why not. |
| TODO-5: the test "accepts the values of .env.example" does not read `.env.example` | improvement | Unchanged: `apps/api/src/config/config.spec.ts:39` passes a hand-written copy to `parseConfig`. | fix now | Its trigger is T072, the first task of phase 5, which adds seven variables to `.env.example` and to the configuration. An entry is fixed in a pull request of its own, so the fix cannot travel with T072; before T072 it catches a variable that the example file misses or misspells, after T072 it only confirms. |
| TODO-1: Nx reports `api:test` as a flaky task | improvement | Its trigger, "the next red api:test run that a rerun turns green", was reached on 2026-12-17 during T059; the entry records it and was extended, not fixed. Both tests that timed out compile the whole `AppModule` in the first test of their file (`config.module.spec.ts`, `db.module.spec.ts`). | fix now | Phase 5 adds the collector, the scheduler, and the sign-in to `AppModule` and about a dozen integration tests to `api:test`. The first import gets slower and the load higher, so the timeouts get more frequent, and a gate that fails without a change in the code is the last thing that the phase with the security-relevant code needs. |
| TODO-8: the trend of deployment frequency reads as a zigzag | improvement | The page now has eleven trend charts. In the 30-day window of the golden dataset the charts of deployment frequency, change fail rate, deployment rework rate, and follow-up fix rate jump between their lowest and highest value, and almost every point of every chart is hollow. | not now | It is a decision on research.md R4 and R16 for all charts, not a fix, and it is better made on real data: the golden dataset has about one change a day, and this repository merged more than twenty on 2026-12-17, so the charts by merge time will look different, while the charts by deployment time will stay sparse. The trigger names the checkpoint of phase 3, which has passed, so the entry gets a new trigger and wider notes; see [Texts for TODO-3 and TODO-8](#texts-for-todo-3-and-todo-8). |
| TODO-3: the AI reviewer cannot read an answer to a finding without an inline comment | improvement | The case occurred four times in this phase; no such finding was raised again, so the trigger was not reached. | not now | The fix gives the reviewer more text that the author of a pull request controls, in the workflow that phase 6 works on; it needs its own security reading and is not urgent while no finding is repeated. The four cases belong in its notes; see [Texts for TODO-3 and TODO-8](#texts-for-todo-3-and-todo-8) and [The pull requests of the phase as data](#the-pull-requests-of-the-phase-as-data). |
| TODO-4: no test covers the start of the application in `main.ts` | improvement | Unchanged. | not now | T087 or T088 changes the start order; a test written now would be rewritten then. |
| TODO-11: the first end-to-end run against a freshly started web dev server fails | improvement | Not seen in this review. | not now | Seen once and locally. Every run of CI starts the web server on an empty cache and passes, so the gate is not affected. |

For TODO-1 the fix must not raise a timeout without a reason (AGENTS.md, "Do not weaken a gate"). The direction: measure first, with a few runs of `pnpm nx run-many -t lint typecheck test --skip-nx-cache`, where the five seconds go; if it is the first import and transform of `AppModule` and its dependencies, pay that cost once outside the time limit of a test (a setup step of the test run, or a `beforeAll` of the two files), so that the tests keep their limit for what they test. If the cause cannot be found, the pull request says what was measured and gives the entry a new trigger; it does not resolve it.

This review also logged one entry: **TODO-13**, every load of the page logs a `404` for `/favicon.ico` in the browser console. It was seen during the walk of V2, belongs to the page shell (T037), and has the trigger T120.

### Texts for TODO-3 and TODO-8

This review did not edit the two entries. Pull request 5 of the hand-over makes these changes by hand and runs `offscope check`; `id` and `logged` stay as they are.

**TODO-3**, added at the end of `notes`:

> Phase 4 had four more findings without an inline comment, all answered in the conversation and none raised again (docs/reviews/001-phase-4-review.md): PR92-R1-1 named line 417 of a file of 156 lines, PR99-R2-1 line 585 of tasks.md with 487 lines, PR112-R1-1 line 43 of a new file of 81 lines (a line that exists; why it has no inline comment is not known), and PR112-R2-1 named no line. A finding of the result block with a path and a line counts as attached to a line (data-model.md, attached_to_line), also when the line does not exist; the collector of phase 5 reads that field.

**TODO-8**, the new `trigger`. The old one names the checkpoint of phase 3, which has passed. The maintainer may choose another task than T120:

> The next change to the trend chart or to the trend buckets (research.md R4), or T120 at the latest, when the validation scenarios are run before the first deployment.

**TODO-8**, added at the end of `notes`:

> The reviews of phase 3 and phase 4 (docs/reviews/) widen the finding: with eleven trend charts on the page, the 30-day charts of change fail rate, deployment rework rate, and follow-up fix rate jump in the same way, and almost every point is a low sample, because a daily bucket of the golden dataset holds one or two items. The cause is the daily bucket at this volume, not the line, so the decision is one for all charts (for example weekly buckets for the 30-day window, or bars for counts). The first trigger named the checkpoint of phase 3, which has passed.

## Hand-over to the fixing session

Eight pull requests. The pull request of this report is merged first, because the others work from it. Then pull request 1, so that the local checks of the others can be trusted; until it is merged, run every local gate and every local end-to-end run with `--skip-nx-cache`. The others do not depend on each other.

| Pull request | Fixes | Content | Markers in the description |
|---|---|---|---|
| 1 | TODO-12, and TODO-10 if the cause is the same | The dependencies of the Nx project graph; the proof that a cached build of `api` gets a new hash when `libs/metrics` changes and that `web:typecheck` gets one when `libs/contracts` changes; `offscope resolve` | `Fixes-change:` for the pull request that introduced the problem; the entry names none, so the fixing session finds it |
| 2 | TODO-9 | `trend: windowedTrend` on the five delivery metrics of `deliverySchema`, a test for each side, `offscope resolve TODO-9` | `Fixes-change: #55` |
| 3 | TODO-5 | The test reads and parses `.env.example` and passes the result to `parseConfig`; the comment in `ci.yml`; `offscope resolve TODO-5` | `Fixes-change: #14`, the pull request that 001/PH2-5 names as the one that introduced the test |
| 4 | TODO-1 | The cause of the timeouts, measured, and its fix, or the measurements and a new trigger (see above) | No `Fixes-change:` line while the cause is not known |
| 5 | 001/PH4-1, and the texts of TODO-3 and TODO-8 | The sentence in `quickstart.md` for V2 step 5 and V3 step 2, with the way that the fixing session tried; the notes of TODO-3 and the trigger and notes of TODO-8 as the section "Texts for TODO-3 and TODO-8" gives them, with `offscope check` | No `Fixes-change:` line: no pull request of a task introduced the problem |
| 6 | 001/PH4-2 | The form of the commit IDs in `base.ts`, `README.md` "Numbering", and the comment and the constant in `context-panel.spec.ts` | `Fixes-change: #109` |
| 7 | 001/PH4-3 | The end-to-end test of the follow-up fix rate card on `base` | `Fixes-change: #101` |
| 8 | 001/PH4-4 | `us1-as2-window-selection.spec.ts` also reads the five AI workflow metrics and the spec reference share for 7 and 90 days | `Fixes-change: #81` |

For every pull request:

- The description names the ID of the finding or of the entry. None of the eight restores a behavior that the spec describes, so each says that it implements no spec ID (AGENTS.md, "Phase review").
- The `Fixes-change:` lines decide which changes the follow-up fix rate counts as fixed. They are the proposal of this review; the maintainer has not confirmed them one by one and may strike a line. The lines of pull requests 6, 7, and 8 are the ones open to judgement, because #109, #101, and #81 each did what their task asked.
- Pull request 5 holds the changes of this review that touch only documents: the fix of 001/PH4-1 and the texts of two entries. It resolves no entry.
- Pull requests 1 to 3, and 4 if it resolves its entry, delete an entry of `TODO.yaml`, and pull request 5 edits two; a pull request that merges after another one of them is rebased.
- Pull requests 6, 7, and 8 touch the end-to-end tests in different files. Pull request 8 extends the assertions on trends that the decision on TODO-8 will change later; the maintainer accepted that with the decision on 001/PH4-4.

After the eight pull requests are merged, the checkpoint of phase 4 has no open item of this review, and `TODO.yaml` has no `bug` entry.

## Claims of the phase 4 checkpoint

The checkpoint line of tasks.md: "quickstart.md V2 passes on seeded data."

V2 has five steps. "CI" below is the run of the workflow "CI" on the reviewed commit, run 50249349588 (push to main): both jobs, "Lint, type check, test" and "End-to-end tests", passed. The workflow "Security" passed on the same commit (run 50249349603). "By hand" is a walk through the page in a Chromium browser in this review, against `pnpm nx serve api --skip-nx-cache` and `pnpm nx serve web --skip-nx-cache`, started by the review from the reviewed commit with a clean working tree, with `base` loaded at 2026-12-18 07:46 UTC and `mixed` at 07:47 UTC.

| Step of V2 | Holds | Evidence and limits |
|---|---|---|
| 1. The AI workflow section is on the same page | yes | By hand: the page has the sections "AI workflow", "Traceability", "AI-assisted and other changes", and "Context" below the delivery metrics. CI: every test of `001/US2-AS1` to `AS7` finds its section by its heading. |
| 2. AI review findings with the severity distribution; mean and maximum review–fix rounds with a trend; escape rate with the number of escaped findings; spec reference share; scenario coverage with the commit of its snapshot; AI-assisted share with its count; all match the golden dataset (`001/US2-AS1` to `AS5`) | yes | CI: the five tests `us2-as1` to `us2-as5`, for the 30-day window. By hand, 30 days: 1.1 per change (17 changes; high 4, medium 5, low 7, none 2), 1.4 per change (19 changes; maximum 3), 5.3% (19 changes; 1 escaped finding), 85% (20 changes), 72.2% (18 scenarios; commit `a000000`; Dec 16, 2026, 09:00 UTC; five uncovered IDs), 95% (20 changes; 19 AI-assisted). By hand also 7 and 90 days: every value equals `tools/seed/golden/README.md`. Limits: the commit cannot be told from another one (001/PH4-2), and no test reads these cards outside the 30-day window (001/PH4-4). The values of the README were recalculated in this review; see below. |
| 3. The follow-up fix rate shows the number of changes still under observation, and its definition states the 14-day lag | yes, by hand only | By hand: 30.8% (13 changes), "Changes under observation 11", "Of them, already with a fix 1"; in the 7-day window "insufficient data" (4 changes) with the same two counts; the definition opens in place with one click and has the limitation "The metric lags the others by 14 days: …". The definitions of the six other project-specific metrics open in the same way. No end-to-end test covers this step (001/PH4-3). |
| 4. The comparison shows "no comparison group available" with an explanation and no chart (`001/US2-AS7`, SC-008) | yes | CI: `us2-as7-no-comparison-group.spec.ts`. By hand, 30 days: both metrics show the text, the reason "Fewer than 5 changes in the group of other changes count for … in this period. …", and the sample sizes (17 and 1 changes for change lead time, 12 and 1 for the follow-up fix rate); no bar in the page; the correlation note is shown. |
| 5. With `--variant=mixed` and a reload: change lead time and follow-up fix rate side by side for both groups, each with its sample size, and the note (`001/US2-AS6`) | yes, but not as the step is written | CI: `us2-as6-comparison.spec.ts`, for the 30-day window. By hand, 30 days: 44 h (13 changes) and 25 h (5 changes) with bars of 100% and 56.8% width; 37.5% (8 changes) and 20% (5 changes) with bars of 37.5% and 20%. 90 days: 49 h (21) and 25 h (7); 28.6% (14) and 16.7% (6). A reload within 60 seconds of the last request shows the dataset loaded before (001/PH4-1). |

Not run in this review: `pnpm nx run-many -t lint typecheck test` and `pnpm nx e2e web-e2e` locally (the CI run on the reviewed commit stands for them). Run locally: `pnpm nx build web --skip-nx-cache` (passes without a budget warning; the initial total is 292.27 kB raw, 77.77 kB transfer size), `seed:load` for `base` and `mixed`, and the two servers.

### The expected values, recalculated

T064 requires that the expected values are not produced by `libs/metrics` (SC-002). This review recalculated them a third way: a script of about 330 lines, written for the review from data-model.md "Metric inputs" and "Derived values", research.md R4, R10, and R18, and contracts/dashboard-api.md "Rules". It imports `tools/seed/golden/base.ts` and neither `libs/metrics` nor `libs/contracts`, and it builds `mixed` itself from the four changes that the README names. For four load times (00:01, 12:34, and 23:59 UTC of one day, and a day in another year) and for 7, 30, and 90 days it calculated:

- the five AI workflow metrics and the spec reference share: status, value, sample size, and the first day, last day, value, and sample size of every bucket that has items, with the count of AI-assisted changes, the findings by severity, the maximum of the rounds, the number of escaped findings, and the changes under observation with those already fixed;
- scenario coverage: value, sample size, the commit and time of the snapshot, and the uncovered IDs;
- the comparison of `mixed`: the status of both metrics, and the value and sample size of both groups or the two sample sizes.

All of it equals `EXPECTED_AI_WORKFLOW`, `EXPECTED_SPEC_REFERENCE_SHARE`, `EXPECTED_SCENARIO_COVERAGE`, and `EXPECTED_MIXED_COMPARISON` of `tools/seed/golden/expected-ai-workflow.ts`: 48 comparisons, no difference. The script also gave the context values of `base` (changes without an AI review: 0, 1, and 3; with incomplete AI review data: 0, 2, and 2, namely #116 and #122; bot changes: 0, 1, and 2), which equal the constants of `context-panel.spec.ts`. The responses of the running API for the three windows of `base` and of `mixed` gave the same values again. The script is not part of the repository.

### The fixes of the review of phase 3

- 001/PH3-1 (#85): the header is set by `PublicCacheInterceptor`, `no-store` first and the public value only after the handler has succeeded; the contract names the responses it covers; the integration test reads the headers of a `400` and a `500`.
- 001/PH3-2 (#86): `apps/web-e2e/src/context-panel.spec.ts` reads the panel for 30, 7, and 90 days, and T063 (#104) extended it with the two counts and the three warnings, as the sentence in tasks.md asks.
- TODO-2 (#87): `pnpm-workspace.yaml` has no `minimumReleaseAgeExclude`.
- TODO-6 (#88): the page imports values only through `@ai-native-sdlc/contracts/without-zod` and `@ai-native-sdlc/metrics/definitions`, four lint blocks hold that in place, and the initial bundle went from 730.22 kB to 292.27 kB with three more sections on the page.

### The pull requests of the phase as data

The dashboard measures these pull requests, so their markers were checked for #84 to #112 with read-only `gh` calls:

- Every merged pull request has an AI review with a result block on its final head commit, and the human approval came after that review and on the same commit.
- The AI reviewer raised 12 findings, on #84, #88, #92, #95, #97, #99, #100, #105, and #112. Every one has a written answer: eight as a reply to the inline comment, four in the conversation, because the finding has no inline comment (PR92-R1-1, PR99-R2-1, PR112-R1-1, PR112-R2-1). None of the four was raised again. Two of them name a line that does not exist: PR92-R1-1 names line 417 of a file of 156 lines, and PR99-R2-1 line 585 of `tasks.md`, which had 487 lines. PR112-R1-1 names line 43 of a new file of 81 lines and still has no inline comment; this review did not look for the cause. All of this belongs to TODO-3. One point for the collector of phase 5: a finding of the result block with a path and a line counts as attached to a line (data-model.md, `attached_to_line`), also when the line does not exist.
- The maintainer requested changes twice, on #90 (one inline comment) and on #99 (two inline comments), each time on a commit that the AI reviewer had reviewed before with no findings. By the rule of the spec these are three escaped findings on two changes; the dashboard will count them once the collector reads the repository.
- All 48 commits of the phase diff that are not merge commits have the trailer `Assisted-by: claude-code; workflow=v2`. The five commits "Merge branch 'main' into …" on the branches of #84 to #88 are the maintainer's and have none.
- Every pull request of a task (#90 to #112) names at least one spec ID. #84 to #89 name none: #85, #86, and #88 have their `Fixes-change:` lines as the report of phase 3 handed them over, and #84, #87, and #89 fix no problem that a pull request introduced.

## Notes on the method

How the review was done: one session read the rules and the design documents first (AGENTS.md, ADR-0004 and ADR-0008, spec.md, data-model.md, contracts/dashboard-api.md, research.md, quickstart.md, plan.md "Window attribution", and the report of phase 3), then every non-test source file of T049 to T071 with `facts.repository.ts`, then the end-to-end tests in full, the golden README and the test of the expected values in full, and the unit, component, and integration tests by their titles with samples. Candidates were checked in the code, with the recalculation script, with requests to the locally started API, in the browser, and against the live repository with read-only `gh` calls. The skills `/code-review` and `/security-review` and subagents were not used.

What produced findings:

- **Walking the validation scenario by hand, in the order of the document.** 001/PH4-1 appeared when the page showed the old comparison after a variant was loaded; the request log of the browser gave the cause. No reading of the code would have found it, because every part does what its contract says.
- **Asking for each step of V2 which test would notice if it broke.** 001/PH4-3: step 3 has no end-to-end test. Setting the acceptance scenarios next to FR-008 to FR-014 showed why: FR-012 has no scenario of its own.
- **Looking at the values that a test compares, not only at the comparison.** 001/PH4-2: the test of the snapshot commit is correct and compares `a000000` with `a000000`.
- **Reading the titles of the older tests against the page as it is now.** 001/PH4-4.
- **Reading the open `TODO.yaml` entries against their triggers.** TODO-9 passed its trigger in the task that the trigger names.

What produced nothing:

- Recalculating the expected values independently: no difference (see above).
- Comparing each calculation with its published definition, sentence by sentence: the seven definitions say what the code does, the limitations of research.md R18 and the 14-day lag of R10 included.
- The escape rule against spec.md "Escaped findings", data-model.md, and R18: the first AI review of the commit decides, an equal time is not escaped, a null commit never is, and the status of the round does not matter; `derived-review.spec.ts` has a test for each case.
- The point that the review of phase 3 left for T054: the repository reads fix links by the change that fixes. For every change that the follow-up fix rate can count or show as under observation, the fixing change is merged later than the change and therefore inside the horizon of 120 days, so its links are read. No deviation.
- The comparison: each group is calculated under the attribution rule of its metric, bot changes are in neither group, a fix counts whichever group the fixing change belongs to, and `available` needs both samples at 5 or more. The page draws bars only for `available`.
- Comparing the pairs of tasks that share a format: the `no_data` texts of the contract in T060 and T061, the warnings of T059 with their texts in T063 and the counts they must equal, the 7 characters of a commit in T059 and T061, the schemas of T058 with what T059 produces.
- The diffs of `eslint.config.mjs`, `tsconfig.base.json`, `ci.yml`, and `pnpm-workspace.yaml`: no rule was disabled or loosened; the lint configuration got stricter.
- Security: the new sections render every value of the response as text (no `innerHTML`, no link built from data), the response holds no per-person field (FR-026), and no workflow changed except the image of the database service.

Considered and not reported, with the reason:

- The card is named "AI review findings per change", and the context panel and one warning say "AI review findings per reviewed change". Both names are in the documents of the spec (data-model.md and FR-009); it is wording.
- The sections draw a trend chart only "while the metric has trend buckets". A response of the API always has 7, 30, or 13 buckets, so the other branch is reached only in the component tests.
- `computeDashboard` parses three sections with their schemas and returns `comparison`, `context`, and `dataQuality` unparsed. The API integration test and three end-to-end tests parse the whole response.
- A fix by a bot change counts for the follow-up fix rate. The definition says so, and the spec excludes bot changes from the counted changes, not from the fixing ones.
- The end-to-end tests compare the correlation note and the names of the compared metrics with the constants that the page itself uses. As in phase 3, the end-to-end test proves that the page shows them, and `comparison.spec.ts` proves what the note says.
- After a run of the end-to-end tests the local database holds `mixed`, not `base`. `support/seed.ts` says so, and the global setup of the next run loads `base`.
- On the 30-day page the name "AI review findings per change" pushes its label "Project-specific" to a second line. It is the longest name; nothing is cut off.
- Outside the phase: the page links no icon, so every load logs a `404` for `/favicon.ico` in the console. It belongs to the page shell (T037) and to no requirement; it is logged as TODO-13.

For the review at the end of the next phase:

- Review `git diff 9e93ba6..origin/main`.
- Phase 5 is of another kind: the collector reads untrusted text from GitHub, and the sign-in and the maintainer endpoints are the first code with a secret and a session. Spend the time on the parsers (result block, trailers, spec references, `Fixes-change:`, revert text, incident form) with input that tries to break them, on what reaches the log and the error summary, and on the audit record of every refused attempt. Run `/security-review` in addition to the reading.
- The recalculation has no counterpart there. Its place is taken by SC-005 and FR-020: run the collector three times against the fixtures and compare the tables, and fail a run in the middle and check that nothing changed.
- Walk V3 by hand in the order of the document, and check that step 2 works as written after the fix of 001/PH4-1.
- Check what the collector stores for an AI finding whose line does not exist (see "The pull requests of the phase as data"), and that TODO-4 and TODO-5 were fixed by the tasks that their triggers name.
- Check again that every pull request got its AI review before the approval; the script of this review needs only `gh pr view --json reviews,commits,body,headRefOid` for each pull request.
