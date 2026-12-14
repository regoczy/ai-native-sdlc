# ADR-0003: Machine-readable workflow contracts as versioned Zod schemas

- Status: Accepted
- Date: 2026-12-14

## Context

Most of what the dashboard shows comes from the GitHub API as GitHub defines it: pull requests, reviews, workflow runs, and issues. Three facts do not. GitHub has no field for them, so the repository's own workflow has to publish them:

- the findings of an AI review, with their severity and whether they are attached to a line (FR-009, FR-010);
- the type of a production deployment and the incident it resolves, because the workflow runs API does not return `workflow_dispatch` inputs ([research.md R11](../../specs/001-delivery-metrics/research.md#r11-deployment-type-and-incident-link));
- which acceptance scenarios are covered by a passing test on `main` (FR-013).

These are the only places where the workflow and the dashboard depend on each other. The producers are the AI review workflow and the scripts of `tools/repo-ci`; the consumer is the collector. If the two sides describe a format separately, they drift, and the dashboard miscounts without any error. The content is also untrusted: an AI review block can be influenced indirectly by the pull request it reviews.

## Decision

Each of the three formats is a written contract with a Zod schema in `libs/contracts` ([research.md R5](../../specs/001-delivery-metrics/research.md#r5-contracts-as-zod-schemas-in-a-shared-library)):

| Format | Where it appears | Contract | Schema |
|---|---|---|---|
| AI review result block | HTML comment in the body of a review by the AI reviewer account | [ai-review-result.md](../../specs/001-delivery-metrics/contracts/ai-review-result.md) | `aiReviewResultSchema` |
| Deployment record | Workflow artifact `deployment-record` of the deploy run | [deployment-record.md](../../specs/001-delivery-metrics/contracts/deployment-record.md) | `deploymentRecordSchema` |
| Traceability report | Workflow artifact `traceability-report` of the CI run on `main` | [traceability-report.md](../../specs/001-delivery-metrics/contracts/traceability-report.md) | `traceabilityReportSchema` |

- The contract document is the source of the field rules. The schema implements them, and its tests use the document's examples as valid cases.
- Producers and the consumer import the same schema. No second definition of a format exists ([AGENTS.md](../../AGENTS.md), "Code conventions").
- Every document carries `schemaVersion`. A document with a version the consumer does not know fails validation.
- The consumer parses every document as JSON and validates it. A document that fails is never partly used; the consumer records the gap instead, for example as "incomplete AI review data". Unknown fields are ignored, so a producer can add a field without breaking the consumer.
- Each contract sets a maximum size, which the consumer checks before parsing.

## Consequences

- A change to a format is one change to one schema, and the type checker shows every producer and consumer that has to follow.
- A producer error shows up as a data-quality flag on the dashboard instead of a silently wrong number.
- An incompatible change needs a new `schemaVersion`, and the consumer has to accept both versions as long as old documents can still be read.
- Validation limits the shape of a document, not its truth. An AI review block that the reviewed content influenced still passes; this is a stated limitation of the findings metrics.
- Alternatives that were not chosen: JSON Schema files (a second schema language next to Zod), and informal conventions parsed with patterns only (no validation, silent miscounts).
