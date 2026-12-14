# ADR-0006: The maintainer may merge their own pull requests without a second approval

- Status: Accepted
- Date: 2026-12-14

## Context

The branch protection of `main` requires one approving review and applies to administrators too. GitHub does not let the author of a pull request approve it. The repository has one human, the maintainer, and one more account with write access: the agent account, which by [AGENTS.md](../../AGENTS.md) never approves.

Pull requests of the agent account work: the maintainer approves and merges them. A pull request of the maintainer cannot be merged at all, because no second human can approve it. The kit has to support human-authored changes. The dashboard compares them with AI-assisted changes, and a reference kit with one maintainer is a common case.

[Constitution](../../.specify/memory/constitution.md) Principle III requires that a named human approves every merge to `main`, and that agents and automation never hold the permission to merge on their own. It does not require a second person for a change that a human wrote.

## Decision

The required approval moves from the classic branch protection into a repository ruleset that the repository admin role may bypass for pull requests only:

- The ruleset `main review` targets the default branch and has one rule: "Require a pull request before merging", with one required approval and stale approvals dismissed on a new push. Its bypass list holds only the role "Repository admin", with the mode "For pull requests only".
- The classic branch protection of `main` no longer requires a pull request. It keeps the required status checks and keeps applying them to administrators, so the bypass covers the approval only and never a failing CI gate.
- The ruleset `main code scanning` stays unchanged and has no bypass.

The maintainer uses the bypass only for their own pull requests. Pull requests of the agent account are still approved with a review before the merge.

## Consequences

- A pull request of the maintainer merges with every CI gate green and without a second approval. GitHub shows the bypass on the pull request and records it in the audit log, so the merge stays traceable (Principle VI).
- Principle III holds: the merge is the decision of a named human, and the agent account has the write role, which the bypass list does not include.
- A maintainer-authored change has no review by a second human. The AI review (task T025 of spec 001) is the only other reviewer of such a change, and it does not approve.
- When a second human joins as a maintainer, the bypass can be removed so that every pull request needs an approval from someone other than its author.
