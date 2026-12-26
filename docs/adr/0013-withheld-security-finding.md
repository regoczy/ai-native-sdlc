# ADR-0013: The AI reviewer withholds a weakness on `main`, and the transcript of its review is encrypted

- Status: Accepted
- Date: 2026-12-25

## Context

The AI review in CI publishes three things: the review on the pull request, the log of its jobs, and the artifacts of the run. Each of them can be read by anyone. When the reviewer notices a security weakness in code that is already on `main`, outside the change, a public place is the wrong place for it. [AGENTS.md](../../AGENTS.md) says that such a weakness is told to the maintainer and written nowhere else.

[ADR-0010](0010-batch-level-human-review.md), "Security findings", case 3, set an interim rule for the reviewer: it raises one finding that says only that such a weakness exists, without the location and the details, and the maintainer has a local session look for it. The ADR left the decision on a private channel open and due before the release phase of spec 001. `TODO-16` held it. The checkpoint of phase 6 reached its trigger, and the maintainer decided that it is fixed now ([docs/reviews/001-phase-6-review.md](../reviews/001-phase-6-review.md), "Entries of TODO.yaml at this checkpoint").

**The finding already works as a channel in `v3`.** It reaches the maintainer by every path that a pull request takes:

- A task pull request into a batch branch merges only when the latest AI review of its head commit has no finding (merge condition 2 of AGENTS.md, "Working in a batch"). A finding about security is fixed, or the maintainer accepts a written reason for it (merge condition 3). The orchestrator cannot merge the pull request around it and asks the maintainer.
- A pull request into `main`, a batch pull request included, is reviewed, approved, and merged by the maintainer, who reads the finding.

**The transcript still leaks.** The review job uploads the transcript of the reviewer as an artifact (constitution, Principle VI). It records what the reviewer read, what it searched for, and its reasoning up to the point where it noticed the weakness. A reader can follow the files and the searches to the weakness, also when the review itself names none of them (PR145-R2-1). The rule of case 3 limits what is published; it does not make the review private.

Three facts of the current workflow shape the decision:

- **The findings are public in more than one place.** The structured output of the reviewer is an output of the review job. The submit job takes it in through an environment variable of the step "Write the findings", and GitHub prints the values of the environment variables of a step in its public log, as the line `FINDINGS:`. The record artifact of the submit job holds the same JSON as `findings.json`. A text that the reviewer must not publish cannot pass through either.
- **The result block keeps only the fields of its contract.** The repo-ci command `ai-review-body` validates the findings with `aiReviewResultSchema` of `libs/contracts` and writes the block from the validated result. The schema is a Zod object, which strips every field it does not know ([ai-review-result.md](../../specs/001-delivery-metrics/contracts/ai-review-result.md), "Fields": "Unknown fields are ignored").
- **The collector reads no artifact of the AI review.** It takes the result block from the body of a review of the AI reviewer account ([ai-review-result.md](../../specs/001-delivery-metrics/contracts/ai-review-result.md), "Where it appears"). The only artifacts it downloads are `traceability-report` and `deployment-record`, by name (`apps/api/src/collector/fetch/traceability.fetcher.ts` and `deployments.fetcher.ts`).

## Decision

The maintainer decided on 2026-12-25, after a written comparison of the options.

### The finding that says only that a weakness exists is the channel

The rule of ADR-0010, case 3, is the permanent rule. The reviewer raises one finding that says only that a security weakness exists in code on `main`, outside the change: no path, no line, and no detail. The maintainer has a local session look for it, and the weakness is fixed before other work, as AGENTS.md says. The reviewer still does not look into the weakness further: the less a transcript records, the less a transcript that is published by mistake gives away (see "Consequences").

### The reviewer flags such a review

- The structured output of the reviewer gets a top-level boolean, `withheldSecurityFinding`. The JSON schema that the review step gives the action requires it. The reviewer sets it to `true` when it raises the finding above, and to `false` otherwise. The review prompt and AGENTS.md, "Reviewing a pull request", say so.
- The flag is not part of the result block. The repo-ci command leaves it out, because the schema of the contract strips it, and the visible review does not show it either. A unit test of the command holds this. The contract, its schema, and `schemaVersion` do not change. The flag is not stripped before the validation: the validation drops it, as it drops every unknown field.
- A flag without the finding fails closed. The repo-ci command reads the flag from its input before the validation drops it, and it refuses an input whose flag is `true` while the list of findings is empty. The step "Build the review body" then fails, no review is submitted, and the required check "Submit the AI review" fails, so the pull request cannot be merged into `main` or into a batch branch. The error message names only the rule, never a weakness, because the log is public. A flag that is `false` or missing changes nothing. The maintainer decided this check on 2026-12-26, after this ADR was merged, and it came with a pull request of its own. The submit job runs the command of `main`, so the check takes effect when that pull request is merged.
- The flag stays in the job output, in the line `FINDINGS:` of the public log, and in `findings.json` of the record artifact. It tells no more than the finding itself (see "Consequences").

### The transcript of a flagged or unfinished review is encrypted

A step before the upload decides how the transcript leaves the runner:

| The review step | Its flag | The transcript |
|---|---|---|
| succeeded | `false` | uploaded in plain text, as before |
| succeeded | `true`, missing, or not a boolean | encrypted |
| failed, was cancelled, or timed out | any | encrypted |

