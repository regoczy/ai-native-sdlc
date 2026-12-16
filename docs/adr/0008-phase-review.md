# ADR-0008: The code of a phase is reviewed as a whole, by a session that does not fix

- Status: Accepted
- Date: 2026-12-16

## Context

Every pull request gets an AI review and a human review ([constitution](../../.specify/memory/constitution.md), "Development Workflow and Quality Gates"). Both see one diff. The first review of a whole phase covered phases 1 and 2 of spec 001 (25 tasks) and produced seven findings. Four of them are a mismatch between two changes that touch the same thing, and no review of a single diff can see such a mismatch.

Nothing described this review: not when it runs, which session does it, what its report holds, or how its findings are named and fixed. The first report (`docs/reviews/001-phase-1-2-review.md`) numbered its findings R-01 to R-07. Those numbers look like the decisions of research.md (R4), and the next report would use them again.

The dashboard measures this repository ([AGENTS.md](../../AGENTS.md), "What this repository is"). The way a finding is fixed therefore decides whether a metric sees it.

## Decision

The code of a phase is reviewed as a whole before the checkpoint of the phase is passed. The maintainer decided the rules on 2026-12-16; they are in AGENTS.md, section "Phase review":

- **Two sessions.** One session reviews, and another session fixes. The review session changes no file except its report. The fixing session works from the report and does not get the conversation of the review session.
- **The report** is a file under `docs/reviews/`, added in a pull request of its own. Its name starts with the spec number, because every spec has phases of its own.
- **The ID of a finding** has the form `001/PH2-7`: the spec, the phase whose checkpoint the review closes, and the number of the finding in the report.
- **The maintainer decides the disposition** of each finding. A fix that changes only comments, documents, or the titles of tests shares one pull request with the other such fixes of the review; every other fix gets a small pull request of its own. A fixing pull request has a `Fixes-change:` line for every pull request that introduced one of its problems. A finding with the disposition `todo` becomes an entry in `TODO.yaml` ([ADR-0007](0007-out-of-scope-findings-log.md)).
- **A security finding** is reported to the maintainer and is not written into the report, because the report is public.

The phase review gets no metric of its own. Its findings reach the dashboard through the follow-up fix rate: the `Fixes-change:` line marks the change that needed the fix.

Why two sessions:

- The report must be complete. A session that fixes its own findings works from what it remembers, and a gap in the report stays hidden. A session that has only the report cannot fix a finding it cannot follow, so the gap shows at once. A human reader of the report is in the same position as that session.
- A session should not judge its own work. The session that wrote a fix is not the one that found the problem, as the author of a pull request is not its reviewer.
- The review session needs no write access to the code (Principle IV).

## Alternatives considered

- **One session reviews and fixes.** See "Why two sessions".
- **Only the review of each pull request.** It cannot see a mismatch between two changes, a setup document that a later task made stale, or a test that proves less than its title says once the code around it has changed.
- **Other forms of the ID.** A number per review (`REV1-7`) does not say which spec and phase the finding belongs to. The phase alone (`PH2-7`) repeats when spec 002 starts its own phases. A `TODO.yaml` entry for every finding doubles the bookkeeping for a finding that is fixed the next day, and a security finding cannot be in the public log.
- **One pull request for every fix.** This was the rule of the first review. Three of its fixes changed only comments, a README, and two test titles (#41, #42, #44), and each needed a CI run, an AI review round, and an approval of its own. The follow-up fix rate does not need the separation: it counts the changes that were fixed, and one pull request can have several `Fixes-change:` lines. Every pull request is also a change on the dashboard, so many small fixes without a spec ID pull down the change lead time and the spec reference share of the days after a review. The maintainer changed the rule on 2026-12-16, after the first review. A fix of code keeps its own pull request: it has tests, it needs a review of its own, and it must be revertible alone.
- **A metric for the phase review.** A phase gives one value, and spec 001 has eight phases. That is too little data for the 7-, 30-, and 90-day windows of the dashboard (Principle VII).

## Consequences

- The checkpoint of a phase waits for the review.
- The follow-up fix rate depends on how hard the repository looks for problems. With a phase review it is higher than in a repository without one. This belongs in the published definition of the metric (task T054 of spec 001).
- The follow-up fix rate counts a fix only when it is merged within 14 days of the change it fixes. A fix of the phase review is not counted if the phase lasted longer than that for the change, and a finding with the disposition `todo` is usually fixed later than that. This limitation belongs in the same definition; ADR-0007 names it for the log.
- The pull request of a report implements no spec ID, and neither does a fix that restores no behavior of the spec. Both count as changes without a spec reference in the spec reference share. A share below 100% is therefore not a defect.
- The ID of a finding starts like a spec ID (`001/`). The pattern for spec references in [repository-conventions.md](../../specs/001-delivery-metrics/contracts/repository-conventions.md) does not match it, and a change of that pattern must keep it so.
- Nothing checks that two sessions did the work. The report says how the review was done.
