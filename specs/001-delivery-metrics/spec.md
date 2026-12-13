# Feature Specification: Delivery and AI-Workflow Metrics Dashboard

**Feature Branch**: `001-delivery-metrics`

**Created**: 2026-12-13

**Status**: Draft

**Input**: User description: "A public dashboard that shows how this repository is delivered: delivery performance (the DORA metrics) and how well the AI-assisted development workflow performs. Data comes from the repository's own development history and refreshes automatically. It should demonstrate measurable, honest KPIs for an AI-native development process."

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

**Independent Test**: Can be fully tested with a data set containing changes with AI review findings, several review rounds, human findings raised after the AI review, follow-up fixes, and spec references, and checking every value by hand.

**Acceptance Scenarios**:

1. **Given** AI review findings exist on changes in the window, **When** the visitor opens the AI workflow section, **Then** they see the average number of AI review findings per reviewed change and their distribution by severity where a severity was given.
2. **Given** changes went through more than one AI review round, **When** the visitor views the workflow metrics, **Then** they see the average and maximum number of review–fix rounds per reviewed change, with a trend over the window.
3. **Given** human reviewers raised findings on changes after the AI review had finished, **When** the visitor views the workflow metrics, **Then** they see the AI review escape rate (the share of reviewed changes with at least one human finding raised after the last AI review round) and the number of those findings.
4. **Given** merged changes in the window, **When** the visitor views the traceability metrics, **Then** they see the share of changes that reference at least one spec ID, and the share of acceptance scenarios covered by at least one automated test.
5. **Given** merged changes in the window, **When** the visitor views the AI workflow section, **Then** they see the share and count of AI-assisted changes as context.
6. **Given** both AI-assisted and other changes reach the minimum sample size in the window, **When** the visitor views the comparison, **Then** change lead time and follow-up fix rate are shown side by side for both groups, each with its sample size and a note that the comparison shows correlation, not cause.
7. **Given** either the AI-assisted or the other group is below the minimum sample size, **When** the visitor views the comparison, **Then** they see "no comparison group available" with a short explanation, and no comparison chart.

---

### User Story 3 - Trust that the data is current and safely collected (Priority: P3)

The maintainer needs the data to stay current without manual work, and visitors need to know how fresh it is. The maintainer can trigger a refresh on demand, but nobody else can. Every collection run and every administrative action is recorded.

**Why this priority**: The dashboard is only credible if its data is fresh and its collection follows the project's security principles. The first two stories can be demonstrated with a one-off data load before this story exists.

**Independent Test**: Can be fully tested by letting a scheduled collection run, checking the displayed "last updated" time, triggering a manual refresh with and without valid credentials, and inspecting the recorded runs.

**Acceptance Scenarios**:

1. **Given** the system is running normally, **When** a visitor opens the dashboard, **Then** they see when the data was last updated, and that time is no older than the configured refresh interval.
2. **Given** the source platform is unavailable during a collection run, **When** a visitor opens the dashboard, **Then** they see the last successfully collected data together with a visible staleness warning.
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
- **Changes that span window boundaries**: a change is counted in the window in which it was deployed to production.
- **Changes merged but never deployed**: they are excluded from change lead time and listed as "awaiting deployment".
- **Reverted changes**: a revert is a change in its own right; the reverted change counts as followed by a fix.
- **Automated dependency updates**: changes opened by bots are excluded from all metrics by default and shown as a separate count.
- **Changes merged without an AI review**: they are excluded from AI review metrics and shown as a separate count.
- **AI review re-run on the same revision**: it does not count as a new review–fix round.
- **A deployment that fixes an incident and then fails itself**: it counts as an unplanned deployment for deployment rework rate and as a failed deployment for change fail rate.
- **Repeated collection of the same data**: re-running collection never creates duplicates or changes already correct values.
- **Marker added or removed after merge**: the AI-assistance status and workflow version are re-evaluated on the next collection run.
- **Source platform rate limits**: collection slows down and resumes; it never produces a partial result presented as complete.
- **Time zones**: all windows and dates use one time zone, which is shown on the dashboard.

