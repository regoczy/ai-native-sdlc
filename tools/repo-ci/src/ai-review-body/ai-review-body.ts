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

/**
 * Name of the environment variable that holds the number of the review round.
 *
 * @remarks
 * The workflow counts the rounds; the command cannot know them. With the round
 * and the pull request number every finding gets an ID in the visible review
 * (specs/001-delivery-metrics/contracts/ai-review-result.md, "Finding IDs").
 */
export const ROUND_ENVIRONMENT_VARIABLE = 'AI_REVIEW_ROUND';

/**
 * Name of the flag of the review workflow that marks a withheld security
 * finding.
 *
 * @remarks
 * It is not a field of the result block
 * (docs/adr/0013-withheld-security-finding.md).
 */
export const WITHHELD_FLAG = 'withheldSecurityFinding';

/** Name of the environment variable that holds the number of the pull request. */
export const PULL_REQUEST_ENVIRONMENT_VARIABLE = 'AI_REVIEW_PULL_REQUEST';

/** What the ID of a finding is built from, besides its position in the list. */
export interface FindingIdSource {
  /** Number of the pull request under review. */
  pullRequest: number;
  /** Number of the review round of the pull request, starting at 1. */
  round: number;
}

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
 * @remarks
 * The result block holds only the fields of the contract: the schema strips
 * every other field. This keeps the flag {@link WITHHELD_FLAG}, which the
 * review workflow adds to the findings to decide whether the transcript is
 * encrypted (docs/adr/0013-withheld-security-finding.md), out of the block and
 * out of the visible review. The flag is read from the input before the schema
 * drops it: a review that sets it to `true` must raise at least one finding,
 * because the finding that says a weakness exists is what reaches the
 * maintainer. A flag that is `false` or missing changes nothing.
 *
 * @param input - The parsed JSON of the findings file: an object of the form
 *   of `aiReviewResultSchema`, optionally with the flag.
 * @param idSource - The pull request and the review round. With it, the
 *   visible text of finding `n` starts with the ID
 *   `PR<pull request>-R<round>-<n>`; without it, the findings have no ID. The
 *   result block is the same in both cases.
 * @returns The review body with one result block, and the inline comments.
 * @throws {@link InvalidFindingsError} If the input fails validation, if the
 *   flag is `true` and the list of findings is empty, or if its block would
 *   be larger than {@link MAX_BLOCK_JSON_BYTES}.
 */
export function buildAiReview(
  input: unknown,
  idSource?: FindingIdSource,
): AiReviewOutput {
  const withheld =
    typeof input === 'object' &&
    input !== null &&
    (input as Record<string, unknown>)[WITHHELD_FLAG] === true;
  const parsed = aiReviewResultSchema.safeParse(input);
  if (!parsed.success) {
    const rules = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new InvalidFindingsError(`The findings are invalid: ${rules}`);
  }
  const result = parsed.data;
  if (withheld && result.findings.length === 0) {
    throw new InvalidFindingsError(
      `The findings are invalid: ${WITHHELD_FLAG} is true, and the list of findings is empty. A withheld security finding must be raised as a finding that says only that it exists.`,
    );
  }
  const block = renderResultBlock(result);
  const summary = renderSummary(result.findings);
  const ids = result.findings.map((_, index) =>
    idSource === undefined
      ? undefined
      : `PR${idSource.pullRequest}-R${idSource.round}-${index + 1}`,
  );
  const list = result.findings
    .map((finding, index) => renderListItem(finding, ids[index]))
    .join('\n');
  const fullBody = list
    ? `${summary}\n\n${list}\n\n${block}\n`
    : `${summary}\n\n${block}\n`;
  const body =
    fullBody.length <= MAX_REVIEW_BODY_CHARACTERS
      ? fullBody
      : `${summary} The list is too long for the review body; the findings with a line are inline comments.\n\n${block}\n`;
  const comments = result.findings.flatMap((finding, index) =>
    finding.path !== undefined && finding.line !== undefined
      ? [
          {
            path: finding.path,
            line: finding.line,
            side: 'RIGHT' as const,
            body: renderCommentBody(finding, ids[index]),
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
 *   body and the inline comments; `idSource`: the pull request and the review
 *   round, if the findings get IDs.
 * @throws {@link InvalidFindingsError} If the file is not JSON or the findings
 *   are invalid; nothing is written then.
 */
export async function runAiReviewBody(paths: {
  input: string;
  output: string;
  idSource?: FindingIdSource;
}): Promise<AiReviewOutput> {
  const text = await readFile(paths.input, 'utf8');
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new InvalidFindingsError('The findings file is not valid JSON.');
  }
  const review = buildAiReview(input, paths.idSource);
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

/**
 * Reads the pull request and the review round from the environment.
 *
 * @param environment - The environment variables; the function reads
 *   {@link PULL_REQUEST_ENVIRONMENT_VARIABLE} and
 *   {@link ROUND_ENVIRONMENT_VARIABLE}.
 * @returns The source of the finding IDs, or `undefined` if neither variable
 *   is set.
 * @throws Error If only one of the two is set, or a value is not a whole
 *   number in its range.
 */
export function parseFindingIdSource(
  environment: Readonly<Record<string, string | undefined>>,
): FindingIdSource | undefined {
  const pullRequest =
    environment[PULL_REQUEST_ENVIRONMENT_VARIABLE] || undefined;
  const round = environment[ROUND_ENVIRONMENT_VARIABLE] || undefined;
  if (pullRequest === undefined && round === undefined) {
    return undefined;
  }
  if (pullRequest === undefined || round === undefined) {
    throw new Error(
      `Set both ${PULL_REQUEST_ENVIRONMENT_VARIABLE} and ${ROUND_ENVIRONMENT_VARIABLE}, or neither.`,
    );
  }
  if (!/^[1-9]\d{0,8}$/.test(pullRequest)) {
    throw new Error(
      `${PULL_REQUEST_ENVIRONMENT_VARIABLE} must be a whole number from 1 to 999999999.`,
    );
  }
  if (!/^[1-9]\d{0,3}$/.test(round)) {
    throw new Error(
      `${ROUND_ENVIRONMENT_VARIABLE} must be a whole number from 1 to 9999.`,
    );
  }
  return { pullRequest: Number(pullRequest), round: Number(round) };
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
function renderListItem(finding: AiReviewFinding, id?: string): string {
  const label = renderLabel(finding, id);
  const severity = label ? `${label} ` : '';
  const location =
    finding.path === undefined
      ? ''
      : ` (${escapeText(finding.path)}${finding.line === undefined ? '' : `:${finding.line}`})`;
  return `- ${severity}${escapeText(finding.title)}${location}`;
}

/** The text of the inline comment of a finding. */
function renderCommentBody(finding: AiReviewFinding, id?: string): string {
  const label = renderLabel(finding, id);
  const severity = label ? `${label}: ` : '';
  return `${severity}${escapeText(finding.title)}`;
}

/**
 * The bold label in front of a finding: its ID and its severity, where given.
 *
 * @returns For example `**PR12-R2-1 · high**`, `**PR12-R2-1**`, `**high**`, or an empty
 *   string.
 */
function renderLabel(finding: AiReviewFinding, id?: string): string {
  const parts = [id, finding.severity].filter((part) => part !== undefined);
  return parts.length > 0 ? `**${parts.join(' · ')}**` : '';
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
