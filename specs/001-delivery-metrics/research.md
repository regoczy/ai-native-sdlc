# Research: Delivery and AI-Workflow Metrics Dashboard

**Feature**: `001-delivery-metrics` | **Date**: 2026-12-13 | **Plan**: [plan.md](./plan.md)

This document records the technical decisions for spec 001. R1 to R8 were agreed before planning and are recorded here with their rationale. R9 to R12 are the points the plan had to resolve. R13 onward are supporting decisions made during planning.

The technology stack itself is fixed by the constitution and is not discussed here. No item is left as NEEDS CLARIFICATION.

---

## Agreed decisions

### R1. Maintainer authentication

**Decision**: A GitHub OAuth App, separate from the GitHub App that collects data, requested with no scopes. After the code exchange the server calls `GET /user`, compares the numeric `id` with the allowlist in `MAINTAINER_GITHUB_USER_IDS`, discards the GitHub access token, and sets a short-lived signed session cookie.

Details:

- Session: a JWT signed with HS256 (`jose`), valid for 30 minutes, not renewable; the maintainer signs in again after it expires. No session table.
- Cookie: `__Host-session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.
- Login CSRF: a random `state` value is stored in a 10-minute `HttpOnly` cookie and compared in the callback.
- Request CSRF: state-changing endpoints accept only `POST`, and the `Origin` header must equal the origin of the configured public base URL.
- A signed-in GitHub user who is not on the allowlist gets no session; the attempt is written to the audit records as refused.

**Rationale**:

- No scopes means the token can read only public profile data. A leaked token or a compromised dashboard gives no access to any repository (Principle IV).
- The numeric user ID never changes; a login name can be renamed and later taken over by someone else.
- A separate OAuth App keeps the collector's credentials (the GitHub App private key) out of the login flow, and the two can be rotated independently.
- A stateless 30-minute session is enough for one maintainer who presses one button, and needs no storage or cleanup.

**Alternatives considered**:

- *Static admin token in a header*: no identity for the audit record, and a long-lived secret to protect.
- *User authorization through the GitHub App*: mixes read access to the repository with the login flow.
- *Passport or an authentication service*: more parts than two HTTP calls justify.
- *Server-side sessions*: allow revocation, but add a table and cleanup for a 30-minute session.

### R2. Collector placement, overlap protection, atomic runs

**Decision**: The collector is a NestJS module in the API application, started by `@nestjs/schedule` at the interval in `COLLECT_INTERVAL_MINUTES` (default 60, at most 35791: a Node.js timer cannot wait longer). A run:

1. reserves one database connection and calls `pg_try_advisory_lock` with a fixed key; if the lock is held, the run does not start;
2. inserts a `collection_run` row with outcome `running`;
3. fetches and validates all data from GitHub in memory;
4. writes everything in one transaction, including the update of the run row to `succeeded`;
5. on any error rolls back, marks the run `failed` with a sanitized message, and releases the lock.

The first run starts 30 seconds after the application starts; later runs follow the interval. A manual refresh starts the same run with trigger `manual` and returns at once; if a run is already in progress it is refused.

A run has an overall time limit of 10 minutes. A `running` row left by a crashed process is marked `failed` by the next run, which can tell it is orphaned because it holds the lock itself.

**Rationale**:

- One deployable is the simplest thing that works for one repository and one hourly job (Principle VIII).
- The advisory lock is released by PostgreSQL when the connection ends, so a crash cannot leave a stale lock. It also covers the overlap of a scheduled and a manual run, and two containers during a restart.
- Fetching before writing keeps the transaction short and makes "never a partial result" (FR-020, the rate-limit edge case) a property of the structure. Marking success inside the same transaction means the "last updated" time can never be newer than the data.
- The run record is written outside the data transaction so that failed runs are recorded too (FR-025).

**Alternatives considered**:

- *Separate worker container or a queue*: more to deploy and monitor, no benefit at this scale.
- *Scheduled GitHub Actions workflow that pushes data to the API*: needs a write endpoint and a secret on the public service.
- *Webhooks*: need a public endpoint that accepts untrusted input, signature checks, and a catch-up job anyway.
- *Lock row in a table*: needs timeout and cleanup logic that the advisory lock gives for free.
- *Writing while fetching*: long transaction, or partial data on failure.

### R3. Test names and acceptance scenarios

**Decision**: The CI workflow on main produces a **traceability report** and uploads it as an artifact. The collector reads the report of the latest successful CI run on main. Scenario coverage is a snapshot of main: it has no time window and no trend. The dashboard shows the commit and time of the snapshot.

- The report lists every acceptance scenario found in `specs/*/spec.md` and, for each, the tests whose names contain the scenario ID.
- Tests come from the JSON reports of the Vitest and Playwright runs of that CI run. Only tests that passed count; a skipped test covers nothing.
- If the latest successful run has no readable report, the collector keeps the stored snapshot and adds a data-quality warning. The run does not fail.

**Rationale**:

- The CI run already knows the real test names. Scanning source files through the API would cost many calls and would have to imitate how two test runners build names.
- Coverage describes the current state of main, not events in a period, so a window would be misleading.
- Counting only passed tests keeps the metric honest (Principle VII): a skipped test proves nothing.

**Alternatives considered**:

- *Reading test files through the contents API*: many requests, fragile parsing, needs the repository tree.
- *Committing the report to the repository*: creates commits by automation and merge noise.
- *Listing tests without running them*: would count skipped tests.

### R4. Time zone, trend buckets, insufficient data

**Decision**:

- All times are UTC; the dashboard states this.
- `asOf` is the completion time of the last successful collection run. A window of N days covers the N UTC calendar days that end with the day of `asOf`; the last day is partial.
- Trend buckets: one per day for the 7-day and 30-day windows; 7-day buckets counted back from the window end for the 90-day window (13 buckets, the oldest covers 6 days and is marked partial).
- The minimum sample size is 5. A headline value with a smaller sample has status `insufficient_data`, and the API returns no value for it. A window with no items has status `no_data`.
- A trend bucket below the minimum keeps its value and is marked `lowSample`; the chart draws it de-emphasized. A bucket with no items is a gap.
- Deployment frequency follows the same headline rule. Its trend buckets are counts, so `lowSample` does not apply to them.

**Rationale**:

- One time zone avoids day boundaries that differ by viewer.
- Anchoring windows to `asOf` instead of the request time makes every value a function of the stored data only. Values do not drift while collection is down, and the staleness warning tells the visitor which moment they describe.
- Daily buckets for 90 days would mostly be empty or have a sample of one.
- Returning no value for a flagged headline enforces FR-005 in the API instead of relying on the page to hide it.
- Hiding low-sample buckets would leave a trend with holes; showing them at full weight would overstate them.

**Alternatives considered**:

- *Rolling N × 24 hours from the request time*: values change without new data; buckets do not align with days.
- *ISO calendar weeks*: partial buckets at both ends of the 90-day trend.
- *Dropping low-sample buckets*: hides real activity.

### R5. Contracts as Zod schemas in a shared library

**Decision**: The AI review result block, the deployment record, and the traceability report are defined as Zod schemas in `libs/contracts`, each with a `schemaVersion`. Producers (`tools/repo-ci`, the AI review prompt) and the consumer (collector) use the same schemas. The collector validates every document; one that fails validation is never partly used.

**Rationale**: These three formats are the only places where the repository's workflow and the dashboard depend on each other. One schema, imported by both sides, removes drift. A version field allows a later change without guessing.

**Alternatives considered**: *JSON Schema files* (a second schema language next to Zod); *informal conventions parsed with patterns only* (no validation, silent miscounts).

### R6. Repository name, product name, and domain

**Decision**: `GITHUB_REPOSITORY` (`owner/name`), `PRODUCT_NAME`, and `PUBLIC_BASE_URL` are environment configuration, validated at startup. The front end receives the product and repository names in the API response, so the container image is the same for every environment.

**Rationale**: The names are an open item in the project brief. Nothing in the build may depend on them. The address was decided on 2026-12-24: `https://sdlc.regoczy.dev` ([ADR-0012](../../docs/adr/0012-deploy-path.md)). It stays configuration.

### R7. Seed and fixture data

**Decision**: `tools/seed` loads a deterministic **golden dataset** into the database for local development and end-to-end tests. Its dates are offsets from the load time, so the data always falls inside the windows. The hand-calculated expected values are documented next to the dataset. The dataset is built so that every display state occurs: a normal value, "insufficient data", "no comparison group available", changes awaiting deployment, changes under observation, and each data-quality warning. Two variants exist for states that exclude each other: `mixed` (enough changes that are not AI-assisted for the comparison) and `stale` (last successful run older than twice the interval). The seed tool refuses to run when `APP_ENV=production`, and the production Compose file does not contain it.

**Rationale**: SC-002 needs a known dataset with hand-checked results. Production must show only real data (Principle VII); a hard refusal is safer than a convention.

### R8. User Story 4

**Decision**: The workflow version comparison (FR-015) is the last phase, with its own endpoint and view. The workflow version of each change is collected from the start because FR-007 requires it.

**Rationale**: The spec marks US4 as optional. A separate endpoint keeps the main dashboard response unchanged whether or not US4 is built.

---

## Points resolved in the plan

### R9. Window attribution

**Decision**: Each metric is attributed to a window by one timestamp:

| Metric group | Timestamp |
|---|---|
| Change lead time | First production deployment of the change |
| Deployment frequency, change fail rate, deployment rework rate | Deployment time |
| Failed deployment recovery time | Deployment time of the deployment that caused the incident |
| AI-assisted share, AI review findings, review–fix rounds, escape rate, spec reference share | Merge time |
| Follow-up fix rate | End of the observation period (see R10) |
| Scenario coverage | None (snapshot) |

The deployment time is `deployedAt` from the deployment record, or the run's last update time if the record is missing.

**Rationale**:

- The spec already fixes the rule for delivery metrics: a change counts in the window in which it was deployed.
- Review metrics describe what happened before the merge and are complete at merge time. Tying them to deployment would hide all review data for changes that are merged but not yet deployed, and would make the AI workflow section depend on the release rhythm.
- Recovery time uses the causing deployment's time so that the failures behind the change fail rate and the recoveries behind the recovery time are the same set.

**Consequence**: a change can be in different windows for different metrics. Every metric shows its own sample size and names its rule in its definition.

**Alternatives considered**:

- *Everything by deployment time*: review metrics lag and disappear for undeployed changes.
- *Everything by merge time*: contradicts the spec's edge case and DORA's deployment-based view.
- *Recovery time by incident closing time*: the set of failures would differ from the one used for change fail rate.

### R10. Follow-up fix rate while the observation period is open

**Decision**: The rate is calculated over changes whose 14-day observation period has ended. A change is counted in the window that contains the end of its period (merge time + 14 days). Changes still under observation are reported as a count, with the number of them that already have a fix, and are never part of the rate.

**Rationale**:

- A change merged three days ago with no fix is not known to be good. Counting it lowers the rate, and the effect is strongest in the shortest window.
- Attributing by the end of the period gives every window, including the 7-day one, a full set of changes. With plain merge-time attribution and a "mature only" filter the 7-day window could never contain a single change.
- It is the same idea as the deployment rule: a change is counted when its outcome is known.
- The cost is a 14-day lag, which the definition states. Showing the pending count and the fixes already seen keeps recent problems visible.

**Alternatives considered**:

- *Count all merged changes by merge time*: biased low for recent periods.
- *Merge-time window with only finished changes*: 7-day window always empty; 30-day window covers 16 days.
- *Include pending changes that already have a fix*: biased high.

### R11. Deployment type and incident link

**Decision**: The deploy workflow writes `deployment-record.json` after the deploy step succeeds and uploads it as the artifact `deployment-record` (90-day retention). The collector downloads it once per new deployment and validates it. Format: [contracts/deployment-record.md](./contracts/deployment-record.md).

- The first job validates the inputs before the approval step: `type` is a choice input; `unplanned` needs `resolves-incident`, which must name an open incident.
- An incident is an issue labelled `incident` whose author GitHub names an owner, a member, or a collaborator of the repository in the field `author_association` of the issue ([contracts/repository-conventions.md, "Incident"](./contracts/repository-conventions.md#incident)). The input check of the deploy workflow and the collector apply the same rule.
- A re-run fails, so a run number identifies exactly one deployment. A re-run that runs the first job again fails there, before the approval step, because `github.run_attempt` is greater than 1: a re-run of all jobs, and a re-run of the failed jobs when the first job failed. A re-run of the deploy job alone, or of the failed jobs when only the deploy job failed, does not run the first job again: the deploy job fails in its first step, after the approval.
- A successful run with a missing or invalid record is stored with `record_status` `missing` or `invalid`. It counts for deployment frequency, lead time, and change fail rate, is excluded from deployment rework rate, and produces a data-quality warning.
- The record is read within an hour of the deployment and then lives in the database, so artifact expiry does not affect history.

**Rationale**:

- `workflow_dispatch` inputs are not part of the workflow run resource, so the collector cannot read them.
- An artifact needs only `Actions: read`, which the collector already needs for the traceability report. The same download and validation code serves both.
- A JSON document can be validated strictly and can carry the deployed commit and the exact deployment time.
- The change fail rate, the failed deployment recovery time, and the number of open incidents describe how the delivery system of the repository fails and recovers. Its owners, members, and collaborators deploy and run it, so an incident is a failure that one of them reports. The human findings of R18 follow the same rule.
- GitHub gives every issue the field `author_association` in the response that the collector and the input check already read, so the rule needs no further request and no setting, and nothing about the author is stored.
- The association is the current one when the issue is read, not the one at the time the issue was opened, as for the human findings of R18. A run deletes a stored incident that it reads and that is no longer an incident ([data-model.md, `incident`](./data-model.md#incident) says which stored incidents a run reads), and a labelled issue whose author becomes an owner, a member, or a collaborator is an incident from the next run that reads it. The published definitions of the change fail rate and the failed deployment recovery time state this limitation.

**Alternatives considered**:

- *Encode the inputs in `run-name`*: readable from the run list without another call, but it is free text that must be parsed, cannot hold more fields, and has no schema.
- *GitHub Deployments API with a payload*: needs `deployments: write` in the workflow and another read permission for the collector, and duplicates the deployment that the `production` environment creates automatically.
- *Release or tag per deployment*: needs `contents: write` and adds objects to the repository.

### R12. Author type only

**Decision**: The collector classifies the pull request author while the API response is in memory and stores only `author_type`:

- `agent`: the author's numeric ID equals `AGENT_ACCOUNT_ID`;
- `bot`: the author's account type is `Bot`;
- `person`: everything else.

No login, user ID, name, or avatar URL is stored for changes or findings. A review is classified the same way while it is read (AI reviewer by `AI_REVIEWER_ACCOUNT_ID`, person, agent, or bot), and only the finding's source (`ai` or `human`) is stored. Pull request titles and finding texts are not stored either.

Audit records are the one exception: they store the actor of an administrative action (`maintainer:<id>`, `github:<id>` for a refused sign-in, or `anonymous`). They are reachable only through the maintainer endpoints.

**Rationale**: A query cannot rank people if the database has no column that identifies them. This turns FR-026 from a rule for reviewers into a property of the schema. Leaving out titles and texts also removes untrusted free text from the database and from the page.

**Alternatives considered**: *Store logins and filter in the API* (one careless query or new endpoint breaks FR-026); *store hashed logins* (still allows grouping by person).

---

## Supporting decisions

### R13. GitHub access for collection

**Decision**: A GitHub App installed only on the tracked repository, with read-only repository permissions: Metadata, Contents, Pull requests, Issues, Actions. No webhook, no user authorization. The collector uses the REST API through `octokit` with installation tokens.

Each run reads:

| Data | Source | Scope |
|---|---|---|
| Changes | Pull requests sorted by update time | Updated within the last 120 days; details only for merged ones |
| Commits of a change | Pull request commits | First author date, `Assisted-by:` trailers, revert messages |
| Reviews and review comments | Pull request reviews and comments | AI review rounds, human findings |
| Incidents | Issues with and without the label `incident`, so that a removed label is seen; by its number, each stored incident that the list does not hold and that is open or was opened in the horizon, so that a deleted or transferred issue is seen | Updated within the last 120 days |
| Deployments | Successful runs of the deploy workflow that `workflow_dispatch` started on main; every other run of the file is ignored | Created within the last 120 days; record and commit range only for runs not yet stored |
| Traceability report | Artifact of the latest successful CI run on main | Latest only |

The 120-day horizon is the largest window (90 days) plus the observation period (14 days) plus a margin. The fetch is stateless: every run re-reads the horizon. For each change it replaces the stored rounds, findings, and fix links.

Rate limits: the throttling plugin waits and retries when GitHub asks for it, within the run's time limit. If the limit is exceeded the run fails as a whole.

**Rationale**:

- A GitHub App is limited to one repository and to the listed permissions, and its tokens last one hour (FR-022, Principle IV). The project brief already decided against a personal access token.
- A stateless re-read is idempotent by construction and repairs itself: an edited description, a removed label, or a deleted comment is picked up on the next run (edge cases "marker added or removed after merge" and "repeated collection").
- A deleted or transferred issue is not an incident of the tracked repository, so its incident is removed. The list of issues does not prove it: it holds only the issues updated in the horizon, and a page skips an issue when one before it is deleted while the list is read. A stored incident that the list does not hold is therefore asked for by its number if it is open, because open incidents count at any age, or if it was opened in the horizon; a closed one from before the horizon is kept ([data-model.md, `incident`](./data-model.md#incident)). A deployment is never removed: a deleted run does not undo what reached production ([data-model.md, `deployment`](./data-model.md#deployment)).
- Expected volume: a few hundred pull requests in the horizon at about three requests each, far below the hourly limit of an installation.

**Alternatives considered**:

- *Incremental fetch with a stored watermark*: fewer requests, but state to maintain and a class of missed-update errors. Not needed at this volume.
- *GraphQL*: fewer requests, but nested pagination and a second query language.
- *Unauthenticated access to the public repository*: 60 requests per hour.
- *Decide from the list alone*: no extra request, but an incident of the horizon that a page skipped would be deleted until the next run, and a deleted or transferred open incident from before the horizon would count as open for ever.
- *Ask for every stored incident that the list does not hold*: complete, but one request for every incident ever stored, for closed rows outside the horizon that count for a metric only through a link.
- *Keep every stored incident*: no extra request, but a deleted or transferred issue keeps counting in change fail rate and in the number of open incidents.

### R14. Supporting libraries

The constitution fixes the stack. These libraries fill gaps inside it; none introduces a new kind of technology.

| Library | Used for | Why not something else |
|---|---|---|
| `@nestjs/schedule` | Interval trigger for the collector | Standard NestJS module; an external cron would be a second moving part |
| `@nestjs/serve-static` | Serving the Angular build from the API | Avoids a web server container and cross-origin setup |
| `octokit` | GitHub App authentication, pagination, throttling, retry | Hand-written token handling and rate-limit logic is error-prone |
| `pg` | PostgreSQL driver for Kysely | Kysely's standard driver |
| `jose` | Signing and verifying the session token | A reviewed implementation instead of hand-written signing |
| `cookie-parser`, `helmet` | Cookies and security headers | Standard NestJS/Express middleware |
| `fflate` | Reading the artifact archive in memory | Node.js has no built-in reader for zip archives; no dependencies; nothing is written to disk |

Not used: a chart library (R16), a UI component library, Passport, a queue, a cache, an ORM, a code generator for database types.

Tooling notes for the scaffold:

- NestJS uses decorator metadata, which Vitest's default transform does not emit. The API project's Vitest configuration needs the SWC plugin (`unplugin-swc`).
- Corepack is no longer shipped with Node.js; pnpm is installed with npm and its version is pinned in `packageManager`.

### R15. Where metrics are calculated

**Decision**: `libs/metrics` contains pure functions. Input: the stored facts of the 120 days before `asOf` and the older rows they refer to ([data-model.md, "Facts read for the dashboard"](./data-model.md#facts-read-for-the-dashboard)), `asOf`, and the window length. Output: the metric results that the API returns. The API module loads the facts with Kysely and calls the library. Results are not stored. Metric definitions (name, calculation, counted events, limitations, minimum sample size, DORA or project-specific) are constants in the same library, imported by the front end.

**Rationale**:

- A pure function can be tested with a small dataset written in the test and compared with a hand calculation (SC-002).
- At this volume, calculating on request takes milliseconds. Stored results would need invalidation and could disagree with the facts.
- Definitions next to the calculation are changed in the same pull request as the calculation (the "done" rule in the constitution).

**Alternatives considered**: *SQL aggregates or views* (harder to test by hand, logic split between SQL and TypeScript); *precomputed result tables* (unneeded state).

### R16. Front end and charts

**Decision**: An Angular single-page application with standalone components and signals. The selected window is a query parameter (`?window=30`). One request loads the whole dashboard. Trends are drawn by one small SVG component that also offers the same data as a table. Styling is plain CSS with custom properties.

**Rationale**:

- All trend charts are of one kind: up to 30 buckets, one series, de-emphasized points, gaps. A single component of this size is less than a chart library's configuration and gives full control over the de-emphasis and the accessible table.
- The comparison of AI-assisted and other changes (FR-014) is two bars per metric whose values are shown as text beside them. Its section draws the bars in HTML and CSS; it needs no chart component.
- A chart library would be a new technology that needs an ADR under Principle VIII, for no requirement that needs it.

**Alternatives considered**: *Chart.js or ECharts* (dependency and canvas accessibility work); *server-side rendering* (no need for one public page).

### R17. Linking changes to deployments

**Decision**: When a new deployment is stored, the collector reads the commits between the previous successful deployment's commit and this one (compare API) and stores their SHAs. A change's first deployment is the earliest deployment whose commit set contains the change's merge commit. For the earliest known deployment the set is the commit history reachable from its commit, limited to the 120-day horizon. The previous deployment is the one before it by deployment time, not by run number, because a run can wait for its approval while a later run is deployed. A commit that an earlier deployment already brought to production is left out: after a rollback, the range from the previous deployment contains such commits.

**Rationale**: Ancestry is the only correct test. Comparing timestamps fails when an older commit is deployed (rollback) or when a merge lands while a deployment waits for approval. Storing the commit set makes the link repeatable in the write step without further requests, and works for squash, merge, and rebase strategies.

**Alternatives considered**: *First deployment after the merge time* (wrong for rollbacks and waiting runs); *one ancestry request per change and deployment* (more requests, no stored evidence).

### R18. Counting rules for AI review

**Decision**:

- A **round** is one distinct commit on which the AI reviewer account submitted at least one review. If the same commit was reviewed more than once, the latest review is used.
- **AI findings** of a change are the sum of the findings in the result blocks of its rounds.
- A review with no block, more than one block, or a block that fails validation gives the round the status `missing` or `invalid`. The round counts; the change is excluded from the findings average and counted as "incomplete AI review data".
- A **human finding** is an inline comment of a review with state "changes requested" by a person whose `author_association` in the review is `OWNER`, `MEMBER`, or `COLLABORATOR`; a review of that kind with no inline comments counts as one finding. The review of any other account is not counted.
- An **escaped finding** is a human finding whose review was submitted on a commit (the review's `commit_id`) that has an AI review round, later than the first AI review on that commit. The escape rate counts only escaped findings.
- A **reviewed change** is a merged non-bot change with at least one round.

Why the escape rule compares per revision: the AI review runs on every revision, so the fix of a human finding creates a new revision and a new round. A rule that counts only human findings after the last round of the change would count no finding that was fixed, and the rate would stay near zero. The time of the first AI review on the commit is used, so that a re-run of the AI review on the same commit cannot turn an escaped finding into one that is not.

Known limitations, stated in the metric definitions:

- A finding that the AI reviewer repeats in a later round is counted again.
- A dismissed review no longer has the state "changes requested" in the API and is not counted.
- Whether a person's review counts is decided by the `author_association` that GitHub reports when the collector reads the review, which is the current association of the person, not the one at the time of the review. Every run re-reads the horizon, so the findings of a person who is no longer an owner, a member, or a collaborator are not counted from the next run on, and the earlier reviews of a person who becomes one are counted from then on.
- A human review submitted on a revision before the AI review of that revision has arrived is not counted as escaped, even if the AI review then misses the same problem. The same holds for a review for which GitHub no longer reports a commit.
- What the AI reviewer finds depends on its model, its effort, and its prompt. A change of these changes what the findings and the escape rate measure, and the review–fix rounds too, because every finding that is fixed adds a round. The version comparison separates the periods only if the workflow version changes. The model and the effort changed in [ADR-0009](../../docs/adr/0009-ai-review-model.md), together with the version, from `v1` to `v2`. A reviewed change without a workflow version, such as a change of a person or one marked only by the `ai-assisted` label, is in no version; for such changes the merge date of ADR-0009 is the boundary.
- The AI reviewer reads untrusted pull request content. A crafted pull request could influence the block it writes. Only blocks in reviews from the configured reviewer account are read, which stops direct forgery but not this indirect path.

### R19. Tests

**Decision**:

- *Unit* (Vitest): `libs/metrics` against hand-calculated datasets; parsers for the result block, trailers, spec references, `Fixes-change`, revert text, incident form; contract schemas with valid and invalid examples.
- *Integration* (Vitest): the API and the collector against a real PostgreSQL (Compose locally, service container in CI). GitHub is replaced by a fixture-backed `fetch` function injected into `octokit`. This covers idempotency (SC-005), failure with rollback (SC-004), the overlap lock, authentication, refusal, and audit records (SC-007).
- *End-to-end* (Playwright): visitor-facing scenarios against the golden dataset. The collector is disabled. For the maintainer page the test creates a session cookie with the test environment's session secret.

User Story 3 scenarios that need a GitHub response (manual refresh, source unavailable) are automated at the integration level. Their names carry the scenario IDs, so they count for traceability like any other test.

**Rationale**: No test depends on the network or on GitHub. The OAuth exchange and the collector are tested through the same injected `fetch`, so no mock server and no HTTP mocking library is needed.

### R20. Deployment of the application

**Decision**: One image (`app`) built in a multi-stage Dockerfile: the Angular build is copied into the NestJS image. Compose runs `app` and `db` on an internal network; only `app` is attached to Traefik. Migrations run at application start, before the HTTP server and the scheduler. Secrets (GitHub App private key, OAuth client secret, session secret, database password) come from an environment file on the VPS that is not in the repository. Logs are JSON; request headers and environment values are never logged. Traefik applies a rate limit to `/api/auth/*` and `/api/admin/*`. The deploy job builds the image in CI, pushes it to GHCR with the full commit SHA and with the tag `production`, and calls the deploy command of the server over SSH with the digest of that image; the stack on the server follows `production`, the server starts the stack only when the pulled image has that digest, and the step succeeds only when the server runs it. A last step reads `/api/health` at the public address and reports the outcome; no outcome of it fails the run, also not a missing answer ([ADR-0012](../../docs/adr/0012-deploy-path.md)). The Compose file takes the image of `app`, the host name, and the names of the Traefik network, entry point, and certificate resolver from the environment file. The image of `db` is named by digest.

**Rationale**:

- One origin for page and API: no CORS, simple cookie rules.
- The database is not reachable from outside the Compose network.
- The rate limit bounds how fast an anonymous client can create audit records for refused attempts. Requests stopped by the proxy never reach the application and appear in the proxy's access log instead; SC-007 applies to attempts the application refuses. The spec states this under Assumptions ("Rate limit on sign-in and administrative requests"), and the production setup guide says how to enable the access log.
- A successful run of the deploy workflow is a deployment for the dashboard (contracts/deployment-record.md), so the deploy step ends only when the server runs the image of the run. The tag `production` can be moved without the approval of the `production` environment, so the digest that the approved job sends decides what starts, not the tag. A deployment that breaks production is still a deployment, so the health check after it warns and does not fail the run.
- The server is shared and has rules of its own: no image is built on it, and a key of CI is bound to one deploy command. The Compose file runs there unchanged, because the names that belong to the proxy of the server are configuration.
- The deploy command pulls every image of the stack. An image of `db` that is named by a tag could move and restart the database at a deployment.

**Alternatives considered**: *Separate web server container for the front end* (one more image and routing rules); *separate database roles for migration and runtime* (little gain for a database that holds only public data and audit records); *an event to the infrastructure repository that manages the server, which then deploys* (the run would end before the server has changed; ADR-0012).
