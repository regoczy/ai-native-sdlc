import { readFile, writeFile } from 'node:fs/promises';
import {
  aiReviewResultSchema,
  type AiReviewFinding,
  type AiReviewResult,
} from '@ai-native-sdlc/contracts';

/**
 * Largest size of the JSON in the result block, in bytes of UTF-8.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/ai-review-result.md, "Syntax": the
 * consumer rejects a larger block, so the producer refuses to write one.
 */
export const MAX_BLOCK_JSON_BYTES = 64 * 1024;

/**
 * Largest review body GitHub accepts, in characters.
 *
 * @remarks
 * If the visible list of findings would make the body longer, the body keeps
 * only the summary line and the block.
 */
export const MAX_REVIEW_BODY_CHARACTERS = 65_536;

/** An inline comment of a pull request review, in the form of the GitHub API. */
export interface ReviewComment {
  /** Repository-relative path of the file. */
  path: string;
  /** Line in the new version of the file. */
  line: number;
  /** The new version of the file: the right side of the diff. */
  side: 'RIGHT';
  /** Markdown text of the comment. */
  body: string;
}

/** The review body and the inline comments of one AI review round. */
export interface AiReviewOutput {
  /** Markdown body of the review, with exactly one result block. */
  body: string;
  /** One inline comment per finding that has a path and a line. */
  comments: ReviewComment[];
}

/**
 * Error for findings that the command refuses to turn into a review.
 *
 * @remarks
 * The message names the failed rules, never the content of the findings.
 */
export class InvalidFindingsError extends Error {
  /** Creates the error with a message that names the failed rules. */
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFindingsError';
  }
}

/**
 * Validates the findings of one review round and builds the review from them.
 *
 * @param input - The parsed JSON of the findings file: an object of the form
 *   of `aiReviewResultSchema`.
 * @returns The review body with one result block, and the inline comments.
 * @throws {@link InvalidFindingsError} If the input fails validation or its
 *   block would be larger than {@link MAX_BLOCK_JSON_BYTES}.
 */
export function buildAiReview(input: unknown): AiReviewOutput {
  const parsed = aiReviewResultSchema.safeParse(input);
  if (!parsed.success) {
    const rules = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new InvalidFindingsError(`The findings are invalid: ${rules}`);
  }
  const result = parsed.data;
  const block = renderResultBlock(result);
  const summary = renderSummary(result.findings);
  const list = result.findings.map(renderListItem).join('\n');
  const fullBody = list
    ? `${summary}\n\n${list}\n\n${block}\n`
    : `${summary}\n\n${block}\n`;
  const body =
    fullBody.length <= MAX_REVIEW_BODY_CHARACTERS
      ? fullBody
      : `${summary} The list is too long for the review body; the findings with a line are inline comments.\n\n${block}\n`;
  const comments = result.findings.flatMap((finding) =>
    finding.path !== undefined && finding.line !== undefined
      ? [
          {
            path: finding.path,
            line: finding.line,
            side: 'RIGHT' as const,
            body: renderCommentBody(finding),
          },
        ]
      : [],
  );
  return { body, comments };
}

/**
 * Writes the hidden result block of a validated review result.
 *
 * @remarks
 * Syntax: specs/001-delivery-metrics/contracts/ai-review-result.md, "Syntax".
 * `<` and `>` in strings are written as JSON escapes, so the JSON can contain
 * neither `-->` nor the start of a second block.
 *
 * @throws {@link InvalidFindingsError} If the JSON is larger than
 *   {@link MAX_BLOCK_JSON_BYTES}.
 */
export function renderResultBlock(result: AiReviewResult): string {
  const json = JSON.stringify(result)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e');
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_BLOCK_JSON_BYTES) {
    throw new InvalidFindingsError(
      `The result block is ${bytes} bytes; the limit is ${MAX_BLOCK_JSON_BYTES}.`,
    );
  }
  return `<!-- ai-review-result: ${json} -->`;
}

/**
 * Reads the findings file, builds the review, and writes it as JSON.
 *
 * @param paths - `input`: the findings file; `output`: the file for the review
 *   body and the inline comments.
 * @throws {@link InvalidFindingsError} If the file is not JSON or the findings
 *   are invalid; nothing is written then.
 */
export async function runAiReviewBody(paths: {
  input: string;
  output: string;
}): Promise<AiReviewOutput> {
  const text = await readFile(paths.input, 'utf8');
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new InvalidFindingsError('The findings file is not valid JSON.');
  }
  const review = buildAiReview(input);
  await writeFile(paths.output, `${JSON.stringify(review, null, 2)}\n`, 'utf8');
  return review;
}

/**
 * Reads the command-line options `--input=<file>` and `--output=<file>`.
 *
 * @throws Error If an option is missing or unknown.
 */
export function parseAiReviewBodyOptions(argv: readonly string[]): {
  input: string;
  output: string;
} {
  const options: { input?: string; output?: string } = {};
  for (const arg of argv) {
    const match = /^--(input|output)=(.+)$/.exec(arg);
    if (!match) {
      throw new Error(
        `Unknown option "${arg}". Usage: --input=<findings.json> --output=<review.json>`,
      );
    }
    options[match[1] as 'input' | 'output'] = match[2];
  }
  if (options.input === undefined || options.output === undefined) {
    throw new Error('Usage: --input=<findings.json> --output=<review.json>');
  }
  return { input: options.input, output: options.output };
}

/** The visible first line of the review: the number of findings by severity. */
function renderSummary(findings: readonly AiReviewFinding[]): string {
  if (findings.length === 0) {
    return '**AI review**: no findings.';
  }
  const counts = (['high', 'medium', 'low', undefined] as const)
    .map((severity) => ({
      label: severity ?? 'no severity',
      count: findings.filter((finding) => finding.severity === severity).length,
    }))
    .filter(({ count }) => count > 0)
    .map(({ label, count }) => `${count} ${label}`)
    .join(', ');
  const noun = findings.length === 1 ? 'finding' : 'findings';
  return `**AI review**: ${findings.length} ${noun} (${counts}).`;
}

/** One visible list item of a finding in the review body. */
function renderListItem(finding: AiReviewFinding): string {
  const severity = finding.severity ? `**${finding.severity}** ` : '';
  const location =
    finding.path === undefined
      ? ''
      : ` (${escapeText(finding.path)}${finding.line === undefined ? '' : `:${finding.line}`})`;
  return `- ${severity}${escapeText(finding.title)}${location}`;
}

/** The text of the inline comment of a finding. */
function renderCommentBody(finding: AiReviewFinding): string {
  const severity = finding.severity ? `**${finding.severity}**: ` : '';
  return `${severity}${escapeText(finding.title)}`;
}

/**
 * Makes untrusted text safe for one line of the visible review.
 *
 * @remarks
 * HTML characters become entities, so a title cannot open an HTML comment or a
 * second result block; line breaks become spaces.
 */
function escapeText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll(/\s*[\r\n]+\s*/g, ' ');
}
