# Project Brief: AI-Native SDLC Reference Kit

Hand-over context for AI agents and contributors. Read this together with `.specify/memory/constitution.md` (principles, stack, workflow) and `specs/` (feature specs). If anything here conflicts with the constitution, the constitution wins.

## Purpose

A public reference repository that demonstrates an AI-native software development lifecycle end to end: spec-driven development, agentic implementation in small slices, AI and human review, security controls, auditability, and honest measurement. The demo application is itself built with the process it demonstrates (dogfooding).

## Deliverables

1. **Metrics dashboard** (spec `001-delivery-metrics`): the five DORA delivery metrics plus AI workflow and traceability metrics for this repository, deployed publicly.
2. **Visible SDD trail**: `specs/` → `plan.md` → `tasks.md` → one pull request per slice, each referencing spec IDs. From workflow `v3` on, the slices of a batch reach the main branch together, in one pull request that a human reviews.
3. **Agent context**: `AGENTS.md` as the single source of agent instructions; `CLAUDE.md` and `.github/copilot-instructions.md` point to it. Project skills for recurring steps (write spec, implement slice, review slice).
4. **Project MCP server**: TypeScript, local stdio only. Read-only tools for specs, ADRs, slice status, and metrics; state-changing tools require explicit human confirmation.
5. **CI/CD with controls** (GitHub Actions):
   - AI code review with `anthropics/claude-code-action` against the standards in `AGENTS.md`;
   - CodeQL, dependency review, secret scanning (gitleaks), Renovate or Dependabot;
   - workflow `permissions` read-only by default; third-party actions pinned to commit SHA;
   - production deployment through a protected `production` environment with a required human reviewer;
   - AI review output and CI results kept as workflow artifacts (audit trail).
6. **Threat model** (`docs/threat-model.md`): prompt injection through issue and PR text, `pull_request_target` risks, fork PRs and secrets, token and MCP tool permissions, secrets handling, human-in-the-loop points.
7. **Case study / write-up** of the process and what the metrics show, including their limitations.
8. *(Optional, only if time allows)* Backstage software template that scaffolds a new repository with this AI-native setup. Run locally only; record a short video.

## Decisions made so far

- **Metrics**: the five DORA metrics follow DORA's published definitions. AI workflow metrics (findings per change, review–fix rounds, AI review escape rate, follow-up fix rate) and traceability metrics are project-specific and labelled as such.
- **Nearly 100% AI-assisted repository**: the AI-vs-other comparison is kept as a capability but is expected to show "no comparison group available" here. The AI workflow metrics carry the story.
- **AI-assistance marker**: `ai-assisted` PR label or an `Assisted-by:` commit trailer, optionally with a workflow version, for example `Assisted-by: claude-code; workflow=v3`.
- **A human reviews a batch, not every task (workflow `v3`)**: decided on 2026-12-19, in force from task T091 of spec 001 ([ADR-0010](adr/0010-batch-level-human-review.md)). With `v1` and `v2`, a human approved and merged the pull request of every task, and the work moved only while the maintainer was present. Now `tasks.md` groups tasks into batches. An orchestrator session starts one coding agent for each task, and the pull request of a task merges into the branch of its batch on the CI gates and the AI review alone. One pull request brings the batch to the main branch; a second AI reviewer with another model reviews it, and then a human reviews, approves, and merges it. Every line that reaches the main branch has still passed a human review. `AGENTS.md`, "Working in a batch", holds the rules.
- **Write access is the trust boundary**: an account that can push a branch can read the secrets that GitHub Actions stores for the repository. The kit states this limit and the conditions under which it is designed away ([ADR-0011](adr/0011-write-access-trust-boundary.md)).
- **A weakness on `main` that the AI reviewer notices is not published**: the review says only that such a weakness exists, and the transcript of that review is encrypted to the key of the maintainer ([ADR-0013](adr/0013-withheld-security-finding.md)).
- **CI pulls its database image from GHCR**: a copy of the Docker Official Image `postgres:18-alpine` in the GitHub Container Registry, named by the digest of the official image and read with the token of the job, because the anonymous pull limits of Docker Hub and Amazon ECR Public count per address and the shared runners share them ([ADR-0014](adr/0014-ci-database-image-in-ghcr.md)).
- **Traceability IDs**: PRs reference `001/US2`, `001/FR-003`; tests are named with scenario IDs such as `001/US1-AS3`.
- **Source data access**: a dedicated GitHub App with read-only permissions limited to this repository (not a personal access token).
- **Hosting**: Docker Compose behind Traefik on the existing netcup VPS; images in GHCR. The dashboard is public at `https://sdlc.regoczy.dev`. The deploy job updates the server itself, with a key that can redeploy this application only ([ADR-0012](adr/0012-deploy-path.md)).
- **Requirement IDs are now stable**: add new requirements at the end of the list; never renumber.

