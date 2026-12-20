# Contract: AI review result block

**Producer**: the AI review workflow (the AI reviewer account) | **Consumer**: the collector | **Schema**: `libs/contracts` → `aiReviewResultSchema` | **Version**: 1

The block is how the dashboard counts AI review findings, severities, and review–fix rounds (FR-009, FR-010). Inline review comments are for human readers and are not counted.

## Where it appears

- In the **body of a GitHub pull request review** submitted by the configured AI reviewer account (`AI_REVIEWER_ACCOUNT_ID`) on the latest commit of the pull request.
- Exactly **one block per review**.
- Every review round submits a review with a block, also when there are no findings (empty list).

Blocks in any other place (pull request description, comments, reviews by other accounts) are ignored.

## Syntax

An HTML comment, so it is invisible in the rendered review:

```text
<!-- ai-review-result: {"schemaVersion":1,"findings":[ ... ]} -->
```

- The comment starts with `<!--`, optional whitespace, the literal `ai-review-result:`, then one JSON object, then `-->`.
- The JSON may span several lines.
- The JSON must not contain the character sequence `-->`. The producer writes `>` inside strings as the JSON escape `\u003e`, which a JSON parser reads back as `>`.
- Maximum size of the JSON: 64 KB.

The consumer takes the text between `ai-review-result:` and the first following `-->`.

## Fields

| Field | Type | Required | Rules |
|---|---|---|---|
| `schemaVersion` | number | yes | Must be `1`. |
| `findings` | array | yes | 0 to 200 entries. |
| `findings[].title` | string | yes | 1 to 200 characters. One-line summary. Not stored by the collector. |
| `findings[].severity` | string | no | `high`, `medium`, or `low`. Omitted if the reviewer gives none. |
| `findings[].path` | string | no | Repository-relative file path, up to 500 characters. |
| `findings[].line` | number | no | Integer ≥ 1. Allowed only together with `path`. |

A finding counts as "attached to a line" if it has both `path` and `line`. Unknown fields are ignored.

## Examples

Two findings, one attached to a line:

```text
<!-- ai-review-result: {
  "schemaVersion": 1,
  "findings": [
    { "title": "Session cookie is missing the Secure attribute", "severity": "high",
      "path": "apps/api/src/auth/session.ts", "line": 42 },
    { "title": "No test covers the empty-window case", "severity": "medium" }
  ]
} -->
```

No findings:

```text
<!-- ai-review-result: {"schemaVersion":1,"findings":[]} -->
```

## Finding IDs

The visible text of a review gives every finding an ID, so that an answer, a commit message, or a log entry can name the finding without quoting it.

- The form is `PR<number>-R<round>-<n>`: `number` is the number of the pull request, `round` is the number of the review round of the pull request, starting at 1, and `n` is the position of the finding in `findings`, starting at 1. `PR12-R2-1` is the first finding of the second round of pull request 12. The ID is unique in the repository; the last item of this list names the exception.
- For an ID, a round is one AI review of the pull request. Every review that is submitted gets the next number. This holds for a second review of the same commit too, for example after an edit of the description, so its findings never take the IDs of an earlier review. One case is not a second review: when the producer cannot tell whether a review reached GitHub, it submits the same review again without inline comments. Both copies then hold the same findings with the same IDs.
- This number is not the round of "Consumer behavior", where several reviews of one commit count once. The consumer does not read IDs, and the two numbers differ when a commit is reviewed more than once.
- The ID stands at the start of the finding in the review body and in its inline comment, for example `**PR12-R2-1 · high**: Session cookie is missing the Secure attribute`.
- The ID is **not** part of the block. The block, its schema, and `schemaVersion` are unchanged, and the consumer does not read IDs.
- The producer assigns the ID from the pull request number, the round number, and the position. The AI reviewer does not choose it.
- The exception: until pull request #146, a second review of the same commit kept the round number. In a pull request before it, two reviews of one commit can have given the same ID to different findings.

## Consumer behavior

| Situation | Round counted | Findings counted | Change flagged "incomplete AI review data" |
|---|---|---|---|
| One valid block | yes | yes | no |
| No block in the review body | yes | no | yes |
| More than one block | yes | no | yes |
| JSON does not parse, fails validation, or is too large | yes | no | yes |
| Several AI reviews on the same commit | once; the latest review is used | from the latest review | by the latest review |
| AI review for which GitHub no longer reports a commit | no | no | no |
| Review by any other account | no | no | no |

The collector stores, per finding, only the severity and whether it is attached to a line.

## Security notes

- The block is untrusted input. It is parsed as JSON, validated against the schema, and never rendered as HTML or passed to an agent.
- The reviewer account is matched by numeric account ID, not by name.
- The AI reviewer reads untrusted pull request content, so the content of a block can be influenced indirectly. This is a stated limitation of the findings metrics and an item for the threat model.
