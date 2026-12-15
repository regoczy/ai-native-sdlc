# Project Brief: AI-Native SDLC Reference Kit

Hand-over context for AI agents and contributors. Read this together with `.specify/memory/constitution.md` (principles, stack, workflow) and `specs/` (feature specs). If anything here conflicts with the constitution, the constitution wins.

## Purpose

A public reference repository that demonstrates an AI-native software development lifecycle end to end: spec-driven development, agentic implementation in small slices, AI and human review, security controls, auditability, and honest measurement. The demo application is itself built with the process it demonstrates (dogfooding).

## Deliverables

1. **Metrics dashboard** (spec `001-delivery-metrics`): the five DORA delivery metrics plus AI workflow and traceability metrics for this repository, deployed publicly.
2. **Visible SDD trail**: `specs/` → `plan.md` → `tasks.md` → one pull request per slice, each referencing spec IDs.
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
- **AI-assistance marker**: `ai-assisted` PR label or an `Assisted-by:` commit trailer, optionally with a workflow version, for example `Assisted-by: claude-code; workflow=v2`.
- **Traceability IDs**: PRs reference `001/US2`, `001/FR-003`; tests are named with scenario IDs such as `001/US1-AS3`.
- **Source data access**: a dedicated GitHub App with read-only permissions limited to this repository (not a personal access token).
- **Hosting**: Docker Compose behind Traefik on the existing netcup VPS; images in GHCR.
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

## Planned after spec 001: spec 002, a second tracked repository

Decided on 2026-12-15. This section records the intent only; the spec is written with `/speckit.specify` after spec 001 is complete.

- **Goal**: the dashboard measures two repositories: this one, and a second application repository of the maintainer. The second repository is private, has a production deployment, and is developed with a similar AI-assisted workflow.
- **Why a new spec and not a change to spec 001**: spec 001 tracks exactly one repository by design (environment configuration, no repository table, a GitHub App limited to one repository). Changing that would reopen merged tasks across the schema, the collector, the configuration, the API, and the page. Spec 002 extends the running system with a migration instead.
- **Until then**: spec 001 stays as it is. Its remaining tasks should not add a new single-repository assumption where avoiding it costs nothing.
- **The second repository adopts the conventions before it is tracked**: pull requests opened from an agent account, the `Assisted-by:` trailer, `Fixes-change:` lines, the incident issue form, and spec references. Its history before that (commits on the main branch without pull requests) is not measured.
- **Its slices stay larger than the tasks here.** The metrics count pull requests, so they still work, but the numbers of the two repositories are not directly comparable. The second repository uses its own workflow version in the trailer.

Questions that spec 002 must answer:

- How the two repositories appear on the page: a switch, separate pages, or a comparison.
- Which settings become per repository: agent and AI reviewer account IDs, the deploy and CI workflow file names, the collection interval.
- How the GitHub App reaches the second repository with read-only permissions.
- What a public page may show about a private repository, including its name.
- Whether the second repository produces the traceability report in its CI.

## Open items

- Repository name, product name, and domain or subdomain for the public dashboard.