- Encryption is the default. Plain text needs both a finished review and a flag that is explicitly `false`. A review that did not finish cleanly may have noticed a weakness before it stopped, and its flag says nothing.
- The step encrypts with gpg to the public key of the maintainer. gpg is part of the image of the GitHub-hosted Ubuntu runners: the package `gnupg2` is in the list of installed software of Ubuntu 24.04 and of Ubuntu 26.04, which `ubuntu-latest` names at this date ([actions/runner-images](https://github.com/actions/runner-images)). The change needs no new action and no new dependency.
- The public key is the repository variable `AI_REVIEW_TRANSCRIPT_KEY`, ASCII-armored. It is a variable and not a secret, because it is public. It reaches the step through an environment variable, like every other value. gpg imports it into a keyring that the step creates for itself. The step refuses a variable that holds a private key or more than one public key.
- The encrypted file is `claude-execution-output.json.gpg` in the same artifact, `ai-review-transcript-<number>-<head commit>-<run attempt>`. The maintainer downloads it and decrypts it with `gpg --decrypt`.

### Without the key, the job fails

When the transcript must be encrypted and the variable is not set, or the encryption fails for any reason, the step uploads nothing and fails. The plain transcript is never the fallback.

The failed step fails the review job. That does not turn a review into a pass:

- The submit job needs the review job, so GitHub skips it. No review is submitted, and the pull request gets no result block for this commit.
- The required check "AI review" has failed. GitHub refuses the merge into `main` and into a batch branch, whose ruleset requires the status checks (merge condition 1). The header of the workflow says why both jobs are required checks: a skipped job alone counts as passed.
- The maintainer sets the variable, or replaces a key that has expired, and runs the failed job again. That runs the review again, with a new transcript, at the cost of one more review.

The other order was weighed and rejected: submitting the review and failing a later step would publish the review of a run whose transcript has no safe place, and failing silently without an upload would lose the audit trail without a sign.

### Auditability

Principle VI holds. The full transcript of every review is kept as an artifact, as before. The transcript of a flagged or unfinished review is encrypted, and only the maintainer can read it. The findings and the submitted review stay in the record artifact of the submit job, unchanged. The collector reads none of these artifacts, so the dashboard does not change.

### What only the maintainer does

Agents do not change repository settings (AGENTS.md, "What only a human does"):

1. Generate a gpg key pair for the transcripts. The private key is protected by a passphrase, is kept with a backup, and is on no runner and in no secret of the repository.
2. Add the ASCII-armored public key as the repository variable `AI_REVIEW_TRANSCRIPT_KEY` (Settings → Secrets and variables → Actions → Variables).
3. Review and approve the pull request of this ADR. It changes a file under `.github/` and AGENTS.md.

Until step 2 is done, a review that is flagged or that does not finish cleanly fails its job at this step. A review with the flag `false` is not affected.

## Alternatives considered

- **A draft repository security advisory, created with the token of the reviewer App.** It would give the weakness a private place on GitHub. The App would need the permission "Repository security advisories: Read and write", which an account with write access does not have: GitHub gives it to an administrator or a security manager. The private key of the App is a repository-level secret, which every account with write access can read ([ADR-0011](0011-write-access-trust-boundary.md)). This is against the rule of ADR-0011 that a repository-level secret holds only what such an account may have, and it is the third trigger of `TODO-17`. The text of the advisory would also have to pass from the review job, which has no write token, to a step that has one, and a job output or an environment variable of a step shows up in the public log, as the line `FINDINGS:` does. Revisit after `TODO-17` moves the secrets of the reviewer out of the reach of a branch.
- **No transcript for a flagged review.** It closes the leak, but it loses the audit trail of exactly the reviews that matter most (Principle VI).
- **A reviewer that reads only the diff.** It does not close the gap: the diff shows code on `main` around the change, and the change calls code on `main`. It also reverses [ADR-0009](0009-ai-review-model.md), which chose a reviewer that reads the code and the specs around the diff.
- **Encrypt every transcript.** The transcripts are the public evidence of the depth of a review, which ADR-0009 relies on. Encrypting all of them hides that evidence for the reviews that need no protection.

## Consequences

- `TODO-16` is resolved. ADR-0010, case 3, points to this ADR.
- **A wrong flag publishes the transcript.** A reviewer that raises the finding and sets the flag to `false`, by mistake or because a change steered it, uploads its transcript in plain text. The rule that the reviewer does not look further limits what it records. The maintainer can download such an artifact and delete it from the run, but it was public from the upload on.
- **The check of the flag covers one direction only.** A flag `true` with no finding fails the submit job. A flag `true` with findings that do not include the one that says a weakness exists is not caught: the repo-ci command cannot tell that finding from the others. The review then still has a finding, so merge condition 2 does not hold, and the pull request does not merge without an answer to it. Until the pull request that added the check, this item said that nothing checks that the flag and the finding agree.
- **A lost private key makes the encrypted transcripts unreadable.** They stay as artifacts, and nobody can read them. A new key pair serves the reviews after it, not the transcripts before it. A key that expires fails the step until it is replaced.
- **That a run withheld a finding is public.** The finding says so, and the flag is in the log and in the record artifact. An encrypted transcript alone does not say it, because a failed run is encrypted too.
- The decision rests on the reviewer following AGENTS.md and the prompt, as every rule of the review does. The guards against a change that steers the reviewer are those of ADR-0010, "Consequences".
- A team that adopts the kit sets up its own key pair, and the person who holds the private key reads the withheld transcripts.
