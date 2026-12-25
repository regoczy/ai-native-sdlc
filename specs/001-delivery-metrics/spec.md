# Feature Specification: Delivery and AI-Workflow Metrics Dashboard

**Feature Branch**: `001-delivery-metrics`

**Created**: 2026-12-13

**Status**: Approved

**Input**: User description: "A public dashboard that shows how this repository is delivered: delivery performance (the DORA metrics) and how well the AI-assisted development workflow performs. Data comes from the repository's own development history and refreshes automatically. It should demonstrate measurable, honest KPIs for an AI-native development process."

## Clarifications

### Session 2026-12-13

- Q: When the only human in the repo is also the person who opens every pull request, what should count as a "human finding" for the AI review escape rate? → A: The agent opens pull requests from a dedicated agent account; a human finding is a comment in a "request changes" review by a person; the agent account is a third author type ("agent") and is not excluded as a bot.
- Q: How should the AI reviewer publish its findings, so the dashboard can count findings, severities and review rounds? → A: Each round is one GitHub review on the latest commit, with inline comments for line-specific findings; the review body contains a hidden `<!-- ai-review-result: {...} -->` block listing all findings with severity, including those not attached to a line; findings are counted from this block only; a round with no findings still submits a review with an empty list; the block format is defined as a contract in the plan.
- Q: How should an incident record which deployment caused it, and how should a deployment record which incident it was made to fix? → A: Each production deployment has the ID `deploy-<run number>`; an incident issue is created from an issue form with a required "Caused by deployment" field; every deployment is started with a required type input (`planned` or `unplanned`), and an unplanned deployment also requires `resolves-incident: #<issue>`.
- Q: What syntax should a pull request use to mark that it fixes an earlier merged change? → A: One or more `Fixes-change: #<PR number>` lines in the PR description, prompted by the PR template; a CI check fails if any such line points to an issue or to a pull request that is not merged. Reverts are recognized from GitHub's revert PR text or the `This reverts commit <sha>` commit message.
- Q: Which timestamp should change lead time start from? → A: The author date of the earliest commit in the pull request.
- Q: Every revision of a pull request gets a new AI review round, so a human finding that is fixed is always followed by a later round. When does a human finding count for the AI review escape rate? → A: When its review was submitted on a revision that the AI reviewer had already reviewed at that time (an "escaped finding"). Later rounds on newer revisions do not change this. A human finding on a revision the AI reviewer had not yet reviewed is not an escaped finding.

### Session 2026-12-19

- Q: Since ADR-0010, the pull request of a task can merge into the branch of a batch instead of the main branch. May a `Fixes-change:` line name such a pull request? → A: No. A change is a pull request merged into the main branch, and only a change can be followed by a fix. The line names the pull request that brought the batch to the main branch, and the CI check fails if a line points to a pull request that is not merged into the main branch.

### Session 2026-12-21

- Q: What happens to an administrative action or a refused attempt when its audit record cannot be stored? → A: Nobody gets access without a record (see Assumptions, "Audit records that cannot be stored").

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See delivery performance at a glance (Priority: P1)

A visitor (for example an engineering lead or a hiring manager) opens the dashboard and immediately sees how the tracked repository is delivering: how often it deploys, how long a change takes to reach production, how often deployments fail, how quickly failures are recovered, and how much deployment effort goes into unplanned fixes for production incidents. They can change the time window and see how each value has trended over time.

**Why this priority**: This is the core of the dashboard and already demonstrates a working, industry-standard measurement method on its own.

**Independent Test**: Can be fully tested by loading a known set of changes and deployments, opening the dashboard, and checking that the five delivery metrics and their trends match values calculated by hand.

**Acceptance Scenarios**:

1. **Given** the repository has deployments in the last 30 days, **When** a visitor opens the dashboard, **Then** they see the five DORA software delivery metrics (change lead time, deployment frequency, failed deployment recovery time, change fail rate, and deployment rework rate) for the last 30 days, each with its sample size.
2. **Given** the dashboard is open, **When** the visitor selects a different time window (7, 30, or 90 days), **Then** all metrics and trend charts update to that window.
3. **Given** a metric is shown, **When** the visitor asks for its definition, **Then** they see how it is calculated, which events count, and its known limitations, without leaving the page.
4. **Given** a metric has fewer data points than the minimum sample size in the selected window, **When** it is displayed, **Then** it is clearly flagged as "insufficient data" instead of being shown as a normal value.

