# ADR-0009: The AI review runs on Claude Opus 5.5 at high effort

- Status: Accepted
- Date: 2026-12-16

## Context

The AI review ([ai-review.yml](../../.github/workflows/ai-review.yml)) ran with the default model of `anthropics/claude-code-action`, Claude Sonnet 5.5. From #32 to #64, every review finished in 4 to 12 seconds with 3 to 8 turns, and no review raised a finding on the code of a task. In the same period the human review found defects that the AI review had passed, for example in #63: a positive value below half the smallest step, such as a recovery time of two minutes, was shown as `0.0 h`.

The action keeps the output of Claude out of the log. Since #65 the review job uploads the transcript as an artifact. The transcript of #65 showed that the reviewer read the diff, the description, and the earlier findings, ran one search, and returned. It did not read the constitution, the specs, or the code around the diff, which the prompt and [AGENTS.md](../../AGENTS.md), "Reviewing a pull request", ask it to review against.

The dashboard measures this repository ([AGENTS.md](../../AGENTS.md), "What this repository is"), and the AI review findings per change, the review–fix rounds, and the AI review escape rate are three of its metrics. A review that does not read the context makes all three describe the reviewer's settings more than the change.

## Decision

The review step sets the model and the effort explicitly: `--model claude-opus-5-5 --effort high`. The prompt is not changed. The maintainer decided this on 2026-12-16, after a calibration.

### Calibration

Six variants reviewed the same change: the first revision of #63 (`29a37c2`) on its original base, with the title and description of that revision. Each variant ran in a draft pull request whose base branch held the workflow of `main`, set up as the variant. The pull requests carry the label `calibration` and were closed without merge. The in-depth prompt added a section that asked the reviewer to read the changed files in full, the tests, and the spec sections that the change touches.

| Pull request | Model | Prompt | Turns | Time | Cost | Thinking tokens | Findings |
|---|---|---|---|---|---|---|---|
| #67 | Sonnet 5.5 | current | 6 | 6 s | $0.10 | 46 | none |
| #68 | Opus 5.5, high | current | 16 | 36 s | $0.51 | 1813 | 1 low |
| #69 | Sonnet 5.5 | in-depth | 6 | 5 s | $0.10 | 91 | none |
| #70 | Opus 5.5, high | in-depth | 16 | 33 s | $0.45 | 1764 | 1 low |
| #71 | Sonnet 5.5, high | current | 11 | 15 s | $0.13 | 298 | none |
| #72 | Fable 5.2, high | current | 39 | 126 s | $2.59 | 8728 | none |

The cost is the figure that Claude Code reports; the reviews are paid by a Claude subscription. Each variant ran once. The base and head commits of the variants, in the order of the table, are `1265c1b`/`b722203`, `bdcb2e9`/`90b2302`, `87b07e9`/`53ef02b`, `9d185d8`/`0b97883`, `1915b0f`/`bd49436`, and `25a8511`/`5b8ec78`.

- No variant found the defect of #63.
- Both Opus variants read the commits, the dashboard API contract, and the code that the change uses, and found the same smaller, valid defect: the TSDoc of the test helper `metricOf` said that the status follows from the sample size, but the helper defaults to `ok`.
- Sonnet stayed with the diff with the in-depth prompt and at high effort.
- Fable read the most, including the spec, the constitution, and the neighbouring components, and returned no finding. Its summary said that it found no problem against the constitution, AGENTS.md, the named spec IDs, the task, and the contract.

## Alternatives considered

- **Keep Sonnet 5.5 and change the prompt.** The in-depth prompt did not change what Sonnet read (#69). A prompt that names the kind of defect to look for would fit one case and add noise to every other review.
- **Sonnet 5.5 at high effort.** It searched more (#71) but read no spec and no code around the diff, and found nothing.
- **Fable 5.2.** It costs about five times as much as Opus per review and found nothing more on this change (#72).
- **Change the mandate of the reviewer.** The defect of #63 is not a breach of the spec: the spec fixes no number format, and AGENTS.md asks the reviewer to check the change against the spec and not to raise matters of taste. Fable's summary shows that it reviewed against exactly these sources. Widening the mandate was not chosen: the defect would also have been found later, and a wider mandate makes the findings less predictable.
- **Calibrate on more cases.** A second case, #60, was not run: its defect was a test outside the diff that still expected the old product name, which the next test run would have shown.

## Consequences

- A review costs about five times as much as before and takes about half a minute instead of a few seconds.
- The AI review findings per change, the review–fix rounds, and the AI review escape rate change their meaning at the change that merges this decision: values before and after it are not comparable. The workflow version therefore changes from `v1` to `v2` with this decision ([AGENTS.md](../../AGENTS.md), "Commits"), as [spec 001](../../specs/001-delivery-metrics/spec.md), User Story 4, foresees for a change of models. The version of a change is the version of its latest commit, so the change that merges this decision is the first of `v2`; it was also the first change that the new reviewer reviewed. The version comparison of the dashboard separates the two periods only for changes that carry a workflow version. These metrics also count reviewed changes without one, such as a change of a person or one marked only by the `ai-assisted` label; for those, the merge date of this decision is the boundary. [research.md R18](../../specs/001-delivery-metrics/research.md#r18-counting-rules-for-ai-review) lists this among the limitations that the definitions of the three metrics state (tasks T051, T052, and T053).
- A defect that is not a breach of the spec, the constitution, or AGENTS.md is still not raised by the AI review. The human review stays responsible for it.
- The calibration shows one change and one run per variant. If the AI review keeps missing defects that the human review finds, the transcripts of those reviews are the input of the next decision.
