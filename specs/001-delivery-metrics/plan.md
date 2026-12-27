# Implementation Plan: Delivery and AI-Workflow Metrics Dashboard

**Branch**: `001-delivery-metrics` | **Date**: 2026-12-13 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-delivery-metrics/spec.md`

## Summary

A public, read-only dashboard shows the five DORA delivery metrics and the project-specific AI workflow and traceability metrics for one GitHub repository (this one).

Technical approach:

- One NestJS application collects data from GitHub on a schedule with a read-only GitHub App, stores normalized facts in PostgreSQL, and serves both the JSON API and the Angular dashboard.
- Metric values are calculated by a pure TypeScript library from stored facts. The same library is used by the API and by the tests that check values against hand calculations (SC-002).
- Three machine-readable contracts connect the repository's workflow to the collector: the AI review result block, the deployment record, and the traceability report. Their Zod schemas live in one shared library that both the producers (CI scripts) and the consumer (collector) import.
- A collection run fetches and validates everything first, then writes in one database transaction. A failed run changes nothing, and the dashboard keeps showing the last good data with its "as of" time.

Design decisions and their rationale are in [research.md](./research.md). The points this plan had to resolve explicitly are summarized under [Key design decisions](#key-design-decisions).

## Technical Context

**Language/Version**: TypeScript (strict mode) on Node.js 26 LTS. Exact versions of Node, Nx, NestJS, and Angular are the current stable releases at scaffold time and are pinned by `package.json`, the lockfile, and the container base image.

**Primary Dependencies**: Nx monorepo with pnpm; NestJS (API, scheduler, static file serving); Angular (standalone components, signals); Kysely with `pg`; Zod; `octokit` (GitHub App authentication, pagination, throttling, retry); `@nestjs/schedule`; `@nestjs/serve-static`; `jose` (session token); `helmet`; `cookie-parser`; `fflate` (reading artifact archives in memory). No chart library, no UI component library, no queue, no cache. See [research.md](./research.md#r14-supporting-libraries).

**Storage**: PostgreSQL with Kysely and versioned migrations. Normalized facts only; metric values are not stored.

**Testing**: Vitest for unit tests (metrics library, parsers, contracts) and integration tests (API and collector against a real PostgreSQL with a fixture-backed GitHub `fetch`); Playwright for end-to-end tests against seeded data. Every acceptance scenario has at least one test whose name contains its ID (for example `001/US1-AS3`).

**Target Platform**: Linux containers. Docker Compose behind the existing Traefik on the project VPS; image in GHCR. Evergreen desktop and mobile browsers.

**Project Type**: Web application (one deployable: API + scheduled collector + static front end) with shared libraries and CI helper tools in an Nx monorepo.

**Performance Goals**: Dashboard API responds in under 300 ms at p95 on the VPS; the dashboard shows the five delivery metrics within 2 seconds of the start of navigation, in desktop Chrome without network throttling (supports SC-001); a collection run finishes in under 10 minutes (required by SC-003) and typically in under 1 minute. The first two goals are measured once after the first deployment (quickstart.md, "Production checks after deployment"); they are not a CI gate.

**Constraints**: Read-only GitHub access limited to the tracked repository (FR-022); no credentials in the browser, logs, or errors (FR-023); no per-person data stored or shown (FR-026); public pages need no sign-in (FR-027); all times in UTC; a failed collection run leaves no partial data (FR-020).

**Scale/Scope**: One repository; up to about 1,000 pull requests and a few hundred deployments per year; three time windows; 12 metrics; one public page and one small maintainer page; one maintainer.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status | How the plan meets it |
|---|---|---|---|
| I. Spec-First | Plan implements only what spec 001 describes | PASS | The places where planning and the analysis of the task list made the spec more precise are listed under [Spec amendments](#spec-amendments). All of them were added to the spec before implementation started. |
| II. Small, Traceable Slices | Work can be cut into reviewable slices; scenario IDs reach tests | PASS | Phasing follows the user stories. The traceability report (a contract of this feature) checks scenario-to-test coverage on main. |
| III. Human Accountability | No automation merges or deploys on its own | PASS | The deploy workflow uses the protected `production` environment. The collector and the dashboard hold no write permission on the repository. |
| IV. Least Privilege and Secure by Default | Minimum permissions; untrusted content is data; no secrets leak | PASS | GitHub App with five read-only permissions on one repository; OAuth App with no scopes; GitHub access token of the maintainer is discarded after login. PR, review, and issue text is parsed with strict patterns and Zod, never rendered as HTML, and never passed to an agent. Workflow scripts read untrusted text from environment variables, not from inline expressions. |
| V. Test-Backed Quality | Acceptance scenarios automated; CI gates before review | PASS | Test layers are defined in Technical Context; the golden dataset makes SC-002 checkable. The security scans are a CI gate from the end of the setup phase. |
| VI. Auditability | AI involvement declared; actions retained; ADRs for lasting decisions | PASS | Collection runs and audit records are stored and never deleted in version 1 (meets the 90-day minimum). Five ADRs are listed under [ADRs to write](#adrs-to-write). |
| VII. Honest Metrics | No per-person metrics; definitions, sample sizes, flags, correlation notes | PASS | Author identity is not stored at all, only author type. The API returns no value for a headline metric below the minimum sample size. Every metric states its attribution rule and limitations in its definition. |
| VIII. Simplicity | Only the constitution's stack; nothing speculative | PASS | No technology outside the stack. One deployable instead of three. Charts are one small SVG component. Supporting libraries are listed with reasons in research.md. |

**Post-design re-check (after Phase 1)**: PASS. The data model stores no logins or user IDs in metric tables; contracts carry no secrets; the design added no project, service, or technology beyond those listed above. No entry is needed in Complexity Tracking.

## Key design decisions

Full rationale and rejected alternatives are in [research.md](./research.md). This section states the outcome of the points that had to be resolved in the plan.

### Window attribution

All windows end at `asOf`, the completion time of the last successful collection run, and cover whole UTC days. Each metric is attributed to a window by exactly one timestamp:

| Metric | Counted items | Attributed by |
|---|---|---|
| Change lead time | Non-bot changes that have reached production | Time of the change's first production deployment |
| Deployment frequency | Deployments | Deployment time |
| Change fail rate | Deployments | Deployment time |
| Deployment rework rate | Deployments with a valid deployment record | Deployment time |
| Failed deployment recovery time | Closed incidents | Deployment time of the deployment that caused the incident |
| AI-assisted share, AI review findings, review–fix rounds, AI review escape rate, spec reference share | Merged non-bot changes | Merge time |
| Follow-up fix rate | Merged non-bot changes whose observation period has ended | End of the observation period (merge time + 14 days) |
| Scenario coverage | Acceptance scenarios on main | Not windowed: snapshot of main |

Consequences:

- The same change can fall into different windows for different metrics. Each metric therefore shows its own sample size, and its definition states the attribution rule.
- In a comparison (FR-014, FR-015), each metric keeps its own rule and its own sample size per group.

### Follow-up fix rate and unfinished observation periods

A change merged less than 14 days ago can still receive a fix, so counting it now would understate the rate.

- The rate is calculated only over changes whose 14-day observation period has ended. The change is counted in the window that contains the end of its observation period. A 30-day window therefore covers changes merged between 44 and 14 days before `asOf`.
- Changes still under observation are shown as a separate count, together with how many of them already have a fix. They are never part of the rate.
- The metric definition states that this metric lags the others by 14 days.

### Deployment type and incident link

The workflow runs API does not return `workflow_dispatch` inputs. The deploy workflow therefore writes a **deployment record** (JSON, validated against the shared schema) and uploads it as the artifact `deployment-record`. The collector reads it with the `Actions: read` permission. See [contracts/deployment-record.md](./contracts/deployment-record.md).

- A successful deploy run without a readable record still counts as a deployment for frequency, lead time, and change fail rate. It is excluded from deployment rework rate and reported as a data-quality warning.
- The deploy job refuses to run on a re-run attempt, so one run number always means one deployment.

### Author type only

Metric tables store `author_type` (`person`, `agent`, or `bot`) and never a login, user ID, name, or avatar. Review findings store their source (`ai` or `human`) and no reviewer identity. The API has no field that could carry a person's identity, so FR-026 cannot be broken by a display change. The only stored identity is the numeric GitHub user ID of the actor in audit records, which are not part of any public response.

### Collection run

1. Take a session-level PostgreSQL advisory lock on a dedicated connection. If it is already held, do not start.
2. Insert the run record with outcome `running`.
3. Fetch and validate everything from GitHub in memory. No data is written in this step.
4. In one transaction: write all facts, recalculate derived links, and mark the run `succeeded` with its item counts.
5. On any error: roll back, mark the run `failed` with a sanitized message, and keep the previous data.

The fetch is stateless: every run re-reads all pull requests updated in the last 120 days and replaces their child rows. Repeated runs give identical results (FR-018, SC-005).

## Spec amendments

Principle I requires behavior to be described in the spec first. Planning made these points more precise than the spec was. They were added to the spec's Assumptions and Edge Cases on 2026-12-13; no requirement ID changed:

1. **Follow-up fix rate observation**: the rate covers only changes whose 14-day observation period has ended, attributed by the end of that period; pending changes are shown separately.
2. **Window attribution for AI workflow and traceability metrics**: by merge time. Before, the spec stated only the rule for deployed changes.
3. **Central value for durations**: change lead time and failed deployment recovery time use the median.
4. **Scenario coverage**: only tests that passed on main count; skipped tests do not cover a scenario.
5. **Human findings in a review without inline comments**: a "request changes" review counts as one finding if it has no inline comments, otherwise as one finding per inline comment.
6. **Deployment re-runs**: a deployment run cannot be re-run; a new deployment always gets a new run number.

The analysis of the task list (`/speckit-analyze`) led to further changes of the spec, also on 2026-12-13; again no requirement ID changed:

7. **Escaped findings**: the AI review escape rate counts a human finding if its review was submitted on a revision that the AI reviewer had already reviewed. The earlier wording ("after the last AI review round") would have counted no finding that was fixed, because every fix gets a new round. See [research.md R18](./research.md#r18-counting-rules-for-ai-review).
8. **Delivery metrics with deployments but nothing to measure**: the metric names what is missing ("no changes deployed", "no resolved incidents", "no deployments with complete deployment data") instead of "no deployments in this period". Without this, a period with deployments and no incident would have shown a false text for failed deployment recovery time. See [contracts/dashboard-api.md](./contracts/dashboard-api.md).
9. **Rate limit on sign-in and administrative requests**: a request rejected by the rate limit of the proxy does not reach the application and is recorded in the proxy's access log, not in the audit records. SC-007 now says "attempts that the application refuses". Before, this limit of SC-007 was stated only in [research.md R20](./research.md#r20-deployment-of-the-application).

10. **Staleness warning when the source is unavailable**: User Story 3, scenario 2 and SC-004 now say that the warning appears once the last successful collection is older than twice the refresh interval, as FR-019 defines it. Before, they read as if the warning appeared after the first failed run, which contradicted FR-019.

11. **Freshness in User Story 3, scenario 1**: "last updated" is no older than the refresh interval plus 10 minutes, as in SC-003. A run starts every interval and may take up to 10 minutes, so the earlier limit (the interval alone) could not be kept.
12. **Administrative actions**: a sign-in, a sign-out, or a manual refresh. An allowed read of the run list or the audit list is not recorded; a refused one is. Before, this was stated only in [contracts/dashboard-api.md](./contracts/dashboard-api.md).
13. **Comparison per metric**: FR-014, SC-008, and User Story 2, scenarios 6 and 7 now say that the minimum sample size is checked for each comparison metric on its own, because each metric has its own attribution rule and sample. One metric can be compared while the other shows "no comparison group available".
14. **Open incidents**: they are not part of failed deployment recovery time and are shown as a separate count. Before, the count existed only in the API contract. The count covers every incident that is open at `asOf` and does not depend on the selected window.
15. **Fewer than two workflow versions**: the version comparison shows the version that exists, if any, and the text "no other workflow version to compare in this period". Before, the spec described only the case with at least two versions.
16. **Severity of AI findings**: the "AI review result" assumption now says that a finding carries a severity where the reviewer gave one, as FR-009 and [contracts/ai-review-result.md](./contracts/ai-review-result.md) already did.

## ADRs to write

Created under `docs/adr/` as part of the implementation tasks (Principle VI):

- ADR-0001: Collector as a scheduled module in the API application, with advisory lock and one transaction per run.
- ADR-0002: Maintainer authentication with a scope-less GitHub OAuth App and a numeric ID allowlist, and the rule for an audit record that cannot be stored (sign-in, guard, sign-out, and manual refresh).
- ADR-0003: Machine-readable workflow contracts (AI review result block, deployment record, traceability report).
- ADR-0004: Window attribution rules and the follow-up fix observation period.
- ADR-0005: Storing author type only.

## Project Structure

### Documentation (this feature)

```text
specs/001-delivery-metrics/
├── plan.md              # This file
├── research.md          # Phase 0: decisions, rationale, alternatives
├── data-model.md        # Phase 1: tables, derived values, lifecycle
├── quickstart.md        # Phase 1: how to run and validate the feature
├── contracts/
│   ├── ai-review-result.md        # Hidden block in AI review bodies
│   ├── deployment-record.md       # Artifact written by the deploy workflow
│   ├── traceability-report.md     # Artifact written by CI on main
│   ├── repository-conventions.md  # Markers the collector parses from PRs, commits, and issues
│   └── dashboard-api.md           # HTTP API of the application
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
apps/
├── api/                          # NestJS application (the only deployable)
│   └── src/
│       ├── config/               # Environment parsing with Zod; fails fast at startup
│       ├── db/                   # Kysely instance, table types, migrations/
│       ├── collector/            # Scheduler, run orchestration, GitHub client, parsers
│       ├── dashboard/            # Public read API: loads facts, calls libs/metrics
│       ├── auth/                 # OAuth login, session cookie, maintainer guard
│       ├── admin/                # Manual refresh, run list, audit list
│       ├── audit/                # Audit record writer
│       ├── health/
│       └── http/                 # Error filter, JSON logger, and serving of the page
├── web/                          # Angular dashboard (built into the api image)
│   └── src/app/
│       ├── dashboard/            # Public page: window selector, metric cards, comparison
│       ├── metric-card/          # Value, sample size, status, definition panel
│       ├── trend-chart/          # One SVG chart component with a table fallback
│       └── admin/                # Maintainer page: sign in, refresh, recent runs
└── web-e2e/                      # Playwright tests against seeded data