---

### User Story 2 - Understand how well the AI-assisted workflow performs (Priority: P2)

A visitor wants to know whether the AI-assisted development process is under control, not just how much AI is used. They see how many issues the AI reviewer catches per change, how many review-and-fix rounds a change needs before it passes, how many problems slip past the AI review and are caught by a human reviewer, how often merged work later needs a fix, and how well the work is traced back to the specification.

**Why this priority**: This is what makes the dashboard about AI adoption rather than generic delivery. These measures stay meaningful even when all work is AI-assisted, which is the case for this repository.

**Independent Test**: Can be fully tested with a data set containing changes with AI review findings, several review rounds, human findings raised on revisions before and after their AI review, follow-up fixes, and spec references, and checking every value by hand.

**Acceptance Scenarios**:

1. **Given** AI review findings exist on changes in the window, **When** the visitor opens the AI workflow section, **Then** they see the average number of AI review findings per reviewed change and their distribution by severity where a severity was given.
2. **Given** changes went through more than one AI review round, **When** the visitor views the workflow metrics, **Then** they see the average and maximum number of review–fix rounds per reviewed change, with a trend over the window.
3. **Given** human reviewers raised findings on revisions that the AI reviewer had already reviewed, **When** the visitor views the workflow metrics, **Then** they see the AI review escape rate (the share of reviewed changes with at least one escaped finding) and the number of those findings.
4. **Given** merged changes in the window, **When** the visitor views the traceability metrics, **Then** they see the share of changes that reference at least one spec ID, and the share of acceptance scenarios covered by at least one automated test.
5. **Given** merged changes in the window, **When** the visitor views the AI workflow section, **Then** they see the share and count of AI-assisted changes as context.
6. **Given** both AI-assisted and other changes reach the minimum sample size for both comparison metrics in the window, **When** the visitor views the comparison, **Then** change lead time and follow-up fix rate are shown side by side for both groups, each with its sample size and a note that the comparison shows correlation, not cause.
7. **Given** either the AI-assisted or the other group is below the minimum sample size for a comparison metric, **When** the visitor views the comparison, **Then** they see "no comparison group available" with a short explanation, and no comparison chart, for that metric.

---

### User Story 3 - Trust that the data is current and safely collected (Priority: P3)

The maintainer needs the data to stay current without manual work, and visitors need to know how fresh it is. The maintainer can trigger a refresh on demand, but nobody else can. Every collection run and every administrative action is recorded.

**Why this priority**: The dashboard is only credible if its data is fresh and its collection follows the project's security principles. The first two stories can be demonstrated with a one-off data load before this story exists.

**Independent Test**: Can be fully tested by letting a scheduled collection run, checking the displayed "last updated" time, triggering a manual refresh with and without valid credentials, and inspecting the recorded runs.

**Acceptance Scenarios**:

1. **Given** the system is running normally, **When** a visitor opens the dashboard, **Then** they see when the data was last updated, and that time is no older than the configured refresh interval plus 10 minutes.
2. **Given** the source platform is unavailable during collection runs, **When** a visitor opens the dashboard, **Then** they see the last successfully collected data, and a visible staleness warning once the last successful collection is older than twice the refresh interval.
3. **Given** an authenticated maintainer, **When** they trigger a manual refresh, **Then** a collection run starts and is recorded with its trigger, start time, end time, outcome, and item counts.
4. **Given** an unauthenticated visitor, **When** they attempt to trigger a refresh or any other administrative action, **Then** the action is refused and the attempt is recorded.

---

### User Story 4 - Compare versions of the AI workflow (Priority: P4)

The maintainer changes the AI workflow over time: agent instructions, models, or the review loop. A visitor can compare the workflow metrics between workflow versions to see whether a change to the workflow made outcomes better or worse.

**Why this priority**: It answers the practical question an organization faces when rolling out AI: which workflow configuration is worth using. It is optional and is built only if time allows.

