---

description: "Task list for spec 001: Delivery and AI-Workflow Metrics Dashboard"
---

# Tasks: Delivery and AI-Workflow Metrics Dashboard

**Input**: Design documents from `/specs/001-delivery-metrics/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Requested. Every acceptance scenario has its own test task, and the test name contains the scenario ID (for example `001/US1-AS3`). See the [scenario test map](#scenario-test-map).

**Organization**: Tasks follow the phases A to G of [plan.md](./plan.md#implementation-phasing). User Story 4 is the last phase and is optional.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel with other tasks of the same phase (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to (US1 to US4). Tasks of the foundation, workflow producer, and release phases have no story label.
- Every description names the files the task creates or changes.

## Slice rules

These rules apply to every task:

- **One task is one small pull request** (Principle II). The pull request description references the spec IDs the task names, in the form `001/US1` or `001/FR-003`, and carries the AI-assistance marker.
- **From T091 on, a task belongs to a batch** ([ADR-0010](../../docs/adr/0010-batch-level-human-review.md)). The pull request of the task goes into the branch of its batch and merges there on the CI gates and the AI review alone. The batch reaches `main` in one pull request, which a human reviews, approves, and merges. The section [Batches](#batches) names the batches. A task that is in no batch goes to `main` in a pull request of its own, which a human reviews, as T001 to T090 did and as T130 to T132 do.
- **Unit tests travel with the code.** A task that adds code also adds the unit or integration tests for that code in the same pull request.
- **Scenario tests come right after the code they prove.** Every pull request must pass the CI gates (Principle V), so a failing test cannot be merged ahead of its implementation. The scenario test tasks therefore sit at the end of each story phase. This replaces the "write tests first" order of the task template. A batch holds the scenario tests of the code it adds, so the human who reviews the batch sees the code together with its proof.
- **Every pull request gets an AI review in CI before it is merged.** The AI review workflow (T025) submits one GitHub review with a result block on every revision. Its findings are fixed or answered with a written reason before a human approves a pull request into `main`, and before the pull request of a task merges into the branch of its batch (constitution, "Development Workflow and Quality Gates"). A review run locally in an agent session does not replace it: only the GitHub review counts as a review round for the metrics. The dashboard counts the rounds of pull requests into `main` only, so the rounds on the pull request of a task in a batch are not counted (ADR-0010, "Consequences"). Pull requests merged before T025 exists are counted by the dashboard as "changes without an AI review".
- **Every pull request passes the security scans before it is merged.** The security scan workflow (T008) checks new dependencies, secrets, and the code on every pull request. It is a CI gate like lint and tests (Principles IV and V). The pull requests of T001 to T008 are merged before this gate exists; T008 scans the whole repository and its history for secrets and code problems, and Dependabot alerts cover the dependencies added before it.
- **A skipped test covers nothing.** Do not merge a scenario test as skipped or `fixme`.
- **Design documents are the source.** Tasks point to the design documents instead of repeating them. Field rules come from [data-model.md](./data-model.md); formats come from [contracts/](./contracts/).

## Batches

From T091 on, the tasks reach `main` in batches ([ADR-0010](../../docs/adr/0010-batch-level-human-review.md)). A batch is a set of tasks that one pull request brings to `main`. It is not a user story: User Story 3 reaches `main` in the pull requests of T072 to T090 and in the first two batches below, and the tasks of the other two batches belong to no user story.

| Batch | Branch | Tasks, in this order | Content |
|---|---|---|---|
| Freshness | `batch/001-us3-freshness` | T091, T100, T101, T102 | The freshness display and the staleness warning, with the tests of `001/US3-AS1` and `001/US3-AS2` |
| Maintainer | `batch/001-us3-maintainer` | T092, T093, T094, T095, T096, T097, T098, T099, T103, T104, T105 | The sign-in, the session, the guard, the manual refresh, the audit records, and the maintainer page, with the tests of `001/US3-AS3` and `001/US3-AS4` and the test of the page |
| Producer commands | `batch/001-producer-commands` | T106, T107, T109, T110 | The commands of `tools/repo-ci` that the workflows of phase 6 run: the scenario extraction and the traceability report, the deployment record, and the deploy input check, with their unit tests |
| Release packaging | `batch/001-release-packaging` | T115, T116, T117, T119 | The application as it runs in production: the API that serves the page, with its tests, the image, the Compose stack, and the production setup guide |

- **The tasks of a batch run one after the other**, in the order of the table, also those marked [P]. The order of the table keeps the dependencies of [Order within the phases](#order-within-the-phases).
- **The freshness batch runs first.** It is the smaller one, and it is the first batch of workflow `v3`.
- **Phase 5 keeps its phase review.** More than one pull request into `main` closes its checkpoint: the pull requests of T072 to T090 and the two batches of User Story 3 (ADR-0010, "Phase review").
- **T130, T131, and T132 are in no batch.** Each brings code that is on `main` to a change of the spec that went to `main` in a pull request of its own, so it goes to `main` in a pull request of its own too. They were added to their phases after the reviews of those phases.
- **Five tasks of phase 6 are in no batch: T108, T111, T112, T113, and T114.** Each changes a file under `.github/`. T108, T111, and T114 change a workflow file, and a change of a workflow file does not go into a batch. T112 and T113 add a template, and the orchestrator merges a task pull request that changes a file under `.github/` only after the maintainer has approved it, so a batch would save no human review for them ([AGENTS.md](../../AGENTS.md), "Working in a batch"). Each of the five goes to `main` in a pull request of its own.
- **The order of phase 6**: T112 and T113, then the producer commands batch, then T108 and T111, then T114. T112 and T113 need no other task; they go first so that `main` does not move for them while the batch is open. T108 runs the command of T107, and T111 runs the commands of T109 and T110, so both start after the batch pull request is merged. T114 changes the workflow file of T108 and starts after it.
- **Phase 6 keeps its phase review.** More than one pull request into `main` closes its checkpoint: the batch and the pull requests of the five tasks outside it. The producer commands batch closes no checkpoint (ADR-0010, "Phase review").
- **Three tasks of phase 7 are in no batch: T118, T120, and T121.** T118 changes a workflow file, and a change of a workflow file does not go into a batch: it goes to `main` in a pull request of its own. T120 and T121 are validation tasks. Each opens a pull request only if something must change, and that pull request goes to `main` on its own. T121 is the first deployment, which a human approves.
- **The order of phase 7**: the release packaging batch, then T118, then T120, then T121. In the batch, T119 comes last, because it describes the variables of the environment file that the Compose file of T117 reads. T118 builds the image of T116, so it starts after the batch pull request is merged. T120 validates the checkout that T121 deploys, so it runs after T118 is merged.
- **Phase 7 keeps its phase review.** More than one pull request into `main` closes its checkpoint: the batch, the pull request of T118, and the pull requests that T120 and T121 open. The release packaging batch closes no checkpoint (ADR-0010, "Phase review").
- **The tasks of phase 8 are in no batch yet.** A batch is added to the table before its first task starts. A task that stays outside a batch goes to `main` in a pull request of its own.

## Preconditions

These are not tasks of this feature. They belong to other deliverables of docs/project-brief.md and must be in place before T001:

- `AGENTS.md` exists at the repository root as the single source of agent instructions, and `CLAUDE.md` points to it (deliverable 3). The agents that implement the tasks read it, and the AI review workflow (T025) reviews every pull request against it.

## Path conventions

Nx monorepo, as defined in [plan.md](./plan.md#project-structure):

| Nx project | Path | Content |
|---|---|---|
| `api` | `apps/api/` | NestJS application: API, collector, static files |
| `web` | `apps/web/` | Angular dashboard |
| `web-e2e` | `apps/web-e2e/` | Playwright tests |
| `contracts` | `libs/contracts/` | Zod schemas |
| `metrics` | `libs/metrics/` | Pure metric calculations and definitions |
| `repo-ci` | `tools/repo-ci/` | Scripts run in GitHub Actions |
| `seed` | `tools/seed/` | Golden dataset and its loader |

Test files: unit tests are `*.spec.ts` next to the source file; integration tests are `*.integration.spec.ts`; end-to-end tests are `apps/web-e2e/src/*.spec.ts`.

---

## Phase 1: Setup (plan phase A, part 1)

**Purpose**: An empty workspace in which every project builds, lints, and tests, locally and in CI, and in which every pull request is scanned for vulnerable dependencies, secrets, and code problems.

The security scan workflow (T008) belongs to the CI/CD work of the project brief. It is scheduled here because the constitution makes the security scans a gate for every slice (Principles IV and V), so they must exist before the first pull request of phase 2.

- [X] T001 Create the Nx workspace at the repository root with pnpm and strict TypeScript: `package.json` (pinned `packageManager`, Node.js 26 in `engines`), `pnpm-workspace.yaml`, `nx.json`, `tsconfig.base.json`, `.node-version`, ESLint with the Nx module-boundary rule, Prettier, and the Nx and Node entries in `.gitignore`
- [X] T002 Scaffold the libraries `libs/contracts` (project `contracts`, depends on `zod`) and `libs/metrics` (project `metrics`, no I/O and no framework dependency; may import only `contracts`) with Vitest and `lint`, `typecheck`, and `test` targets; each exports from `src/index.ts`
- [X] T003 Scaffold `apps/api` (project `api`, NestJS) with Vitest and `unplugin-swc` (research.md R14), `lint`, `typecheck`, `test`, and `serve` targets, and `GET /api/health` answering `200` in `apps/api/src/health/health.controller.ts`
- [X] T004 Scaffold `apps/web` (project `web`, Angular with standalone components, signals, plain CSS, no UI or chart library) with a dev-server proxy from `/api` to `http://localhost:3000` in `apps/web/proxy.conf.json`, and `apps/web-e2e` (project `web-e2e`, Playwright with Chromium)
- [X] T005 Scaffold the tool projects `tools/repo-ci` (project `repo-ci`) and `tools/seed` (project `seed`) as Node TypeScript projects with Vitest and `lint`, `typecheck`, and `test` targets in `tools/repo-ci/project.json` and `tools/seed/project.json`
- [X] T006 [P] Add `deploy/compose.dev.yml` (PostgreSQL only) and `.env.example` with the local values listed in quickstart.md "Setup"; the file contains no real secret
- [X] T007 Add the CI skeleton `.github/workflows/ci.yml`: on pull requests and on pushes to main, install pnpm with npm (no Corepack) and run `pnpm nx run-many -t lint typecheck test` with a PostgreSQL service container; `permissions` read-only; every third-party action pinned to a full commit SHA
- [X] T008 [P] Add the security scan workflow `.github/workflows/security.yml` (docs/project-brief.md deliverable 5): on pull requests, `actions/dependency-review-action` fails the pull request if it adds a dependency with a known vulnerability; on pull requests and on pushes to main, gitleaks scans the full history for secrets (SC-006) and CodeQL analyzes the languages `javascript-typescript` and `actions`
  - Security (Principle IV): the trigger is `pull_request`, never `pull_request_target`; no job uses a repository secret; `permissions` are read-only, and only the CodeQL job has `security-events: write`; every third-party action is pinned to a full commit SHA
  - The header comment of the file lists what a human must set up: the dependency graph and Dependabot alerts (they cover the dependencies added before this workflow existed), and the jobs of this workflow and of `ci.yml` as required status checks on main, so that no pull request can be merged with a failing gate (Principle V)

---

## Phase 2: Foundational (plan phase A, part 2)

**Purpose**: Configuration, database schema, shared contracts, the golden dataset, and the AI review of pull requests. Every later phase builds on these.

The AI review workflow (T024, T025) belongs to the CI/CD work of the project brief. It is scheduled here because the AI workflow metrics of this feature count only changes that received an AI review, so the review must exist before the first user story pull request.

**⚠️ CRITICAL**: No user story work starts before this phase is complete.

- [X] T009 Implement environment parsing with Zod in `apps/api/src/config/config.ts` and `apps/api/src/config/config.module.ts` for `APP_ENV`, `DATABASE_URL`, `PRODUCT_NAME`, `GITHUB_REPOSITORY` (`owner/name`), `PUBLIC_BASE_URL`, `COLLECT_INTERVAL_MINUTES` (default 60), and `COLLECTOR_ENABLED`; the application fails at startup on invalid configuration, and the error names the variable but never prints its value (FR-023, research.md R6)
- [X] T010 Implement the database module in `apps/api/src/db/`: Kysely instance with `pg` (`db.module.ts`), a migration runner that runs at application start before the HTTP server (`migrate.ts`, research.md R20), the Nx target `api:migrate`, and a test helper that provides a migrated, empty database for integration tests (`testing.ts`)
- [X] T011 Add migration `apps/api/src/db/migrations/0001_deployments_incidents.ts` and the Kysely table types in `apps/api/src/db/tables.ts` for the tables `deployment`, `deployment_commit`, and `incident`
  - Columns, types, nullability, keys, checks, and indexes follow data-model.md for: `deployment.run_number`, `deployment.run_id`, `deployment.sha`, `deployment.deployed_at`, `deployment.record_status`, `deployment.type`, `deployment.resolves_incident_number`, `deployment_commit.run_number`, `deployment_commit.sha`, `incident.issue_number`, `incident.opened_at`, `incident.closed_at`, `incident.caused_by_run_number`
  - Task-specific addition: the migration test inserts one row that breaks each Validation rule of the `deployment` table and expects the database to reject it
- [X] T012 Add migration `apps/api/src/db/migrations/0002_changes_reviews.ts` and the table types in `apps/api/src/db/tables.ts` for `change`, `ai_review_round`, `review_finding`, and `change_fix_link`, and write ADR-0005 (author type only, research.md R12) in `docs/adr/0005-author-type-only.md`
  - Columns, types, nullability, keys, checks, and indexes follow data-model.md for: `change.pr_number`, `change.opened_at`, `change.merged_at`, `change.first_commit_authored_at`, `change.merge_commit_sha`, `change.author_type`, `change.ai_assisted`, `change.workflow_version`, `change.spec_refs`, `change.first_deployment_run_number`, `change.source_updated_at`, `ai_review_round.pr_number`, `ai_review_round.commit_sha`, `ai_review_round.first_submitted_at`, `ai_review_round.result_status`, `review_finding.id`, `review_finding.pr_number`, `review_finding.source`, `review_finding.commit_sha`, `review_finding.severity`, `review_finding.attached_to_line`, `review_finding.raised_at`, `change_fix_link.fixing_pr_number`, `change_fix_link.fixed_pr_number`, `change_fix_link.kind`
  - Task-specific addition: state each Validation rule as a `CHECK` constraint or a foreign key where SQL can express it; rules that need a look-up in another table's data (a finding's round must have a valid result) are enforced by the collector write step (T085)
  - Task-specific addition: a test asserts that no fact table has a column for a login, user ID, name, avatar, title, or comment text (FR-026)
- [X] T013 Add migration `apps/api/src/db/migrations/0003_traceability_operations.ts` and the table types in `apps/api/src/db/tables.ts` for `acceptance_scenario`, `traceability_snapshot`, `collection_run`, and `audit_record`
  - Columns, types, nullability, keys, checks, and indexes follow data-model.md for: `acceptance_scenario.scenario_id`, `acceptance_scenario.spec_id`, `acceptance_scenario.covering_tests`, `traceability_snapshot.id`, `traceability_snapshot.commit_sha`, `traceability_snapshot.generated_at`, `traceability_snapshot.unknown_scenario_ids`, `traceability_snapshot.report_available`, `collection_run.id`, `collection_run.trigger`, `collection_run.started_at`, `collection_run.finished_at`, `collection_run.outcome`, `collection_run.item_counts`, `collection_run.error_summary`, `audit_record.id`, `audit_record.occurred_at`, `audit_record.action`, `audit_record.actor`, `audit_record.outcome`, `audit_record.detail`
- [X] T014 Add the HTTP baseline of the API in `apps/api/src/main.ts`, `apps/api/src/http/error.filter.ts`, and `apps/api/src/http/logger.ts`: `helmet`, the error shape of contracts/dashboard-api.md "Common rules" without stack traces or upstream response bodies, and JSON logs that never contain request headers or environment values (FR-023, research.md R20)
- [X] T015 [P] Implement `aiReviewResultSchema` in `libs/contracts/src/lib/ai-review-result.ts` per contracts/ai-review-result.md "Fields", with the document's examples as valid cases and at least one invalid case per rule, and write ADR-0003 (the three workflow contracts, research.md R5) in `docs/adr/0003-workflow-contracts.md`
- [X] T016 [P] Implement `deploymentRecordSchema` in `libs/contracts/src/lib/deployment-record.ts` per contracts/deployment-record.md "Fields", including the rule that links `type` and `resolvesIncident`, with the document's examples as valid cases and invalid cases for a wrong `schemaVersion`, a missing field, and an unplanned deployment without an incident
- [X] T017 [P] Implement `traceabilityReportSchema` in `libs/contracts/src/lib/traceability-report.ts` per contracts/traceability-report.md "Fields", with the document's example as a valid case and at least one invalid case per rule
- [X] T018 [P] Implement the shared dashboard API building blocks in `libs/contracts/src/lib/dashboard/metric.ts` per contracts/dashboard-api.md: `Metric`, `TrendBucket`, `Comparison`, `Group`, `DataQualityCode`, the `meta` object, the `window` query parameter (7, 30, or 90; default 30), and the error shape
- [X] T019 [P] Define the input and definition types of the metrics library in `libs/metrics/src/lib/facts.ts` and `libs/metrics/src/lib/definition.ts`: the facts the calculations read (one type per fact table of data-model.md) and `MetricDefinition` (name, calculation, counted events, attribution rule, limitations, minimum sample size, DORA or project-specific)
  - Value sets follow data-model.md for: `change.author_type`, `ai_review_round.result_status`, `review_finding.source`, `review_finding.severity`, `change_fix_link.kind`, `deployment.record_status`, `deployment.type`
- [X] T020 Create the golden dataset `base` in `tools/seed/golden/base.ts` and describe it in `tools/seed/golden/README.md` (research.md R7): rows for every fact table and for `collection_run`, built as a function of the load day so that all dates are offsets
  - The dataset contains every display state named in research.md R7 and every expectation of quickstart.md V1 to V4, including two workflow versions of which one has fewer than 5 changes
  - The human findings cover both sides of the escape rule (data-model.md "Derived values"): an escaped finding whose fix is followed by a later AI review round, and a finding on a revision that the AI reviewer had not yet reviewed
  - Anchor every fact timestamp to UTC midnight of the load day and put no fact where its window, bucket, or observation state would depend on the time of day of the load (for example no fact on the load day and no merge exactly 14 days before it)
  - The one exception is the last successful `collection_run`: it finishes at the load time, so that `asOf` lies within the refresh interval and the data is not stale (T100)
  - The README lists every row group and the display state it is there to produce; hand-calculated metric values are added by T044, T064, and T126
- [X] T021 Add the golden dataset variants `mixed` (at least 5 changes that are not AI-assisted in both comparison metrics) and `stale` (every timestamp of `base` moved back by 24 hours, so that the last successful run is older than twice the refresh interval and all metric values equal those of `base`) in `tools/seed/golden/variants.ts`, each as a small difference to `base`, and describe them in `tools/seed/golden/README.md`
- [X] T022 Implement the seed loader in `tools/seed/src/load.ts` with the Nx target `seed:load` and the option `--variant=base|mixed|stale` (default `base`): it replaces the content of all fact tables and of `collection_run` in one transaction and refuses to run when `APP_ENV=production` (research.md R7); it may import the table types of `apps/api/src/db/tables.ts` as a type-only import, and its integration test may use the test database helper of `apps/api/src/db/testing.ts`
- [X] T023 Set up the end-to-end harness in `apps/web-e2e/playwright.config.ts`, `apps/web-e2e/src/global-setup.ts`, and `apps/web-e2e/src/support/seed.ts`, and add the `e2e` job to `.github/workflows/ci.yml`: the global setup migrates the database and loads `base`; API and web start with the collector disabled; a second Playwright project runs variant tests serially after the others, and each of those tests loads its variant first

- [X] T024 [P] Implement the AI review body command in `tools/repo-ci/src/ai-review-body/main.ts`: reads the findings of one review round as JSON from a file, validates them with `aiReviewResultSchema`, and writes the review body with exactly one hidden block per contracts/ai-review-result.md "Syntax" (an empty list if there are no findings) and the list of inline comments for findings that have a path and a line; invalid findings fail the command, so a review with an unreadable block is never submitted
- [X] T025 Add the AI review workflow `.github/workflows/ai-review.yml` (docs/project-brief.md deliverable 5, contracts/ai-review-result.md "Where it appears"): on every pull request revision, `anthropics/claude-code-action` reviews the change against `AGENTS.md` and the constitution and writes its findings as JSON; T024 builds the body; one review is submitted on the latest commit from the AI reviewer account, with the event `COMMENT` and never `APPROVE`
  - Security (Principle IV): the trigger is `pull_request`, never `pull_request_target`; pull requests from forks get no secret and no review; pull request text reaches the agent as data, not as instructions; `GITHUB_TOKEN` has read permissions only, and only the AI reviewer account can write to pull requests; every action is pinned to a full commit SHA
  - Accounts and permissions as built: the AI reviewer account is a GitHub App, and the review is written with its short-lived token, limited to "Pull requests: write". `GITHUB_TOKEN` therefore needs read permissions only. Claude runs in its own job without a shell: a step of the workflow writes the diff and the commits to files, and Claude gets the tools `Read`, `Glob`, and `Grep` only. It runs no code of the pull request; the submit job checks out the default branch in every case, also when the pull request targets another branch, and builds the body with its `repo-ci` command before the reviewer token exists (until #143: the base commit). Pull requests opened by bots are skipped like forks: their changes are left out of every metric (FR-021), and Dependabot runs cannot read the secrets of Actions
  - Audit (Principle VI): the findings file and the submitted body are uploaded as a workflow artifact
  - The header comment of the file lists the secrets and variables a human must create, including the account whose numeric ID becomes `AI_REVIEWER_ACCOUNT_ID`
  - Calling T024: `repo-ci:ai-review-body` runs with `tools/repo-ci` as its working directory, so the workflow passes absolute paths for `--input` and `--output`
  - Finding IDs: the workflow counts the AI reviews of the pull request (until #146: the reviewed commits) and passes the number, with the pull request number, to T024 in the environment variables `AI_REVIEW_ROUND` and `AI_REVIEW_PULL_REQUEST`; T024 then starts the visible text of every finding with `PR<number>-R<round>-<n>` (contracts/ai-review-result.md "Finding IDs"). The block is unchanged
  - Earlier rounds: from the second round on, the reviewer reads the earlier reviews and the answers to their findings, as data in files: the visible text of every earlier AI review, the replies in the threads of the findings that have an inline comment, and the comments in the conversation of the pull request, where a finding without an inline comment is answered (since #146; before it, only the threads). It does not raise a finding again that was fixed or answered with a reason that holds (AGENTS.md "Reviewing a pull request"). An answer is read only if the owner or a collaborator of the repository wrote it
  - Inline comments: GitHub rejects the whole review when an inline comment's line is not in the diff. The workflow then submits the review again without `comments`, so every round still gets its result block

**Checkpoint**: `pnpm nx run-many -t lint typecheck test` passes, `pnpm nx run seed:load` fills a local database, CI and the security scans run on every pull request, and every pull request revision receives an AI review with a result block.

---

## Phase 3: User Story 1 - See delivery performance at a glance (Priority: P1) 🎯 MVP (plan phase B)

**Goal**: A visitor sees the five DORA delivery metrics for the selected window, each with its sample size, trend, and definition. Runs on seeded data.

**Independent Test**: Load the golden dataset, open the dashboard, and compare the five delivery metrics and their trends with the hand-calculated values (quickstart.md V1).

### Implementation for User Story 1

Every metric task (T028 to T032) delivers three things in one file: the calculation with its trend buckets, the exported metric definition, and unit tests that compare the result with cases calculated by hand, including a sample of 0 and a sample of 1 to 4. Value, sample, and attribution follow data-model.md "Metric inputs" and plan.md "Window attribution".

- [X] T026 [P] [US1] Implement windows, trend buckets, and the status rule in `libs/metrics/src/lib/windows.ts` per research.md R4 (window of N UTC days ending with the day of `asOf`; daily buckets for 7 and 30 days; 13 weekly buckets for 90 days; `partial` and `lowSample` flags; minimum sample size 5; no value unless the status is `ok`), and write ADR-0004 (window attribution and the follow-up fix observation period, research.md R9 and R10) in `docs/adr/0004-window-attribution.md` (FR-002, FR-003, FR-005)
- [X] T027 [P] [US1] Implement the derived delivery values in `libs/metrics/src/lib/derived-delivery.ts` per data-model.md "Derived values": failed deployment, broken incident link, broken unplanned deployment link, change awaiting deployment, and the exclusion of bot changes (FR-021)
- [X] T028 [P] [US1] Implement change lead time (median, hours) in `libs/metrics/src/lib/delivery/change-lead-time.ts`; its definition states the author-date limitation from spec.md "Change lead time" (FR-001, FR-004, FR-006)
- [X] T029 [P] [US1] Implement deployment frequency (deployments per week; trend buckets are counts and never `lowSample`) in `libs/metrics/src/lib/delivery/deployment-frequency.ts` (FR-001, FR-004, FR-006)
- [X] T030 [P] [US1] Implement failed deployment recovery time (median, hours) in `libs/metrics/src/lib/delivery/failed-deployment-recovery-time.ts`, attributed by the deployment that caused the incident (FR-001, FR-004, FR-006)
- [X] T031 [P] [US1] Implement change fail rate in `libs/metrics/src/lib/delivery/change-fail-rate.ts`, including the edge case of an unplanned deployment that fails itself (FR-001, FR-004, FR-006)
- [X] T032 [P] [US1] Implement deployment rework rate in `libs/metrics/src/lib/delivery/deployment-rework-rate.ts`, with the exclusions for a deployment record that is not valid and for a broken incident link (FR-001, FR-004, FR-006)
- [X] T033 [P] [US1] Implement the first part of `DashboardResponse` in `libs/contracts/src/lib/dashboard/dashboard-response.ts` per contracts/dashboard-api.md: `meta`, `delivery`, `context` (`botChangesExcluded`, `awaitingDeployment`, `openIncidents`), and `dataQuality`; the remaining sections are defined by T058 and added to the response by T059
- [X] T034 [US1] Implement `computeDashboard` in `libs/metrics/src/lib/dashboard.ts` and the registry of definitions in `libs/metrics/src/lib/definitions.ts`: from facts, `asOf`, and the window length it returns the delivery section, the three context values of T033, and the data-quality warnings for deployment records and incident links (at most 20 references per warning); the function is pure (research.md R15)
- [X] T035 [P] [US1] Implement the facts repository in `apps/api/src/dashboard/facts.repository.ts`: reads `asOf` (data-model.md `collection_run`: latest `finished_at` of a succeeded run) and the facts of the 120 days before it with Kysely; integration test against PostgreSQL
  - Deployments are selected by `deployed_at`, with their commits
  - Changes are selected by `merged_at`, with their rounds, their findings, and the fix links that name them; an older change is also read if its first deployment is among the selected deployments or if it is still awaiting deployment
  - Incidents are selected by `opened_at`; an older incident is also read if a selected deployment caused it or was made to resolve it, or if it is still open (`closed_at` is null), so that the count of open incidents does not depend on the window
  - The scenario snapshot is read whole
- [X] T036 [US1] Implement `GET /api/v1/dashboard` in `apps/api/src/dashboard/dashboard.controller.ts`, `dashboard.service.ts`, and `dashboard.module.ts` per contracts/dashboard-api.md: `window` validation (`400`, default 30), `meta` from configuration including `asOf` and `stale`, the response before the first successful run, `ETag`, and `Cache-Control`; the integration test validates the response against the schema of T033 and sends no cookie, because the public endpoints need no sign-in (FR-001 to FR-005, FR-021, FR-027)
- [X] T037 [P] [US1] Implement the dashboard page shell in `apps/web/src/app/dashboard/dashboard.service.ts`, `apps/web/src/app/dashboard/dashboard.page.ts`, `apps/web/src/app/app.routes.ts`, and `apps/web/src/styles.css`: one request per window, signals for loading, error, and data, a header with product name and repository, and the statement that all times are UTC (research.md R16)
- [X] T038 [US1] Implement the window selector in `apps/web/src/app/dashboard/window-selector.component.ts`: 7, 30, or 90 days, default 30, kept in the query parameter `?window=` (FR-002)
- [X] T039 [P] [US1] Implement the metric card in `apps/web/src/app/metric-card/metric-card.component.ts`: value formatted by unit, sample size with what it counts, the label DORA or project-specific, "insufficient data" with the sample size and no value, and a text for `no_data` given by the caller (FR-004, FR-005)
- [X] T040 [P] [US1] Implement the trend chart in `apps/web/src/app/trend-chart/trend-chart.component.ts`: one SVG series of up to 30 buckets, low-sample buckets drawn de-emphasized, empty buckets as gaps, partial buckets marked, and the same data as a table (FR-003, research.md R16)
- [X] T041 [US1] Implement the definition panel in `apps/web/src/app/metric-card/definition-panel.component.ts`: opens in place from the metric card with one interaction and shows calculation, counted events, attribution rule, limitations, and minimum sample size from `libs/metrics` (FR-006)
- [X] T042 [US1] Implement the delivery section in `apps/web/src/app/dashboard/delivery-section.component.ts`: five metric cards with trend chart and definition panel, grouped as throughput and instability, with the `no_data` texts of contracts/dashboard-api.md "Rules": "no deployments in this period" for all five metrics when the window has no deployments, otherwise the text that names what the metric is missing; the component tests cover a window without deployments and a window with deployments but without resolved incidents (FR-001)
- [X] T043 [US1] Implement the context panel in `apps/web/src/app/dashboard/context-panel.component.ts`: the "awaiting deployment" list, the count of excluded bot changes, open incidents, and the data-quality warnings with their references as plain text (FR-021)

### Tests for User Story 1

- [X] T044 [P] [US1] Calculate the expected delivery values of the golden dataset by hand and record them in `tools/seed/golden/README.md` (with the working) and in `tools/seed/golden/expected-delivery.ts` (as constants for tests): value, sample size, and status of the five metrics for 7, 30, and 90 days, and every non-empty trend bucket; the values must not be produced by running `libs/metrics` (SC-002)
- [X] T045 [P] [US1] Add the end-to-end test `001/US1-AS1 shows the five delivery metrics with sample sizes` in `apps/web-e2e/src/us1-as1-delivery-metrics.spec.ts`: the default view shows the five metrics for 30 days, grouped as throughput and instability, each with its sample size, equal to `expected-delivery.ts`; the visitor is not signed in (FR-027)
- [X] T046 [P] [US1] Add the end-to-end test `001/US1-AS2 updates all metrics and trends for the selected window` in `apps/web-e2e/src/us1-as2-window-selection.spec.ts`: selecting 7 and 90 days changes all values and trends to the expected ones, the URL carries `?window=`, and the 90-day trend has weekly buckets
- [X] T047 [P] [US1] Add the end-to-end test `001/US1-AS3 shows a metric definition without leaving the page` in `apps/web-e2e/src/us1-as3-metric-definition.spec.ts`: one interaction on a metric shows its calculation, counted events, and limitations, and the page path does not change (supports SC-001: the test proves the single interaction, not the 30 seconds of a first-time visitor)
- [X] T048 [P] [US1] Add the end-to-end test `001/US1-AS4 flags a metric below the minimum sample size as insufficient data` in `apps/web-e2e/src/us1-as4-insufficient-data.spec.ts`: in the 7-day window, failed deployment recovery time shows "insufficient data" with its sample size and no value

**Checkpoint**: quickstart.md V1 passes on seeded data. This is the MVP.

---

## Phase 4: User Story 2 - Understand how well the AI-assisted workflow performs (Priority: P2) (plan phase C)

**Goal**: A visitor sees the AI workflow metrics, the traceability metrics, the AI-assisted share as context, and the comparison between AI-assisted and other changes or its "no comparison group available" state. Runs on seeded data.

**Independent Test**: Load the golden dataset (`base`, then `mixed`), open the AI workflow section, and compare every value with the hand-calculated values (quickstart.md V2).

### Implementation for User Story 2

Every metric task (T050 to T056) delivers the calculation, the exported definition labelled project-specific, and hand-calculated unit tests, as in phase 3.

- [X] T049 [P] [US2] Implement the derived review values in `libs/metrics/src/lib/derived-review.ts` per data-model.md "Derived values": reviewed change, incomplete AI review data, escaped finding, change followed by a fix, and change under observation
- [X] T050 [P] [US2] Implement the AI-assisted share with its count in `libs/metrics/src/lib/ai-workflow/ai-assisted-share.ts`; its definition states that contributors apply the marker (FR-007, FR-008)
- [X] T051 [P] [US2] Implement AI review findings per reviewed change with the counts by severity (`high`, `medium`, `low`, `unspecified`) in `libs/metrics/src/lib/ai-workflow/ai-review-findings.ts`; changes with incomplete AI review data are left out; its definition states the limitations of research.md R18 (FR-009)
- [X] T052 [P] [US2] Implement review–fix rounds (mean and maximum, with trend) in `libs/metrics/src/lib/ai-workflow/review-fix-rounds.ts`; its definition states the limitation of research.md R18 on a change of the AI reviewer (FR-010)
- [X] T053 [P] [US2] Implement the AI review escape rate with the number of escaped findings in `libs/metrics/src/lib/ai-workflow/ai-review-escape-rate.ts`; its definition states the rule and the limitations of research.md R18, and its unit tests include an escaped finding that is followed by a later AI review round (FR-011)
- [X] T054 [P] [US2] Implement the follow-up fix rate in `libs/metrics/src/lib/ai-workflow/follow-up-fix-rate.ts`, attributed by the end of the observation period, with the count of changes under observation and how many of them already have a fix; its definition states the 14-day lag (FR-012, research.md R10)
- [X] T055 [P] [US2] Implement the spec reference share in `libs/metrics/src/lib/traceability/spec-reference-share.ts` (FR-013)
- [X] T056 [P] [US2] Implement scenario coverage in `libs/metrics/src/lib/traceability/scenario-coverage.ts`: a snapshot without window and trend, with the snapshot's commit and time and the IDs of uncovered scenarios (FR-013, research.md R3)
- [X] T057 [US2] Implement the comparison between AI-assisted and other changes in `libs/metrics/src/lib/comparison.ts` for change lead time and follow-up fix rate: `available` only if both groups reach the minimum sample size under the metric's own attribution rule, otherwise `no_comparison_group` with a reason and both sample sizes; the unit tests include the case in which one metric is `available` and the other is not; the note states correlation, not cause (FR-014, FR-016)
- [X] T058 [P] [US2] Define the schemas of the sections `aiWorkflow`, `traceability`, and `comparison` of `DashboardResponse`, with their types, in `libs/contracts/src/lib/dashboard/dashboard-response.ts` per contracts/dashboard-api.md; T059 adds them to the response, so that the producer and the schema change in one pull request
- [X] T059 [US2] Complete `DashboardResponse` in `libs/contracts/src/lib/dashboard/dashboard-response.ts` with the sections of T058 and the context values `changesWithoutAiReview` and `changesWithIncompleteAiReviewData`; extend `computeDashboard` in `libs/metrics/src/lib/dashboard.ts` and the registry in `libs/metrics/src/lib/definitions.ts` with these sections, these context values, and the data-quality warnings `ai_review_result_unreadable`, `traceability_report_unavailable`, and `unknown_scenario_id_in_tests`; extend the integration test of `apps/api/src/dashboard/` so that the full response passes the schema
- [X] T060 [P] [US2] Implement the AI workflow section in `apps/web/src/app/dashboard/ai-workflow-section.component.ts` and place it in `apps/web/src/app/dashboard/dashboard.page.ts`: metric cards, each with its trend chart and definition panel, for AI review findings with the severity distribution, review–fix rounds with the maximum, escape rate with its finding count, follow-up fix rate with the changes under observation, and the AI-assisted share with its count as context (FR-003, FR-008 to FR-012)
- [X] T061 [P] [US2] Implement the traceability section in `apps/web/src/app/dashboard/traceability-section.component.ts` and place it in `apps/web/src/app/dashboard/dashboard.page.ts`: spec reference share with its trend chart, and scenario coverage with the commit and time of its snapshot, no trend, and the uncovered scenario IDs as plain text (FR-003, FR-013)
- [X] T062 [P] [US2] Implement the comparison section in `apps/web/src/app/dashboard/comparison-section.component.ts` and place it in `apps/web/src/app/dashboard/dashboard.page.ts`: for each of the two metrics on its own, both groups side by side with their sample sizes, or "no comparison group available" with the explanation and no chart; the correlation note is always shown; the component tests cover the case in which one metric is compared and the other is not (FR-014, FR-016, SC-008)
- [X] T063 [US2] Extend the context panel in `apps/web/src/app/dashboard/context-panel.component.ts` with the count of changes without an AI review, the count of changes with incomplete AI review data, and the texts for the three warnings of T059; it extends the end-to-end test of the context panel in `apps/web-e2e/src/context-panel.spec.ts` with the two counts and the three warnings it adds

### Tests for User Story 2

- [X] T064 [P] [US2] Calculate the expected AI workflow, traceability, and comparison values by hand and record them in `tools/seed/golden/README.md` (with the working) and in `tools/seed/golden/expected-ai-workflow.ts`: every value of T050 to T056 for 7, 30, and 90 days with its non-empty trend buckets for `base`, and the comparison values for `mixed` (SC-002)
- [X] T065 [P] [US2] Add the end-to-end test `001/US2-AS1 shows AI review findings per reviewed change and their severity distribution` in `apps/web-e2e/src/us2-as1-ai-review-findings.spec.ts`
- [X] T066 [P] [US2] Add the end-to-end test `001/US2-AS2 shows the average and maximum review-fix rounds with a trend` in `apps/web-e2e/src/us2-as2-review-fix-rounds.spec.ts`
- [X] T067 [P] [US2] Add the end-to-end test `001/US2-AS3 shows the AI review escape rate and the number of escaped findings` in `apps/web-e2e/src/us2-as3-escape-rate.spec.ts`
- [X] T068 [P] [US2] Add the end-to-end test `001/US2-AS4 shows the spec reference share and the scenario coverage` in `apps/web-e2e/src/us2-as4-traceability.spec.ts`, including the commit of the coverage snapshot
- [X] T069 [P] [US2] Add the end-to-end test `001/US2-AS5 shows the share and count of AI-assisted changes as context` in `apps/web-e2e/src/us2-as5-ai-assisted-share.spec.ts`
- [X] T070 [P] [US2] Add the end-to-end test `001/US2-AS6 compares AI-assisted and other changes side by side` in `apps/web-e2e/src/us2-as6-comparison.spec.ts` in the variant project with the `mixed` dataset: change lead time and follow-up fix rate for both groups, each with its sample size, and the note that the comparison shows correlation, not cause
- [X] T071 [P] [US2] Add the end-to-end test `001/US2-AS7 shows no comparison group available and no chart` in `apps/web-e2e/src/us2-as7-no-comparison-group.spec.ts` with the `base` dataset: the text, a short explanation, and no comparison chart in the page (SC-008)

**Checkpoint**: quickstart.md V2 passes on seeded data.

---

## Phase 5: User Story 3 - Trust that the data is current and safely collected (Priority: P3) (plan phase D)

**Goal**: The collector fills the database from GitHub on a schedule. Visitors see how fresh the data is. Only the maintainer can start a refresh, and every run and every administrative action is recorded.

**Independent Test**: Run the collector and admin integration tests against fixtures, and check freshness, staleness, and the refused refresh as in quickstart.md V3.

No test in this phase uses the network. GitHub is replaced by the fixture-backed `fetch` of T073 (research.md R19).

### Implementation for User Story 3: collector

- [X] T072 [US3] Extend the configuration in `apps/api/src/config/config.ts` and `.env.example` with `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `AGENT_ACCOUNT_ID`, `AI_REVIEWER_ACCOUNT_ID`, `DEPLOY_WORKFLOW_FILE`, and `CI_WORKFLOW_FILE`; they are required only when `COLLECTOR_ENABLED=true` (FR-022)
- [X] T073 [US3] Implement the GitHub client in `apps/api/src/collector/github/github.client.ts` with `octokit` (GitHub App installation token, pagination, throttling, retry) and an injectable `fetch`, and the fixture-backed `fetch` for tests in `apps/api/src/collector/testing/fixture-fetch.ts`, which can also answer with errors and rate-limit responses (research.md R13)
- [X] T074 [P] [US3] Implement the parser of the AI review result block in `apps/api/src/collector/parsers/ai-review-result.parser.ts` per contracts/ai-review-result.md "Syntax" and "Consumer behavior": it returns the status `valid`, `missing`, or `invalid` and, for a valid block, the severity and line attachment of each finding
- [X] T075 [P] [US3] Implement the description parsers in `apps/api/src/collector/parsers/description.parser.ts` per contracts/repository-conventions.md: removal of HTML comments, the length limit, spec references (data-model.md `change.spec_refs`), `Fixes-change` lines, and the revert text of a pull request (data-model.md `change_fix_link.kind`)
- [X] T076 [P] [US3] Implement the commit parsers in `apps/api/src/collector/parsers/commit.parser.ts` per contracts/repository-conventions.md: the `Assisted-by:` trailer, the workflow version where the latest commit wins (data-model.md `change.workflow_version`), `This reverts commit <sha>`, and the earliest author date (data-model.md `change.first_commit_authored_at`)
- [X] T077 [P] [US3] Implement the incident form parser in `apps/api/src/collector/parsers/incident.parser.ts` per contracts/repository-conventions.md "Incident" (data-model.md `incident.caused_by_run_number`)
- [X] T078 [P] [US3] Implement the account classification in `apps/api/src/collector/parsers/account.classifier.ts` per contracts/repository-conventions.md "Accounts": the author type of a pull request (data-model.md `change.author_type`) and the role of a review, matched by numeric ID and in the stated order; nothing that identifies the account is returned
- [X] T079 [P] [US3] Implement the artifact reader in `apps/api/src/collector/artifact.reader.ts` with `fflate`: reads a workflow artifact archive in memory, returns only the entry with the expected name, enforces the size limit given by the caller, and writes nothing to disk
- [X] T080 [US3] Implement the fetch of changes in `apps/api/src/collector/fetch/changes.fetcher.ts` per research.md R13: pull requests updated in the last 120 days, details and commits only for those merged into main; it returns in memory the `change` rows of data-model.md and the fix links, using T075, T076, and T078; fixtures in `apps/api/src/collector/testing/fixtures/` (FR-007, FR-017, FR-021)
- [X] T081 [US3] Implement the fetch of reviews in `apps/api/src/collector/fetch/reviews.fetcher.ts` per research.md R18: AI review rounds (one per reviewed commit, latest review wins, but the time of the first review is kept; data-model.md `ai_review_round.result_status`, `ai_review_round.first_submitted_at`), AI findings from valid blocks, and human findings with the commit their review was submitted on (data-model.md `review_finding.source`, `review_finding.commit_sha`, `review_finding.severity`, `review_finding.attached_to_line`, `review_finding.raised_at`), using T074 and T078 (FR-017)
- [X] T082 [P] [US3] Implement the fetch of incidents in `apps/api/src/collector/fetch/incidents.fetcher.ts`: issues with the label `incident` updated in the last 120 days, and the issues in the horizon that lost the label, using T077 (FR-017)
- [X] T083 [P] [US3] Implement the fetch of deployments in `apps/api/src/collector/fetch/deployments.fetcher.ts` per contracts/deployment-record.md "Consumer behavior" and research.md R17: successful runs of the deploy workflow, the deployment record for runs not yet stored with a valid record (data-model.md `deployment.record_status`, `deployment.deployed_at`), and the commit set of each new deployment, using T079 (FR-017)
- [X] T084 [P] [US3] Implement the fetch of the traceability report in `apps/api/src/collector/fetch/traceability.fetcher.ts` per contracts/traceability-report.md "Consumer behavior": the latest successful CI run on main, no download if that run is already stored, and "unavailable" as a result instead of an error (data-model.md `traceability_snapshot.report_available`), using T079 (FR-017)
- [X] T085 [US3] Implement steps 1 and 2 of data-model.md "Write strategy of a collection run" in `apps/api/src/collector/write/changes.writer.ts`: upsert changes, replace their rounds, findings, and fix links, resolve reverts named by commit, upsert incidents, and delete incidents that lost the label; enforce the Validation rule of data-model.md `review_finding.commit_sha` (an AI finding needs a round with a valid result), and leave out a fix link that names its own change, so that the check of data-model.md `change_fix_link.fixed_pr_number` cannot fail the run; the function takes an open transaction (FR-018)
- [X] T086 [US3] Implement steps 3 to 5 of data-model.md "Write strategy of a collection run" in `apps/api/src/collector/write/deployments.writer.ts`: insert and repair deployments with their commits, replace the scenario snapshot, and set data-model.md `change.first_deployment_run_number`; the function takes an open transaction (FR-018)
- [X] T087 [US3] Implement the collection run in `apps/api/src/collector/collection-run.service.ts` per plan.md "Collection run" and research.md R2, and write ADR-0001 in `docs/adr/0001-collector-in-api.md`: advisory lock on a dedicated connection, the run row and its transitions (data-model.md `collection_run.outcome`, `collection_run.item_counts`, `collection_run.error_summary`), fetch before write, one transaction, rollback on any error, a sanitized error summary, the 10-minute limit, and the repair of an orphaned `running` row (FR-018, FR-020, FR-023, FR-025)
- [X] T088 [US3] Implement the scheduler in `apps/api/src/collector/collector.scheduler.ts` and `collector.module.ts` with `@nestjs/schedule`: first run 30 seconds after startup, then every `COLLECT_INTERVAL_MINUTES`, trigger `scheduled`, and nothing when `COLLECTOR_ENABLED=false` (FR-017)
- [X] T089 [US3] Add the integration test for repeated collection in `apps/api/src/collector/collection-idempotency.integration.spec.ts`: three runs over the same fixtures leave every table and every value of `GET /api/v1/dashboard` unchanged, and a marker changed after the merge is picked up by the next run (FR-018, SC-005)
- [X] T090 [US3] Add the integration test for failing collection in `apps/api/src/collector/collection-failure.integration.spec.ts`: an error in the middle of the fetch and a rate limit that outlasts the time limit both leave the facts untouched and record a failed run; a second run is refused while one holds the lock; neither the logs nor the error summary contain the fixture token or the private key (FR-020, FR-023, SC-006)
- [X] T130 [US3] Count a "request changes" review as human findings in `apps/api/src/collector/fetch/reviews.fetcher.ts` only if its `author_association` is `OWNER`, `MEMBER`, or `COLLABORATOR`, per contracts/repository-conventions.md "Accounts" and research.md R18, and change the published definition of the AI review escape rate in `libs/metrics/src/lib/ai-workflow/ai-review-escape-rate.ts` in the same pull request: its calculation names the rule of a human finding of R18, and its known limitations name the current association of R18 (FR-011)
- [ ] T131 [US3] Store an issue labelled `incident` as an incident in `apps/api/src/collector/fetch/incidents.fetcher.ts` only if its `author_association` is `OWNER`, `MEMBER`, or `COLLABORATOR`, per contracts/repository-conventions.md "Incident" and data-model.md `incident`: a labelled issue with any other association, or with none, is not stored and gives no warning, and a stored incident whose issue the run reads and that is no longer an incident is deleted like one that lost its label. In the same pull request, add one sentence to the note of `.github/ISSUE_TEMPLATE/incident.yml` that says that only an issue of an owner, a member, or a collaborator of the repository is an incident, and change the published definitions of the change fail rate and the failed deployment recovery time in `libs/metrics/src/lib/delivery/`: their calculation says whose issues are incidents, and their known limitations name the current association of research.md R11 (FR-001, FR-017)

### Implementation for User Story 3: freshness, sign-in, refresh, audit

T091 belongs to the freshness batch, and T092 to T099 belong to the maintainer batch ([Batches](#batches)).

- [X] T091 [P] [US3] Implement the freshness display in `apps/web/src/app/dashboard/freshness.component.ts` and place it in `apps/web/src/app/dashboard/dashboard.page.ts`: "last updated" from `meta.asOf` in UTC, a visible staleness warning when `meta.stale` is true, and a text for the time before the first successful run (FR-019, FR-020)
- [X] T092 [P] [US3] Implement the maintainer API schemas in `libs/contracts/src/lib/admin.ts` per contracts/dashboard-api.md: the session response, `CollectionRun`, `AuditRecord`, the list wrapper, and the `limit` parameter; value sets follow data-model.md `collection_run.trigger`, `collection_run.outcome`, `audit_record.action`, and `audit_record.outcome`
- [X] T093 [US3] Extend the configuration in `apps/api/src/config/config.ts` and `.env.example` with `SESSION_SECRET`, `MAINTAINER_GITHUB_USER_IDS`, and the client ID and client secret of the OAuth App (research.md R1)
- [X] T094 [P] [US3] Implement the audit writer in `apps/api/src/audit/audit.service.ts` and `audit.module.ts`: insert-only records with data-model.md `audit_record.action`, `audit_record.actor`, `audit_record.outcome`, and `audit_record.detail` (FR-025)
- [X] T095 [US3] Implement the session in `apps/api/src/auth/session.service.ts` and `GET /api/auth/session` in `apps/api/src/auth/auth.controller.ts`, with `cookie-parser` in `apps/api/src/main.ts`: a signed token with `jose`, valid for 30 minutes, in the cookie described in research.md R1; the response never contains an identity (FR-024)
- [X] T096 [US3] Implement `GET /api/auth/login` and `GET /api/auth/callback` in `apps/api/src/auth/oauth.service.ts` and `apps/api/src/auth/auth.controller.ts` per contracts/dashboard-api.md "Authentication" and "Audit records that cannot be stored", and write ADR-0002 in `docs/adr/0002-maintainer-authentication.md` with the scope that plan.md "ADRs to write" names (the sign-in, and the rule for an audit record that cannot be stored for the sign-in, the guard, the sign-out, and the manual refresh): no scopes, the `state` cookie, the code exchange through the injectable `fetch`, the allowlist of numeric IDs, the GitHub token discarded after use, and an audit record for both outcomes, stored before the session cookie is set (FR-024, FR-025)
- [X] T097 [US3] Implement the maintainer guard in `apps/api/src/auth/maintainer.guard.ts` and `POST /api/auth/logout` in `apps/api/src/auth/auth.controller.ts` per contracts/dashboard-api.md "Authentication" (logout) and "Maintainer endpoints" (guard): the guard protects `/api/admin/*` and the logout; the session check, the `Origin` check on `POST`, the responses `401` and `403`, and an audit record for every refused request (FR-024, FR-025)
- [X] T098 [US3] Implement the maintainer endpoints in `apps/api/src/admin/admin.controller.ts` and `admin.module.ts` per contracts/dashboard-api.md: `POST /api/admin/collection-runs` (starts a run with trigger `manual` and returns at once, `409` while a run is in progress, or `503` when the collector is switched off), `GET /api/admin/collection-runs`, and `GET /api/admin/audit-records` (both `400` for an invalid `limit`); the response of the `POST` gets its schema in `libs/contracts/src/lib/admin.ts`; audit records follow the table of contracts/dashboard-api.md "Maintainer endpoints": `collection.trigger` for the `POST` with both outcomes, and none for a `GET` with a valid session; an audit record that cannot be stored gives `500`, and a run that was started goes on (contracts/dashboard-api.md "Audit records that cannot be stored") (FR-024, FR-025)
- [X] T099 [US3] Implement the maintainer page in `apps/web/src/app/admin/admin.page.ts` and the route `/admin` in `apps/web/src/app/app.routes.ts`: the sign-in link, the "access denied" message, the refresh button, and the recent collection runs with trigger, times, outcome, and item counts (FR-024)

### Tests for User Story 3

T100 to T102 belong to the freshness batch, and T103 to T105 belong to the maintainer batch ([Batches](#batches)).

- [X] T100 [P] [US3] Add the end-to-end test `001/US3-AS1 shows when the data was last updated` in `apps/web-e2e/src/us3-as1-last-updated.spec.ts`: the dashboard shows the completion time of the seeded successful run, that time is no older than the refresh interval plus 10 minutes, and no staleness warning is visible
- [X] T101 [P] [US3] Add the integration test `001/US3-AS2 keeps the last collected data and reports it as stale when the source is unavailable` in `apps/api/src/collector/us3-as2-source-unavailable.integration.spec.ts`: after one successful run, a run in which every GitHub request fails is recorded as failed, and `GET /api/v1/dashboard` still answers `200` with the same values, the same `asOf`, and `stale: true` once twice the interval has passed (SC-004)
- [X] T102 [P] [US3] Add the end-to-end test `001/US3-AS2 shows a staleness warning with the last collected data` in `apps/web-e2e/src/us3-as2-staleness-warning.spec.ts` in the variant project with the `stale` dataset: the metric values are still shown, together with a visible staleness warning (SC-004)
- [X] T103 [P] [US3] Add the integration test `001/US3-AS3 records a manual refresh started by the maintainer` in `apps/api/src/admin/us3-as3-manual-refresh.integration.spec.ts`: with a valid session and the right `Origin`, the request answers `202`, and the run is stored with trigger `manual`, start time, end time, outcome, and item counts, together with a `collection.trigger` audit record
- [X] T104 [P] [US3] Add the integration test `001/US3-AS4 refuses and records administrative attempts without a session` in `apps/api/src/admin/us3-as4-refused-attempt.integration.spec.ts`: every maintainer endpoint, including `POST /api/auth/logout`, answers `401` without a session, with an expired session, and with a session signed by another secret; a `POST` with a wrong `Origin` answers `403`; no run starts; and the number of new audit records with outcome `refused` equals the number of attempts (SC-007)
- [X] T105 [P] [US3] Add the end-to-end test of the maintainer page in `apps/web-e2e/src/us3-maintainer-page.spec.ts`: without a session the page offers the sign-in; with a session cookie created from the test environment's session secret it shows the refresh button and the seeded runs (research.md R19)

**Checkpoint**: quickstart.md V3 passes. With credentials in `.env`, quickstart.md V6 can be run against the real repository once T111 has created the deploy workflow.

---

## Phase 6: Workflow producers (plan phase E)

**Purpose**: The producer side of the workflow contracts, so that real pull requests, deployments, and incidents carry the data the collector reads. Producers and the collector validate against the same schemas of `libs/contracts`.

T106, T107, T109, and T110 belong to the producer commands batch. T108 and T111 to T114 are in no batch, because each changes a file under `.github/`. T132 is in no batch either ([Batches](#batches)).

- [X] T106 [P] Implement the scenario extraction and the test matching in `tools/repo-ci/src/traceability-report/scenarios.ts` per contracts/traceability-report.md "How the producer builds it": scenario IDs from every `specs/<NNN>-<name>/spec.md`, the whole-token match of an ID in a full test name, and the list of unknown scenario IDs; the unit tests include this repository's `specs/001-delivery-metrics/spec.md` with its 18 scenarios
- [X] T107 Implement the traceability report command in `tools/repo-ci/src/traceability-report/main.ts` with the Nx target `repo-ci:traceability-report`: reads the Vitest and Playwright JSON reports, keeps only passed tests, builds the report with T106, validates it with `traceabilityReportSchema`, and writes `traceability-report.json`; an invalid report fails the command (FR-013)
- [X] T108 Extend `.github/workflows/ci.yml` with a job on pushes to main that runs after the test jobs, takes the JSON reports that their Vitest and Playwright runs write under `dist/test-reports/` (quickstart.md "Automated checks") from those jobs, runs `repo-ci:traceability-report`, and uploads the artifact `traceability-report` (contracts/traceability-report.md "Where it appears")
- [X] T109 [P] Implement the deployment record command in `tools/repo-ci/src/deployment-record/main.ts`: reads run number, run ID, commit, type, and incident reference from environment variables, validates the record with `deploymentRecordSchema`, and writes `deployment-record.json`; an invalid record fails the command (contracts/deployment-record.md obligation 5)
- [X] T110 [P] Implement the deploy input check in `tools/repo-ci/src/deployment-record/validate-inputs.ts` per contracts/deployment-record.md obligation 2: it fails for an unplanned deployment without a reference to an open issue labelled `incident`, for a planned deployment with a reference, and for a run attempt greater than 1; inputs come from environment variables and the issue is read with a read-only token
- [X] T111 Create `.github/workflows/deploy.yml` per contracts/deployment-record.md "Obligations of the deploy workflow": `workflow_dispatch` with the inputs `type` and `resolves-incident`; a first job that runs T110; a deploy job in the protected `production` environment; the deployment ID in the run summary; T109 and the upload of the artifact `deployment-record` with 90-day retention after the deploy step; inputs passed through environment variables; the deploy step itself fails with a clear message until T118 replaces it, so that no run can count as a deployment before a real one exists
  - Security (Principle IV): `permissions` are set per job to the minimum the job needs, and read-only by default; every third-party action is pinned to a full commit SHA
- [X] T112 [P] Add the incident issue form `.github/ISSUE_TEMPLATE/incident.yml` with the label `incident` and the required text field "Caused by deployment" (contracts/repository-conventions.md "Incident")
- [X] T113 [P] Add `.github/pull_request_template.md` with a section for spec references and an empty `Fixes-change:` line; examples stand inside HTML comments so that the collector does not count them (contracts/repository-conventions.md)
- [X] T114 Implement the `Fixes-change` check in `tools/repo-ci/src/check-fixes-change/main.ts` and add it as a pull request job to `.github/workflows/ci.yml` per contracts/repository-conventions.md "Follow-up fix": it fails if a line names an issue, a pull request that is not merged into the main branch, or the pull request itself; the description is read from an environment variable and matched with the same pattern as the collector
- [ ] T132 Make the deploy input check in `tools/repo-ci/src/deployment-record/validate-inputs.ts` accept a reference only to an open incident, per contracts/deployment-record.md obligation 2 and contracts/repository-conventions.md "Incident": an open issue labelled `incident` whose `author_association` is not `OWNER`, `MEMBER`, or `COLLABORATOR`, or that has none, fails the check like an issue without the label

**Checkpoint**: quickstart.md V5 passes: `pnpm nx test contracts` and `pnpm nx test repo-ci`.

---

## Phase 7: Release (plan phase F)

**Purpose**: The dashboard runs in production and shows real data only. Needs phases 3 to 6.

T115, T116, T117, and T119 belong to the release packaging batch. T118, T120, and T121 are in no batch: T118 changes a workflow file, and T120 and T121 are validation tasks ([Batches](#batches)).

- [ ] T115 Serve the Angular build from the API with `@nestjs/serve-static` in `apps/api/src/app.module.ts`: the page and `/api` share one origin, unknown paths outside `/api` return the page, and the response headers of `helmet` allow the page to load its own scripts and styles only (research.md R14, R20)
- [ ] T116 Add the multi-stage `Dockerfile` and `.dockerignore` at the repository root: the Angular build is copied into the NestJS image, the base image pins the Node.js version, the container runs as a non-root user, and the image contains neither the seed tool nor any `.env` file (research.md R20)
- [ ] T117 [P] Add `deploy/compose.yml`: the services `app` and `db` on an internal network, only `app` attached to Traefik and no published port, a Traefik rate limit for `/api/auth/*` and `/api/admin/*`, configuration and secrets from an environment file that is not in the repository, and `APP_ENV=production`; the image of `app` (the tag `production`), the host name, and the names of the Traefik network, entry point, and certificate resolver come from the environment file, so that the server runs the file unchanged; the container of `app` has the name of the stack, because the deploy command of the server reads the digest of the running image from that container; the image of `db` is pinned to a digest, because every deployment pulls all images of the stack; both services have a memory limit, because the server is shared (research.md R20, ADR-0012)
- [ ] T118 Replace the placeholder deploy step in `.github/workflows/deploy.yml` per ADR-0012: build the image, push it to GHCR tagged with the full commit SHA and with `production`, and call the deploy command of the server over SSH with the name of the stack and the digest of the pushed image; the step fails if the command fails, and the run summary says how far the run came: whether the tag `production` had moved, and whether the server had started the stack (ADR-0012, "A run that fails"); after the upload of the deployment record, a last step reads `/api/health` at the public address, writes the outcome into the run summary, and gives a warning for every outcome that is not the answer `200`, also for no answer in time and for an error of the name, of the connection, or of the certificate; no outcome of this step fails the run; the key is a secret of the `production` environment (`DEPLOY_SSH_KEY`), and the user, the host, the pinned host key, the name of the stack, and the public address are variables of it (`DEPLOY_SSH_USER`, `DEPLOY_SSH_HOST`, `DEPLOY_SSH_KNOWN_HOSTS`, `DEPLOY_STACK`, `PUBLIC_BASE_URL`); the host key check is never turned off, and every value reaches a script through an environment variable; the job has only the permissions it needs to read the repository and write the package, and every third-party action it adds is pinned to a full commit SHA (Principle IV)
- [ ] T119 [P] Write the production setup guide `deploy/README.md`: the GitHub App with its five read-only permissions on this repository only, the OAuth App without scopes, the `production` environment with its required reviewer, its limit to deployments from `main`, and the secret and the variables that the deploy step reads (T118), the DNS records of the host name, which exist before the stack starts for the first time, what the server must offer (Traefik, a deploy command that refuses a call without a digest and starts the stack only when the pulled image has the digest it was given, and a key of its own for this repository that is bound to that command and to this stack; ADR-0012), how the server pulls the image (a public package in GHCR, or a login on the server), the labels `incident` and `ai-assisted`, the access log of Traefik (it is the only record of requests that the rate limit rejects; spec.md "Rate limit on sign-in and administrative requests"), and every variable of the environment file with its meaning but without a value (FR-022, FR-025)
- [ ] T120 Run the validation scenarios V1 to V5 of `specs/001-delivery-metrics/quickstart.md` on a clean checkout and fix every deviation, in the code or in `quickstart.md`; this task opens a pull request only if something must change
- [ ] T121 Deploy for the first time with human approval, then run V6 and "Production checks after deployment" of `specs/001-delivery-metrics/quickstart.md` against the public URL: the first real collection run succeeds, a second run leaves the values unchanged, neither the logs nor the browser traffic contain a credential, the GitHub App installation has only its five read-only permissions on this repository, the response times meet the performance goals of plan.md "Technical Context", and a first-time visitor finds the change lead time and its definition within 30 seconds (SC-001, SC-003, SC-005, SC-006); this task opens a pull request only if something must change

**Checkpoint**: The public dashboard shows real data, and "last updated" stays within the refresh interval plus 10 minutes.

---

## Phase 8: User Story 4 - Compare versions of the AI workflow (Priority: P4, optional) (plan phase G)

**Goal**: A visitor compares the workflow metrics between workflow versions. Built only if time allows. Nothing depends on this phase.

**Independent Test**: With the golden dataset, open the version comparison and compare the per-version values with the hand-calculated values (quickstart.md V4).

### Implementation for User Story 4

- [ ] T122 [P] [US4] Implement `WorkflowVersionsResponse` and `VersionValue` in `libs/contracts/src/lib/dashboard/workflow-versions.ts` per contracts/dashboard-api.md "`GET /api/v1/workflow-versions`"
- [ ] T123 [P] [US4] Implement the workflow version comparison in `libs/metrics/src/lib/workflow-versions.ts`: for each workflow version of the AI-assisted changes (`unversioned` if none is given), AI review findings per change, review–fix rounds, AI review escape rate, follow-up fix rate, and change lead time, each with its own attribution rule, sample size, and status; the note states correlation, not cause; hand-calculated unit tests (FR-015, FR-016)
- [ ] T124 [US4] Implement `GET /api/v1/workflow-versions` in `apps/api/src/dashboard/workflow-versions.controller.ts` with the same `window` rules and cache headers as the dashboard endpoint; an integration test asserts that the response of `GET /api/v1/dashboard` is unchanged (FR-015)
- [ ] T125 [US4] Implement the version comparison view in `apps/web/src/app/dashboard/workflow-versions.component.ts`, opened from the AI workflow section: one row per version with the five values and their sample sizes, "insufficient data" for a value below the minimum sample size, the visible correlation note, and the text "no other workflow version to compare in this period" when the window has fewer than two versions; the component tests cover one version and no version (FR-015, FR-016)

### Tests for User Story 4

- [ ] T126 [P] [US4] Calculate the expected per-version values of the golden dataset by hand and record them in `tools/seed/golden/README.md` (with the working) and in `tools/seed/golden/expected-workflow-versions.ts` (SC-002)
- [ ] T127 [P] [US4] Add the end-to-end test `001/US4-AS1 shows the workflow metrics per workflow version with sample sizes` in `apps/web-e2e/src/us4-as1-version-comparison.spec.ts`
- [ ] T128 [P] [US4] Add the end-to-end test `001/US4-AS2 flags a workflow version below the minimum sample size as insufficient data` in `apps/web-e2e/src/us4-as2-version-insufficient-data.spec.ts`
- [ ] T129 [P] [US4] Add the end-to-end test `001/US4-AS3 shows the correlation note on the version comparison` in `apps/web-e2e/src/us4-as3-correlation-note.spec.ts`

**Checkpoint**: quickstart.md V4 passes.

---

## Scenario test map

Every acceptance scenario of spec 001 and the task that adds its test. The traceability report (T107) checks the same mapping on main.

| Scenario | Test task | Layer | File |
|---|---|---|---|
| `001/US1-AS1` | T045 | End-to-end | `apps/web-e2e/src/us1-as1-delivery-metrics.spec.ts` |
| `001/US1-AS2` | T046 | End-to-end | `apps/web-e2e/src/us1-as2-window-selection.spec.ts` |
| `001/US1-AS3` | T047 | End-to-end | `apps/web-e2e/src/us1-as3-metric-definition.spec.ts` |
| `001/US1-AS4` | T048 | End-to-end | `apps/web-e2e/src/us1-as4-insufficient-data.spec.ts` |
| `001/US2-AS1` | T065 | End-to-end | `apps/web-e2e/src/us2-as1-ai-review-findings.spec.ts` |
| `001/US2-AS2` | T066 | End-to-end | `apps/web-e2e/src/us2-as2-review-fix-rounds.spec.ts` |
| `001/US2-AS3` | T067 | End-to-end | `apps/web-e2e/src/us2-as3-escape-rate.spec.ts` |
| `001/US2-AS4` | T068 | End-to-end | `apps/web-e2e/src/us2-as4-traceability.spec.ts` |
| `001/US2-AS5` | T069 | End-to-end | `apps/web-e2e/src/us2-as5-ai-assisted-share.spec.ts` |
| `001/US2-AS6` | T070 | End-to-end (`mixed`) | `apps/web-e2e/src/us2-as6-comparison.spec.ts` |
| `001/US2-AS7` | T071 | End-to-end | `apps/web-e2e/src/us2-as7-no-comparison-group.spec.ts` |
| `001/US3-AS1` | T100 | End-to-end | `apps/web-e2e/src/us3-as1-last-updated.spec.ts` |
| `001/US3-AS2` | T101, T102 | Integration; end-to-end (`stale`) | `apps/api/src/collector/us3-as2-source-unavailable.integration.spec.ts`, `apps/web-e2e/src/us3-as2-staleness-warning.spec.ts` |
| `001/US3-AS3` | T103 | Integration | `apps/api/src/admin/us3-as3-manual-refresh.integration.spec.ts` |
| `001/US3-AS4` | T104 | Integration | `apps/api/src/admin/us3-as4-refused-attempt.integration.spec.ts` |
| `001/US4-AS1` | T127 | End-to-end | `apps/web-e2e/src/us4-as1-version-comparison.spec.ts` |
| `001/US4-AS2` | T128 | End-to-end | `apps/web-e2e/src/us4-as2-version-insufficient-data.spec.ts` |
| `001/US4-AS3` | T129 | End-to-end | `apps/web-e2e/src/us4-as3-correlation-note.spec.ts` |

Success criteria that are not acceptance scenarios: SC-002 in T044, T064, and T126; SC-004 in T101 and T102; SC-005 in T089; SC-006 in T008, T090, and T121; SC-007 in T104 (refused requests to the maintainer endpoints), T096 (refused sign-in), and T098 (refused refresh while a run is in progress or while the collector is switched off); SC-008 in T071; SC-003 in T121. SC-001 is checked in two parts: T047 proves that the definition is one interaction away, and T121 runs the manual 30-second check of quickstart.md "Production checks after deployment".

---

## Dependencies & Execution Order

### Phase dependencies

| Phase | Plan phase | Needs | Can run in parallel with |
|---|---|---|---|
| 1. Setup | A | — | — |
| 2. Foundational | A | Phase 1 | — |
| 3. US1 | B | Phase 2 | Phases 5 and 6 |
| 4. US2 | C | Phase 3 | Phases 5 and 6 |
| 5. US3 | D | Phase 2; T036 for T089, T100, T101, and T102; T037 for T091, T099, T100, T102, and T105; T042 for T102 | Phases 3, 4, and 6 |
| 6. Workflow producers | E | Phase 2 | Phases 3, 4, and 5 |
| 7. Release | F | Phases 3 to 6 | — |
| 8. US4 (optional) | G | Phase 4 | Phase 7 |

### User story dependencies

- **US1 (P1)**: needs only the foundation. Runs on seeded data.
- **US2 (P2)**: builds on the page, the endpoint, and the metric foundations of US1 (T026, T028, T034, T036, T037). Runs on seeded data.
- **US3 (P3)**: its collector needs only the foundation and does not depend on US1 or US2. Two of its tests (T089, T101) compare the answers of `GET /api/v1/dashboard` and need T036. Its visible parts (freshness display, maintainer page) are placed in the page shell of US1 (T037). Its end-to-end tests T100 and T102 read the dashboard endpoint (T036), and T102 also checks the metric values of the delivery section (T042).
- **US4 (P4, optional)**: reuses the metric calculations of US1 and US2. Nothing depends on it.

### Order within the phases

- **Phase 1**: T001 → T002 → T003 → T004 → T005 → T007. T006 any time after T001. T008 any time after T005.
- **Phase 2**: T009 → T010 → T011 → T012 → T013 → T014. T015 to T019 any time after T002. T020 → T021 → T022 → T023 after T013. T024 after T005 and T015; T025 after T007 and T024.
- **Phase 3**: T026 and T027 first; then T028 to T032; T034 after T028 to T033; T036 after T034 and T035; T037 after T033 (it uses the response type); T038 after T037; T041 after T039; T042 after T038 to T041; T043 after T037. T044 after T020. T045 to T048 after T036, T042, T043, and T044.
- **Phase 4**: T049 first; then T050 to T056; T057 after T054 and T028; T059 after T050 to T058; T060 to T062 after T059; T063 after T059. T065 to T071 after T059 to T064.
- **Phase 5**: T072 → T073; parsers T074 to T079 any time; T080 and T081 after T073 and their parsers; T082 to T084 after T073, T077, and T079; T085 and T086 after the fetchers; T087 → T088 → T089 → T090; T089 also after T036. T093 → T095 → T096 → T097 → T098 → T099; T094 before T096; T098 also after T087 and T092. T101 after T087 and T036; T103 and T104 after T098; T100 and T102 after T091 and T036; T102 also after T042; T105 after T099. T130 after T081 and T053, whose files it changes. T131 after T082 and T112, whose files it changes, and before T119, whose setup guide creates the label `incident`.
- **Phase 6**: T106 → T107 → T108; T109 and T110 → T111; T114 after T108 (same workflow file). T132 after T110, whose file it changes, and before T119.
- **Phase 7**: T115 → T116 → T118; T117 and T119 any time; T120 → T121.
- **Phase 8**: T122 and T123 first; T124 → T125; T127 to T129 after T125 and T126.

### Parallel opportunities

- After phase 2, three streams can run side by side: US1 then US2 (phases 3 and 4), the collector and sign-in (phase 5), and the workflow producers (phase 6).
- Inside a phase, tasks marked [P] touch different files. Two tasks that add an export line to the same `src/index.ts`, or a component to `dashboard.page.ts`, can still meet in a one-line merge conflict; rebase the later one.
- Tasks that change `.github/workflows/ci.yml` (T007, T023, T108, T114), `apps/api/src/db/tables.ts` (T011 to T013), or `apps/api/src/config/config.ts` (T009, T072, T093) are never parallel to each other.

---

## Parallel Example: User Story 1

```bash
# After T026 and T027, the five delivery metrics are five independent pull requests:
Task: "T028 Change lead time in libs/metrics/src/lib/delivery/change-lead-time.ts"
Task: "T029 Deployment frequency in libs/metrics/src/lib/delivery/deployment-frequency.ts"
Task: "T030 Failed deployment recovery time in libs/metrics/src/lib/delivery/failed-deployment-recovery-time.ts"
Task: "T031 Change fail rate in libs/metrics/src/lib/delivery/change-fail-rate.ts"
Task: "T032 Deployment rework rate in libs/metrics/src/lib/delivery/deployment-rework-rate.ts"

# At the same time, the front-end components that need only the contract types:
Task: "T039 Metric card in apps/web/src/app/metric-card/metric-card.component.ts"
Task: "T040 Trend chart in apps/web/src/app/trend-chart/trend-chart.component.ts"

# After T042 to T044, the four scenario tests:
Task: "T045 001/US1-AS1 in apps/web-e2e/src/us1-as1-delivery-metrics.spec.ts"
Task: "T046 001/US1-AS2 in apps/web-e2e/src/us1-as2-window-selection.spec.ts"
Task: "T047 001/US1-AS3 in apps/web-e2e/src/us1-as3-metric-definition.spec.ts"
Task: "T048 001/US1-AS4 in apps/web-e2e/src/us1-as4-insufficient-data.spec.ts"
```

## Parallel Example: User Story 2

```bash
# After T049, the seven metrics:
Task: "T050 AI-assisted share"          Task: "T054 Follow-up fix rate"
Task: "T051 AI review findings"         Task: "T055 Spec reference share"
Task: "T052 Review–fix rounds"          Task: "T056 Scenario coverage"
Task: "T053 AI review escape rate"

# After T059, the three page sections:
Task: "T060 AI workflow section"   Task: "T061 Traceability section"   Task: "T062 Comparison section"

# After T059 to T064, the seven scenario tests T065 to T071.
```

## Parallel Example: User Story 3

```bash
# The six parsers have no dependency on each other or on the GitHub client:
Task: "T074 AI review result block"     Task: "T077 Incident form"
Task: "T075 Pull request description"   Task: "T078 Account classification"
Task: "T076 Commits"                    Task: "T079 Artifact reader"

# The collector stream (T072 to T090) and the sign-in stream (T092 to T099) share no file except config.ts.
# The sign-in stream needs the collector only once: T098 starts the collection run of T087.
```

## Parallel Example: User Story 4

```bash
Task: "T122 WorkflowVersionsResponse in libs/contracts"
Task: "T123 Workflow version comparison in libs/metrics"
Task: "T126 Expected per-version values in tools/seed/golden/"
```

---

## Implementation Strategy

### MVP first (User Story 1 only)

1. Complete phase 1 (Setup) and phase 2 (Foundational): 25 tasks.
2. Complete phase 3 (US1): 23 tasks.
3. **Stop and validate**: quickstart.md V1 on seeded data. The five delivery metrics match the hand calculation.

The MVP is a demonstration on seeded data. It is not deployed to production, because production shows real data only (research.md R7).

### Incremental delivery

1. Setup and Foundational → workspace, schema, contracts, and golden dataset are ready.
2. US1 → delivery metrics on seeded data (MVP).
3. US2 → AI workflow, traceability, and comparison on seeded data.
4. US3 and the workflow producers → real data, freshness, sign-in, refresh, and audit. These two phases can start right after the foundation and run beside US1 and US2.
5. Release → public dashboard with real data.
6. US4 → only if time allows.

### Order for one maintainer with agents

The workflow producers decide when real data starts to exist: every pull request merged before the template (T113), and every deployment made before the deployment record (T111), is collected with less information. Starting phase 6 early, beside US1, gives the dashboard more complete history at release time. A workable order is: phases 1 and 2, then T112, T113, T106 to T108, and T114, then phases 3, 4, and 5, then the rest of phase 6, then phase 7.

---

## Notes

- 132 tasks: 8 setup, 17 foundational, 23 for US1, 23 for US2, 36 for US3, 10 for the workflow producers, 7 for the release, 8 for US4 (optional).
- T120 and T121 are validation tasks. They are the only tasks that may end without a pull request.
- A human approves every merge to `main` and every production deployment (Principle III). T121 cannot be completed by an agent alone.
- If a task turns out to need a behavior that the spec does not describe, change the spec first (Principle I).
- When a metric calculation changes, its definition changes in the same pull request.