libs/
├── contracts/                    # Zod schemas: the three workflow contracts and the API DTOs
└── metrics/                      # Pure calculations, windows and buckets, metric definitions

tools/
├── repo-ci/                      # Scripts run in GitHub Actions: traceability-report,
│                                 # deployment-record, check-fixes-change, ai-review-body,
│                                 # deploy-progress, check-health
└── seed/                         # Golden dataset loader for local development and E2E

.github/
├── workflows/
│   ├── ci.yml                    # Created by this feature: lint, type check, tests, build and start of the production image, traceability report artifact on main, Fixes-change check on PRs
│   ├── security.yml              # Dependency review, secret scanning, CodeQL
│   ├── ai-review.yml             # AI review of every pull request revision, with the result block
│   └── deploy.yml                # Created by this feature: input validation, re-run guard, image build, deploy step, deployment record artifact, health check
├── ISSUE_TEMPLATE/incident.yml   # Issue form with the required "Caused by deployment" field
└── pull_request_template.md      # Spec references and the Fixes-change line

deploy/
├── README.md                     # Production setup guide
├── compose.yml                   # Production: app + db, Traefik labels, configuration from environment
└── compose.dev.yml               # Local development and CI: db only

docs/adr/                         # ADR-0001 to ADR-0005

Dockerfile                        # Production image: the API with the built page
.dockerignore                     # Lets only the files that the image build needs into the build context
```

**Structure Decision**: Nx monorepo as required by the constitution, with two applications, two libraries, and two tool projects. `apps/api` is the only deployable: it runs the collector as a scheduled module and serves the built `apps/web` bundle, so the dashboard and the API share one origin and one container. `libs/metrics` has no I/O and no framework dependency, which keeps every metric testable against a hand calculation. `libs/contracts` is the single source of truth for every format that crosses a boundary (workflow to collector, API to browser). `tools/repo-ci` holds the producer side of the workflow contracts so that producer and consumer validate against the same schema.

The AI review workflow itself, the security scans, and the Traefik setup on the VPS belong to the CI/CD work described in the project brief. This feature owns the parts of the workflows listed above and the contract the AI review must follow.

Two parts of that CI/CD work are scheduled in this feature's [tasks.md](./tasks.md):

- At the end of the setup phase: the security scan workflow (`.github/workflows/security.yml`) with dependency review, secret scanning, and CodeQL. The constitution makes the security scans a gate for every slice (Principles IV and V), so they must exist before the first pull request of the foundation phase. Automated dependency updates (Renovate or Dependabot) stay in the CI/CD work.
- At the end of the foundation phase: the first version of the AI review workflow (`.github/workflows/ai-review.yml`) and the `tools/repo-ci` script that builds and validates its review body. The AI workflow metrics count only changes that received an AI review, so the review must exist before the first user story pull request.

## Implementation phasing

Each phase ends in a state that can be demonstrated. `/speckit-tasks` cuts each phase into slices of one pull request.

| Phase | Content | Depends on |
|---|---|---|
| A. Foundation | Nx workspace, `libs/contracts`, database schema and migrations, configuration, CI skeleton, security scan workflow, golden dataset and seed tool, AI review workflow | — |
| B. US1 (P1) | Delivery metrics in `libs/metrics`; dashboard endpoint; Angular page with window selector, metric cards, trend chart, definitions, "insufficient data" and "no deployments" states | A |
| C. US2 (P2) | AI workflow and traceability metrics; AI-assisted comparison with its "no comparison group available" state; context counts | B |
| D. US3 (P3) | Collector (GitHub App client, parsers, run orchestration, schedule); freshness and staleness; OAuth sign-in; manual refresh; audit records; maintainer page | A (parallel to B and C after A). Only its end-to-end tests and its visible parts need the dashboard endpoint and the page of B. |
| E. Workflow producers | `tools/repo-ci` scripts; deploy record step and re-run guard; traceability report job; incident form; PR template; `Fixes-change` check | A (parallel to B–D) |
| F. Release | Container image, Compose file, Traefik labels, production configuration; first real collection | B–E |
| G. US4 (P4, optional) | Workflow version comparison endpoint and view | C. Nothing depends on G. |

Phases B and C run on seeded data, as the spec allows ("the first two stories can be demonstrated with a one-off data load"). The workflow version of a change is collected from phase D onward because FR-007 requires it; only the comparison view is optional.

## Complexity Tracking

No constitution violations. No entries.