**Independent Test**: Can be fully tested with a data set of changes marked with two different workflow versions, checking the per-version values by hand.

**Acceptance Scenarios**:

1. **Given** changes in the window are marked with at least two workflow versions, **When** the visitor chooses to compare versions, **Then** AI review findings per change, review–fix rounds, AI review escape rate, follow-up fix rate, and change lead time are shown per version, each with its sample size.
2. **Given** a workflow version is below the minimum sample size, **When** it is shown in the comparison, **Then** its values are flagged as "insufficient data".
3. **Given** any version comparison is shown, **When** the visitor reads it, **Then** a visible note states that the comparison shows correlation, not cause.

---

### Edge Cases

- **No deployments in the window**: metrics that depend on deployments show "no deployments in this period", not zero or an error.
- **Deployments in the window, but nothing to measure for a metric**: the metric names what is missing; it does not show "no deployments in this period", zero, or an error. Change lead time shows "no changes deployed in this period" (for example when the only deployment was a rollback). Failed deployment recovery time shows "no resolved incidents in this period". Deployment rework rate shows "no deployments with complete deployment data in this period".
- **Nothing to measure for an AI workflow metric**: the metric names what is missing; it does not show zero or an error. The AI-assisted share shows "no changes merged in this period". AI review findings per reviewed change shows "no reviewed changes with complete AI review data in this period". Review–fix rounds and the AI review escape rate show "no reviewed changes in this period". The follow-up fix rate shows "no changes whose observation period ended in this period".
- **Nothing to measure for a traceability metric**: the metric names what is missing; it does not show zero or an error. The spec reference share shows "no changes merged in this period". Scenario coverage shows "no traceability report read yet" before the first traceability report is read, and "no acceptance scenarios in the traceability report" when the report lists none.
- **Changes that span window boundaries**: each metric assigns a change to a window by one point in time (see "Window attribution" under Assumptions). The same change can therefore fall into different windows for different metrics.
- **Changes whose follow-up observation period has not ended**: they are excluded from the follow-up fix rate and shown as a separate "under observation" count, together with how many of them already have a fix.
- **Changes merged but never deployed**: they are excluded from change lead time and listed as "awaiting deployment".
- **Reverted changes**: a revert is a change in its own right; the reverted change counts as followed by a fix.
- **Automated dependency updates**: changes opened by bots are excluded from all metrics by default and shown as a separate count. Changes opened by the agent account are not bot changes and are included.
- **Changes merged without an AI review**: they are excluded from AI review metrics and shown as a separate count.
- **AI review re-run on the same revision**: it does not count as a new review–fix round.
- **AI review with a missing or unreadable result block**: the round is counted, but its findings are not; the change is flagged as having incomplete AI review data instead of being counted as zero findings.
- **A deployment that fixes an incident and then fails itself**: it counts as an unplanned deployment for deployment rework rate and as a failed deployment for change fail rate.
- **Incidents that are still open**: they are not part of failed deployment recovery time, which counts resolved incidents only. The deployment that caused an open incident already counts as failed. The number of open incidents is shown as a separate count. It covers every incident that is open at the time of the last successful collection and does not depend on the selected time window.
- **Broken incident or deployment links**: an incident that names an unknown deployment ID, or an unplanned deployment that names an issue that is not an incident, is excluded from the affected metrics and shown as a data-quality warning.
- **Repeated collection of the same data**: re-running collection never creates duplicates or changes already correct values.
- **Marker added or removed after merge**: the AI-assistance status and workflow version are re-evaluated on the next collection run.
- **Fewer than two workflow versions in the window**: the version comparison shows the values of the version that exists, if any, and states "no other workflow version to compare in this period". It is not an error.
- **Source platform rate limits**: collection slows down and resumes; it never produces a partial result presented as complete.
- **Time zones**: all windows and dates use one time zone, which is shown on the dashboard.

## Requirements *(mandatory)*

### Functional Requirements

**Delivery metrics**

