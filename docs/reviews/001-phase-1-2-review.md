# Review of phases 1 and 2 (T001 to T025)

- **Date of the review**: 2026-12-16 (UTC)
- **Reviewed commit**: `d2b9bfb85e8b22020721618863c1235215b6efca` (`origin/main`)
- **Phase diff**: `git diff d1ad2a0..d2b9bfb` (`d1ad2a0` is the commit before T001)
- **Scope**: the code of spec 001 on main: `apps/`, `libs/`, `tools/`, `deploy/`, `.github/workflows/`, and the configuration files at the repository root.
- **Not in scope**: `specs/002-*`, the wording of the documents of spec 001, and anything that is missing because a later task adds it.
- **Rules reviewed against**: [AGENTS.md](../../AGENTS.md), the [constitution](../../.specify/memory/constitution.md), [docs/adr/](../adr/), and the documents under [specs/001-delivery-metrics/](../../specs/001-delivery-metrics/).
- **Already known, not reported again**: the open entries of `TODO.yaml` (TODO-1, TODO-2) and the minimatch Dependabot alert.

The pull requests of phases 1 and 2 (#4 to #31) were merged with a human review only. The AI review of single pull requests started with #32. This review looks at what a review of one diff cannot see: the picture across the tasks.

This review changed no file except this report. Every finding below was checked in the code at the reviewed commit.

## Summary

| ID | Title | Severity | Proposed disposition | Decision |
|---|---|---|---|---|
| 001/PH2-1 | Nothing makes a pull request wait for its AI review | medium | fix | fix |
| 001/PH2-2 | The documented list of required status checks omits the end-to-end job | low | fix | fix |
| 001/PH2-3 | A failed start is logged without the failed migration or the database error code | low | fix | fix |
| 001/PH2-4 | No test covers the start of the application in `main.ts` | low | todo | todo |
| 001/PH2-5 | The test "accepts the values of .env.example" does not read `.env.example` | low | todo | todo |
| 001/PH2-6 | The `owner/name` format is defined twice, with different patterns | low | fix | fix |
| 001/PH2-7 | The golden dataset README names the wrong first day of a window | low | fix | fix |

7 findings: 0 high, 1 medium, 6 low.

A finding ID has the form `001/PH2-7`: spec 001, the review that closes the checkpoint of phase 2, finding 7. It is not a spec ID. The review first numbered its findings R-01 to R-07, and the maintainer renamed them on 2026-12-16, because those numbers look like the decisions of research.md (R4) and would repeat in the next review. Commit messages written before the rename use the old numbers (R-07 is 001/PH2-7) and the first name of this file, `docs/reviews/phase-1-2-review.md`.

The maintainer accepted every proposed disposition on 2026-12-16. For 001/PH2-1 this covers the disposition only: whether "Submit the AI review" becomes a required status check is still open (see the fix direction of 001/PH2-1).

1 security finding reported to the maintainer.

## Findings

### 001/PH2-1: Nothing makes a pull request wait for its AI review

- **Severity**: medium
- **Location**: `.github/workflows/ai-review.yml:22-31` (the list "A human must set up the following"); `.github/workflows/security.yml:10-13` (the documented required status checks)
- **Introduced by**: #32 (T025)
- **Violates**: [tasks.md](../../specs/001-delivery-metrics/tasks.md) "Slice rules": "Every pull request gets an AI review in CI before the human review. [...] Its findings are fixed or answered with a written reason before a human approves"; constitution, "Development Workflow and Quality Gates", step 3 (AI review → agent fixes findings → human review → merge) and the "done" item "AI review findings are fixed or answered with a written reason".
- **Finding**: The jobs of the AI review workflow ("AI review", "Submit the AI review") are not required status checks on main, and neither workflow header asks a human to make them required. A pull request can therefore be approved and merged before its review exists, or after the review job failed. This already happened once: pull request #34 was approved at 14:05:35 UTC on 2026-12-15, the AI review was submitted at 14:05:49 UTC, and the merge followed at 14:06:34 UTC. The approval came before the findings could be read. From phase 3 on, every user story pull request feeds the AI workflow metrics; a change that is merged before its review arrives is counted as a "change without an AI review", and a finding that arrives after the approval is never fixed or answered.
- **How to verify**:
  - `gh api repos/regoczy/ai-native-sdlc/branches/main/protection --jq '.required_status_checks.contexts'` lists six jobs; none belongs to the AI review workflow.
  - `gh api repos/regoczy/ai-native-sdlc/pulls/34/reviews --jq '.[] | [.user.type, .state, .submitted_at] | @tsv'` shows the approval 14 seconds before the review of the bot.
  - Read the two header comments named under "Location": the AI review jobs are not mentioned as required checks.
- **Proposed disposition**: fix. Phase 3 is the first phase whose pull requests count for the AI workflow metrics. The repository setting itself is a decision and an action of the maintainer (AGENTS.md, "What only a human does"); the other session can only change the header comments.
- **Fix direction**: Decide whether "Submit the AI review" becomes a required status check. A skipped job (fork, bot) reports as passed for a required check, so Dependabot pull requests stay mergeable; an outage of the review then blocks merges, which is the intended reading of the slice rule. Whatever the decision, state it in the header of `ai-review.yml` next to the other human setup steps.

### 001/PH2-2: The documented list of required status checks omits the end-to-end job

- **Severity**: low
- **Location**: `.github/workflows/security.yml:10-13`
- **Introduced by**: #29 (T023 added the job `End-to-end tests` to `ci.yml` and did not update the header that T008 wrote in #11)
- **Violates**: tasks.md T008: "The header comment of the file lists what a human must set up: [...] the jobs of this workflow and of `ci.yml` as required status checks on main, so that no pull request can be merged with a failing gate (Principle V)"; constitution Principle V names end-to-end tests as a CI gate.
- **Finding**: The comment names "the job of ci.yml (\"Lint, type check, test\")". Since T023, `ci.yml` has a second job, "End-to-end tests" (`.github/workflows/ci.yml:67-68`). The live branch protection already requires it, so the gate works today. The written setup is what a person follows who rebuilds the settings or copies the kit, and that person would leave the end-to-end gate optional.
- **How to verify**: `grep -n "name:" .github/workflows/ci.yml` shows two job names; `sed -n 6,16p .github/workflows/security.yml` shows that the header names one of them.
- **Proposed disposition**: fix. It is a one-line change to a comment, and the repository is a reference kit whose setup instructions are part of the deliverable.
- **Fix direction**: Name both jobs of `ci.yml` in the header, or say "every job of ci.yml" so that the comment does not go stale with the next job (T108 and T114 add more).

### 001/PH2-3: A failed start is logged without the failed migration or the database error code

- **Severity**: low
- **Location**: `apps/api/src/main.ts:26-37`; `apps/api/src/http/logger.ts:62-78`; `apps/api/src/db/migrate.ts:79-87`; compare `apps/api/src/db/migrate-cli.ts:26-37`
- **Introduced by**: #20 (T014), in combination with #15 (T010)
- **Violates**: Consistency between T010 and T014 (review item "different error handling for the same pattern"). The TSDoc of `toLoggableError` promises "the class of the error, its code" with the examples `ECONNREFUSED` and `28P01`; `error.filter.ts:19-21` keeps a message "which the API itself writes". Neither holds for a failed start.
- **Finding**: `migrateToLatest` wraps every failure in a `MigrationError` whose message the API writes itself ("Database migration 0002_x failed") and whose `cause` is the error of the database driver. `main.ts` logs a failed start through `toLoggableError`, which drops every message and reads `code` only from the top-level error. The record of a failed start is therefore always `The application failed to start: MigrationError` plus stack frames of `migrate.ts`: an unreachable database, a wrong password, and a broken migration look the same, and the name of the failed migration is lost. The command `api:migrate` handles the same error the opposite way and prints `error.message` and `error.cause.message`. One of the two is wrong: either the driver message can hold a credential (then `migrate-cli.ts` and `tools/seed/src/load-cli.ts:27-31` print it), or it cannot (then the API drops what an operator needs). FR-023 is not broken by the API; the cost is a production start failure that cannot be diagnosed from the log.
- **How to verify**: Read `toLoggableError` (`logger.ts:62-78`): it never reads `error.cause`. In a unit test or a REPL: `toLoggableError(new MigrationError('Database migration 0002_x failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) }))` returns the summary `MigrationError`. The existing test "adds a machine-readable code" (`logger.spec.ts:82-90`) covers a top-level code only.
- **Proposed disposition**: fix. It is a bug: the helper does not do what its own documentation says for the one error that a failed start produces. Nothing breaks before the first production start, but a `bug` entry must not outlive its phase (AGENTS.md, "Out-of-scope findings"), so parking it in `TODO.yaml` would only move the same work to the same checkpoint.
- **Fix direction**: Let the loggable summary follow the `cause` chain for class and code, and keep the message of the errors the API defines itself (`MigrationError`, `ConfigError`). Then give the two command-line entry points the same rule as the API.

### 001/PH2-4: No test covers the start of the application in `main.ts`

- **Severity**: low
- **Location**: `apps/api/src/main.ts:11-38`
- **Introduced by**: #15 (T010) and #20 (T014)
- **Violates**: AGENTS.md "Tests travel with the code"; tasks.md T010: "a migration runner that runs at application start before the HTTP server".
- **Finding**: No spec file imports `main.ts`. Three behaviors exist only there and are unproven: the migrations run before `app.listen`; a failed migration stops the start; the failed start is logged as one JSON record without the error message, and the process ends with exit code 1. The end-to-end job does not prove the first one either: `apps/web-e2e/src/global-setup.ts:13-16` runs `api:migrate` itself, so the suite stays green if `main.ts` stops migrating. Phase 5 adds the scheduler to the same start order (research.md R20: "before the HTTP server and the scheduler"), on a sequence that no test holds in place.
- **How to verify**: `grep -rn "main'" apps/api/src --include=*.spec.ts` finds nothing. Remove the `migrateToLatest` call from `main.ts` locally and run `pnpm nx run-many -t lint typecheck test` and `pnpm nx e2e web-e2e`: both still pass.
- **Proposed disposition**: todo. It is a missing test, not wrong behavior, and phase 3 does not touch the start order. Trigger: T087 or T088, whichever first touches the start order. The fix of 001/PH2-3 changes `logger.ts` and does not need this test.
- **Fix direction**: Move the body of `bootstrap` into an exported function that takes the module and the port, and add an integration test with the test database helper: the schema exists when the server answers, and a failing migration rejects before the server listens.

### 001/PH2-5: The test "accepts the values of .env.example" does not read `.env.example`

- **Severity**: low
- **Location**: `apps/api/src/config/config.spec.ts:39-50`
- **Introduced by**: #14 (T009); the drift came with #30 (development database port)
- **Violates**: Review item "tests that do not prove what their name claims"; tasks.md T006 (`.env.example` holds the local values of quickstart.md "Setup").
- **Finding**: The test passes a hand-written copy of the values to `parseConfig`. The copy already differs from the file: the test uses port `5432`, `.env.example:11` uses `55432` since #30. The test would stay green if `.env.example` got a value that `parseConfig` rejects, which is the case its name describes. The comment in `.github/workflows/ci.yml:89` ("The local values of .env.example") has the same drift. T072 and T093 extend both `.env.example` and the configuration; a new variable that the example file misses or misspells would not be caught.
- **How to verify**: Compare `config.spec.ts:43` with `.env.example:11`. Change `APP_ENV=development` to `APP_ENV=dev` in `.env.example` locally and run `pnpm nx test api`: the test still passes.
- **Proposed disposition**: todo. Trigger: T072, the next task that changes `.env.example` and `config.ts` together.
- **Fix direction**: Read and parse `.env.example` in the test and pass the result to `parseConfig`, or rename the test to what it checks.

### 001/PH2-6: The `owner/name` format is defined twice, with different patterns

- **Severity**: low
- **Location**: `apps/api/src/config/config.ts:9-10`; `libs/contracts/src/lib/dashboard/metric.ts:83-88`
- **Introduced by**: #14 (T009) and #24 (T018)
- **Violates**: AGENTS.md "Code conventions": "`libs/contracts` is the single source of every format that crosses a boundary. Import its Zod schemas; do not define a second version of a format."
- **Finding**: `GITHUB_REPOSITORY` is validated in the configuration with `^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$`, and the same value is validated again as `meta.repository` of the dashboard response with `^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$`. Today the first pattern accepts a subset of the second, so every configured value passes the response schema and nothing fails. The two definitions can drift apart with the next edit of either, and T036 is the task that sends the configured value through the response schema.
- **How to verify**: Read the two locations. `'a_b/name'` matches the pattern of `metric.ts` and not the one of `config.ts`.
- **Proposed disposition**: fix. Phase 3 builds on it: T036 builds `meta` from the configuration and validates the response with the schema of `libs/contracts`. No accepted value is rejected today, so T036 would not fail; the fix belongs in a small pull request of its own before T036, because the pull request of T036 must not carry an unrelated change.
- **Fix direction**: Export one repository name schema from `libs/contracts` and use it in both places.

### 001/PH2-7: The golden dataset README names the wrong first day of a window

- **Severity**: low
- **Location**: `tools/seed/golden/README.md:29-30`; `tools/seed/golden/base.spec.ts:79-93` (test titles)
- **Introduced by**: #26 (T020)
- **Violates**: [research.md R4](../../specs/001-delivery-metrics/research.md#r4-time-zone-trend-buckets-insufficient-data): "A window of N days covers the N UTC calendar days that end with the day of `asOf`".
- **Finding**: The README says that no fact lies "on day -7, -30, or -90, the first day of the 7-, 30-, and 90-day windows", and the tests "puts no timestamp on the load day or on the first day of a window" and "ends no observation period on the load day or on the first day of a window" repeat it. By R4 the 7-day window covers days -6 to 0, so its first day is -6 (and -29, -89 for the other windows). Days -7, -30, and -90 are the last days outside the windows. The dataset itself is right: it has facts on day -6 (change #126, `deploy-69`, incident #147), the tables of the README count them in the 7-day window, and `tools/seed/golden/variants.spec.ts:29` uses `offset > -days`. Only the sentence and the two test titles are wrong. T026 implements the windows and T044 calculates the expected values by hand from this README; a reader who takes the sentence literally builds an 8-day window with 8 daily buckets. The sample sizes would still match, because days -7, -30, and -90 are empty, so the error would show up late, in the trend buckets.
- **How to verify**: Read `README.md:29-30` next to research.md R4. In `base.ts`, change #126 is merged at `[-6, '08:00']` and the README table "Changes and windows" lists #126 in the 7-day window.
- **Proposed disposition**: fix. Phase 3 builds on this document (T026, T044), and the fix is a sentence and two test titles.
- **Fix direction**: Describe days -7, -30, and -90 (and the merge days -14, -21, -44, -104) as a safety margin: the day before the first day of each window, kept empty so that the values also hold for a reader who counts the window from `asOf` minus N days. State the first days by R4 once.

## Claims of the phase 2 checkpoint

The checkpoint line of tasks.md: "`pnpm nx run-many -t lint typecheck test` passes, `pnpm nx run seed:load` fills a local database, CI and the security scans run on every pull request, and every pull request revision receives an AI review with a result block."

| Claim | Holds | Evidence and limits |
|---|---|---|
| `pnpm nx run-many -t lint typecheck test` passes | yes | The CI run on the reviewed commit passed: workflow "CI", job "Lint, type check, test", run 49676761840 (push to main). Not run again locally in this review. TODO-1 (one unexplained red `api:test` run) stays open. |
| `pnpm nx run seed:load` fills a local database | yes | `tools/seed/src/load.integration.spec.ts` loads `base` into a migrated database and compares every row. The job "End-to-end tests" of the same CI run executed `api:migrate` and `seed:load` through `apps/web-e2e/src/global-setup.ts` and passed. Not run by hand against the Compose database in this review. |
| CI and the security scans run on every pull request | yes | `ci.yml` and `security.yml` trigger on `pull_request` without path or branch filters. The branch protection of main requires all six jobs and applies to administrators. Every action is pinned to a full commit SHA, and each of the seven SHAs is the commit of the release that its comment names (checked against the tags at GitHub). Limit: 001/PH2-2 (the documented setup omits the end-to-end job). |
| Every pull request revision receives an AI review with a result block | in practice yes, not guaranteed | Pull requests #33 to #36: every pushed head commit has one review of the AI reviewer App, with the event `COMMENT` and exactly one result block. #32 has it on its final revision; the run on its earlier revision failed before the setup was complete. Limits: nothing makes a merge wait for the review (001/PH2-1). By design there is no review for pull requests from forks and from bots. `concurrency` with `cancel-in-progress` cancels the review of a revision when a newer one is pushed, so a revision that is superseded within about a minute gets no review of its own; that agrees with T025 ("on the latest commit") but not with the word "every" of the checkpoint. |

## Notes on the method

How the review was done: one session read the rules and the design documents first (constitution, AGENTS.md, data-model.md, contracts/, research.md, quickstart.md, plan.md), then all non-generated source files of the phase diff task by task, then the tests. Candidates were checked in the code, in the framework source under `node_modules`, or against the live repository with read-only `gh` calls. The skills `/code-review` and `/security-review` were not used; one subagent looked up documentation for the security finding.

What produced findings:

- **Comparing two tasks that touch the same thing.** 001/PH2-2 (T008 and T023), 001/PH2-3 (T010 and T014), 001/PH2-5 (T009 and the port change), and 001/PH2-6 (T009 and T018) are all of this kind. None is visible in a single diff.
- **Comparing the documented setup with the live settings.** The header comments say what a human must configure; `gh api .../branches/main/protection` and the review lists of #32 to #36 showed where the two differ (001/PH2-1, 001/PH2-2).
- **Asking "would this test fail if the code were wrong?"** for tests whose title names a file or a start sequence (001/PH2-4, 001/PH2-5).
- **Recalculating a documented example against the design rule** (001/PH2-7). The tables of the golden dataset README were recalculated by hand against `base.ts`; all of them are correct, and only the sentence about the window was wrong.

What produced noise or nothing:

- Reading the three migration tests and the contract schemas field by field against data-model.md and contracts/: no deviation. These tasks name their source document field by field, and it shows.
- Small duplicated helpers (`DAY_MS`, `dayOffset`, `createDb` and `connect`): the last one is required by the type-only import rule of T022, the others are not worth a change.
- A suspected bug that the framework source disproved: an oversized request body does not become a 500, because NestJS 12 maps `http-errors` to an `HttpException` before the filter runs. Checking the dependency source before writing a finding saved a false report.

Considered and not reported, with the reason:

- Finding titles are escaped for HTML but not for Markdown in the visible review body (`tools/repo-ci/src/ai-review-body/ai-review-body.ts:216-222`), so a title can hold a link or an `@mention`. The contract forbids only HTML rendering, and the effect is limited to the review comment.
- Prettier is installed and the tree is formatted (`pnpm exec prettier --check .` passes), but CI does not check it. No task promised that gate.
- The type-level tests of `libs/metrics` (`expectTypeOf`, `@ts-expect-error`) are proven by the `typecheck` target, not by `test`. The files say so.
- The Playwright project `variants` has no test yet. The first one arrives with T070 or T102; that pull request is the place to see that the tag, the serial order, and the reload of the variant work.

For the review at the end of the next phase:

- Run it before the checkpoint is declared passed, and review `git diff <last reviewed SHA>..origin/main`; this report gives `d2b9bfb` as the starting point.
- Give the reviewer the map of pull request to task up front (`git log --first-parent` gives it); "Introduced by" then costs nothing.
- Spend the time on pairs of tasks that share a file, a format, or a setup step, and on tests whose title names something outside the test. Skip the field-by-field comparison with data-model.md unless a migration changed.
- Phase 3 adds calculations with hand-calculated expectations. Recalculate a sample of the expected values independently; do not derive them from the code under review.
- Start each claim of the checkpoint from its evidence (a CI run on the reviewed commit, a command output), and write down what was not run.
