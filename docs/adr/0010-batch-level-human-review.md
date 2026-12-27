# ADR-0010: A human reviews a batch, and the AI review gates its tasks

- Status: Accepted
- Date: 2026-12-19

## Context

Every task is one pull request, and a human approves and merges each of them ([constitution](../../.specify/memory/constitution.md), Principle II and "Development Workflow and Quality Gates"). From 2026-12-13 to 2026-12-19 the repository merged 133 pull requests into `main`, 132 of them opened by the agent account. They cover the first 90 of the 129 tasks of spec 001, and the fixes, reports, and documents around them. The median time from opening a pull request to its merge was 11 minutes, and 40 pull requests were merged on the busiest day.

One pull request does not wait long. The limit is the maintainer: the work moves only while the maintainer is present to read a diff and approve it every few minutes. The maintainer judged on 2026-12-19 that a team would not adopt the kit in this form, because a human review of every task does not keep up with the speed of the agents. A reference kit whose workflow is not worth adopting misses its purpose ([project brief](../project-brief.md)).

Two parts of the current workflow already point to a larger unit of human review:

- The phase review ([ADR-0008](0008-phase-review.md)) exists because the review of one task cannot see a mismatch between two tasks. It finds such a mismatch after the tasks are merged.
- [Spec 001](../../specs/001-delivery-metrics/spec.md), "Key Entities", defines a change as a pull request merged into the main branch, and the collector reads only those. A larger pull request into `main` needs no change of the collector.

## Decision

A human reviews a batch instead of every task. Inside a batch, a task merges on the CI gates and the AI review alone. This is workflow version `v3`. The maintainer decided it on 2026-12-19. It starts with task T091 of spec 001; T001 to T090 were built with `v1` and `v2`.

### Batches, branches, and pull requests

- A **batch** is a set of tasks that one pull request brings to `main`: a user story, a phase, or a named part of one. `tasks.md` says which tasks form a batch. The unit is not called a story, so that it is not taken for a user story of a spec: a user story can reach `main` in several batches, and a batch can hold tasks that belong to no user story.
- A batch has a **batch branch**, `batch/<spec>-<name>`, created from the current `main`.
- A task has a task branch, created from the batch branch. The **task pull request** goes from the task branch into the batch branch.
- The **batch pull request** goes from the batch branch into `main`.
- The base branch tells the two apart: a pull request into a batch branch is a task pull request.
- Every other pull request into `main` stays as it is: an ADR, the fix of a `TODO.yaml` entry, a phase review report, or a change of the maintainer is reviewed and merged by a human.

### Roles

| Role | Who | Model | What it does |
|---|---|---|---|
| Orchestrator | A session that the maintainer starts for one batch | Claude Opus 5.5; Claude Opus 5.6 since [ADR-0015](0015-coding-model-opus-5-6.md) | Creates the batch branch. Starts one coding agent for each task, in the order of `tasks.md`, one after the other. Merges a task pull request when its merge conditions hold. Opens the batch pull request. Brings questions to the maintainer. |
| Coding agent | A session with a fresh context that the orchestrator starts for one task | Claude Opus 5.5; Claude Opus 5.6 since [ADR-0015](0015-coding-model-opus-5-6.md) | Implements the task, opens the task pull request from the agent account, fixes or answers the findings, and reports to the orchestrator. It ends with the task. |
| Task reviewer | The AI review in CI on a task pull request | Claude Opus 5.5 at high effort ([ADR-0009](0009-ai-review-model.md)) | Reviews the diff of one task. |
| Batch reviewer | The AI review in CI on a batch pull request | Claude Fable 5.2 at high effort | Reviews the diff of the whole batch. |
| Maintainer | A human | | Answers the questions, reviews the batch pull request, approves it, and merges it. |