- **FR-001**: System MUST display the five DORA software delivery metrics for one tracked repository, grouped as throughput (change lead time, deployment frequency, failed deployment recovery time) and instability (change fail rate, deployment rework rate).
- **FR-002**: Users MUST be able to choose a time window of 7, 30, or 90 days; the default MUST be 30 days.
- **FR-003**: System MUST show a trend over time for each metric within the selected window. This applies to the delivery metrics and to the AI workflow and traceability metrics alike; only scenario coverage has no trend, because it is a snapshot (see Assumptions).
- **FR-004**: System MUST show the sample size for every metric value.
- **FR-005**: System MUST flag a metric as "insufficient data" when its sample size in the window is below 5.
- **FR-006**: System MUST provide a definition for every metric that states the calculation, the counted events, and the known limitations, reachable in one interaction from the metric.

**AI workflow metrics**

- **FR-007**: System MUST classify each merged change as AI-assisted or not, and record its workflow version when given, based on the AI-assistance marker defined in Assumptions.
- **FR-008**: System MUST display the share and the absolute count of AI-assisted merged changes in the selected window, as context.
- **FR-009**: System MUST display the average number of AI review findings per reviewed change, and their distribution by severity where a severity was given.
- **FR-010**: System MUST display the average and maximum number of review–fix rounds per reviewed change, with a trend over the window.
- **FR-011**: System MUST display the AI review escape rate: the share of reviewed changes with at least one escaped finding (a human finding raised on a revision that the AI reviewer had already reviewed), together with the number of those findings.
- **FR-012**: System MUST display the follow-up fix rate of merged changes.
- **FR-013**: System MUST display the share of merged changes that reference at least one spec ID, and the share of acceptance scenarios covered by at least one automated test.
- **FR-014**: System MUST compare change lead time and follow-up fix rate between AI-assisted and other changes. The rule applies to each of the two metrics on its own: a metric is compared only when both groups reach the minimum sample size for that metric; otherwise the system MUST show "no comparison group available" with a short explanation and no comparison chart for that metric.
- **FR-015**: System MUST allow comparing the metrics in FR-009 to FR-012 and change lead time between workflow versions, each version with its sample size. *(User Story 4, optional)*
- **FR-016**: System MUST show a note on every comparison, between AI-assisted and other changes or between workflow versions, stating that it shows correlation, not cause.

**Data collection**

- **FR-017**: System MUST collect changes, reviews, deployments, incidents, and test names from the source platform automatically at a configurable interval, defaulting to once per hour.
- **FR-018**: Collection MUST be idempotent: repeated runs over the same period MUST NOT create duplicates.
- **FR-019**: System MUST display the time of the last successful collection, and a staleness warning when the last successful collection is older than twice the refresh interval.
- **FR-020**: System MUST keep showing the last successfully collected data when a collection run fails.
- **FR-021**: System MUST exclude changes opened by bots (automation accounts other than the configured agent account, such as dependency-update bots) from all metrics by default and show their count separately.

**Security and auditability**

- **FR-022**: System MUST access the source platform with read-only permissions limited to the tracked repository.
- **FR-023**: System MUST NOT expose credentials to the browser, logs, or error messages.
- **FR-024**: Only an authenticated maintainer MUST be able to trigger a manual refresh or any other administrative action.
- **FR-025**: System MUST record every collection run (trigger, start, end, outcome, item counts) and every administrative action or refused attempt, and keep these records for at least 90 days. Assumptions names the one exception: an audit record that cannot be stored.
- **FR-026**: System MUST NOT display metrics or rankings for individual people; all metrics are aggregated at the repository level.
- **FR-027**: The public dashboard MUST be read-only and MUST NOT require visitors to sign in.

### Key Entities

