# Quickstart: Delivery and AI-Workflow Metrics Dashboard

**Feature**: `001-delivery-metrics` | **Date**: 2026-12-13 | **Plan**: [plan.md](./plan.md)

How to run the feature locally and check that it works. The workspace does not exist yet; the commands below are the targets the implementation must provide. A command becomes usable when the phase that introduces it is merged ([plan.md, Implementation phasing](./plan.md#implementation-phasing)).

Details are not repeated here: tables are in [data-model.md](./data-model.md), formats in [contracts/](./contracts/).

## Prerequisites

- Node.js 26 LTS
- pnpm, in the version pinned by `packageManager` in `package.json` (`npm install -g pnpm@<version>`; Corepack is not shipped with Node.js 26)
- Docker with Compose (for PostgreSQL)
- For end-to-end tests: Playwright browsers (`pnpm exec playwright install chromium`)

No GitHub credentials are needed for local development or for any test.

## Setup

```bash
pnpm install
cp .env.example .env            # local defaults; contains no real secrets
docker compose -f deploy/compose.dev.yml up -d db
pnpm nx run api:migrate         # applies all migrations
pnpm nx run seed:load           # loads the golden dataset (refuses to run if APP_ENV=production)
pnpm nx serve api               # http://localhost:3000, collector disabled by .env
pnpm nx serve web               # http://localhost:4200, proxies /api to the API
```

Local `.env` values that matter:

| Variable | Local value | Meaning |
|---|---|---|
| `APP_ENV` | `development` | `production` disables the seed tool, and the API then does not start without a build of the page |
| `COLLECTOR_ENABLED` | `false` | No scheduled runs and no GitHub credentials needed |
| `DATABASE_URL` | local Compose database | |
| `SESSION_SECRET` | a fixed development value | Used by tests to create a maintainer session; refused when `APP_ENV=production`, and when the host of `PUBLIC_BASE_URL` is not `localhost`, `127.0.0.1`, or `[::1]`. With it the API listens only on `127.0.0.1` |
| `MAINTAINER_GITHUB_USER_IDS`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | placeholders | Required at startup; nobody can sign in through GitHub with the placeholders |
| `PRODUCT_NAME`, `GITHUB_REPOSITORY`, `PUBLIC_BASE_URL` | placeholders | Decided before deployment |

## The page served by the API

In production there is no web dev server: the API serves the production build of the page, on the same origin as `/api` ([research.md R20](./research.md#r20-deployment-of-the-application)). To see it locally, build the page before you start the API:

```bash
pnpm nx build web               # writes apps/web/dist/browser
pnpm nx serve api               # http://localhost:3000 serves the page and /api
```

The API looks for `apps/web/dist/browser/index.html`, relative to its own bundle in `apps/api/dist`, when it starts. Without a build it serves only `/api`, which is enough for development. The build does not follow a change of the source; the page at `http://localhost:4200` does.

## Reading the operational tables

The maintainer page shows the rows of `collection_run`, and no page shows those of `audit_record` ([data-model.md, Operational tables](./data-model.md#operational-tables)). The page and the endpoints of both tables need a maintainer session, but nobody can sign in through GitHub with the placeholders of the table above. This command prints the five latest rows of each table from the Compose database, newest first:

```bash
docker compose -f deploy/compose.dev.yml exec db psql -U metrics -d metrics \
  -c "select id, occurred_at, action, actor, outcome, detail from audit_record order by id desc limit 5" \
  -c "select id, trigger, outcome, finished_at, item_counts, error_summary from collection_run order by id desc limit 5"
```

For another database, run the two queries against that database.

## Automated checks

```bash
pnpm nx run-many -t lint typecheck test    # unit and integration tests (integration needs the db container)
pnpm nx e2e web-e2e                        # Playwright against the seeded data
pnpm nx run repo-ci:traceability-report    # writes traceability-report.json from the test reports
```

Every test run writes a JSON report under `dist/test-reports/`: one file per Nx project under `vitest/`, and `playwright/report.json`. The traceability report reads them, so it runs after both test commands. It asks Nx for the projects with a `test` target and expects `vitest/<project>.json` of each. A missing report fails it, and a run of only some tests replaces the report of its project with those tests. The report is written to `dist/traceability-report/traceability-report.json`.

A new project with tests has a `test` target, and its Vitest configuration adds a `json` reporter next to the default reporters that writes `dist/test-reports/vitest/<project>.json` in the workspace root, as the configurations of the other projects do. The `test` defaults of `nx.json` already name this file as the output of the target. Without the reporter, its report is missing and the traceability report fails.

Expected: all pass; the traceability report lists every acceptance scenario of spec 001 that is implemented so far with at least one test.

The checks assume that no other heavy disk work runs on the same drive, such as another `pnpm install` or a second test run in another worktree. Under such load the web unit tests can fail to start their workers within the fixed 60-second limit of Vitest ("Timeout waiting for worker to respond"). This is not a failure of the code: run the checks again when the drive is idle.

## Validation scenarios

The expected numbers for the golden dataset are hand-calculated and documented next to it (`tools/seed/golden/README.md`). "Matches" below means exactly equal to that document (SC-002).

A step that loads a variant and reloads needs a response that the browser has not cached. The dashboard response carries `Cache-Control: public, max-age=60` ([contracts/dashboard-api.md](./contracts/dashboard-api.md)), so a reload within 60 seconds of the last request of the page for the same window shows the dataset that was loaded before, and nothing on the page says so. After loading a variant, either wait until 60 seconds have passed since the page last loaded its data and then reload, or close every private window and open the page in a new one (private windows of one browser share their cache).

### V1. Delivery metrics (US1)

1. Open `http://localhost:4200`.
2. **Expect**: five delivery metrics, grouped as throughput and instability, for the last 30 days, each with its sample size; values match the golden dataset (`001/US1-AS1`).
3. Select 7 days, then 90 days. **Expect**: all values and trends change; the URL contains `?window=`; the 90-day trend has weekly buckets (`001/US1-AS2`).
4. Open the definition of change lead time. **Expect**: calculation, counted events, attribution rule, and limitations, without leaving the page (`001/US1-AS3`, SC-001).
5. In the 7-day window, find failed deployment recovery time. **Expect**: "insufficient data" with the sample size, no value (`001/US1-AS4`).
6. **Expect**: the page states that all times are UTC and shows the "awaiting deployment" list.

### V2. AI workflow and traceability metrics (US2)

1. On the same page, open the AI workflow section.
2. **Expect**: AI review findings per reviewed change with the severity distribution; mean and maximum review–fix rounds with a trend; escape rate with the number of escaped findings; spec reference share; scenario coverage with the commit of its snapshot; AI-assisted share with its count. All match the golden dataset (`001/US2-AS1` to `AS5`).
3. **Expect**: follow-up fix rate shows the number of changes still under observation, and its definition states the 14-day lag.
4. **Expect**: the comparison shows "no comparison group available" with an explanation and no chart, because the golden dataset has fewer than 5 changes that are not AI-assisted (`001/US2-AS7`, SC-008).
5. Load the variant with a comparison group and reload as described at the head of the validation scenarios:

   ```bash
   pnpm nx run seed:load -- --variant=mixed
   ```

   **Expect**: change lead time and follow-up fix rate side by side for both groups, each with its sample size, and the note "correlation, not cause" (`001/US2-AS6`).

### V3. Freshness, refresh, and audit (US3)

1. **Expect** on the dashboard: "last updated" equals the completion time of the seeded successful run (`001/US3-AS1`).
2. Load the stale variant and reload as described at the head of the validation scenarios:

   ```bash
   pnpm nx run seed:load -- --variant=stale
   ```

   **Expect**: the same values as `base` (V1, and V2 up to step 4), not those of `mixed`, and a visible staleness warning (`001/US3-AS2`, SC-004).
3. Without signing in, call the refresh endpoint:

   ```bash
   curl -i -X POST http://localhost:3000/api/admin/collection-runs
   ```

   **Expect**: `401`, and a new audit record with action `admin.access`, actor `anonymous`, outcome `refused` (`001/US3-AS4`, SC-007): the first row of `audit_record` that the command of [Reading the operational tables](#reading-the-operational-tables) prints.
4. Manual refresh by a maintainer, collection failure with rollback, repeated runs, and overlapping runs are checked by the integration tests, which replace GitHub with fixtures:

   ```bash
   pnpm nx test api -- collector admin auth
   ```

   **Expect**: tests named `001/US3-AS3`, `001/US3-AS4`, and the checks for SC-005 (three identical runs leave all values unchanged) and FR-020 (a failed run leaves the data untouched) pass.

### V4. Workflow version comparison (US4, optional)

Only if phase G is built. With the golden dataset, open the version comparison.

**Expect**: the five metrics per workflow version with sample sizes; the version with fewer than 5 changes flagged "insufficient data"; the correlation note (`001/US4-AS1` to `AS3`).

### V5. Workflow contracts

```bash
pnpm nx test contracts          # valid and invalid examples for the three schemas
pnpm nx test repo-ci            # producers create documents that pass the same schemas
```

**Expect**: the examples in [contracts/](./contracts/) pass; documents with a wrong `schemaVersion`, a missing field, or an unplanned deployment without an incident are rejected.

### V6. Collection against the real repository

Needs the GitHub App (read-only, installed on the tracked repository) and its credentials in `.env`, and the deploy workflow that `DEPLOY_WORKFLOW_FILE` names, which task T111 of [tasks.md](./tasks.md) creates. Every run lists the runs of that workflow after it has fetched changes, reviews, and incidents; before the workflow exists, GitHub answers that request with `404` and the run fails. Do this against a database that holds no seed data.

1. Set `COLLECTOR_ENABLED=true`, `GITHUB_REPOSITORY`, `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `AGENT_ACCOUNT_ID`, `AI_REVIEWER_ACCOUNT_ID`, `DEPLOY_WORKFLOW_FILE`, `CI_WORKFLOW_FILE`.
2. Start the API and wait for the first run (it starts 30 seconds after startup).
3. **Expect**: one `collection_run` with outcome `succeeded` and plausible item counts, read with the command of [Reading the operational tables](#reading-the-operational-tables) ([data-model.md `collection_run`](./data-model.md#collection_run) says what each count means); the dashboard shows real values and the time of that run.
4. Restart the API so that a second run happens. **Expect**: identical values (SC-005).
5. Inspect the API log. **Expect**: no token, key, or `Authorization` header (SC-006).

## Production checks after deployment

1. The dashboard loads at the public URL without sign-in and shows real data only.
2. `GET /api/health` answers `200`.
3. "Last updated" is no older than the refresh interval plus 10 minutes (SC-003).
4. Signing in with the maintainer's GitHub account reaches the maintainer page; signing in with any other account is refused and recorded.
5. A manual refresh creates a `manual` run and a `collection.trigger` audit record.
6. Browser developer tools show no credential in any request, response, or script (SC-006).
7. Read-only access: the installation page of the GitHub App shows this repository as the only repository and exactly five repository permissions, all read-only (Metadata, Contents, Pull requests, Issues, Actions) (SC-006, FR-022).
8. Response times, measured once and not a CI gate: 50 requests to `GET /api/v1/dashboard` answer in under 300 ms at the 95th percentile, and the dashboard shows the five delivery metrics within 2 seconds of the start of navigation, in desktop Chrome without network throttling ([plan.md, Technical Context](./plan.md#technical-context)).
9. First-time visitor, checked once by hand: a person who has not seen the dashboard before opens the public URL and finds the current change lead time and its definition within 30 seconds, without help (SC-001).