- **The orchestrator writes no code of a task and fixes no finding.** The session that merges a pull request is not the session that wrote it. It makes no commit. When the batch needs a change of `main`, or `main` conflicts with the batch branch, a coding agent merges `main` into a task branch, and the result goes through a task pull request like any other change. Until the pull request that brings these rules into AGENTS.md (#147), this ADR let the orchestrator push a merge of `main` without a conflict into the batch branch. That does not fit step 3 of "What follows": a branch that requires status checks takes no direct push.
- **A coding agent never merges a pull request.** Both sessions act through the agent account, so GitHub cannot tell the coding agent from the orchestrator. The rule is an instruction to the coding agent.
- **The state of a batch is in the repository and on GitHub**, not in the context of the orchestrator: the checkboxes of `tasks.md` on the batch branch, the task pull requests, and their reviews. A new orchestrator session can continue a batch from them.

### Merge conditions of a task pull request

The orchestrator merges only a task pull request of its own batch that a coding agent of the batch opened, and only when all of the following hold. A new orchestrator session takes over the open task pull requests of the session before it, because the state of a batch is not in the context of the orchestrator ("Roles"). Until #147, this sentence named only the pull request of a coding agent that the orchestrator itself started. For the orchestrator the conditions are a check and not a judgment: whether the change is good is judged by the task reviewer, and the orchestrator does not overrule it in either direction.

1. Every CI gate, including the security scans, has passed on the head commit.
2. The latest AI review of the head commit has no finding, and it was submitted after the last answer to a finding. An answered finding is therefore closed by the reviewer, in a later round, and not by the agent that answered it. After an answer without a fix, the coding agent pushes an empty commit, and the review of that commit is the later round. The maintainer decided this on 2026-12-21, against starting the workflow run again. A second review of the same commit takes the place of the first where reviews are counted by commit ([ai-review-result.md](../../specs/001-delivery-metrics/contracts/ai-review-result.md), "Consumer behavior"): the answered finding would leave the findings of the pull request, and the answer would add no round. With the empty commit the record shows what happened.
3. A finding about security is fixed. Only the maintainer can accept a written reason for it, with a comment of their own on the pull request.
4. The limit is three review rounds. If the third round still has a finding, the orchestrator stops and asks the maintainer. A round is here one AI review, with the number that the finding IDs carry, and not one reviewed commit. The maintainer decided this on 2026-12-21: the number can be read from an ID, and an edit of the description, which starts a second review of the same commit, cannot get around the limit.
5. The pull request changes no file that configures the gates or the reviewer: a file under `.github/` or `.claude/`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, or the constitution. A pull request runs the workflows of its own head commit, and the task reviewer loads its rules and its configuration from that commit, so a change of these files can alter the gates and the rules that conditions 1 and 2 rely on. AGENTS.md holds the list, and a file that later configures a gate or the reviewer is added to it. The orchestrator merges such a pull request only after the maintainer has reviewed and approved it on GitHub.

If a condition cannot be met, the orchestrator asks the maintainer. It never merges by exception. A task pull request merges with a merge commit.

### Escalation

A coding agent asks the orchestrator. The orchestrator answers from the spec and the design documents, or asks the maintainer. The following always go to the maintainer:

- a behavior that the spec does not describe (Principle I);
- a decision with lasting impact, which needs an ADR;
- a security weakness in code that is already on `main`;
- the round limit;
- anything that would weaken a gate.

The description of the batch pull request lists the questions that reached the maintainer and the answers (Principle VI).

### The batch pull request

The orchestrator opens it from the agent account after the last task is merged. Its description holds:

- the spec IDs of all its tasks;
- the `Fixes-change:` lines of its task pull requests that name a change on `main`, because the collector reads only pull requests into `main`. A pull request into a batch branch has no `Fixes-change:` line for a task pull request of the same batch: that fix is part of the batch, and a task pull request is not a change of the dashboard;
- a review guide: the task pull requests in order, the findings that were answered with a reason and not fixed, the questions that reached the maintainer, the acceptance scenarios with the tests that prove them, and an order for reading the changed files.

The batch reviewer reviews as the section "Reviewing a pull request" of [AGENTS.md](../../AGENTS.md) says, and looks in addition for mismatches between the tasks. When the batch closes a checkpoint of `tasks.md`, it checks every claim of the checkpoint. A claim that does not hold is a finding. A claim that holds is not reported: the result of a review holds findings only ([ai-review-result.md](../../specs/001-delivery-metrics/contracts/ai-review-result.md)). Until the pull request that selects the reviewer (#145), this ADR said that the reviewer states for each claim whether it holds.

A coding agent fixes the findings of one round in one pull request into the batch branch. That pull request is a task pull request and has the same merge conditions. The limit is three rounds here too; after them the batch pull request goes to the maintainer with the open findings named. The findings of the maintainer are fixed the same way.

The maintainer reviews the batch against the spec, the acceptance tests, and the trail of the AI reviews, then approves and merges it with a merge commit. Principle III is unchanged: a named human approves every merge to `main`.

### Phase review

- **A checkpoint that one batch pull request closes** gets no separate phase review. The batch reviewer and the maintainer do that review on the pull request, before the merge. There is no report file. A finding has the ID of a pull request finding, for example `PR150-R1-3`. A finding that waits for a later task becomes an entry in `TODO.yaml` ([ADR-0007](0007-out-of-scope-findings-log.md)), which takes the place of the disposition `todo`.
- **A checkpoint that more than one pull request into `main` closes** keeps the phase review of ADR-0008 as it is, because no single diff shows the whole phase. Phase 5 of spec 001 is such a case: T072 to T090 are pull requests of `v2`, and T091 to T105 are two batches.

### Security findings

1. **A weakness in the diff of a task or batch pull request.** The code is not on `main` and not deployed. The finding is written on the pull request like any other, as today, and merge condition 3 applies.
2. **A weakness in code on `main` that a coding agent or the orchestrator notices.** It is not written into a pull request, a comment, a commit message, or `TODO.yaml`. The coding agent tells the orchestrator, and the orchestrator tells the maintainer in its session, which is not public. The weakness is fixed before other work (AGENTS.md, "Out-of-scope findings").
3. **A weakness in code on `main` that the AI reviewer in CI notices outside the diff.** Its review, the job log, and the artifacts are public. The reviewer reports only that such a finding exists, without the location and the details, and the maintainer has a local session look for it. [ADR-0013](0013-withheld-security-finding.md) makes this the permanent rule and encrypts the transcript of such a review. Until ADR-0013, this case said that the reviewer has no private channel, that this ADR does not solve it, that `v2` has the same gap, and that the decision is due before the release phase of spec 001, held by `TODO-16`.

### Markers and metrics

- AGENTS.md names the current workflow version. It changes to `v3` in the pull request that brings the rules of this ADR into AGENTS.md, as it changed to `v2` with ADR-0009.
- A batch pull request is one change of the dashboard. The collector does not read task pull requests, and this ADR does not change that.
- The batch pull request merges with a merge commit and not a squash, so the commits of every task and their trailers stay in the history of `main`, and one task can be reverted alone.
- A later fix of a problem that a task of a batch introduced names the batch pull request in its `Fixes-change:` line, never the task pull request: the collector stores only the batch pull request. The same holds for a revert of one task. Its commit message names the merge commit of the task, which the collector cannot match to a stored change, so the reverting pull request has a `Fixes-change:` line with the batch pull request too.

### Changes of the constitution

The same pull request amends the constitution to version 2.0.0 (2.0.1 since the unit is called a batch):

- Principle II: a slice reaches `main` on its own or as part of a batch.
- Principle V: the AI review still never replaces the human review, and the rule now says what that means: every line that reaches `main` has passed a human review. A slice of a batch may merge into the batch branch on the CI gates and the AI review alone.
- "Development Workflow and Quality Gates": the step of a slice no longer ends with a human review in every case, a step for the batch is added, and a batch gets its own list of when it is done.

Principle III is not changed.

### What follows

The rules above take effect with the following changes. Each is a pull request into `main` that a human reviews, and all are merged before T091 starts:

1. Spec 001: the batches of T091 to T105 and the slice rules in `tasks.md`; and the rule of the `Fixes-change:` line in [repository-conventions.md](../../specs/001-delivery-metrics/contracts/repository-conventions.md) and in task T114, which builds its check. The line must name a pull request merged into `main`; today the contract says only "merged". The contract changes before the check does (Principle I).
2. AGENTS.md, the project brief, and the AI review workflow: the roles, the merge conditions, the escalation, the reviewer by kind of pull request, a new review round after an answer without a commit, the added duties of the batch reviewer, and the version `v3`. `TODO-3` is due with it, and its trigger says so: the reviewer does not read an answer to a finding that has no line, so merge condition 2 could not be met for such a finding.
3. The repository settings, by the maintainer: the protection of batch branches. GitHub must refuse a merge into a batch branch before the CI gates have passed and the AI review is submitted, as it does for `main`, so that condition 1 does not rest on an instruction. The same step finds out whether GitHub can also require the approval of the maintainer for a change of the files of condition 5.

After the first batch pull request, a change of spec 001 decides how the review data of the task pull requests reaches the dashboard.

## Alternatives considered

- **Keep `v2`.** See "Context".
- **Larger tasks, each still reviewed by a human.** This lowers the number of reviews, but a coding agent then does more in one context, and the AI review gets a larger diff. `v3` keeps the small task for the agent and for the task reviewer, and changes only who gates it.
- **No human review before `main`.** Principle III forbids it, and it stays non-negotiable.
- **A human reviews a sample of the task pull requests.** It would be unclear afterwards which code a human has read. With the batch pull request the answer is all of it.
- **Always a whole phase.** Phase 5 of spec 001 has 34 tasks, which is too much for one review. `tasks.md` sets the size of a batch.
- **Claude Opus 5.5 for the batch review too.** The batch review is the last automated review before the human, and its reviewer should not be the model that wrote and reviewed the tasks. ADR-0009 rejected Fable 5.2 for the review of every task: it cost about five times as much and found nothing more on one task. The batch review runs once for a batch and not once for a task, on a diff of several tasks, and in the calibration of ADR-0009 Fable read the most of the code and the specs around the diff.
- **The orchestrator fixes small findings itself.** The session that merges would then also be an author.
- **A private channel for the AI reviewer now**, for example a draft security advisory. The reviewer would need a token with a write permission (Principle IV). That deserves a decision of its own, and nothing is deployed yet. [ADR-0013](0013-withheld-security-finding.md) is that decision.

## Consequences

- The maintainer is needed once for a batch, and for the questions that reach them, instead of once for a task.
- A defect that only a human would notice is found later, at the review of the batch, or not at all. ADR-0009 records such defects (#63). A human reads the diff of ten tasks less closely than the diff of one. The review guide lowers this risk and does not remove it. The approving human stays accountable for every line (Principle III).
- A wrong decision in an early task is built on by the later tasks of the batch before a human sees it. The escalation rules are the guard, and they depend on an agent noticing that it should ask.
- Inside a batch, the orchestrator, the coding agent, and the task reviewer are the same model. Three things stand against that: the orchestrator checks the merge conditions and does not judge the change, the batch reviewer is another model, and a human reviews the batch. Since [ADR-0015](0015-coding-model-opus-5-6.md), the task reviewer is another model than the other two.
- Merge condition 2 rests on the judgment of the task reviewer. Text in a change that steers the reviewer to report no finding (prompt injection) would bring that change into the batch branch without a human. The guards are those of the review workflow: the content under review is data, the reviewer has only read tools, and a pull request from a fork gets no review and so never meets the condition. They lower the risk and do not remove it. The batch branch is not `main`: the batch reviewer and a human still stand before it.
- GitHub will enforce condition 1 on a batch branch. Conditions 2 to 4, the rule that a coding agent never merges, and, unless the settings can enforce it, condition 5 rest on the instructions of the agents. An agent that ignores them can bring a change into a batch branch once the CI gates have passed. It cannot bring it to `main`: the ruleset of [ADR-0006](0006-maintainer-pull-request-bypass.md) requires the approval of a human there, and the agent account cannot bypass it.
- Condition 5 covers the listed files only. A gate can also be weakened elsewhere, for example in the lint configuration or in a test. That is a finding for the task reviewer and the batch reviewer (AGENTS.md, "Do not weaken a gate"), and no path rule checks it.
- The choice of Fable 5.2 for the batch review is not calibrated. The first batch pull requests show whether it finds what the task reviews missed, and what a review of that size costs.
- Nothing checks the model of the orchestrator and of the coding agents, or that the orchestrator wrote no code. The trailer of a commit names the tool and not the model.
- The metrics of `v2` and `v3` changes are not comparable as better or worse, and the comparison of workflow versions (spec 001, User Story 4) must say so:
  - One `v3` change holds several tasks. The number of changes falls, and the change lead time rises, without the delivery being slower.
  - AI review findings per change and review–fix rounds count only the batch review for a `v3` change. The task reviews, where most findings are expected, are not counted until the spec change named above.
  - The follow-up fix rate falls, because a mismatch between tasks is found before the merge into `main` and not after it.
  - Fewer changes mean that more values fall below the minimum sample size and are flagged (Principle VII).
- A batch branch lives for hours or days and can fall behind `main`. Taking `main` in costs a task pull request with its review ("Roles"), and the batch branch must be up to date with `main` before the batch pull request merges.
- GitHub lists at most 250 commits of a pull request, and the collector reads only those ([repository-conventions.md](../../specs/001-delivery-metrics/contracts/repository-conventions.md)). A batch must stay below that.
- The rule of AGENTS.md that agents never merge a pull request narrows to pull requests into `main`. Agents still never approve.