- **Tracked Repository**: the single code repository whose delivery is measured; has a name and a refresh interval.
- **Change**: a unit of work proposed and merged into the main branch (a pull request). Attributes: opened, merged, and deployed times; author type (person, agent, or bot); AI-assisted flag; workflow version; number of AI review rounds; referenced spec IDs; whether it was later followed by a fix.
- **Review Finding**: a request for a change raised in review. AI findings are the entries of an AI review result block; human findings are comments in a "request changes" review by a person who is an owner, a member, or a collaborator of the repository. Attributes: the change it belongs to, source (AI reviewer or human reviewer), the revision it was raised on (for an AI finding, the revision of its review round), severity (optional), whether it is attached to a line, time raised.
- **Deployment**: a release of the main branch to production. Attributes: ID (`deploy-<run number>`), time, type (planned or unplanned), outcome, the incident it was made to resolve (if any), the changes it contains.
- **Incident**: a production failure linked to a deployment, in an issue whose author is an owner, a member, or a collaborator of the repository. Attributes: start time, resolution time, the deployment that caused it.
- **Acceptance Scenario**: a numbered scenario in a spec. Attributes: scenario ID, the spec it belongs to, the automated tests that cover it.
- **Collection Run**: one execution of data collection. Attributes: trigger (scheduled or manual), start, end, outcome, item counts.
- **Audit Record**: a record of an administrative action or a refused attempt. Attributes: action, actor, time, outcome.
- **Metric Definition**: the published description of a metric. Attributes: name, calculation, counted events, limitations, minimum sample size, whether it is a DORA metric or project-specific.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time visitor can find the current change lead time and its definition within 30 seconds, without help.
- **SC-002**: For a sample of 10 changes and 5 deployments, every displayed metric value, including the AI workflow and traceability metrics, matches a manual calculation exactly.
- **SC-003**: Under normal operation the displayed data is never older than the refresh interval plus 10 minutes.
- **SC-004**: When the source platform is unavailable, the dashboard still loads with the last known data in 100% of attempts, and it shows a staleness warning in 100% of attempts once the last successful collection is older than twice the refresh interval.
- **SC-005**: Repeating a collection run over the same period three times leaves all metric values unchanged.
- **SC-006**: A security review finds no credentials in the repository, logs, or browser traffic, and confirms that the source-platform access is read-only.
- **SC-007**: 100% of the administrative attempts that the application refuses appear in the audit records. Requests rejected by the rate limit and attempts whose audit record cannot be stored are not part of this (see Assumptions).
- **SC-008**: Whenever a comparison group is below the minimum sample size for a comparison metric, the dashboard shows "no comparison group available" and no comparison chart for that metric, in 100% of cases.

## Assumptions

