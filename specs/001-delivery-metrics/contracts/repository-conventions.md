# Contract: Repository conventions read by the collector

**Producers**: contributors, the coding agent, and the pull request and issue templates | **Consumer**: the collector | **Parsers**: `apps/api/src/collector/` with unit tests

Besides the three JSON contracts, the collector reads a small set of markers from pull requests, commits, and issues. They are defined in the spec's Assumptions; this document fixes their exact form so that templates, CI checks, and parsers agree.

General rules:

- All of this text is untrusted input. It is matched with the patterns below and never rendered as HTML, executed, or passed to an agent. Only the extracted values are stored.
- HTML comments (`<!-- … -->`) are removed from a pull request description before any marker is matched, so examples inside template comments are not counted.
- Matching is case-insensitive unless stated otherwise.
- Descriptions and messages longer than 100,000 characters are cut at that length before matching.
- GitHub lists at most 250 commits of a pull request, and the collector reads only the commits listed. In a larger pull request, a marker or an author date that only an unlisted commit has is not read, so the AI-assistance marker, the workflow version, the reverts, and the first author date can be incomplete. The collection run does not fail: one such pull request would otherwise stop every run while it is in the collection horizon.

## Accounts

| Role | Identified by | Effect |
|---|---|---|
| Agent account | Numeric account ID equals `AGENT_ACCOUNT_ID` | Pull requests have author type `agent`; its reviews are never human findings |
| AI reviewer account | Numeric account ID equals `AI_REVIEWER_ACCOUNT_ID` | Its reviews are AI review rounds |
| Bot | Account type `Bot` and not the agent account | Pull requests have author type `bot` and are left out of all metrics; its reviews are ignored unless it is the AI reviewer account |
| Person | Everything else | Author type `person`; a "request changes" review is a human finding if GitHub gives the review the `author_association` `OWNER`, `MEMBER`, or `COLLABORATOR`, and is ignored otherwise |

The roles are checked in this order for a pull request author: agent account, bot, person. For a review: AI reviewer account, agent account, bot, person.

Accounts are matched by ID, never by name. No account ID or name is stored.

## AI-assistance marker

A change is AI-assisted if either is true:

- the pull request has the label `ai-assisted` (exact, case-sensitive);
- any commit of the pull request has a trailer line matching `^Assisted-by:\s*(\S.*)$`.

Workflow version: in a trailer value, `workflow=<version>` after a semicolon, where `<version>` matches `[A-Za-z0-9._-]{1,32}`. If several commits name a version, the latest commit wins. The label alone gives no version.

```text
Assisted-by: claude-code; workflow=v2
```

## Spec references

In the pull request description, every match of:

```text
\b\d{3}/(US\d+(-AS\d+)?|FR-\d{3}|SC-\d{3})\b
```

Examples: `001/US2`, `001/FR-003`, `001/US1-AS3`. Matching is case-sensitive. The collector does not check that the referenced ID exists in a spec.

## Follow-up fix: `Fixes-change`

In the pull request description, each line matching:

```text
^Fixes-change:\s*#(\d+)\s*$
```

- One line per fixed change; several lines are allowed.
- The pull request template contains an empty `Fixes-change:` line. A line with no number is ignored, and so is a number above 2147483647 (the largest the database stores).
- A line names a change: a pull request that is merged into the main branch. A pull request that is merged into another branch is not a change. For a problem that a task of a batch introduced ([ADR-0010](../../../docs/adr/0010-batch-level-human-review.md)), the line names the pull request that brought the batch to the main branch, not the pull request of the task.
- A CI check (`tools/repo-ci` → `check-fixes-change`) fails the pull request if any such line names an issue, a pull request that is not merged into the main branch, or the pull request itself. The check reads the description from an environment variable.

## Follow-up fix: reverts

A change reverts another if either is true:

- its description contains `Reverts <owner>/<repo>#<N>` where `<owner>/<repo>` is the tracked repository;
- any of its commit messages contains `This reverts commit <sha>` (7 to 40 hexadecimal characters) and `<sha>` is the beginning of the merge commit of exactly one stored change.

A revert that cannot be resolved to a stored change is ignored. The revert of one task of a batch is such a case: its commit message names the merge commit of the task, and the stored merge commit is that of the batch. The pull request of such a revert therefore also has a `Fixes-change:` line that names the pull request of the batch.

## Incident

- An incident is an issue with the label `incident` (exact, case-sensitive) to which GitHub gives the `author_association` `OWNER`, `MEMBER`, or `COLLABORATOR`: its author is an owner, a member, or a collaborator of the repository. A labelled issue with any other association, or with none, is not an incident: it is not stored and gives no warning. The association is the one that GitHub gives when the issue is read, and it is not stored.
- It is created from the issue form `.github/ISSUE_TEMPLATE/incident.yml`, which has a required text field with the label **Caused by deployment**. GitHub renders the field into the issue body as a level-3 heading followed by the value:

```text
### Caused by deployment

deploy-57
```

- The collector reads the first match of `deploy-(\d+)` in the text between that heading and the next heading. If the run number of that match is above 2147483647 (the largest the database stores), the value counts as missing.
- The incident starts when the issue is created and ends when it is closed. A reopened issue is unresolved again.

| Situation | Effect |
|---|---|
| Heading or value missing | Incident stored without a deployment; warning `incident_missing_deployment`; excluded from change fail rate and recovery time |
| Value names a deployment that is not stored | Warning `incident_unknown_deployment`; excluded from the same metrics |
| Label removed | The incident is removed on the next collection run |
| Author no longer an owner, a member, or a collaborator | The incident is removed by the next collection run that reads the issue ([data-model.md, `incident`](../data-model.md#incident) says which stored incidents a run reads) |
| Issue deleted, or transferred to another repository | The incident is removed on the next collection run, unless it is closed and was opened before the collection horizon; that one is kept ([data-model.md, `incident`](../data-model.md#incident)) |
| Issue closed or reopened, or its "Caused by deployment" field edited | The incident stays: its end and its deployment are read again from the issue |

An issue that GitHub no longer returns is one that the tracked repository no longer has. Asked for by its number, GitHub answers that the issue was deleted (`410 Gone`), that it moved to another repository (`301 Moved Permanently`), or that it is not found (`404 Not Found`, which is also the answer for an issue moved to a repository that the collector cannot read). A client that follows the redirect of a moved issue gets either `404` or an issue of another repository: the repository that the answer names (`repository_url`) is not the tracked repository as GitHub names it at the time of the run, so a renamed tracked repository is not a move. Such an issue is not an incident of the tracked repository, so the deployment it named no longer counts as failed because of it, and an unplanned deployment that names it as resolved has a broken link. Any other answer, or a failed request, is not one of these: the run fails as a whole, as for every failed request. An issue that is missing from the list of issues of a run is not yet one that GitHub no longer returns, because the list holds only the issues updated in the collection horizon, and a page of the list skips an issue when an issue before it is deleted or transferred while the list is read ([data-model.md, `incident`](../data-model.md#incident) says what the collector does then).

## Workflows

| Setting | Meaning |
|---|---|
| `DEPLOY_WORKFLOW_FILE` | File name of the production deploy workflow, for example `deploy.yml`. Its successful runs that `workflow_dispatch` started on main are deployments ([deployment-record.md](./deployment-record.md), "Consumer behavior"). |
| `CI_WORKFLOW_FILE` | File name of the CI workflow, for example `ci.yml`. Its latest successful run on main provides the traceability report. |
