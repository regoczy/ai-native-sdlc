# ADR-0007: Out-of-scope findings are logged in TODO.yaml with offscope

- Status: Accepted
- Date: 2026-12-15

## Context

[Constitution](../../.specify/memory/constitution.md) Principle II makes every task one small pull request, and [AGENTS.md](../../AGENTS.md) forbids unrelated changes in it. Neither says what happens to a bug or an improvement that an agent notices while it works on something else. In the first 25 tasks such a finding became an unplanned pull request at once, or it was mentioned in a session and then lost.

The same gap exists for reviews. An AI review finding must be fixed or answered with a written reason, and "out of scope" is a weak reason while nothing records the finding. A review of a whole phase will produce findings that are real but not worth a pull request now, and they need a place too.

Principle VIII requires a written reason for a new technology.

## Decision

Out-of-scope findings are logged in `TODO.yaml` at the repository root with [offscope](https://github.com/regoczy/offscope), a CLI and Claude Code plugin by the maintainer of this repository.

- The repository holds the log, `TODO.yaml`, and nothing else of offscope's setup. `offscope init --claude` also creates `.claude/rules/offscope.md` and `.claude/settings.json`; both are left out (see below).
- offscope is a development dependency pinned to an exact version. Agents run it as `pnpm exec offscope`.
- The check `offscope check --base <base branch>` is a step of the required CI job, so a pull request cannot break the log, reuse an ID, or lower `next_id`.
- The rules of this repository are in AGENTS.md, section "Out-of-scope findings":
  - an entry is added in the pull request that found it and removed in the pull request that fixes it;
  - a security weakness is never logged, because the log is public: it is reported to the maintainer and fixed first;
  - a `bug` entry is fixed, or set to `wontfix` by the maintainer, before the checkpoint of its phase is passed;
  - an entry that adds or changes behavior starts with a change to the spec;
  - the ID of an entry is a valid written reason for an AI review finding outside the scope of the pull request;
  - the AI reviewer stays read-only and does not write to the log.

Two files of the standard offscope setup are not in the repository:

- `.claude/rules/offscope.md` holds agent instructions. The constitution makes AGENTS.md the single source of agent instructions, and an ADR cannot make an exception to the constitution. The file also names `npx --yes offscope`, which runs the latest release instead of the pinned one. Claude Code sessions get the convention from AGENTS.md, which `CLAUDE.md` imports.
- `.claude/settings.json` would enable the plugin, from a marketplace that is not pinned, for everyone who has it installed. The plugin runs after every edit. Whether to use it is left to each contributor (Principle IV).

## Alternatives considered

- **GitHub issues.** Issues are outside the repository, so an entry cannot change in the same pull request as its fix, and nothing checks their form. The `incident` label already gives issues a meaning in the metrics.
- **`TODO` comments in the code.** They have no severity and no condition for acting on them, and nothing lists them.
- **No log.** This is the state before this decision.

## Consequences

- An agent has one defined action for a finding outside its task, and the pull request of the task stays small.
- The log can hide rework from the metrics. The follow-up fix rate counts a fix only when it is merged within 14 days of the change it fixes, so a logged bug that waits longer is not counted. The rule for `bug` entries at the phase checkpoint limits this, and the limitation belongs in the published definition of the metric (task T054 of spec 001).
- Two open pull requests that each add an entry take the same ID. The CI check reports it, and the later pull request must be rebased and its entry added again. This costs more when several pull requests are open at the same time.
- A pull request that only adds or fixes an entry may name no spec ID. It then counts as a change without a spec reference in the spec reference share.
- pnpm refuses a version that was published less than 24 hours ago. offscope 0.2.0 was added on its release day, so `pnpm-workspace.yaml` had an exception for this one version. The maintainer decided this; the package is the maintainer's own. The exception was removed on 2026-12-16, once the version was older than 24 hours (TODO-2).
- The package also ships Claude Code skills. pnpm does not install them (`permissions` in `pnpm-workspace.yaml`), because they come with the plugin.
- offscope is a young tool with one maintainer. The log is plain YAML with a published schema, so it stays readable and editable without the tool.
- A contributor who uses Claude Code may install the plugin; nothing else has to be installed, because the CLI comes with the development dependencies.
- Without the plugin nothing reminds a session of the log while it works: the convention reaches it only through AGENTS.md, and the check in CI only says whether the log is valid.
- Running `offscope init --claude` again would create the two files again. They must not be committed.