- **Scope**: version 1 tracks exactly one repository: this project's own. Multiple repositories are out of scope.
- **Expected data in this repository**: nearly all changes here are AI-assisted, so the comparison between AI-assisted and other changes is expected to show "no comparison group available". This is intended: the capability is for teams with mixed AI use, and the AI workflow metrics carry the story for this repository.
- **AI-assistance marker**: a change is AI-assisted if its pull request carries the `ai-assisted` label or any of its commits has an `Assisted-by:` trailer. The trailer may name the workflow version, for example `Assisted-by: claude-code; workflow=v2`. Contributors are responsible for applying the marker; the definition page states this limitation.
- **AI review result**: each AI review round is one GitHub review, submitted by the configured AI reviewer account on the latest commit of a change. Line-specific findings also appear as inline comments for readers, but findings are counted only from a hidden `<!-- ai-review-result: {...} -->` block in the review body. The block lists all findings of the round with their severity (`high`, `medium`, or `low`) where the reviewer gave one, including findings that cannot be attached to a line. A round with no findings still submits a review with an empty list. The exact block format is a contract defined in the plan; blocks in reviews from any other account are ignored.
- **Review–fix round**: each AI review submitted on a new revision (latest commit) of a change counts as one round.
- **Agent account**: the coding agent opens pull requests from a dedicated agent account, separate from the human maintainer, so that the maintainer can review and approve them. Changes from this account have author type "agent".
- **Human findings**: a human finding is a comment in a review that requests changes, posted by a person (not the AI reviewer, the agent account, or a bot) who is an owner, a member, or a collaborator of the repository. The review of any other account is not counted. Each comment attached to a line counts as one finding. A review that requests changes without any line comment counts as one finding.
- **Escaped findings**: a human finding is an escaped finding if its review was submitted on a revision (latest commit) that the AI reviewer had already reviewed at that time. The first AI review of that revision decides; a re-run on the same revision does not change it. A later round on a newer revision does not change it either: fixing an escaped finding creates a new revision and a new round, and the finding stays escaped. A human finding on a revision that the AI reviewer had not yet reviewed is not an escaped finding, because the AI review had no chance to raise it. The AI review escape rate counts only escaped findings; the metric definition states this rule.
- **Spec references**: a change references a spec ID by naming it in its description, for example `001/FR-003` or `001/US2`.
- **Scenario coverage**: an acceptance scenario is covered if the test suite on the main branch contains a test whose name includes the scenario ID, for example `001/US1-AS3`, and that test passed on the main branch. A skipped test does not cover a scenario. Scenario coverage describes the current state of the main branch; it does not depend on the selected time window and has no trend.
- **Deployment**: a deployment is a successful run of the production deployment workflow, identified as `deploy-<run number>`; the ID is shown in the run summary. Its outcome is "failed" if it needed immediate intervention (a rollback or a hotfix), which is recorded by an incident naming it. A deployment run is never re-run: a new deployment is always a new run, so one ID identifies exactly one deployment.
- **Deployment type**: every deployment is started with a required type input, `planned` or `unplanned`. An unplanned deployment is made to resolve an open incident and also requires the input `resolves-incident: #<issue>`; the workflow refuses to start an unplanned deployment without it.
- **Incident**: an incident is an issue labelled `incident`, created from an issue form whose required "Caused by deployment" field holds the ID of the deployment that caused it, and whose author is an owner, a member, or a collaborator of the repository at the time the issue is collected. The labelled issue of any other account is not an incident. Recovery time runs from the incident's opening to its closing.
- **Follow-up fix**: a change counts as followed by a fix if, within 14 days of its merge, another change is merged that either has a `Fixes-change: #<PR number>` line naming it in its description or reverts it. A revert is recognized from GitHub's revert pull request text (`Reverts <owner>/<repo>#<N>`) or a `This reverts commit <sha>` commit message. The pull request template contains a `Fixes-change:` line, and a CI check fails a pull request if any `Fixes-change:` line points to an issue or to a pull request that is not merged into the main branch.
- **Follow-up fix rate observation**: the follow-up fix rate covers only changes whose 14-day observation period has ended, because a more recent change can still receive a fix. A change is counted in the window in which its observation period ended (its merge time plus 14 days). Changes still under observation are never part of the rate. The metric definition states that this metric lags the others by 14 days.
- **Change lead time**: measured from the author date of the earliest commit in a change's pull request to the deployment that first delivers the change to production. The author date survives rebases and squash merges, but can be set or rewritten by the commit's author; the metric definition states this limitation.
- **Central value for durations**: change lead time and failed deployment recovery time are shown as the median of the measured durations, so that one unusually long case does not dominate the value.
- **Window attribution**: each metric is assigned to a time window by one point in time. The delivery metrics use the deployment time: change lead time uses the change's first production deployment, and failed deployment recovery time uses the deployment that caused the incident. The AI workflow metrics and the spec reference share use the merge time. The follow-up fix rate uses the end of the observation period. Every metric shows its own sample size, and its definition states which rule applies.
- **Metric definitions**: the five delivery metrics follow DORA's published definitions; the AI workflow and traceability metrics are project-specific and labelled as such.
- **Audience**: the dashboard is public and contains only data that is already public in the repository.
- **Maintainer authentication**: a single maintainer account is enough for version 1.
- **Administrative actions**: an administrative action in the sense of FR-025 is a sign-in, a sign-out, or a manual refresh. Reading the lists of collection runs and audit records also needs an authenticated maintainer (FR-024), but an allowed read changes nothing and is not recorded. A refused read is recorded like every other refused attempt.
- **Rate limit on sign-in and administrative requests**: requests to the sign-in and administrative functions are rate-limited before they reach the application, so that an anonymous client cannot fill the audit records with refused attempts. A request rejected by the rate limit never reaches the application. It is not an administrative attempt in the sense of FR-025 and SC-007, and it is recorded in the access log of the proxy in front of the application, not in the audit records. Every attempt that reaches the application and is refused there is recorded in the audit records, unless the record cannot be stored.
- **Audit records that cannot be stored**: nobody gets access without a record. A sign-in whose record cannot be stored gives no session, and a refused attempt stays refused. A sign-out and a manual refresh come from a maintainer who already has access: they report an error, but the sign-out still takes effect, and a collection run that has already started goes on. These cases are the exception to FR-025 and SC-007. The API contract (contracts/dashboard-api.md) defines the responses.