## Requirements *(mandatory)*

### Functional Requirements

**Delivery metrics**

- **FR-001**: System MUST display the five DORA software delivery metrics for one tracked repository, grouped as throughput (change lead time, deployment frequency, failed deployment recovery time) and instability (change fail rate, deployment rework rate).
- **FR-002**: Users MUST be able to choose a time window of 7, 30, or 90 days; the default MUST be 30 days.
- **FR-003**: System MUST show a trend over time for each metric within the selected window.
- **FR-004**: System MUST show the sample size for every metric value.
- **FR-005**: System MUST flag a metric as "insufficient data" when its sample size in the window is below 5.
- **FR-006**: System MUST provide a definition for every metric that states the calculation, the counted events, and the known limitations, reachable in one interaction from the metric.

**AI workflow metrics**

- **FR-007**: System MUST classify each merged change as AI-assisted or not, and record its workflow version when given, based on the AI-assistance marker defined in Assumptions.
- **FR-008**: System MUST display the share and the absolute count of AI-assisted merged changes in the selected window, as context.
- **FR-009**: System MUST display the average number of AI review findings per reviewed change, and their distribution by severity where a severity was given.
- **FR-010**: System MUST display the average and maximum number of review–fix rounds per reviewed change, with a trend over the window.
- **FR-011**: System MUST display the AI review escape rate: the share of reviewed changes with at least one human finding raised after the last AI review round, together with the number of those findings.
- **FR-012**: System MUST display the follow-up fix rate of merged changes.
- **FR-013**: System MUST display the share of merged changes that reference at least one spec ID, and the share of acceptance scenarios covered by at least one automated test.
- **FR-014**: System MUST compare change lead time and follow-up fix rate between AI-assisted and other changes only when both groups reach the minimum sample size; otherwise it MUST show "no comparison group available" with a short explanation and no comparison chart.
- **FR-015**: System MUST allow comparing the metrics in FR-009 to FR-012 and change lead time between workflow versions, each version with its sample size. *(User Story 4, optional)*
- **FR-016**: System MUST show a note on every comparison, between AI-assisted and other changes or between workflow versions, stating that it shows correlation, not cause.

**Data collection**

- **FR-017**: System MUST collect changes, reviews, deployments, incidents, and test names from the source platform automatically at a configurable interval, defaulting to once per hour.
- **FR-018**: Collection MUST be idempotent: repeated runs over the same period MUST NOT create duplicates.
- **FR-019**: System MUST display the time of the last successful collection, and a staleness warning when the last successful collection is older than twice the refresh interval.
- **FR-020**: System MUST keep showing the last successfully collected data when a collection run fails.
- **FR-021**: System MUST exclude changes opened by bots from all metrics by default and show their count separately.

**Security and auditability**

- **FR-022**: System MUST access the source platform with read-only permissions limited to the tracked repository.
- **FR-023**: System MUST NOT expose credentials to the browser, logs, or error messages.
- **FR-024**: Only an authenticated maintainer MUST be able to trigger a manual refresh or any other administrative action.
- **FR-025**: System MUST record every collection run (trigger, start, end, outcome, item counts) and every administrative action or refused attempt, and keep these records for at least 90 days.
- **FR-026**: System MUST NOT display metrics or rankings for individual people; all metrics are aggregated at the repository level.
- **FR-027**: The public dashboard MUST be read-only and MUST NOT require visitors to sign in.

### Key Entities

