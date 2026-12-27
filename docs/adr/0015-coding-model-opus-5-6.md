# ADR-0015: The orchestrator and the coding agents run on Claude Opus 5.6

- Status: Accepted
- Date: 2026-12-27

## Context

[ADR-0010](0010-batch-level-human-review.md) and [AGENTS.md](../../AGENTS.md), "Working in a batch", name the model of the orchestrator and of the coding agents: Claude Opus 5.5. The session that the maintainer started as the orchestrator of the release packaging batch ([tasks.md](../../specs/001-delivery-metrics/tasks.md), "Batches") runs on Claude Opus 5.6, and the rule did not allow that. The batch had not started. The maintainer chose to change the rule first.

[Spec 001](../../specs/001-delivery-metrics/spec.md), User Story 4, names a change of models as a change of the AI workflow, and the dashboard is meant to compare such changes by their workflow version.

## Decision

The maintainer decided on 2026-12-27.

- **The orchestrator of a batch and the coding agents run on Claude Opus 5.6.** This replaces the model of these two roles in ADR-0010.
- **The AI reviewers do not change.** Claude Fable 5.2 at high effort reviews a batch pull request, and Claude Opus 5.5 at high effort reviews every other pull request ([ADR-0009](0009-ai-review-model.md), ADR-0010).
- **The workflow version changes from `v3` to `v4`.** The change that merges this decision is the first of `v4`, and the release packaging batch is the first batch of `v4`.
- **The process does not change.** The batches, the roles, the merge conditions, and the limits of ADR-0010 hold for `v4` as they are.

## Alternatives considered

- **Stay on `v3` with the new model.** The batches of `v3` would then cover two models, and the comparison of workflow versions could not separate their effect.

## Consequences

- The coding agent and the task reviewer are no longer the same model. The orchestrator and the coding agent still are.
- The choice is not calibrated. No comparison of the two models on this repository exists, so this decision claims no advantage of one over the other.
- The comparison flags a value of `v4` as insufficient data until its sample in the window reaches the minimum of 5 (spec 001, FR-005). Every pull request into `main` is one change, and so is a whole batch.
- A workflow version does not name one model for all work. AGENTS.md fixes the model of the two roles in a batch and not of a session that works outside one. By their `Co-Authored-By:` trailers, the commits of the three `v3` batches are of Opus 5.5, but `v3` commits outside a batch are of Opus 5.5, of Fable 5.2 (for example #209 and #210), and one is of Opus 5.6 (#226). The same can happen with `v4`.
- Nothing checks the model, as with ADR-0010: the `Assisted-by:` trailer names the tool and the workflow version, not the model.
