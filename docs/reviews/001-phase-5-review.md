# Review of phase 5 (T072 to T105)

- **Date of the review**: 2026-12-22 (UTC)
- **Reviewed commit**: `9c06b821e322641b6ad2759579c0d9d27b59138e` (`origin/main`)
- **Phase diff**: `git diff 9e93ba6..9c06b82` (`9e93ba6` is the commit that the review of phase 4 looked at)
- **Scope**: the code of the tasks T072 to T105 of spec 001 on main: the collector (`apps/api/src/collector/`), the sign-in, the session, and the guard (`apps/api/src/auth/`), the maintainer endpoints (`apps/api/src/admin/`), the audit writer (`apps/api/src/audit/`), the start of the application (`apps/api/src/start.ts`, `main.ts`, `app.ts`), the maintainer schemas of `libs/contracts`, the freshness display and the maintainer page of `apps/web/`, the end-to-end tests of `apps/web-e2e/`, and the collection runs of `tools/seed/golden/`.
- **Also in the phase diff**: the pull requests that the review of phase 4 handed over (#113 to #121), the change to workflow `v3` (#141 to #147: ADR-0010, ADR-0011, the AI review workflow, AGENTS.md, the constitution), three changes of the contract that the maintainer batch needed (#158, #169, #170), and five fixes of `TODO.yaml` entries (#153, #173 to #176). They were checked for being in place, and the workflow changes were read for security.
- **Not in scope**: `specs/002-*`, the wording of the documents of spec 001 where it does not disagree with the code, and anything that is missing because a later task adds it.
- **Rules reviewed against**: [AGENTS.md](../../AGENTS.md), the [constitution](../../.specify/memory/constitution.md), [docs/adr/](../adr/), and the documents under [specs/001-delivery-metrics/](../../specs/001-delivery-metrics/).
- **Already known, not reported again**: the open entries of `TODO.yaml` (TODO-8, TODO-11, TODO-13, TODO-14, TODO-16, TODO-17, TODO-20, TODO-22); see [Entries of TODO.yaml at this checkpoint](#entries-of-todoyaml-at-this-checkpoint).

This review changed no file of the code and no entry of `TODO.yaml`. It ran the gates and the end-to-end tests locally, started the API and the web development server, and loaded the golden dataset into the local development database three times (`base`, `stale`, `base`); the database holds `base`, loaded at 2026-12-22 09:43 UTC. The requests of the review to the maintainer endpoints added 21 rows to the `audit_record` table of that local database. Every finding below was checked in the code at the reviewed commit by the review session itself, and 001/PH5-1 with a run of the mechanism.

## Pull requests of the phase

64 pull requests: 46 into `main`, and 18 task pull requests into the two batch branches.

| Pull request | Task | Content |
|---|---|---|
| #113 | — | Report of the review of phase 4 |
| #114 to #121 | — | The eight pull requests of the hand-over of that report (TODO-12 with TODO-10, TODO-9, 001/PH4-2, 001/PH4-3, 001/PH4-4, 001/PH4-1, TODO-5, TODO-1) |
| #122, #123 | T072, T073 | The configuration of the collector; the GitHub client and the fixture-backed `fetch` |
| #124 to #129 | T074 to T079 | The parsers of the result block, the description, the commits, and the incident form; the account classification; the artifact reader |
| #130 to #134 | T080 to T084 | The fetch of changes, reviews, incidents, deployments, and the traceability report |
| #135, #136 | T085, T086 | The two writers |
| #137, #138 | T087, T088 | The collection run with ADR-0001; the scheduler |
| #139, #140 | T089, T090 | The integration tests of repeated and of failing collection |
| #141, #142 | — | ADR-0010 with the amendment of the constitution; the batches in spec 001 |
| #143, #145, #146 | — | The AI review workflow: the submit job on the default branch, the reviewer by the kind of pull request, the reviewer reads every answer (TODO-3) |
| #144 | — | ADR-0011 and `CODEOWNERS` |
| #147 | — | Workflow `v3` in AGENTS.md |
| #152 | T091, T100 to T102 | Batch `batch/001-us3-freshness`; task pull requests #148 to #151 |
| #153 | — | Fix of TODO-15 (a lost database connection) |
| #158, #169, #170 | — | Contract: an audit record that cannot be stored; the `Origin` rule; a run that cannot be started |
| #167 | T092 to T099, T103 to T105 | Batch `batch/001-us3-maintainer`; task pull requests #154 to #157 and #160 to #166, #159 (takes `main` in), #168 and #171 (fixes of the findings on the batch pull request) |
| #172 | — | Logs TODO-21 and TODO-22, found while running quickstart.md V6 |
| #173 to #176 | — | Fixes of TODO-21, TODO-18, TODO-19, and TODO-4 |

## Summary

| ID | Title | Severity | Proposed disposition | Decision |
|---|---|---|---|---|
| 001/PH5-1 | A start that fails after the modules are initialized leaves the scheduler running, and the process does not end | low | fix | fix |
| 001/PH5-2 | The seeded collection runs show item counts that the collector cannot record, and no document says what an item count counts | low | fix | fix |
| 001/PH5-3 | quickstart.md V3 and V6 expect records that the reader cannot read with the commands of the document | low | fix | fix |
| 001/PH5-4 | The end-to-end tests of the freshness display cannot tell UTC from the local time of the browser | low | fix | fix |
| 001/PH5-5 | An incident that names a run number above 2147483647 is stored without a deployment, and the contract does not say so | low | fix | fix |
| 001/PH5-6 | No test holds the rule that the ID of a phase review finding is not a spec reference | low | fix | fix |
| 001/PH5-7 | A description that says it implements no spec ID counts as a change with a spec reference when it quotes one | low | fix | fix |

7 findings: 0 high, 0 medium, 7 low.

A finding ID has the form `001/PH5-1`: spec 001, the review that closes the checkpoint of phase 5, finding 1. It is not a spec ID.

One finding is wrong behavior of the application, in a failure that is rare: 001/PH5-1. The others are about what the seed data and the tests prove (001/PH5-2, 001/PH5-4, 001/PH5-6), about documents (001/PH5-3, 001/PH5-5), and about how the pull requests of this repository are read as data (001/PH5-7). The collection run, the sign-in, the guard, and the audit records do what the spec and the contracts describe: three independent readings of that code and the requests of this review to the running API found no deviation.

The maintainer decided on 2026-12-22: all seven findings are fixed now. The maintainer also decided that TODO-14 and TODO-11 are fixed at this checkpoint; see [Entries of TODO.yaml at this checkpoint](#entries-of-todoyaml-at-this-checkpoint). The section [Hand-over to the fixing session](#hand-over-to-the-fixing-session) lists the eight pull requests. For 001/PH5-7 the decision is "fix"; the choice between its two directions is still open.

Security findings reported to the maintainer: 5. They are not described here. Two notes on hardening that are no weakness of a correctly configured deployment were told to the maintainer in the same way.

## Findings

### 001/PH5-1: A start that fails after the modules are initialized leaves the scheduler running, and the process does not end

- **Severity**: low
- **Location**: `apps/api/src/start.ts:53-61` (`reportFailedStart`); `apps/api/src/main.ts:18`; `apps/api/src/collector/collector.scheduler.ts:47-62` (`onApplicationBootstrap`); `apps/api/src/start.integration.spec.ts` (no case for it)
- **Introduced by**: #138 (T088) added the timers of the scheduler. The handling of a failed start, which only sets the exit code, is from phase 2; #176 moved it to `start.ts` unchanged.
- **Violates**: The TSDoc of `reportFailedStart`: "The process is not ended here: it ends with the exit code once nothing is left to do." Since T088 something is left to do. No sentence of the spec describes the case; it is a mismatch between two tasks.
- **Finding**: `startApplication` migrates the database and then calls `app.listen()`. `listen` initializes the modules first, so `CollectorScheduler.onApplicationBootstrap` has registered its timeout of 30 seconds when `listen` itself rejects, for example because the port is in use, or when a later bootstrap hook throws. `bootstrap().catch(reportFailedStart)` then logs the error and sets `process.exitCode`, and nobody closes the application. With `COLLECTOR_ENABLED=true` the timeout fires, the interval follows, and the timers keep the process alive: a process without an HTTP server collects on schedule and never ends, so the container platform does not start it again and `GET /api/health` never answers.

  A failed migration is not affected: it fails before the modules are initialized, and `start.integration.spec.ts` proves that nothing is scheduled then. With the collector switched off, no timer exists and the process ends as the comment says.
- **How to verify**: Read the three locations. The mechanism was run in this review with a minimal NestJS application outside the repository: a bootstrap hook sets a timer, and `listen` is called with an invalid port. `listen` rejected with `ERR_SOCKET_BAD_PORT`, the hook had run, one timer was active after the failed start, and the timer fired with the process still alive. That the real scheduler behaves the same follows from the code and was not run.
- **Proposed disposition**: fix. It is wrong behavior, in a case that is rare inside a container, and it is cheapest before the deployment tasks of phase 7 rely on a restart.
- **Decision**: fix.
- **Fix direction**: On the failure path, close the application (`app.close()` clears the timers of the registry and ends the pool) or end the process after the log record, and bring the TSDoc of `reportFailedStart` up to date. Add a case to `start.integration.spec.ts` for a `listen` that fails with the collector switched on. The pull request implements no spec ID and has the line `Fixes-change: #138`.

### 001/PH5-2: The seeded collection runs show item counts that the collector cannot record, and no document says what an item count counts

- **Severity**: low
- **Location**: `tools/seed/golden/base.ts:1075-1101` and `:1120-1150` (`countItems`: everything that exists before the run starts); `tools/seed/golden/base.spec.ts:226` (holds the last run at the totals of the dataset); `apps/api/src/collector/collection-run.service.ts:419-439` (`countItems`: `deployments.added.length + deployments.repaired.length`, and `scenarios` only for a report that was read); `apps/web/src/app/admin/collection-runs.component.ts:31-33` and `collection-runs.component.html:18` (the labels); `apps/web-e2e/src/us3-maintainer-page.spec.ts:74` and `:89`; `specs/001-delivery-metrics/data-model.md:188`
- **Introduced by**: #26 (T020) wrote the counts of the seed, and #137 (T087) the counts of the collector. The mismatch became visible with #163 (T099) and #166 (T105), which reached main in #167.
- **Violates**: T020: "The dataset contains every display state". The TSDoc of the seed function says that it counts "the items a collection run that started at `startedAt` would have written", and the collector writes something else. data-model.md `collection_run.item_counts` and `CollectionRun` in contracts/dashboard-api.md give the six names and no meaning.
- **Finding**: The collector counts what one run writes. It writes every change of the 120-day horizon again with its rounds and findings, and every incident, so these four counts are totals in every run. It writes only the deployments that are new or repaired, and the scenarios only when a newer report was read, so these two counts are 0 in a run that finds nothing new. `collection-run.service.integration.spec.ts` ("uses the stored deployments and snapshot on the next run") asserts `changes: 1, deployments: 0, scenarios: 0` for a second run.

  The seed gives both successful runs totals in all six counts: 31, 33, 28, 22, 10, 18 for the manual run and 33, 36, 30, 23, 10, 18 for the last run. From this dataset the collector would record 1 deployment and 0 scenarios for the last run. The end-to-end test of the maintainer page (T105) compares the page with these numbers, so it proves a table that the application never shows. The real table has "Deployments 0" and "Scenarios 0" next to "Changes 150" in most rows, and nothing on the page or in a document says why. Step 3 of quickstart.md V6 asks the reader to judge whether the item counts are "plausible".
- **How to verify**: Read the two `countItems` functions and the integration test above. In this review the list of the running API with `base` loaded returned `"deployments":23,"scenarios":18` for the last run.
- **Proposed disposition**: fix. The first deployment (T121) is the first time the maintainer reads this table with real runs.
- **Decision**: fix.
- **Fix direction**: Spec first: one sentence in data-model.md `collection_run.item_counts` that says what each count means (what the run wrote: the changes, rounds, findings, and incidents of the horizon, and the deployments and scenarios that were new). That sentence is a change of a document and can go into the shared pull request of 001/PH5-3. Then, in a pull request of its own, the last seeded run gets the counts that the collector would record (1 deployment and 0 scenarios), with `base.spec.ts`, the README of the golden dataset, and the hand counts of `us3-maintainer-page.spec.ts`. If the maintainer wants totals on the page instead, that is a change of the collector and of data-model.md, not of the seed. The pull request implements no spec ID. The line `Fixes-change: #167` is open to judgement: T099 and T105 did what their tasks asked.

### 001/PH5-3: quickstart.md V3 and V6 expect records that the reader cannot read with the commands of the document

- **Severity**: low
- **Location**: `specs/001-delivery-metrics/quickstart.md:96` (V3, step 3), `:89` (V3, step 2), `:126` (V6, step 3)
- **Introduced by**: No pull request of a task. The lines come from the planning commit `2e93bba`. This checkpoint is the first one that meets them: the endpoints exist since #162 (T098, in #167).
- **Violates**: The checkpoint of phase 5: "quickstart.md V3 passes."
- **Finding**: Step 3 of V3 expects "`401`, and a new audit record with action `admin.access`, actor `anonymous`, outcome `refused`". The `401` is the answer of the `curl` command. For the record the document gives no command: no document of the repository names `psql`, the maintainer page shows no audit records, and `GET /api/admin/audit-records` needs a session that nobody can get locally, because "nobody can sign in through GitHub with the placeholders" (the table of "Setup"). This review read the record with `docker exec … psql`. Step 3 of V6 has the same gap for "one `collection_run` with outcome `succeeded` and plausible item counts": the variables of its step 1 do not include those of the sign-in.

  Step 2 of V3 expects "the same data". Followed in the order of the document, the page before it shows `mixed` (V2, step 5), and `stale` is `base` moved back by 24 hours, so the AI-assisted share and the comparison change back. "The same data" holds against `base` only.
- **How to verify**: Read V3 and V6 and try to follow step 3 of V3 with the commands of the document. `grep -rn psql --include=*.md .` finds nothing outside `node_modules`.
- **Proposed disposition**: fix. It changes one document.
- **Decision**: fix.
- **Fix direction**: In `quickstart.md`, give one command that reads the two operational tables of the Compose database, for example `docker compose -f deploy/compose.dev.yml exec db psql -U metrics -d metrics -c "select action, actor, outcome, detail from audit_record order by id desc limit 1"`, and name it at step 3 of V3 and at step 3 of V6. The fixing session tries the command it writes down. At step 2 of V3, say "the same values as `base`" or load `base` first. This pull request is the shared pull request of the review for documents: it can also hold the sentence of 001/PH5-2 and the fix of 001/PH5-5. It implements no spec ID and has no `Fixes-change:` line for this finding.

### 001/PH5-4: The end-to-end tests of the freshness display cannot tell UTC from the local time of the browser

- **Severity**: low
- **Location**: `apps/web-e2e/src/us3-as1-last-updated.spec.ts:22-47`; `apps/web-e2e/src/us3-as2-staleness-warning.spec.ts`; `apps/web-e2e/playwright.config.ts` (no `timezoneId`); for contrast `apps/web-e2e/src/us3-maintainer-page.spec.ts:132` (`test.use({ timezoneId: 'Asia/Kolkata' })`)
- **Introduced by**: #149 (T100) and #151 (T102), which reached main in #152. #166 (T105, in #167) set a time zone for its own file, so the two batches follow different rules.
- **Violates**: AGENTS.md, "Code conventions": "All times are UTC." T091: "'last updated' from `meta.asOf` in UTC". The tests compare the text of the page with a time formatted in UTC and so claim to prove it.
- **Finding**: The runner of CI has the time zone UTC. A page that formatted the time in the local time zone of the browser would show the same text there, so the assertion of T100 on "Last updated: … UTC" and that of T102 pass with and without `timeZone: 'UTC'` in the formatter. The same holds for the two unit tests of the web project that say "in UTC" (`utc-time.spec.ts`, `freshness.component.spec.ts`) when they run on a machine in UTC. Today one function, `formatUtcTime`, formats all three places, and T105 would notice if it broke. If the freshness display stops using that function, no test of CI notices. `us2-as4-traceability.spec.ts` (phase 4, "Report created") has the same weakness.
- **How to verify**: `grep -rn "timezoneId" apps/web-e2e` finds only the line of T105. Then remove `timeZone: 'UTC'` from `apps/web/src/app/dashboard/utc-time.ts` and run `TZ=UTC pnpm nx e2e web-e2e --skip-nx-cache`: only `us3-maintainer-page.spec.ts` fails. The second step was not run in this review, because the review changes no file; a script of the review confirmed that the two formats give the same text under `TZ=UTC` and a different one otherwise.
- **Proposed disposition**: fix. It is one line of test configuration.
- **Decision**: fix.
- **Fix direction**: Set a `timezoneId` that is not UTC in `use` of `apps/web-e2e/playwright.config.ts` for both projects, and remove the line of T105 that then repeats it. The pull request implements no spec ID and has the line `Fixes-change: #152`.

### 001/PH5-5: An incident that names a run number above 2147483647 is stored without a deployment, and the contract does not say so

- **Severity**: low
- **Location**: `apps/api/src/collector/parsers/incident.parser.ts:66-69` (`toRunNumber`); `apps/api/src/collector/parsers/incident.parser.spec.ts` (the test that holds it); `specs/001-delivery-metrics/contracts/repository-conventions.md:84-91` ("Incident")
- **Introduced by**: #127 (T077)
- **Violates**: repository-conventions.md, "Incident": "Value names a deployment that is not stored | Warning `incident_unknown_deployment`". The two sibling rules state the limit of the database: "Follow-up fix" says "and so is a number above 2147483647 (the largest the database stores)", and contracts/deployment-record.md says the same for the incident number of a record. "Incident" has no such sentence.
- **Finding**: `deploy-2147483648` in the field "Caused by deployment" gives `null`, and the dashboard then reports `incident_missing_deployment`. By the table of the contract the value names a deployment that is not stored, which is `incident_unknown_deployment`. The code is the reasonable reading, because the column cannot hold the number; the document is the part that is missing. It is the same kind of gap that PR127-R1-1 raised for `deploy-0`.
- **How to verify**: Read `toRunNumber`, and `grep -n 2147483647 specs/001-delivery-metrics/contracts/*.md`: two places, none of them in "Incident".
- **Proposed disposition**: fix, in the shared pull request for documents.
- **Decision**: fix.
- **Fix direction**: One sentence in repository-conventions.md, "Incident", as in the two sibling places: a number above 2147483647 counts as a missing value. No code changes. The line `Fixes-change: #127` is open to judgement.

### 001/PH5-6: No test holds the rule that the ID of a phase review finding is not a spec reference

- **Severity**: low
- **Location**: `apps/api/src/collector/parsers/description.parser.spec.ts:50-72` (`describe('parseSpecRefs')`)
- **Introduced by**: #125 (T075)
- **Violates**: ADR-0008, "Consequences": "The pattern for spec references in repository-conventions.md does not match it, and a change of that pattern must keep it so." AGENTS.md, "Phase review": "the collector does not count it as a spec reference."
- **Finding**: The pattern is right today: `001/PH2-7` gives no spec reference. No test contains such an ID (`grep -n "PH[0-9]" apps/api/src/collector/parsers/*.spec.ts` finds nothing), so a later change of the pattern that starts to match it passes every test, and every pull request of a phase review fix would then count as a change with a spec reference.
- **How to verify**: The `grep` above.
- **Proposed disposition**: fix. It is one test case.
- **Decision**: fix.
- **Fix direction**: A test of its own in `describe('parseSpecRefs')` that names ADR-0008: `001/PH5-12` alone gives nothing, and next to `001/US3` only the spec ID. The pull request implements no spec ID. The line `Fixes-change: #125` is open to judgement: #125 did what its task asked.

### 001/PH5-7: A description that says it implements no spec ID counts as a change with a spec reference when it quotes one

- **Severity**: low
- **Location**: The descriptions of #113, #118, and #153; `specs/001-delivery-metrics/contracts/repository-conventions.md:41-49` ("Spec references"); AGENTS.md, "Pull requests" and "Phase review"
- **Introduced by**: #113, #118, #153 (the descriptions). The rule that is missing is older than the phase.
- **Violates**: AGENTS.md, "Phase review": "The pull request of the report implements no spec ID and says so." ADR-0008, "Consequences": such a pull request counts "as changes without a spec reference in the spec reference share".
- **Finding**: The collector reads "every match" of the pattern in the description. Three pull requests of the phase state that they implement no spec ID and still contain one: #113 and #118 quote the title of a test that has a scenario ID in it, and #153 writes "None. … The log record follows" a requirement ID. All three count as changes with a spec reference. The code follows the contract; what is missing is a rule for the writer. The reports of the phase reviews and their fixes are the pull requests that most often name a test or a requirement without implementing it, so the spec reference share is too high by exactly the changes that ADR-0008 expects to lower it.

  The collector reads a description again in every run while the change is in the horizon, so the three descriptions can still be corrected.
- **How to verify**: `gh pr view 153 --json body --jq .body | grep -n "001/"`, and the same for #113 and #118.
- **Proposed disposition**: fix. The choice between the two directions is the maintainer's.
- **Decision**: fix. The direction is not chosen yet; the maintainer chooses it before pull request 6 of the hand-over starts.
- **Fix direction**: Either a rule for the writer in AGENTS.md, "Pull requests": a description that implements no spec ID writes no text in the form of one, and names a test or a requirement in other words. Or a change of the contract, so that the collector reads spec references from one marked place of the description only; that is a change of spec 001 with a change of the parser after it. The first is one sentence in a file that only the maintainer approves; the second costs more and makes every description safe. With either, the maintainer can edit the three descriptions. The pull request implements no spec ID and has no `Fixes-change:` line.

## Entries of TODO.yaml at this checkpoint

These entries are known and are not findings. No `bug` entry is open: TODO-21, TODO-18, TODO-19, and TODO-4 were fixed in #173 to #176 before this review.

The column "Chosen" is the decision of the maintainer of 2026-12-22.

| Entry | Type | State at the reviewed commit | Chosen | Reason |
|---|---|---|---|---|
| TODO-14: a stored incident whose issue is deleted or transferred is never removed | improvement | Unchanged. Its trigger is "the review of phase 5 at the latest". | fix now | The trigger is reached. It starts with a change of the spec (repository-conventions.md "Incident" and data-model.md), because no document says what happens to such an incident; the code follows in a pull request of its own. The collector has the same case for a deploy run that GitHub no longer lists: its deployment stays stored. The change of the spec says for that case too whether the row stays, so that one decision covers both. |
| TODO-11: the first end-to-end run against a freshly started web dev server fails | improvement | Its trigger, "the next change to the end-to-end setup or to the web dev server configuration", was reached twice in this phase: T093 (#155) and T100 (#149) changed `apps/web-e2e/playwright.config.ts` and `apps/web-e2e/src/support/`. Neither handled the entry. Not seen in this review: the local run started both servers on its own and passed. | fix now | The trigger is reached. The entry was seen once, locally, in phase 4, so the fix starts with reproducing it. |
| TODO-22: the summary of a failed GitHub request does not say which request failed | improvement | Unchanged; its trigger (the next change to the error handling of the collector, or T121) is not reached. | not now | — |
| TODO-20: the dashboard queries use the deprecated array form of `orderBy` | improvement | Unchanged; `facts.repository.ts` did not change after the entry was logged. The warning was printed twice in the test run of this review. | not now | — |
| TODO-8, TODO-13 | improvement | Unchanged; the triggers (a change of the trend chart, T120) are not reached. | not now | — |
| TODO-16, TODO-17 | improvement | Unchanged; the trigger of TODO-16 is the first task of phase 7. | not now | The private findings of this review show the cost of TODO-16 for a review in CI: a reviewer there could have reported only that such findings exist. |

The two entries that the review of phase 4 named for this review are closed: TODO-5 was fixed before T072 (#120), and TODO-4 after T087 and T088 (#176).

For TODO-11 the fix must not weaken a gate (AGENTS.md, "Do not weaken a gate"): no retries for the whole suite and no longer timeout without a reason. The direction: reproduce the failure first, with the cache of the web dev server removed and no server running, so that Playwright starts `nx serve web` itself. If the cause is that the dev server optimizes its dependencies again while the first tests load the page, load the page once in the global setup and wait until it is stable, or fix the list of the dependencies in the configuration of the dev server, so that the tests keep their limits for what they test. If the failure cannot be reproduced, the pull request says what was tried and gives the entry a new trigger; it does not resolve it.

## Hand-over to the fixing session

The security findings that were reported to the maintainer are fixed first and before other work (AGENTS.md, "Questions"); they are not part of this hand-over. The pull request of this report is merged before the pull requests below, because they work from it. The pull requests do not depend on each other, except that pull requests 3 and 7 follow the sentences of pull request 1.

| Pull request | Fixes | Content | Markers in the description |
|---|---|---|---|
| 1 | 001/PH5-3, 001/PH5-5, the sentence of 001/PH5-2, and the change of the spec for TODO-14 | `quickstart.md`: the command that reads `audit_record` and `collection_run`, and the wording of step 2 of V3; repository-conventions.md "Incident": the limit of the run number, and what happens to a stored incident whose issue GitHub no longer returns; data-model.md: what each count of `collection_run.item_counts` means, the write strategy for such an incident, and whether a stored deployment stays when GitHub no longer lists its run | `Fixes-change: #127` for 001/PH5-5, open to judgement |
| 2 | 001/PH5-1 | The failure path of the start closes the application or ends the process; the TSDoc; a case in `start.integration.spec.ts` | `Fixes-change: #138` |
| 3 | 001/PH5-2 | The counts of the last seeded run as the collector would record them, with `base.spec.ts`, the README of the golden dataset, and `us3-maintainer-page.spec.ts` | `Fixes-change: #167`, open to judgement |
| 4 | 001/PH5-4 | A `timezoneId` that is not UTC for both projects of `playwright.config.ts` | `Fixes-change: #152` |
| 5 | 001/PH5-6 | The test case for the ID of a phase review finding | `Fixes-change: #125`, open to judgement |
| 6 | 001/PH5-7 | The direction that the maintainer chooses. A change of AGENTS.md is approved by the maintainer on GitHub like every change of that file | none |
| 7 | TODO-14 | The collector removes a stored incident whose issue GitHub no longer returns, as pull request 1 defines it, with its tests; `offscope resolve TODO-14` | The spec ID of the requirement that pull request 1 names for the rule, if it restores or adds a behavior of the spec; no `Fixes-change:` line, because the spec did not describe the case |
| 8 | TODO-11 | The cause of the failing first end-to-end run and its fix with `offscope resolve TODO-11`, or what was tried and a new trigger (see [Entries of TODO.yaml at this checkpoint](#entries-of-todoyaml-at-this-checkpoint)) | No `Fixes-change:` line while the cause is not known |

Pull request 1 can be split in two if the maintainer wants the change of the spec for TODO-14 apart from the fixes of documents: a change of behavior is approved on its own more easily than between three corrections. The fixing session asks before it opens it.

For every pull request:

- The description names the ID of the finding or of the entry. Pull requests 1 to 6 and 8 restore no behavior that the spec describes, so each says that it implements no spec ID (AGENTS.md, "Phase review"), and it writes no text in the form of a spec ID (001/PH5-7).
- The `Fixes-change:` lines decide which changes the follow-up fix rate counts as fixed. They are the proposal of this review; the maintainer may strike a line. A problem that a task of a batch introduced gets the number of the batch pull request.
- The phase is closed, so the fixes are in no batch: each goes to `main` in a pull request of its own, which a human reviews.
- Pull request 1 is the shared pull request for documents. It changes documents of spec 001, so the human who approves it approves the sentences before pull requests 3 and 7 build on them.

- Pull requests 7 and 8 delete an entry of `TODO.yaml`; the one that merges later is rebased.
- What "GitHub no longer returns" means for TODO-14 is part of the change of the spec: an issue that was deleted answers differently from one that was transferred, and the fetch of incidents lists by label and by update time, so a stored incident that is missing from the list is not yet one that is gone.

After the pull requests of this hand-over and the fixes of the security findings are merged, the checkpoint of phase 5 has no open item of this review.

## Claims of the phase 5 checkpoint

The checkpoint line of tasks.md: "quickstart.md V3 passes. With credentials in `.env`, quickstart.md V6 can be run against the real repository once T111 has created the deploy workflow."

"CI" below is the run of the workflow "CI" on the reviewed commit, run 51021242416 (push to main): it passed. The workflow "Security" passed on the same commit (run 51021242319). "Locally" is a run of this review on the reviewed commit, with only an uncommitted line of the maintainer in `nx.json` in the working tree: `pnpm nx run-many -t lint typecheck test --skip-nx-cache` (20 tasks, all passed) and `pnpm nx e2e web-e2e --skip-nx-cache` (22 tests, all passed). "By hand" is a walk in a Chromium browser and with `curl` against `pnpm nx serve api` and `pnpm nx serve web`, started by the review with the collector switched off.

| Claim | Holds | Evidence and limits |
|---|---|---|
| V3, step 1: "last updated" equals the completion time of the seeded successful run (`001/US3-AS1`) | yes | CI and locally: `us3-as1-last-updated.spec.ts`. By hand: `base` loaded at 09:29:17 UTC; the header shows "Last updated: Dec 22, 2026, 09:29 UTC", the `datetime` attribute and `meta.asOf` hold the exact time, and `collection_run` holds the same time for the last successful run. No warning is shown. Limit: 001/PH5-4. |
| V3, step 2: with `--variant=stale` and a reload, the same data and a visible staleness warning (`001/US3-AS2`, SC-004) | yes | CI and locally: `us3-as2-staleness-warning.spec.ts` and `us3-as2-source-unavailable.integration.spec.ts`. By hand, as the head of the validation scenarios says (a reload more than 60 seconds after the page last loaded its data): the response came from the network, the time is "Dec 21, 2026, 09:29 UTC", the twelve metric cards show the values of `base` (34.5 h for 18 changes, 3.3 per week, 28 h, 35.7%, 36.4%, …), and the warning "the data is out of date. The last successful collection is older than twice the refresh interval of 60 min." is shown with `role="alert"`. The fix of 001/PH4-1 is in place and the step works as written. Limit: the wording "the same data" (001/PH5-3). |
| V3, step 3: the `POST` without a session gets `401`, and a new audit record `admin.access`, `anonymous`, `refused` (`001/US3-AS4`, SC-007) | yes | CI and locally: `us3-as4-refused-attempt.integration.spec.ts`. By hand: `401` with `Cache-Control: no-store` and the error shape of the contract; one new row `admin.access`, `anonymous`, `refused`, `no_session`; no new row in `collection_run`. Limit: the document gives no command that reads the record (001/PH5-3). |
| V3, step 4: `pnpm nx test api -- collector admin auth` passes with the tests named `001/US3-AS3` and `001/US3-AS4` and the checks for SC-005 and FR-020 | yes | Locally, with `--reporter=verbose` added to see the names: 30 files, 513 tests, all passed, among them `001/US3-AS3 records a manual refresh started by the maintainer`, `001/US3-AS4 refuses and records administrative attempts without a session`, "leaves every table and every dashboard value unchanged over three runs (SC-005)", and the three tests of failing collection (FR-020, FR-023, SC-006). The integration tests use a database of their own: the content of the development database was the same before and after. |
| V6 can be run against the real repository once T111 has created the deploy workflow | not checked | The condition is not met: `.github/workflows/deploy.yml` does not exist. The maintainer ran V6 on 2026-12-22 before this review; the run failed at the list of the deploy runs, as V6 now says (TODO-21, fixed in #173; TODO-22 is open). One consequence for the run after T111: the fetch of deployments and everything after it (the artifact download, the commit sets, the write of a first real run) has not yet met the real API. |

Also by hand, beyond the steps of V3, with session tokens that the review signed with the local session secret:

- Every probed request under `/api/admin` without a session, and `POST /api/auth/logout`, got `401` and one audit record each: both lists, an invalid `limit`, an unknown path, `DELETE`, `HEAD`, `OPTIONS`, a path in upper case, and a path with a trailing slash. An expired token and a token signed with another secret got `401`.
- With a valid session: the two lists answered `200` with `no-store` and without any identity; `limit=0`, `limit=1e1`, and `limit=201` got `400` without a record; an unknown path got `404`.
- `POST` with a valid session and no `Origin`, the origin of the API port, a lookalike host, and `null` got `403` and a record `admin.access`, `refused`, `invalid_origin`. With the right `Origin` the refresh got `503` and a record `collection.trigger`, `refused`, `collector_disabled`, and the logout got `204`, a cleared cookie, and a record `auth.logout`.
- `GET /api/auth/login` set `__Host-oauth-state` with `HttpOnly`, `Secure`, `SameSite=Lax`, and 10 minutes, and redirected to GitHub with the client ID, the callback URL, and the state only. A callback without the cookie went to `/admin?error=access_denied`, where the page shows "Access denied" as an alert and the sign-in link, and wrote a record `auth.login`, `refused`, `invalid_state`.
- The maintainer page without a session shows the heading, one sentence, and the link "Sign in with GitHub". The page with a session was not opened by hand; T105 covers it and passed.

### The fixes of the review of phase 4

- All eight pull requests of the hand-over are merged (#114 to #121), each with the `Fixes-change:` line that the report proposed, where it proposed one. #114 found its pull request itself (`#5`). #120 has a second line, `Fixes-change: #30`, that the hand-over did not name and that its description does not explain; the maintainer may want to check it, because it counts #30 as a change that needed a fix.
- 001/PH4-1: the paragraph at the head of the validation scenarios is in place, and both steps that reload point to it. Step 2 of V3 was walked as written.
- The texts for TODO-8 are in the entry. TODO-3 is resolved (#146).

### The pull requests of the phase as data

The dashboard measures these pull requests, so their markers were checked for all 64 with read-only `gh` calls and `git log`:

- **AI review before the approval.** Every pull request into `main` has an AI review with one valid result block on its final head commit, and the maintainer merged every one after that review. For 45 of 46 the approval came after the review and on the same commit. The exception is #172: the approval of the head commit came 83 seconds before the AI review of that commit, which then had no finding. No agent account approved anything.
- **Findings.** 118 AI reviews raised 55 findings (13 medium, 42 low): 50 on pull requests into `main` and 5 on task pull requests. Every one is fixed or answered: 43 in the thread of the inline comment, 10 in the conversation with the ID of the finding, and 2 (PR134-R1-1 and PR156-R1-1) by a commit that names the ID, without a written answer. No finding was raised again.
- **Findings without an inline comment: 12.** Five name a line that does not exist in the file (PR127-R1-1, PR134-R1-1, PR137-R1-1, PR144-R2-1, PR156-R1-1), one a line outside the diff, five a path without a line, and one no path. The collector stores a finding with a path and a line as attached to a line also when the line does not exist, as data-model.md says; this is the point that the review of phase 4 asked this review to check.
- **Human findings.** The maintainer requested changes four times (#135, #137, #158, #167; five inline comments), each time on a commit that the AI reviewer had reviewed before with no finding. The review on #167 was dismissed 99 seconds later, so the collector reads four escaped findings on three changes and none on #167, although the defect was real and was fixed in #170 and #171. research.md R18 names this limitation.
- **Two reviews of one commit.** #147 has two AI reviews of its head commit, because the answer to PR147-R7-1 was an edit of the description. The collector reads the later one, so that finding is not counted: over `main` it reads 94 rounds and 49 findings, against 95 reviews and 50 findings.
- **Merge conditions of the task pull requests.** For all 18: the nine checks passed on the head commit before the merge, the latest AI review of the head had no finding and came after the last answer, no file that configures a gate changed, and the agent account merged with a merge commit and without an approval. Every first-parent commit of both batch branches is the merge of a task pull request. #168 had four reviews: the third raised a finding, and the fourth came after the maintainer allowed one more. The only record of that permission is the description of #167, which the agent wrote; merge condition 4 asks for no comment of the maintainer, unlike condition 3.
- **Trailers.** All 107 commits that are not merge commits have the trailer: 73 with `workflow=v2` and 34 with `workflow=v3`. The first `v3` commit is that of T091. The seven commits of #147, the pull request that put `v3` in force, carry `v2`, so the collector stores #147 as a change of `v2`.
- **Descriptions.** Every task pull request names a spec ID, and each one checked its own box in tasks.md. The two batch pull requests hold what AGENTS.md asks for, and their spec IDs equal those of their task pull requests. The agent account opened all 64. Three descriptions that say they implement no spec ID contain one (001/PH5-7).

## Notes on the method

How the review was done: the review session read the rules and the design documents of the phase and the earlier reports, read the guard, the sign-in, the session, the maintainer endpoints, and the collection run itself, ran the gates and the end-to-end tests, and walked V3 by hand. Five readers with a fresh context each (subagents of the session) read one area in parallel: the parsers of untrusted text, the collector pipeline, the sign-in with the guard and the audit records, the web pages with the end-to-end tests and the documents, and the pull requests as data. Each reader got the rules, no hypothesis, and the instruction to change no file and to keep a weakness out of every public place. The review session checked every candidate in the code before it became a finding, and ran the probe again where a reader had run one. The skills `/code-review` and `/security-review` were not used: `/security-review` reads the pending changes of a branch, and the phase is on main.

What produced findings:

- **Asking who can deliver the input of a parser**, not only what the parser does with it. The parsers follow their contracts sentence by sentence; the private findings came from following their input back to its source and from hostile input that was run against the real source files.
- **Setting the seed next to the code that writes the same table in production.** 001/PH5-2.
- **Asking for each step of V3 which command of the document shows the expected result.** 001/PH5-3.
- **Asking of a test whether it would fail on the runner of CI if the code were wrong.** 001/PH5-4.
- **Running the failure of a start instead of reading it.** 001/PH5-1.
- **Reading the descriptions of the pull requests as the collector reads them.** 001/PH5-7.

What produced nothing:

- data-model.md "Write strategy of a collection run", plan.md "Collection run", research.md R2, R13, R17, R18, and R19, ADR-0001, and the "Consumer behavior" sections of the three contracts, sentence by sentence against the fetchers, the writers, and the run service.
- The failure paths of the run: an abort during the fetch, between two statements, and inside one; a lost lock; a commit after the lock was lost; a failing record of the failure. No path changes facts without a succeeded run, and none keeps the lock.
- What reaches the log and `error_summary` (FR-023): every `catch` and every logger call with the error shapes of octokit, `pg`, and Zod.
- The constraints of the three migrations against everything the fetchers and the parsers can produce.
- contracts/dashboard-api.md "Authentication", "Maintainer endpoints", and "Audit records that cannot be stored", sentence by sentence, with ADR-0002 and research.md R1; the routing of Express for paths that try to pass the guard; the verification of the session token with tokens that try to pass it.
- T089, T090, T101, T103, and T104 clause by clause against their assertions: each proves what its task says.
- The three states of the freshness display, every answer of the API on the maintainer page, and FR-026 on both pages.
- The diffs of the workflows, `CODEOWNERS`, `eslint.config.mjs`, `package.json`, and `nx.json`: no gate was weakened; the trigger is `pull_request`, the permissions are read-only, the actions are pinned, and the branch names reach the script through the environment.

Considered and not reported, with the reason:

- The answer `503` of the manual refresh carries the generic message "Service Unavailable", not the text of the controller. The error filter writes generic messages for `5xx`, and the page decides by the status.
- After a `202` the page loads the list of runs once, so the new run stays "Running" until the page is loaded again; after a `409` the list is not loaded again. No requirement asks for more.
- Both routes have the document title "Delivery metrics", and neither page links to the other. The sign-out button is a known open idea.
- No test sends the `POST` of the page through the real guard: T105 presses no button by design, and the unit tests replace the HTTP layer. By reading, a same-origin `fetch` carries the cookie and the `Origin` that the guard expects; the production checks 4 and 5 of quickstart.md are the first proof.
- A request that would get `409` or `503` gets `500` when its audit record cannot be stored. The contract does not name the case; the maintainer knows it.
- A refused sign-in leaves a session cookie that is still valid in place. The contract says that no session is set, not that one is ended.
- The tasks T095 and T097 describe less than what was built after #169 (`cookie-parser` in the shared configuration, the `Origin` rule for every method but `GET` and `HEAD`). The contract is the source, and the tasks are closed.
- The workflow version of a trailer must end at white space, `;`, or the end of the line, and a line separator of Unicode in a trailer line makes it no trailer. Both only let an author drop the marker of their own commit.
- A deployment that is found after a later one is stored gets an empty commit set. It needs two deploy runs that finish out of order around one collection run, and research.md R17 covers the result.
- No shutdown hooks: a `SIGTERM` ends a run like a crash, which ADR-0001 accepts. The signal handling of the container belongs to phase 7.
- `COLLECT_INTERVAL_MINUTES` is not in `.env.example`. It is optional with a default, and T119 documents the variables.

For the review at the end of the next phase:

- Review `git diff 9c06b82..origin/main`.
- Phase 6 writes the producers: the deploy workflow, the incident form, and the traceability report. Read each producer next to the consumer that this phase built, and ask for each consumer which events, branches, and accounts can produce its input.
- A change of a workflow file does not come through a batch, and the credential of the agent cannot push it. Check how those pull requests were reviewed.
- Run V6 by hand once T111 is merged, and compare the first real `collection_run` with what 001/PH5-2 says about the counts.
- Check that every description that implements no spec ID contains no text in the form of one, whatever the decision on 001/PH5-7 is.