- **Tracked Repository**: the single code repository whose delivery is measured; has a name and a refresh interval.
- **Change**: a unit of work proposed and merged into the main branch (a pull request). Attributes: opened, merged, and deployed times; author type (person or bot); AI-assisted flag; workflow version; number of AI review rounds; referenced spec IDs; whether it was later followed by a fix.
- **Review Finding**: a review comment that asks for a change. Attributes: the change it belongs to, source (AI reviewer or human reviewer), the AI review round it follows, severity (optional), time raised.
- **Deployment**: a release of the main branch to production. Attributes: time, outcome, planned or unplanned, the incident it was made to resolve (if any), the changes it contains.
- **Incident**: a production failure linked to a deployment. Attributes: start time, resolution time, the deployment that caused it.
- **Acceptance Scenario**: a numbered scenario in a spec. Attributes: scenario ID, the spec it belongs to, the automated tests that cover it.
- **Collection Run**: one execution of data collection. Attributes: trigger (scheduled or manual), start, end, outcome, item counts.
- **Audit Record**: a record of an administrative action or a refused attempt. Attributes: action, actor, time, outcome.
- **Metric Definition**: the published description of a metric. Attributes: name, calculation, counted events, limitations, minimum sample size, whether it is a DORA metric or project-specific.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time visitor can find the current change lead time and its definition within 30 seconds, without help.
- **SC-002**: For a sample of 10 changes and 5 deployments, every displayed metric value, including the AI workflow and traceability metrics, matches a manual calculation exactly.
- **SC-003**: Under normal operation the displayed data is never older than the refresh interval plus 10 minutes.
- **SC-004**: When the source platform is unavailable, the dashboard still loads with the last known data and a staleness warning in 100% of attempts.
- **SC-005**: Repeating a collection run over the same period three times leaves all metric values unchanged.
- **SC-006**: A security review finds no credentials in the repository, logs, or browser traffic, and confirms that the source-platform access is read-only.
- **SC-007**: 100% of refused administrative attempts appear in the audit records.
- **SC-008**: Whenever a comparison group is below the minimum sample size, the dashboard shows "no comparison group available" and no comparison chart, in 100% of cases.

## Assumptions

- **Scope**: version 1 tracks exactly one repository: this project's own. Multiple repositories are out of scope.
- **Expected data in this repository**: nearly all changes here are AI-assisted, so the comparison between AI-assisted and other changes is expected to show "no comparison group available". This is intended: the capability is for teams with mixed AI use, and the AI workflow metrics carry the story for this repository.
- **AI-assistance marker**: a change is AI-assisted if its pull request carries the `ai-assisted` label or any of its commits has an `Assisted-by:` trailer. The trailer may name the workflow version, for example `Assisted-by: claude-code; workflow=v2`. Contributors are responsible for applying the marker; the definition page states this limitation.
- **AI reviewer identity**: AI review findings are the review comments posted by the configured AI reviewer account. Severity is read from a `[severity: high|medium|low]` tag at the start of the comment when present.
- **Review–fix round**: each completed AI review of a new revision of a change counts as one round.
- **Human findings**: a human finding is a comment in a review that requests changes, posted by a person who is neither the AI reviewer nor a bot.
- **Spec references**: a change references a spec ID by naming it in its description, for example `001/FR-003` or `001/US2`.
- **Scenario coverage**: an acceptance scenario is covered if the test suite on the main branch contains a test whose name includes the scenario ID, for example `001/US1-AS3`.
- **Deployment**: a deployment is a successful run of the production deployment workflow. Its outcome is "failed" if it needed immediate intervention (a rollback or a hotfix), which is recorded by linking an incident to it.
- **Unplanned deployment**: a deployment is unplanned if it was made to resolve an open incident, which is recorded by referencing that incident when the deployment is started.
- **Incident**: an incident is an issue labelled `incident` that names the deployment it relates to. Recovery time runs from the incident's opening to its closing.
- **Follow-up fix**: a change counts as followed by a fix if another change that references it with "fixes" or reverts it is merged within 14 days.
- **Change lead time**: measured from the first commit of a change to its deployment to production.
- **Metric definitions**: the five delivery metrics follow DORA's published definitions; the AI workflow and traceability metrics are project-specific and labelled as such.
- **Audience**: the dashboard is public and contains only data that is already public in the repository.
- **Maintainer authentication**: a single maintainer account is enough for version 1.
