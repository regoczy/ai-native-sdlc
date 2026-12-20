# ADR-0011: Write access is the trust boundary, and only the maintainer's approval opens `main`

- Status: Accepted
- Date: 2026-12-19

## Context

Workflow `v3` ([ADR-0010](0010-batch-level-human-review.md)) lets a task merge into a batch branch on the CI gates and the AI review alone. Before it starts, the maintainer and the agent looked again at two things its guards rest on: who can give the approval that `main` requires, and who can reach the secrets of the workflows.

**The approval of `main`.** The ruleset `main review` ([ADR-0006](0006-maintainer-pull-request-bypass.md)) requires one approving review. It does not say whose. [Constitution](../../.specify/memory/constitution.md) Principle III asks for a named human. Two accounts besides the maintainer can write a review: the agent account, and the AI reviewer GitHub App, which has the permission "Pull requests: Read and write". Both never approve: [AGENTS.md](../../AGENTS.md) says so, and the [review workflow](../../.github/workflows/ai-review.yml) submits its review with the event `COMMENT`. That is an instruction and a line of a workflow file, not a setting. Whether GitHub would count an approval of the App was not tested, because the test needs the reviewer to approve a pull request.

**The secrets of the workflows.** The repository has two secrets of Actions, both for the AI review: `CLAUDE_CODE_OAUTH_TOKEN` and `AI_REVIEWER_APP_PRIVATE_KEY`. A workflow that runs for a pull request has the trigger `pull_request`, never `pull_request_target`, and a pull request from a fork gets no secret. For a branch of the repository itself, GitHub takes the workflow file from that branch and gives its jobs the secrets of the repository. An account that can push a branch can therefore read every secret that is stored at the level of the repository. This is documented behavior of GitHub Actions and not a defect of one workflow, and no change inside a workflow file removes it. #143 made the job that creates the reviewer token run code of `main` only, and its comment says what that does not cover.

Two accounts have write access: the maintainer and the agent account. Both are used on the machine of the maintainer, where the coding sessions run. Until now a session pushed with the credential of the maintainer and used the agent account only to open the pull request. The token of the agent account has no `workflow` scope, so GitHub refuses a push with it that changes a file under `.github/workflows/`.

What a secret is worth outside its workflow:

- The private key of the App does what the permission "Pull requests: Read and write" allows on the pull requests of this repository, in the name of the AI reviewer. It writes reviews and comments, and it edits a pull request: the title, the description, the state, and the other fields that the permission covers. Two of these matter here. A review without a finding that the reviewer did not make would meet merge condition 2 of ADR-0010. A changed description changes the markers that the collector reads from it, the spec IDs and the `Fixes-change:` lines ([repository-conventions.md](../../specs/001-delivery-metrics/contracts/repository-conventions.md)). The App has no permission for the contents.
- The Claude token uses the subscription that pays for the reviews. That is a cost, and no access to the repository.

Neither can push a commit or merge a pull request.

## Decision

The maintainer decided both parts on 2026-12-19.

### Only the approval of the maintainer opens `main`

- The file [.github/CODEOWNERS](../../.github/CODEOWNERS) has one rule: `* @regoczy`. The maintainer owns every file.
- The maintainer turns on "Require review from Code Owners" in the ruleset `main review`. Agents do not change repository settings.
- From then on an approval lets a pull request into `main` only if the maintainer gave it. Whether GitHub counts the approval of an App no longer matters.
- The bypass of ADR-0006 for the pull requests of the maintainer is unchanged.
- A second maintainer is added to the file when they join.

### Write access is the trust boundary

The kit accepts this limit and states it: an account with write access can read the secrets that Actions stores at the level of the repository. Three rules follow from it:

- **Write access goes only to accounts that the maintainer controls.**
- **A repository-level secret holds only what such an account may have.** A secret that can change the repository or a deployed system does not go there. It goes into an environment with a required reviewer, as the plan of the release phase of spec 001 has it for `production` (task T119).
- **In a batch, a session pushes with the credential of the agent account**, not with the credential of the maintainer. GitHub then refuses a push that changes a workflow file, before any workflow runs. AGENTS.md gets this rule with the change to `v3` (ADR-0010, "What follows", step 2).

