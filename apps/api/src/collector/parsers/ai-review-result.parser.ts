import {
  aiReviewResultSchema,
  type AiReviewFinding,
} from '@ai-native-sdlc/contracts';

/**
 * Largest size of the JSON in a result block, in bytes of UTF-8.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/ai-review-result.md, "Syntax".
 */
export const MAX_RESULT_BLOCK_JSON_BYTES = 64 * 1024;

/** The start of a result block: `<!--`, optional whitespace, the literal marker. */
const BLOCK_START = /<!--\s*ai-review-result:/g;

/** The end of a result block. */
const BLOCK_END = '-->';

/** The status of the result block of one review (data-model.md `ai_review_round.result_status`). */
export type AiReviewResultStatus = 'valid' | 'missing' | 'invalid';

/** What the collector keeps of one finding of a valid block. */
export interface ParsedAiReviewFinding {
  /** The severity the reviewer gave, or `null` if it gave none. */
  readonly severity: 'high' | 'medium' | 'low' | null;
  /** `true` if the finding has both a path and a line. */
  readonly attachedToLine: boolean;
}

/** The result of {@link parseAiReviewResult}. */
export type ParsedAiReviewResult =
  | {
      readonly status: 'valid';
      readonly findings: readonly ParsedAiReviewFinding[];
    }
  | { readonly status: 'missing' | 'invalid' };

/**
 * Reads the AI review result block from the body of a pull request review.
 *
 * @remarks
 * Syntax and consumer behavior: specs/001-delivery-metrics/contracts/ai-review-result.md.
 * The body is untrusted input. No block, or more than one, gives `missing`
 * (data-model.md `ai_review_round.result_status`). A single block whose JSON
 * has no closing `-->`, is larger than {@link MAX_RESULT_BLOCK_JSON_BYTES},
 * does not parse, or fails `aiReviewResultSchema` gives `invalid`, and none of
 * its findings are used. For a valid block, only the severity and the line
 * attachment of each finding are returned: titles and paths are not kept.
 * The caller decides which reviews to read; this function does not check the
 * account that submitted the review.
 *
 * @param body - The review body; `null` or `undefined` if the review has none.
 * @returns The status of the block and, if it is valid, its findings in order.
 */
export function parseAiReviewResult(
  body: string | null | undefined,
): ParsedAiReviewResult {
  if (!body) {
    return { status: 'missing' };
  }

  const starts = [...body.matchAll(BLOCK_START)];
  if (starts.length !== 1) {
    return { status: 'missing' };
  }

  const start = starts[0];
  const jsonStart = start.index + start[0].length;
  const jsonEnd = body.indexOf(BLOCK_END, jsonStart);
  if (jsonEnd === -1) {
    return { status: 'invalid' };
  }

  const json = body.slice(jsonStart, jsonEnd);
  if (Buffer.byteLength(json, 'utf8') > MAX_RESULT_BLOCK_JSON_BYTES) {
    return { status: 'invalid' };
  }

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { status: 'invalid' };
  }

  const result = aiReviewResultSchema.safeParse(value);
  if (!result.success) {
    return { status: 'invalid' };
  }

  return {
    status: 'valid',
    findings: result.data.findings.map(toParsedFinding),
  };
}

/** Keeps of a validated finding only what the collector stores. */
function toParsedFinding(finding: AiReviewFinding): ParsedAiReviewFinding {
  return {
    severity: finding.severity ?? null,
    attachedToLine: finding.path !== undefined && finding.line !== undefined,
  };
}