## Timeline

| Dates | Focus |
|---|---|
| Dec 13–20 | Repository skeleton, agent context files, skills, plan and tasks for spec 001; start building the dashboard with the workflow. |
| Dec 21–27 | GitHub Actions (AI review, security gates, protected deployment), MCP server. |
| Dec 28–31 | Deploy to the VPS, metrics live, threat model, README, case study, 3–5 minute demo video. |

Hard deadline: **December 31**.

## Next steps

1. Install Spec Kit and initialize it in this folder; the existing constitution is preserved:
   `uv tool install specify-cli` then `specify init --here --integration claude`
2. Optionally run `/speckit.clarify` on spec 001 to challenge the assumptions.
3. Run `/speckit.plan` for spec 001 (the stack is fixed in the constitution), then `/speckit.tasks`, sizing each task to one slice.
4. Scaffold the Nx workspace. If you use `npx nx configure-ai-agents`, review its output so that `AGENTS.md` remains the single source of instructions.

## Planned after spec 001: spec 002, multiple tracked repositories

Decided on 2026-12-15. This section records the intent only; the spec is written with `/speckit.specify` after spec 001 is complete.

- **Goal**: the dashboard measures several repositories, not only this one. The first added repository is a second application repository of the maintainer: it is private, has a production deployment, and is developed with a similar AI-assisted workflow.
- **Any number, not exactly two**: the spec describes a list of tracked repositories. Adding a further repository later is configuration and setup, not a new spec.
- **Why a new spec and not a change to spec 001**: spec 001 tracks exactly one repository by design (environment configuration, no repository table, a GitHub App limited to one repository). Changing that would reopen merged tasks across the schema, the collector, the configuration, the API, and the page. Spec 002 extends the running system with a migration instead.
- **Until then**: spec 001 stays as it is. Its remaining tasks should not add a new single-repository assumption where avoiding it costs nothing.
- **A repository adopts the conventions before it is tracked**: pull requests opened from an agent account, the `Assisted-by:` trailer, `Fixes-change:` lines, the incident issue form, and spec references. This and the installation of the GitHub App are setup work for each repository. History before that (for example, commits on the main branch without pull requests) is not measured.
- **Slice size may differ between repositories.** The slices of the first added repository stay larger than the tasks here. The metrics count pull requests, so they still work, but the numbers of two repositories are not directly comparable. Each repository uses its own workflow version in the trailer.
- **Showing more than one workflow is a goal, not a side effect.** A reference kit gains from measuring different ways of working with the same conventions and metrics, and the comparison of workflow versions gets real data. Two repositories differ in several things at once (the application, the slice size, the review), so a difference between their numbers has no single cause; the page says so.

Questions that spec 002 must answer:

- How several repositories appear on the page: a switch, separate pages, or a comparison. The answer must work for more than two.
- Which settings become per repository: agent and AI reviewer account IDs, the deploy and CI workflow file names, the collection interval.
- How the GitHub App reaches each tracked repository with read-only permissions.
- What a public page may show about a private repository, including its name.
- Whether every tracked repository must produce the traceability report in its CI, and what the page shows when one does not.
- Whether a repository with few changes needs a time window longer than 90 days. The minimum sample size stays 5 and is not lowered for such a repository. A longer window also needs more than the 120 days of facts that the calculations read today. Decide this from real data.

## Open items

- Repository name and product name for the public dashboard.