The limit is designed away before any of the following happens. `TODO-17` holds it:

- a second person gets write access;
- coding sessions run outside the machine of the maintainer, for example in a cloud environment;
- the workflows need a repository-level secret that gives more than the two secrets of the AI review give;
- the kit is presented as ready for a team to adopt as it is.

The direction, which is not decided and was not tried here: the secrets of the reviewer move into an environment that only the default branch may use, and the review runs in a workflow that the `workflow_run` event starts. GitHub takes the file of such a workflow from the default branch, and the pull request reaches it as data.

### The limit is stated in public

[AGENTS.md](../../AGENTS.md), "Out-of-scope findings", says that a weakness that someone could exploit is reported to the maintainer, is not logged in `TODO.yaml`, and is fixed before other work. This ADR and `TODO-17` name the limit in public, by the decision of the maintainer, and the rule was followed first:

- The agent that noticed the limit stopped and reported it to the maintainer in a session, not in a pull request or in the log.
- What could be fixed at once was fixed before other work: #143, and the code owner rule of this ADR.
- What remains gives a reader no ability that they lack. Only an account that already has write access can use it, and these are the accounts that the limit trusts. It is documented behavior of GitHub, which a reader of the workflows can work out.

`TODO-17` is therefore not a finding that waits for its fix. It holds the later change of the design, with the conditions above. A weakness that an account without write access could use stays under the rule of AGENTS.md and is not written into the log.

## Alternatives considered

- **Test whether the approval of the App counts.** The test needs the reviewer to approve once, which the workflow never does on purpose. The answer would also hold only as long as GitHub does not change the behavior. The code owner rule does not depend on it.
- **A CODEOWNERS file that lists only the files of merge condition 5, required on batch branches too.** ADR-0010, "What follows", step 3 asked whether GitHub can require the approval of the maintainer for these files. It can, but one CODEOWNERS file serves every branch, because a batch branch starts from `main`. With only these files listed, `main` would still take any approval for every other file. With `* @regoczy` required on batch branches, every task pull request would wait for the maintainer, which is `v2`. `main` gets the full rule, and condition 5 stays an instruction on batch branches.
- **Design the limit away now.** The review workflow is hardened and in use, and the change would rebuild it directly before `v3` starts. Today both accounts with write access are on one machine, and a secret that leaks cannot bring a change to `main`.
- **No write access for the agent account, pull requests from a fork.** A pull request from a fork gets no secret and so no AI review, and the orchestrator must push to batch branches.
- **Accept the limit and not write it down.** The kit is a reference. A team that copies the workflows should know what they assume.

## Consequences

- For a pull request of the agent account, GitHub now enforces Principle III by a setting: the approval is the approval of the maintainer.
- GitHub requests a review from the code owner on every pull request, also on a task pull request into a batch branch. No approval is required there, so the request does not block the merge. It is one more notification for every task.
- Nothing merges into `main` while the maintainer is away. That was already the case.
- Merge condition 5 of ADR-0010 is not enforced on a batch branch. For workflow files the push credential stops the change. For the other files of the list the condition rests on the instructions of the agents.
- The push rule guards against a mistake and against an agent that was misled. It does not guard against a session that sets out to use the credential of the maintainer, which is on the same machine.
- A private key that leaks can forge a review of the AI reviewer, on a task pull request and on a batch pull request. The review of the maintainer is then the only guard before `main`, and it is the one that GitHub enforces.
- The same key can edit the description of a pull request, also of a merged one. It cannot change the code, but it can change what the dashboard says about a change: the collector takes the spec IDs and the `Fixes-change:` lines from the description. No setting guards against it. GitHub keeps the history of the edits of a description and names the account of each edit.
- Nothing shows that a secret was read. When that is suspected, the maintainer replaces both secrets.
- A team that adopts the kit has more than one person with write access from the first day. It starts with the design named above and not with this limit.
