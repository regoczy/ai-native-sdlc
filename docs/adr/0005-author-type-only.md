# ADR-0005: Store the author type only, never the identity of a person

- Status: Accepted
- Date: 2026-12-14

## Context

The dashboard measures the delivery system: changes, reviews, deployments, and incidents. It must never describe or rank individual people ([spec 001](../../specs/001-delivery-metrics/spec.md), FR-026; [AGENTS.md](../../AGENTS.md), "Code conventions"). Some metrics still need to know who made a change: bot changes are left out and counted apart (FR-021), and the AI-assisted share compares changes of the agent account with changes of people.

The GitHub API returns the login, the numeric user ID, the name, and the avatar of every author and reviewer, together with the pull request title and the text of every review comment. If the collector stored them, keeping FR-026 would depend on every later query and endpoint leaving them out. Titles and comment texts are also untrusted free text: stored, they could reach the page.

## Decision

The collector classifies an account while the GitHub response is in memory, and stores only the result ([research.md R12](../../specs/001-delivery-metrics/research.md#r12-author-type-only)):

- The author of a pull request becomes `change.author_type`: `agent` if the numeric ID equals `AGENT_ACCOUNT_ID`, `bot` if the account type is `Bot`, and `person` otherwise.
- The author of a review is classified the same way, with `AI_REVIEWER_ACCOUNT_ID` for the AI reviewer. A finding stores only its source, `review_finding.source`: `ai` or `human`.
- No fact table has a column for a login, user ID, name, avatar, e-mail address, pull request title, or comment text ([data-model.md](../../specs/001-delivery-metrics/data-model.md)). An integration test of the migrated schema fails if one is added.

Audit records are the one exception. `audit_record.actor` stores the actor of an administrative action (`maintainer:<id>`, `github:<id>` for a refused sign-in, or `anonymous`), so that an administrative action stays traceable (constitution, Principle VI). Audit records are reachable only through the maintainer endpoints and feed no metric.

## Consequences

- No query can group or rank changes, findings, or deployments by person, because the database cannot tell two people apart. FR-026 becomes a property of the schema instead of a rule for reviewers.
- No untrusted title or comment text is stored, so none can reach the page.
- An account is classified once, at collection time. If `AGENT_ACCOUNT_ID` or `AI_REVIEWER_ACCOUNT_ID` changes, stored rows keep their type until the collector reads their pull request again.
- A question about one person's work cannot be answered from the dashboard. That is intended; GitHub itself remains the place for it.
- Alternatives that were not chosen: storing logins and filtering them in the API (one careless query or new endpoint breaks FR-026), and storing hashed logins (still allows grouping by person).
