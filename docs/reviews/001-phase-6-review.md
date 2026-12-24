# Review of phase 6 (T106 to T114)

- **Date of the review**: 2026-12-24 (UTC)
- **Reviewed commit**: `909c587b1c10f4eaa0724af91caccf959e56fcd6` (`origin/main`)
- **Phase diff**: `git diff 9c06b82..909c587` (`9c06b82` is the commit that the review of phase 5 looked at)
- **Scope**: the code of the tasks T106 to T114 of spec 001 on main: the commands of `tools/repo-ci` (`traceability-report/`, `deployment-record/`, `check-fixes-change/`), the workflows `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`, the incident form `.github/ISSUE_TEMPLATE/incident.yml`, the pull request template `.github/pull_request_template.md`, the test configurations that write the JSON test reports, and each producer next to the consumer that phase 5 built in `apps/api/src/collector/`.
- **Also in the phase diff**: the pull requests that the review of phase 5 handed over (#184 to #192) with the follow-up #193, six pull requests that went to `main` before them (#178 to #183), T130 (#195), the fix of TODO-25 (#207), and two changes of `tasks.md` (#194, #208). They were checked for being in place.
- **Not in scope**: the wording of the documents of spec 001 where it does not disagree with the code, and anything that is missing because a later task adds it (the deploy step of T118, the setup guide of T119).
- **Rules reviewed against**: [AGENTS.md](../../AGENTS.md), the [constitution](../../.specify/memory/constitution.md), [docs/adr/](../adr/), and the documents under [specs/001-delivery-metrics/](../../specs/001-delivery-metrics/).
- **Already known, not reported again**: the open entries of `TODO.yaml` (TODO-8, TODO-11, TODO-13, TODO-16, TODO-17, TODO-20, TODO-22, TODO-23, TODO-24, TODO-26); see [Entries of TODO.yaml at this checkpoint](#entries-of-todoyaml-at-this-checkpoint).

This review changed no file of the code and no entry of `TODO.yaml`. It ran the gates, the end-to-end tests, and the traceability report command locally, and it ran quickstart.md V6 twice against the real repository with a local database that held no seed data. The end-to-end run loaded the golden dataset `base` into the local development database. Every finding below was checked by the review session itself, in the code at the reviewed commit or with a read-only request to GitHub; where a finding rests on a run, the section says which.

## Pull requests of the phase

32 pull requests: 27 into `main`, and 5 task pull requests into the batch branch `batch/001-producer-commands`.

| Pull request | Task | Content |
|---|---|---|
| #177 | — | Report of the review of phase 5 |
| #178 to #183 | — | Six changes that went to `main` before the hand-over: two contracts, three fixes of the collector and of the configuration, one ADR sentence |
| #184 to #192 | — | The nine pull requests of the hand-over of that report (the documents with 001/PH5-3 and 001/PH5-5, TODO-14 in the spec, 001/PH5-1, 001/PH5-7, 001/PH5-4, 001/PH5-6, TODO-11, 001/PH5-2, TODO-14 in the code) |
| #193 | — | One clause of data-model.md about the item counts |
| #194, #208 | — | The batches of phase 6 and of phase 7 in tasks.md |
| #195 | T130 | The human findings of owners, members, and collaborators |
| #196, #197 | T112, T113 | The incident form; the pull request template |
| #202 | T106, T107, T109, T110 | Batch `batch/001-producer-commands`; task pull requests #198 to #201, and #203 (the fix of a finding on the batch pull request) |
| #204 | T108 | The traceability report job of the CI workflow |
| #205 | T111 | The deploy workflow |
| #206 | T114 | The `Fixes-change` check |
| #207 | — | Fix of TODO-25 (a timeout of the database tests) |

## Summary

| ID | Title | Severity | Proposed disposition | Decision |
|---|---|---|---|---|
| 001/PH6-1 | The `Fixes-change` check is not a required status check, so it stops no merge | medium | fix | fix |
| 001/PH6-2 | The description of the deploy input `resolves-incident` is cut off at the `#` of its example | low | fix | fix |
| 001/PH6-3 | A missing test report of one project does not fail the traceability report, although two documents say so | low | fix | fix |
| 001/PH6-4 | What a re-run of a deploy run does is described wrongly in two places, and not at all for a run that had succeeded | low | fix | fix |
| 001/PH6-5 | A refused pull of the database image fails a CI run on main, and that commit gets no traceability report | low | todo | fix |
| 001/PH6-6 | No test holds the incident form and the parser of the collector together, and the test helpers describe another form | low | fix | fix |
| 001/PH6-7 | A Vitest test that is expected to fail covers a scenario, a Playwright test of that kind does not, and the contract names neither | low | fix | fix |
| 001/PH6-8 | Several tests of the producer commands pass when the behavior in their title is removed | low | fix | fix |
| 001/PH6-9 | Two commands define the form of a repository name a second time | low | fix | fix |
| 001/PH6-10 | Two TSDoc comments say what the code does not do | low | fix | fix |
| 001/PH6-11 | The `Fixes-change` line of #36 stands in backticks, so the collector reads no link, and the check passes such a line without a word | low | fix | fix |
| 001/PH6-12 | AGENTS.md says that `main` takes only a branch that is up to date; 12 of the 27 pull requests were merged behind `main` | low | fix | fix |
| 001/PH6-13 | The review guide of the batch pull request #202 says that no finding was answered with a reason; one was | low | fix | fix |

13 findings: 0 high, 1 medium, 12 low.

A finding ID has the form `001/PH6-1`: spec 001, the review that closes the checkpoint of phase 6, finding 1. It is not a spec ID.

No finding is wrong behavior of the application. The producers and the collector fit: the traceability report that the CI workflow built on main was read by the collector in a real collection run, and the deployment record that the command writes passes the reader, the schema, and the checks of the fetcher of deployments (see [Claims of the phase 6 checkpoint](#claims-of-the-phase-6-checkpoint)). The findings are about a gate that is not enforced (001/PH6-1), about texts that a human reads (001/PH6-2, 001/PH6-4, 001/PH6-10), about what the tests and the documents prove (001/PH6-3, 001/PH6-6 to 001/PH6-9), about the CI infrastructure (001/PH6-5), and about how the pull requests of this repository are read as data (001/PH6-11 to 001/PH6-13).

The maintainer decided on 2026-12-24: all 13 findings are fixed now, also 001/PH6-5, for which this review had proposed `todo`. The maintainer also decided that TODO-26, TODO-23, TODO-24, and TODO-16 are fixed at this checkpoint; see [Entries of TODO.yaml at this checkpoint](#entries-of-todoyaml-at-this-checkpoint). The section [Hand-over to the fixing session](#hand-over-to-the-fixing-session) lists the pull requests. For 001/PH6-8, 001/PH6-11, 001/PH6-12, and 001/PH6-13 the decision is "fix"; each of them leaves one choice to the maintainer, which is still open. The finding says what this review recommends.

Security findings reported to the maintainer: 2. They are not described here. Three notes on hardening that are no weakness today were told to the maintainer in the same way.

## Findings

### 001/PH6-1: The `Fixes-change` check is not a required status check, so it stops no merge

- **Severity**: medium
- **Location**: the required status checks of `main` and of the ruleset `batch branches` (repository settings); `.github/workflows/security.yml:10-16` (the list of the required checks); `.github/workflows/ci.yml:97-131` (the job "Fixes-change check")
- **Introduced by**: #206 (T114)
- **Violates**: The header of `security.yml`: "make … the pull request jobs of ci.yml ("Lint, type check, test", "End-to-end tests") required status checks, so that no pull request can be merged with a failing gate. A new pull request job of ci.yml joins this list." AGENTS.md, "Roles": "The ruleset makes GitHub refuse a merge into a batch branch before the CI gates have passed and the AI review is submitted, so that merge condition 1 does not rest on an instruction." contracts/repository-conventions.md, "Follow-up fix: `Fixes-change`": "A CI check (`tools/repo-ci` → `check-fixes-change`) fails the pull request".
- **Finding**: Both lists hold the same eight checks, and "Fixes-change check" is in neither. A pull request with a refused line shows a failed job and can still be merged, into `main` and into a batch branch. An edit of the description starts the check again, and a merge does not wait for it. The description of #206 says so: the job "becomes a gate only once it is added to the required status checks". Nothing in the repository records that open step, and the header of `security.yml` still names two jobs of `ci.yml`.

  The command itself is sound. Run against the real repository, it refused a line that names an open pull request, a closed one, one merged into a batch branch, a number that the repository does not have, and the pull request itself, and it accepted one merged into `main`. It reads the description with the parser of the collector, so both read the same lines: a probe with 57 hard inputs found no difference.
- **How to verify**: `gh api repos/<owner>/<repo>/rules/branches/batch/001-x --jq '.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'` lists eight names. For `main`, the maintainer reads the list in the branch protection.
- **Proposed disposition**: fix. The check exists so that a wrong line cannot reach the follow-up fix rate.
- **Decision**: fix.
- **Fix direction**: The maintainer adds "Fixes-change check" to both lists; only a human changes these settings. The header of `security.yml` gets the third job name, in the shared pull request for the texts of workflow files (see the hand-over). The description has the line `Fixes-change: #206`.

### 001/PH6-2: The description of the deploy input `resolves-incident` is cut off at the `#` of its example

- **Severity**: low
- **Location**: `.github/workflows/deploy.yml:28`
- **Introduced by**: #205 (T111)
- **Violates**: contracts/deployment-record.md, obligation 1: "`resolves-incident` (issue reference such as `#142`)". The line means to say "such as #142; empty for a planned deployment".
- **Finding**: The value of `description` is a plain YAML scalar, and in a plain scalar a space followed by `#` starts a comment. The description that the form "Run workflow" shows is "The open incident issue that an unplanned deployment resolves, such as". The form of the reference and the rule for a planned deployment are lost, in the one place where the person who deploys reads them. The file is valid YAML, so no gate reports it.
- **How to verify**: Parse the file with a YAML library and print `on.workflow_dispatch.inputs.resolves-incident.description`. Done in this review with `yaml` 1.10.3. The form on GitHub was not opened.
- **Proposed disposition**: fix. It is one pair of quotes.
- **Decision**: fix.
- **Fix direction**: Quote the value. The change goes into the shared pull request for the texts of workflow files, with the line `Fixes-change: #205`.

### 001/PH6-3: A missing test report of one project does not fail the traceability report, although two documents say so

- **Severity**: low
- **Location**: `tools/repo-ci/src/traceability-report/test-reports.ts:161-165` (TSDoc of `readPassedTests`) and `:257-287` (`listReportFiles`); `tools/repo-ci/src/traceability-report/traceability-report.ts:39-44` (the default paths are directories); `specs/001-delivery-metrics/quickstart.md:61`; `.github/workflows/ci.yml:79-85` and `:231-235`
- **Introduced by**: #199 (T107) and #203 (the reports of each project and the sentence of quickstart.md); both reached main in #202
- **Violates**: quickstart.md, "Automated checks": "Every test run writes a JSON report under `dist/test-reports/`: one file per Nx project under `vitest/` … A missing report fails it". The TSDoc of `readPassedTests`: "Every path must lead to at least one report, so that a missing report fails the command and is never read as a run without tests."
- **Finding**: The command reads every `.json` file that it finds in `dist/test-reports/vitest/`. It has no list of the reports it expects, and the upload step of the workflow fails only when the directory holds no file at all. Six Vitest configurations repeat the reporter line, and nothing checks that every project with tests has it. When one project writes no report, for example a new project without the line, the command and the job pass, the report is valid, and the collector accepts it. The scenarios that only this project covers then count as not covered. The error goes one way only: the coverage is too low, never too high.
- **How to verify**: After `pnpm nx run-many -t test` and `pnpm nx e2e web-e2e`, copy `dist/test-reports/vitest/` without `api.json` and run `pnpm nx run repo-ci:traceability-report -- --vitest=<the copy> --output=<a scratch file>`. Run in this review with the reports of the CI run 51584340519: exit code 0 and "13 of 18 scenarios covered" instead of 15; the two scenarios of the maintainer endpoints are missing.
- **Proposed disposition**: fix. The value is published, and the next project with tests can lower it without a failing check.
- **Decision**: fix.
- **Fix direction**: Make the command know which reports it expects, so that a missing one fails: for example one file path for each project with tests in place of the directory, as a path that names a file already fails when the file is missing. Say in quickstart.md what a new project with tests must add. A test proves that a missing report of one project fails the command. The description has the line `Fixes-change: #202`.

### 001/PH6-4: What a re-run of a deploy run does is described wrongly in two places, and not at all for a run that had succeeded

- **Severity**: low
- **Location**: `.github/workflows/deploy.yml:37-38` and `:87-94`; `specs/001-delivery-metrics/research.md:194` (R11); `specs/001-delivery-metrics/contracts/deployment-record.md:60-63` (obligation 2); `apps/api/src/collector/fetch/deployments.fetcher.ts:134-150` (only successful runs are listed)
- **Introduced by**: #205 (the comment of the workflow). The sentence of R11 comes from the planning commit `2e93bba`.
- **Violates**: The comment of the first job: "so that a reviewer never approves a run that breaks a rule". research.md R11: "The deploy job fails immediately if `github.run_attempt` is greater than 1".
- **Finding**: Two cases, both read and not run, because this review starts no deploy run.

  With "Re-run failed jobs", or a re-run of the deploy job alone, the first job does not run again. The deploy job is in the environment `production`, so GitHub asks the reviewer for the approval before the first step, and only then does the step "Refuse a re-run" fail. The step is in the right place: a condition on the job would skip it and leave a green run without a record. Only the two sentences are wrong for this case.

  A re-run of all jobs of a run that had succeeded makes attempt 2 fail in the first job, and the run is then a failed run. The collector lists only successful runs. A deployment that it stored before the re-run stays. One that it has not stored yet, because the re-run came within one collection interval, is never stored, and one that it stored without a valid record is not repaired any more. The contract says that a deployment "is not re-run", and no document says what a re-run does to a deployment that already happened.
- **How to verify**: Read the four locations.
- **Proposed disposition**: fix. It changes documents and one comment, before the first real deployment (T121).
- **Decision**: fix.
- **Fix direction**: Correct the comment of the workflow (in the shared pull request for the texts of workflow files, with the line `Fixes-change: #205`) and the sentence of R11. Add one sentence to obligation 2 of the contract: a re-run turns a successful deploy run into a failed one, which the collector does not read, so a deploy run that succeeded is never re-run. The two documents go into the shared pull request for documents.

### 001/PH6-5: A refused pull of the database image fails a CI run on main, and that commit gets no traceability report

- **Severity**: low
- **Location**: `.github/workflows/ci.yml:37` and `:143` (the image of the service container), `:19-21` (the comment), `:85` and `:200` (the test reports are kept for one day)
- **Introduced by**: The comment is from #206. The image comes from an earlier phase; #204 (T108) made a failed test job on main cost the report.
- **Violates**: The comment of the workflow: "A run on main is never cancelled, so every commit of main gets its traceability report." contracts/traceability-report.md, "Where it appears": "Produced by the CI workflow (`CI_WORKFLOW_FILE`) on every push to main".
- **Finding**: The run of the reviewed commit (51616414534) failed in "Lint, type check, test" at "Initialize containers": the registry answered the pull of `public.ecr.aws/docker/library/postgres:18-alpine` with "Data limit exceeded", three times. The job "Traceability report" was skipped, so `909c587` has no report. Since 2026-12-22 the workflow ran 97 times and failed 4 times, every time at this step: three runs on main (51616414534, 51076730878, 51005710387) and one of a pull request (51607614190). The first attempt of run 51292591458 (#194) failed the same way and was run again.

  The collector takes the latest successful run, so it keeps the report of an older commit and gives no warning; the page shows the commit of the snapshot. A re-run of the failed job repairs a run only while the test reports of the other test job exist, which is one day.
- **How to verify**: `gh run view 51616414534 --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'` and `gh run view 51616414534 --log-failed`.
- **Proposed disposition**: todo. The cause is outside the code of a task, and the failure heals with the next run. The sentence of the comment is corrected in the shared pull request for the texts of workflow files.
- **Decision**: fix. The maintainer did not take the proposal `todo`: the failure is fixed now, and no entry of `TODO.yaml` is added for it.
- **Fix direction**: Two changes. The comment says what holds: a run on main is never cancelled, and a commit gets its report when both test jobs pass. It goes into the shared pull request for the texts of workflow files. The pull of the image gets a pull request of its own, because it changes how a job gets its database. This is the second registry that refuses the shared runners: the image moved here from Docker Hub on 2026-12-17 for the same reason (commit `63c53b3`). So the fixing session first reads the logs of the four failed runs and finds out what the limit counts, and then chooses among the directions: a pull that is authenticated; a copy of the image in a registry whose limit the runners do not share, for example the package registry of this repository, read with the token of the job; or a step that starts the database and falls back to the second public registry when the first one refuses. A direction that needs a new secret or a new package starts with the maintainer, who creates both. No direction retries the tests or makes a job pass without its database: that would weaken a gate. The pull request has no `Fixes-change:` line: the cause is a limit of the registry and no change of the repository. The maintainer can run the failed job of 51616414534 again until 2026-12-25 15:38 UTC, when the Playwright report of that run expires.

### 001/PH6-6: No test holds the incident form and the parser of the collector together, and the test helpers describe another form

- **Severity**: low
- **Location**: `.github/ISSUE_TEMPLATE/incident.yml`; `apps/api/src/collector/parsers/incident.parser.spec.ts:5-20` (`formBody`); `apps/api/src/collector/testing/fixtures/issues.ts:27-30`; for contrast `apps/api/src/collector/parsers/description.parser.spec.ts:249-266`, which reads the real pull request template
- **Introduced by**: #196 (T112) added the form without such a test. The helpers are from #127 (T077).
- **Violates**: contracts/repository-conventions.md, the head of the document: "this document fixes their exact form so that templates, CI checks, and parsers agree." The TSDoc of the helpers: "An issue body as GitHub renders the incident form" and "The body of an incident as the issue form renders it".
- **Finding**: The form has one note and one required input with the label "Caused by deployment". The helpers of phase 5 build a body with the headings "What happened" and "Notes", which the form does not have. The parser reads the real form: the case of a field that is the last section of the body covers it. But the label of the form and the heading that the parser looks for are held together by nothing. A renamed label, or a removed entry of `labels`, turns every incident into one without a deployment, or into no incident, and every test still passes. The pull request template has the test that the form lacks.
- **How to verify**: `grep -rn "ISSUE_TEMPLATE" --include=*.ts apps libs tools` finds nothing. Read the form next to `formBody`.
- **Proposed disposition**: fix. It is one test and two comments.
- **Decision**: fix.
- **Fix direction**: A test of the incident parser that reads `.github/ISSUE_TEMPLATE/incident.yml`, as the test of the template reads its file: the form has the label `incident`, and a body rendered from the label of its required field (`### <label>`, an empty line, the value) gives the deployment. Bring the two helpers to the fields that the form has, or say in their comments that the extra sections stand for text that a person adds later. The pull request implements no spec ID. The line `Fixes-change: #196` is open to judgement: #196 did what its task asked.

### 001/PH6-7: A Vitest test that is expected to fail covers a scenario, a Playwright test of that kind does not, and the contract names neither

- **Severity**: low
- **Location**: `tools/repo-ci/src/traceability-report/test-reports.ts:104-127` (`readPassedVitestTests`) against `:129-146` and `:216-220` (the Playwright reader); `specs/001-delivery-metrics/contracts/traceability-report.md:21-25`
- **Introduced by**: #199 (T107), which reached main in #202
- **Violates**: The TSDoc of the Playwright reader names contracts/traceability-report.md, "How the producer builds it", for the rule that "a test that is expected to fail" covers nothing. The contract has no such sentence: it says "Only tests with the result **passed** are used. Skipped, pending, and failed tests cover nothing."
- **Finding**: The Playwright reader counts a test only when it is expected to pass. The Vitest reader counts every test with the status `passed`, and Vitest 5.1.2 writes `passed` for a test marked with `it.fails` whose body throws. Such a test, with a scenario ID in its name, covers the scenario although it states that the behavior does not work. The JSON report of Vitest does not say that a test was marked this way, so the reader cannot tell. No test of the repository is marked so today.
- **How to verify**: `grep -rnE "\b(it|test)\.fails\(" --include=*.spec.ts apps libs tools` finds nothing. In this review a scratch project outside the repository ran one such test with the Vitest of the repository and its JSON reporter: the entry has the status `passed`.
- **Proposed disposition**: fix, in the shared pull request for documents.
- **Decision**: fix.
- **Fix direction**: One sentence in the contract for both runners: a test that is expected to fail covers nothing; the Vitest report cannot show the mark, so a test that names a scenario ID is never marked as expected to fail. The TSDoc of `readPassedVitestTests` names the limit. No code changes. The line `Fixes-change: #202` is open to judgement.

### 001/PH6-8: Several tests of the producer commands pass when the behavior in their title is removed

- **Severity**: low
- **Location**: `tools/repo-ci/src/traceability-report/scenarios.spec.ts:74` and `:172`; `tools/repo-ci/src/traceability-report/traceability-report.spec.ts:234` and `:353`; `tools/repo-ci/src/check-fixes-change/check-fixes-change.spec.ts` (no case for the time limit)
- **Introduced by**: #198 (T106) and #199 (T107), which reached main in #202; #206 (T114)
- **Violates**: AGENTS.md, "Tests travel with the code". Each title states a behavior that the test does not hold.
- **Finding**: A reader of this review changed a scratch copy of the sources one line at a time and ran the 59 tests of the traceability report each time. These changes passed every test:

  | Change of the code | Test that should fail |
  |---|---|
  | A fence of the other character closes a code block | "closes a code block only with a fence of its character and length": the inner fences of the test are also shorter, so only the length is proven |
  | A closing fence must have exactly the length of the opening one | The same test: "at least as long" (TSDoc of `extractScenarioIds`) has no case |
  | Lines are split at `\n` only | "reads Windows line endings and items with continuation lines": no case has a fence with Windows line endings |
  | The size limit is 10% higher, or counts UTF-16 units and not bytes | "fails when the file would be larger than 1 MB": the report of the test is far above the limit and holds ASCII only, so the limit that the collector shares is not held |
  | A story ends only at a heading of level 3 | None: "The story ends at the next heading of level 1 to 3" is tested for level 3 only |
  | The prefix of a spec directory needs no hyphen after it | None |
  | An error of reading a `spec.md` is swallowed | None, although the TSDoc of `readScenarioIds` names the error |

  The test "fails and writes nothing when two specs have the same number (FR-013)" uses the same user story in both directories, so it proves a repeated scenario ID. Two directories `001-a` and `001-b` with different stories are read as one spec `001` without an error: the probe gave exit code 0 and the scenarios of both. The contract does not name two directories with one prefix.

  In `check-fixes-change.spec.ts` no case holds the time limit of a request; `validate-inputs.spec.ts` has that case for the same code. The entry points (`main.ts`) of the commands have no test: that a refused line gives the exit code 1 was run by hand in this review.
- **How to verify**: Make one of the changes of the table and run `pnpm nx test repo-ci`. For the two directories, run the built command with `--specs=<a directory with 001-a and 001-b>`.
- **Proposed disposition**: fix. The tests are the only check of a parser that reads Markdown by hand.
- **Decision**: fix. The choice for two spec directories with one prefix is not made yet; the maintainer makes it before pull request 5 of the hand-over starts. This review recommends that the command fails: a scenario ID starts with the number of its spec, so two directories with one number give IDs that name no single spec.
- **Fix direction**: One test case for each row of the table, and one for the time limit of the check. For two spec directories with one prefix, either the command fails, with one sentence in the contract, or the title of the test says what it proves; the maintainer chooses. The pull request implements no spec ID. The lines `Fixes-change: #202` and `Fixes-change: #206` are open to judgement.

### 001/PH6-9: Two commands define the form of a repository name a second time

- **Severity**: low
- **Location**: `tools/repo-ci/src/deployment-record/validate-inputs.ts:300`; `tools/repo-ci/src/check-fixes-change/check-fixes-change.ts:262`; `libs/contracts/src/lib/repository-name.ts` (`repositoryNameSchema`)
- **Introduced by**: #201 (T110), which reached main in #202, and #206 (T114)
- **Violates**: AGENTS.md, "Code conventions": "`libs/contracts` is the single source of every format that crosses a boundary. Import its Zod schemas; do not define a second version of a format."
- **Finding**: Both commands check `GITHUB_REPOSITORY` with `/^([^/\s]+)\/([^/\s]+)$/` before they build a URL of the GitHub API from it. `libs/contracts` exports `repositoryNameSchema` for this value, and the configuration of the API uses it. The pattern of the commands accepts values that the schema refuses, for example `../x`. GitHub Actions sets the variable, so nothing follows from it today.
- **How to verify**: Read the three locations.
- **Proposed disposition**: fix. It is two imports, and both commands send a token to the URL that they build.
- **Decision**: fix.
- **Fix direction**: Validate the variable with `repositoryNameSchema` in both commands, with one test case each for a value that only the old pattern accepts. The pull request implements no spec ID. The lines `Fixes-change: #202` and `Fixes-change: #206` are open to judgement.

### 001/PH6-10: Two TSDoc comments say what the code does not do

- **Severity**: low
- **Location**: `tools/repo-ci/src/check-fixes-change/main.ts:18-19`; `tools/repo-ci/src/traceability-report/traceability-report.ts:125-131` (`serializeTraceabilityReport`)
- **Introduced by**: #206 (T114); #199 (T107), which reached main in #202
- **Violates**: AGENTS.md, "Code conventions": a TSDoc comment documents its declaration.
- **Finding**: The entry point of the check says: "The log names the numbers of the lines, never other text of the description." The command prints only the numbers. The runner prints the environment of the step, so the log of the job holds the whole description under `PR_DESCRIPTION`. The description is public, so nothing leaks; the sentence is wrong about the log. The comment of `serializeTraceabilityReport` starts with "Writes a validated report as JSON." The function returns the text and checks its size; `runTraceabilityReport` writes the file.
- **How to verify**: `gh run view <a run of a pull request> --log | grep -n -A3 "PR_DESCRIPTION"`. Read the function.
- **Proposed disposition**: fix, in the shared pull request for documents.
- **Decision**: fix.
- **Fix direction**: The first sentence speaks of the output of the command. The second says that the function turns the report into its JSON text. The line `Fixes-change: #206` belongs to the first.

### 001/PH6-11: The `Fixes-change` line of #36 stands in backticks, so the collector reads no link, and the check passes such a line without a word

- **Severity**: low
- **Location**: The description of #36; `tools/repo-ci/src/check-fixes-change/main.ts:34-37`
- **Introduced by**: #36 (the description). The check is from #206.
- **Violates**: contracts/repository-conventions.md, "Follow-up fix: `Fixes-change`": the pattern of a line is `^Fixes-change:\s*#(\d+)\s*$`. Spec 001 counts a change as followed by a fix through this line.
- **Finding**: The description of #36 holds the line `` `Fixes-change: #4` ``, with a backtick on each side. The pattern does not match it, so the collector stores no link, and #4 does not count as a change that needed a fix. #36 was merged on the day after #4, so the link would count for the follow-up fix rate. A reader of this review ran the parser of the collector over the descriptions of all 209 pull requests; #36 is the only one with such a near miss.

  The check accepts this kind of line without a word: a line in backticks, in a list item, in a quote, with a space before it, or without the `#` prints "The description has no Fixes-change line with a number." and passes. The contract says that a line with no number is ignored, so the check follows it.
- **How to verify**: `gh pr view 36 --json body --jq .body | grep -n "Fixes-change"`.
- **Proposed disposition**: fix. The collector reads a description again in every run while the change is in the horizon, so the line can still be corrected.
- **Decision**: fix: the line of #36 is corrected. Whether the check fails a near miss is not decided yet. This review recommends no change of the contract: an ordinary sentence of a description names the word too ("has no `Fixes-change:` line"), so such a rule would refuse honest descriptions, and the next phase review runs the parser over the descriptions again.
- **Fix direction**: The description of #36 gets the line without the backticks. It was not checked whether an edit of the description of a merged pull request starts the workflows; if it starts an AI review, the review counts as a second review of the same commit. Whether the check fails a line that holds the word `Fixes-change` and does not match the pattern is a change of the contract first; the maintainer decides whether it is worth one.

### 001/PH6-12: AGENTS.md says that `main` takes only a branch that is up to date; 12 of the 27 pull requests were merged behind `main`

- **Severity**: low
- **Location**: AGENTS.md, "The batch pull request": "`main` takes a pull request only from a branch that is up to date with it."; the required status checks of `main` (repository settings)
- **Introduced by**: No pull request of the phase. The sentence is from #147.
- **Violates**: The sentence above.
- **Finding**: For 12 pull requests of the phase, the commit of `main` before the merge is not an ancestor of the head of the pull request: #180 to #183 and #185 to #192, all merged on 2026-12-22 within minutes of each other. GitHub did not refuse them, so the protection of `main` does not ask for a branch that is up to date. Either the setting or the sentence is wrong. With the rule not enforced, the gates of a pull request test its branch and not the result of the merge: the first test of the combination is the run on main after the merge. The runs on main after these merges passed, except the one that failed at the pull of the image (001/PH6-5).

  The batch pull request #202 and the five pull requests of tasks outside the batch were up to date.
- **How to verify**: For each merge commit `M` of `git log --first-parent 9c06b82..909c587`: `git merge-base --is-ancestor M^1 M^2`.
- **Proposed disposition**: fix. The maintainer chooses the direction.
- **Decision**: fix. The direction is not chosen yet; the maintainer chooses it before pull request 7 of the hand-over starts. This review recommends the sentence: with the setting, every merge into `main` makes every other open pull request wait for a new merge of `main`, a new run of the gates, and a new AI review of a commit that changes nothing, as #179 shows.
- **Fix direction**: Either the maintainer turns on the setting that requires a branch to be up to date before a merge, or the sentence of AGENTS.md says what holds, for example that it is a rule for a batch pull request only. A change of AGENTS.md is approved by the maintainer on GitHub like every change of that file.

### 001/PH6-13: The review guide of the batch pull request #202 says that no finding was answered with a reason; one was

- **Severity**: low
- **Location**: The description of #202; AGENTS.md, "The batch pull request"
- **Introduced by**: #202
- **Violates**: AGENTS.md, "The batch pull request": the description holds "a review guide for the human: the task pull requests in order, the findings that were answered with a reason and not fixed".
- **Finding**: The description of #202 says "Findings answered with a reason and not fixed: none." The second AI review of #202 raised PR202-R2-1 (medium) on the final head commit, and the answer, 25 minutes later, gives a reason and changes nothing. The description was last edited before that review. The maintainer approved the batch the next morning with a guide that does not name the finding. The reason holds: the review session read the line of the pinned Vitest version that the answer quotes.

  AGENTS.md has no rule for this case. For a fix, the orchestrator updates the description and merges the fix directly after it, so that one review reads both. An answer without a fix has no merge. An edit of the description alone starts a second review of the same commit, and where reviews are counted by commit, the new review takes the place of the review that raised the finding.
- **How to verify**: `gh pr view 202 --json body --jq .body | grep -n "answered with a reason"`, and the review comments of #202: `gh api repos/<owner>/<repo>/pulls/202/comments`.
- **Proposed disposition**: fix. The guide is what the human reads in place of every task pull request.
- **Decision**: fix. The rule is not chosen yet; the maintainer chooses it before pull request 7 of the hand-over starts. This review recommends the rule that the fix direction names.
- **Fix direction**: One sentence in AGENTS.md, "The batch pull request", that says what the orchestrator does when a finding on the batch pull request is answered with a reason and nothing is merged: for example, it names the finding to the maintainer in the session and does not edit the description. The maintainer chooses the rule. The description of #202 is not edited now, for the reason above.

## Entries of TODO.yaml at this checkpoint

These entries are known and are not findings. One `bug` entry is open: TODO-26. A `bug` entry does not outlive its phase (AGENTS.md, "Out-of-scope findings"), so it is fixed before this checkpoint is passed, or the maintainer sets it to `wontfix`.

The column "Chosen" is the decision of the maintainer of 2026-12-24. It equals the proposal of this review, except for TODO-16, where the proposal was "decide now".

| Entry | Type | State at the reviewed commit | Chosen | Reason |
|---|---|---|---|---|
| TODO-26: the web unit tests fail to start their Vitest workers when lint, type check, and the api tests run in parallel | bug | Logged in #207. In the run of this review all 20 tasks passed, and Nx reported `web:test` as a flaky task. | fix now | A `bug` entry does not outlive its phase. |
| TODO-23: the unit tests of the web project that check a time in UTC pass with a formatter in local time on a machine in UTC | improvement | Its trigger, "the next change to the test target of the web project", was reached in #203, which gave the target the `runnerConfig` that the notes of the entry name as the way to the fix. #203 did not handle the entry. | fix now | The trigger is reached, and the configuration file that the fix needs exists now. It changes the same test target as the fix of TODO-26, in a pull request of its own. |
| TODO-24: the cached api tests do not see a change of the files they read outside the project | improvement | Its trigger, "the next change to the test target of the api project", was reached in #203, which changed the Vitest configuration of the project and the `test` defaults of `nx.json`. #203 did not handle the entry. | fix now | The trigger is reached. `tools/repo-ci` shows the form of the fix: its test target names `specs/*/spec.md` as an input. |
| TODO-16: the AI reviewer in CI has no private channel for a weakness in code on main | improvement | Unchanged. Its trigger is "before the first task of phase 7". | fix now | The trigger is reached with this checkpoint. The fix starts with an ADR, and the decision that the ADR records is the maintainer's: where the reviewer in CI tells a weakness in code on main. |
| TODO-17: an account with write access can read the secrets of the AI review | improvement | Unchanged. T118 adds a secret of the environment `production`, not of the repository, so the trigger is not reached. | not now | — |
| TODO-22: the summary of a failed GitHub request does not say which request failed | improvement | Unchanged; its trigger is T121. The two real runs of this review succeeded. | not now | — |
| TODO-20: the dashboard queries use the deprecated array form of `orderBy` | improvement | Unchanged. The warning was printed in the API log of this review. | not now | — |
| TODO-8, TODO-11, TODO-13 | improvement | Unchanged; the trigger of each is T120 at the latest. TODO-11 was not seen: the end-to-end run of this review started both servers and passed. | not now | — |

TODO-14 and TODO-25 were fixed in the phase (#192, #207).

## Hand-over to the fixing session

The security findings that were reported to the maintainer are fixed first and before other work (AGENTS.md, "Questions"); they are not part of this hand-over. The pull request of this report is merged before the pull requests below, because they work from it. The table follows the decisions of the maintainer of 2026-12-24.

| Pull request | Fixes | Content | Markers in the description |
|---|---|---|---|
| 1 | 001/PH6-1, 001/PH6-2, the comments of 001/PH6-4 and 001/PH6-5 | The texts of three workflow files: the list of the required checks in the header of `security.yml`, the quoted description of the input in `deploy.yml`, the comment of its first job, and the comment on the report of each commit in `ci.yml` | `Fixes-change: #205`, `Fixes-change: #206` |
| 2 | 001/PH6-4, 001/PH6-7, 001/PH6-10 | Documents and comments: obligation 2 of contracts/deployment-record.md and research.md R11; the sentence on tests that are expected to fail in contracts/traceability-report.md with the TSDoc of the Vitest reader; the two TSDoc comments | `Fixes-change: #206` for 001/PH6-10; `Fixes-change: #202` for 001/PH6-7, open to judgement |
| 3 | 001/PH6-3 | The traceability report command fails when the report of a project is missing; quickstart.md; a test | `Fixes-change: #202` |
| 4 | 001/PH6-6 | The test that reads the incident form, and the two helpers | `Fixes-change: #196`, open to judgement |
| 5 | 001/PH6-8 | The test cases of the table, the time limit of the check, and the choice for two spec directories with one prefix | `Fixes-change: #202`, `Fixes-change: #206`, open to judgement |
| 6 | 001/PH6-9 | `repositoryNameSchema` in both commands | `Fixes-change: #202`, `Fixes-change: #206`, open to judgement |
| 7 | 001/PH6-12, 001/PH6-13 | The sentences of AGENTS.md that the maintainer chooses, if the direction is a change of the document | none |
| 8 | TODO-26 | The start of the Vitest workers of the web tests, with `offscope resolve TODO-26` | No `Fixes-change:` line while the cause is not known |
| 9 | TODO-23 | The web unit tests that check a time in UTC fail with a formatter in local time, on every machine; `offscope resolve TODO-23` | none |
| 10 | TODO-24 | The two files as inputs of the api test target, with `offscope resolve TODO-24` | none |
| 11 | 001/PH6-5 | The pull of the database image in both test jobs of `ci.yml`, in the direction that the fixing session chooses with the maintainer | none |
| 12 | TODO-16 | The ADR on a private channel for a weakness that the reviewer in CI finds in code on main, with the changes of AGENTS.md and of the review workflow that follow from it; `offscope resolve TODO-16` | none |

Without a pull request, by the maintainer: the two lists of required status checks (001/PH6-1), the description of #36 (001/PH6-11), the setting of 001/PH6-12 if that is the direction, the decision that the ADR of TODO-16 records, and a new run of the failed job of run 51616414534 (001/PH6-5).

For every pull request:

- The description names the ID of the finding or of the entry. No pull request of the table restores a behavior that the spec describes, so each says that it implements no spec ID, and it writes no text in the form of one (AGENTS.md, "Pull requests").
- The `Fixes-change:` lines decide which changes the follow-up fix rate counts as fixed. They are the proposal of this review; the maintainer may strike a line. A problem that a task of the batch introduced gets the number of the batch pull request, #202.
- The phase is closed, so the fixes are in no batch: each goes to `main` in a pull request of its own, which a human reviews.
- Pull requests 1 and 11 change workflow files, and pull request 12 may. The credential of the agent account cannot push such a branch (AGENTS.md, "Roles"), so the maintainer pushes it. Pull request 1 is the shared pull request for the texts of workflow files: it changes comments and one description, and no step, trigger, or permission.
- Pull request 2 is the shared pull request for the fixes of the review that change only comments and documents (AGENTS.md, "Phase review"). Two of its sentences change a contract; the human who approves it approves them.
- Pull requests 8, 9, 10, and 12 delete an entry of `TODO.yaml`; one that merges after another is rebased. An entry is fixed in a pull request of its own, so pull requests 8 and 9 stay apart although they change the same test target.
- No finding has the disposition `todo`, so the pull request of this report adds no entry to `TODO.yaml`.

After these pull requests and the fixes of the security findings are merged, and after the maintainer has changed the two lists of 001/PH6-1, the checkpoint of phase 6 has no open item of this review.

## Claims of the phase 6 checkpoint

The checkpoint line of tasks.md: "quickstart.md V5 passes: `pnpm nx test contracts` and `pnpm nx test repo-ci`."

"CI" below is the run of the workflow "CI" on main. The run of the reviewed commit (51616414534) failed before any test, at the pull of the database image (001/PH6-5); its end-to-end job passed. The latest run that passed is 51584340519 on `5dddcad`, whose tree differs from the reviewed commit only in `tasks.md`. The workflow "Security" passed on the reviewed commit (run 51616414498). "Locally" is a run of this review on the branch of the open pull request #209, whose tree differs from the reviewed commit only in five documents, with an uncommitted line of the maintainer in `nx.json`: `pnpm nx run-many -t lint typecheck test --skip-nx-cache` (20 tasks, all passed), `pnpm nx e2e web-e2e --skip-nx-cache` (22 tests, all passed), and `pnpm nx run repo-ci:traceability-report`.

| Claim | Holds | Evidence and limits |
|---|---|---|
| `pnpm nx test contracts` passes | yes | Locally, alone and without the cache: 394 tests in 8 files. CI on `5dddcad`: the same numbers in the report of the project. |
| `pnpm nx test repo-ci` passes | yes | Locally, alone and without the cache: 203 tests in 7 files. CI on `5dddcad`: the same numbers. Limit: 001/PH6-8. |
| V5: the examples in contracts/ pass | yes | The tests of the three schemas hold copies of the examples, and the copies equal the documents; the review compared them by reading. No test reads the documents themselves. |
| V5: a wrong `schemaVersion`, a missing field, or an unplanned deployment without an incident is rejected | yes | `deployment-record.spec.ts`, `traceability-report.spec.ts`, and `ai-review-result.spec.ts` of `libs/contracts` have a case for each. |
| V5: the producers create documents that pass the same schemas | yes | The tests of the three commands parse what the commands write with the schemas of `libs/contracts`. By hand: the built deployment record command wrote the two examples of the contract; packed as an artifact, the file passed the reader of the collector, the schema, the comparison with the run, and the limit of the incident number. The real traceability report: see below. |

The checkpoint of phase 5 left one claim open: "quickstart.md V6 can be run against the real repository once T111 has created the deploy workflow." T111 is merged, and this review ran V6 on the reviewed commit, against a local database without seed data and with the collector switched on:

| Step of V6 | Holds | Evidence and limits |
|---|---|---|
| 3: one `collection_run` with outcome `succeeded` and plausible item counts | yes | The first run took 4 min 43 s and recorded 178 changes, 259 AI review rounds, 120 findings, 0 incidents, 0 deployments, and 18 scenarios. The dashboard answered with real values and the time of that run, and with no data-quality warning. The counts are what data-model.md says they are (001/PH5-2): the deploy workflow has no run, and the report of the scenarios was read in this run. |
| 4: a second run gives identical values | yes | The second run recorded the same counts with 0 scenarios, because the stored snapshot is that of the same CI run and nothing was downloaded. The two dashboard responses differ only in `meta.asOf` and `meta.window.to`. Every table of facts has the same content, by a checksum of its rows, except `review_finding`: it has the same number of rows with new IDs, because a run replaces the findings of each change. |
| 5: the API log holds no token, key, or `Authorization` header | yes | Both logs were searched for the forms of GitHub tokens, a private key, a JWT, and the header names: no match. |

This run is the proof that the producer of T106 to T108 and the consumer fit. The collector took the latest successful run of the CI workflow on main (51584340519, not the failed run of the reviewed commit), downloaded the artifact, and stored 18 scenarios, 15 of them covered, with the commit `5dddcad` of the snapshot. The three scenarios without a test are those of User Story 4, whose tasks are open. A reader of this review built the report again from the test reports of that CI run and got the same file except for `generatedAt`, and found all 16 test titles of the repository that hold a scenario ID in it.

Limits of the run: the fetch of deployments met the real API with a workflow that has no run, so the download of a deployment record and the commit sets of a deployment have still not met real data. The deploy workflow itself has never run. Its record and upload steps stand behind the placeholder that fails, so they run for the first time in the first real deployment (T121). One planned run that the maintainer starts now would show the first job, the approval, the summary line, and the message of the placeholder.

### The fixes of the review of phase 5

- All nine pull requests of the hand-over are merged (#184 to #192) and do what the table of the report says, each with the `Fixes-change:` line that the report proposed where it proposed one. TODO-11 was not reproduced and has a new trigger; TODO-14 is resolved.
- #193 followed #184 and #185 with one clause of data-model.md. Its line `Fixes-change: #185` is open to judgement, and its description says so: #184 wrote the sentence, and #185 made it incomplete. The maintainer may want to check it, because it counts a change of the spec as a change that needed a fix.
- No description of the phase that says it implements no spec ID contains a text in the form of one. The rule of 001/PH5-7 held for all 15 such descriptions.

### The pull requests of the phase as data

The dashboard measures these pull requests, so their markers were checked for all 32 with read-only `gh` calls and `git log`:

- **AI review before the approval.** Every pull request has an AI review with one valid result block on its final head commit. The maintainer merged all 27 pull requests into `main`, each after that review. For 26 the approval came after the review and on the same commit. The exception is #179: the maintainer approved, then merged `main` into the branch, and the AI review of that merge commit came 2 minutes after the approval and had no finding. No agent account approved anything.
- **Findings.** 50 AI reviews raised 22 findings (6 medium, 16 low): 19 on pull requests into `main` and 3 on task pull requests. Every one has a written answer: 17 in the thread of the inline comment and 5 in the conversation with the ID of the finding. 21 are fixed, and one is answered with a reason (001/PH6-13). No finding was raised again.
- **Findings without an inline comment: 5.** Four name a path without a line. One (PR203-R1-1) names a line of a file that was not in the diff of the reviewed commit.
- **Human findings.** None: the maintainer requested no changes in the phase, and no review was dismissed.
- **Merge conditions of the task pull requests.** For all five: the checks passed on the head commit before the merge, the latest AI review of the head had no finding and came after the last answer, no file that configures a gate changed, no task pull request had more than two reviews, and the agent account merged with a merge commit and without an approval. Every first-parent commit of the batch branch is the merge of a task pull request. #203 changes `nx.json`, six Vitest configurations, and the Playwright configuration, which are not on the list of merge condition 5; the description of #202 names them for the human.
- **Pull requests that change a file under `.github/`.** #196, #197, #204, #205, and #206 went to `main` on their own, none through the batch, each with an AI review without a finding and then the approval of the maintainer. Their branches were pushed with the credential of the maintainer, because the credential of the agent account cannot push a workflow file; the agent account opened the pull requests.
- **Trailers.** All 47 commits that are not merge commits have the trailer with `workflow=v3`. One merge commit of the maintainer (#179, "Update branch") has none, as every merge commit.
- **Descriptions.** Every task pull request names a spec ID, and each one checked its own box in tasks.md and no other. Only T107 names a requirement in tasks.md; for the other tasks the authors chose one, and #202 says so. The batch pull request holds what AGENTS.md asks for, except the line of 001/PH6-13, and its spec IDs equal those of its task pull requests.
- **`Fixes-change:` lines.** Nine lines, each names a pull request that is merged into `main` and that introduced the code in question; two name a batch pull request, as the rule asks. #203 has none, which is right for a fix inside its own batch.

## Notes on the method

How the review was done: the review session read the rules, the three contracts, the tasks, and the earlier reports, read every source file of the three commands, the workflows, the form, and the template itself, ran the gates, the end-to-end tests, the traceability report command, and V5, read the settings of the repository and the runs of the workflows with read-only requests, and ran V6. Four readers with a fresh context each (subagents of the session) read one area in parallel: the traceability report with its consumer, the deployment record with the deploy workflow and the incident form, the `Fixes-change` check with the template and the CI workflow, and the pull requests as data. Each reader got the rules, no hypothesis, and the instruction to change no file and to keep a weakness out of every public place. The review session checked every candidate before it became a finding: in the code, with a read-only request, or by running the probe of the reader again. The skills `/code-review` and `/security-review` were not used: both read the pending changes of a branch, and the phase is on main.

The three lists below are about the findings of this report only. They say nothing about where a security finding was found or was not found, or how.

What produced findings:

- **Reading the settings next to the workflow that relies on them.** 001/PH6-1, 001/PH6-12.
- **Parsing a workflow file instead of reading it.** 001/PH6-2.
- **Running a command with one input taken away.** 001/PH6-3.
- **Changing the code one line at a time and running its tests.** 001/PH6-8.
- **Setting a template next to the test data of its consumer.** 001/PH6-6.
- **Looking at the run of the reviewed commit, not only at the last green one.** 001/PH6-5.
- **Running the parser of the collector over every description of the repository.** 001/PH6-11.
- **Comparing the review guide of a batch with the reviews that came after its last edit.** 001/PH6-13.

What produced nothing:

- contracts/traceability-report.md "How the producer builds it" and "Fields", and contracts/deployment-record.md "Fields" and the five obligations, sentence by sentence against the commands and the workflows; every clause of T106 to T114.
- The producer against the consumer, field by field and limit by limit: the names of the artifacts and of the files, the size limits, the commit that each side compares, the choice of the run, and the limit of the incident number.
- The `Fixes-change` check against the parser of the collector on 57 hard inputs (comments, the length cut, line ends, numbers, white space), and against the real API for every case of the contract.
- The deploy input check against the real API: every form of the reference, a pull request as an issue, a number that the repository does not have, a wrong token, and a redirect, which is not followed.
- The rules of AGENTS.md for workflows in the three workflow files: the trigger, the permissions of each job, the pinned actions against their release tags, and every value that reaches a script.
- The diffs of `nx.json`, `eslint.config.mjs`, and the test configurations: no gate was weakened. The one new exception of the module boundaries names the exact import of the parser, for the check only.
- The pull request template: its raw text gives no spec reference and no `Fixes-change` line to the collector or to the check, and its wording agrees with AGENTS.md.
- The incident form against the contract: the label, the required field, and the heading that GitHub renders.

Considered and not reported, with the reason:

- A test name over 300 characters, more than 50 tests of one scenario, or a second spec with a repeated scenario ID fails the traceability report only after the merge, because the job runs on pushes to main. The collector then keeps the older snapshot. This follows from the contract; the page shows the commit of the snapshot.
- A list of scenarios in a form that the reader of `spec.md` does not know (items that are indented, another form of the line "Acceptance Scenarios", a story heading with another dash) gives fewer scenarios or none, with exit code 0. The contract names one form, the spec of this repository has it, and a test holds its 18 scenarios. A second spec needs the same care.
- The check, the collector, and the CI workflow learn the main branch in different ways: the default branch of the repository, and the name `main`. Here both are `main`.
- Every edit of a title or a description runs lint, the tests, and the end-to-end tests again. #206 names the trade: a job that is skipped would count as passed.
- An incident number above 2147483647 passes the record command, and the collector then stores the record as invalid, as the contract says. The input check stops it before: GitHub has no such issue.
- The deploy workflow has no `concurrency` group. The contract asks for none; T118 decides whether two approved runs may change the server at the same time.
- The summary of a deploy run shows the deployment ID also when the deploy step then fails. Obligation 4 asks only that the summary shows it, and the message of the placeholder says that the run is no deployment.
- The label `incident` does not exist in the repository yet, so an issue from the form gets no label today. T119 names the label in the setup guide.
- `gh pr create --body-file` does not apply the pull request template; the agents copy its sections. No rule asks for the template.
- Five of the 47 commits name another model in their co-author line than the other 42. No rule covers the model of a session outside a batch.
- The entry points of the commands (`main.ts`) have no test. This holds since the first command of phase 2, and the functions they call are tested; 001/PH6-8 names it.

For the review at the end of the next phase:

- Review `git diff 909c587..origin/main`.
- Phase 7 puts the real deploy step into `deploy.yml`. Read the job as a whole again: what runs in the job that holds the secret of the environment, in which order, and what the record says when a later step fails.
- The first real deployment is the first run of the record and upload steps, and the first deployment record that the collector reads. Compare the stored deployment with the run, and its commit set with the changes that were merged before it.
- Check that the two lists of required status checks hold every pull request job of `ci.yml`, also a job that phase 7 adds.
- Check the incident path once with a real issue from the form, after the label exists.
- Run the parser of the collector over the descriptions of the phase again, for lines that were meant as markers and do not match.
