import type { ChangeFixLinkTable } from '../../db/tables';

/**
 * Longest text the collector matches markers in, in UTF-16 code units.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/repository-conventions.md, "General
 * rules": a longer description or message is cut at this length first.
 */
export const MAX_MARKER_TEXT_LENGTH = 100_000;

/** The start of an HTML comment. */
const COMMENT_START = '<!--';

/** The end of an HTML comment. */
const COMMENT_END = '-->';

/** A spec reference; case-sensitive (contracts/repository-conventions.md, "Spec references"). */
const SPEC_REF = /\b\d{3}\/(?:US\d+(?:-AS\d+)?|FR-\d{3}|SC-\d{3})\b/g;

/** A `Fixes-change` line; matched against one line at a time. */
const FIXES_CHANGE_LINE = /^Fixes-change:\s*#(\d+)\s*$/i;

/**
 * Largest pull request number the database can store.
 *
 * @remarks
 * `change_fix_link.fixed_pr_number` is a PostgreSQL `integer` column. One
 * larger number would fail the write of every collection run.
 */
const MAX_PR_NUMBER = 2_147_483_647;

/** A line break of any platform. */
const LINE_BREAK = /\r\n|\r|\n/;

/** A change that this description says it fixes or reverts. */
export interface ParsedFixLink {
  /** The number of the pull request that is fixed or reverted. */
  readonly fixedPrNumber: number;
  /** How the description names it (data-model.md `change_fix_link.kind`). */
  readonly kind: ChangeFixLinkTable['kind'];
}

/** The markers of one pull request description. */
export interface ParsedDescription {
  /** The spec IDs named, without duplicates, in order of first appearance (data-model.md `change.spec_refs`). */
  readonly specRefs: readonly string[];
  /** The `Fixes-change` lines and the GitHub revert text, without duplicates. */
  readonly fixLinks: readonly ParsedFixLink[];
}

/**
 * Prepares a pull request description for marker matching.
 *
 * @remarks
 * Applies the general rules of contracts/repository-conventions.md: the text
 * is cut at {@link MAX_MARKER_TEXT_LENGTH}, then HTML comments are removed,
 * so that the examples inside the comments of the pull request template are
 * not counted.
 *
 * @param body - The description; `null` or `undefined` if it is empty.
 * @returns The text to match markers in.
 */
export function prepareDescription(body: string | null | undefined): string {
  if (!body) {
    return '';
  }
  return removeHtmlComments(body.slice(0, MAX_MARKER_TEXT_LENGTH));
}

/**
 * Removes the HTML comments of a text: each `<!--` up to the first following
 * `-->`.
 *
 * @remarks
 * An unclosed `<!--` is not a comment and is left in the text
 * (contracts/repository-conventions.md, "General rules"). Comments are removed
 * in one pass, as GitHub renders them: the text on the two sides of a comment
 * joins, and may then contain a `<!--` that GitHub shows as text. The result
 * is only matched against markers, never rendered.
 *
 * The text is read once from start to end, so the time grows linearly with its
 * length. The scan stops at the first `<!--` that has no `-->` after it,
 * because no later `<!--` has one either.
 *
 * @param text - The text, already cut at the length limit.
 * @returns The text without its comments.
 */
function removeHtmlComments(text: string): string {
  let result = '';
  let position = 0;
  for (;;) {
    const start = text.indexOf(COMMENT_START, position);
    if (start === -1) {
      break;
    }
    const end = text.indexOf(COMMENT_END, start + COMMENT_START.length);
    if (end === -1) {
      break;
    }
    result += text.slice(position, start);
    position = end + COMMENT_END.length;
  }
  return result + text.slice(position);
}

/**
 * Reads the spec references of a prepared description.
 *
 * @remarks
 * contracts/repository-conventions.md, "Spec references". The collector does
 * not check that a referenced ID exists in a spec.
 *
 * @param text - A description prepared with {@link prepareDescription}.
 * @returns The spec IDs, without duplicates, in order of first appearance.
 */
export function parseSpecRefs(text: string): string[] {
  return unique(Array.from(text.matchAll(SPEC_REF), (match) => match[0]));
}

/**
 * Reads the `Fixes-change` lines of a prepared description.
 *
 * @remarks
 * contracts/repository-conventions.md, "Follow-up fix: `Fixes-change`". Each
 * line is matched on its own; a line with no number, such as the empty line of
 * the pull request template, is ignored. A line that names the pull request
 * itself is returned: the write step leaves it out (T085).
 *
 * @param text - A description prepared with {@link prepareDescription}.
 * @returns The pull request numbers, without duplicates, in order of first appearance.
 */
export function parseFixesChange(text: string): number[] {
  const numbers: number[] = [];
  for (const line of text.split(LINE_BREAK)) {
    const match = FIXES_CHANGE_LINE.exec(line);
    const number = match ? toPrNumber(match[1]) : null;
    if (number !== null) {
      numbers.push(number);
    }
  }
  return unique(numbers);
}

/**
 * Reads the GitHub revert text of a prepared description.
 *
 * @remarks
 * contracts/repository-conventions.md, "Follow-up fix: reverts": the text
 * `Reverts <owner>/<repo>#<N>`, where `<owner>/<repo>` is the tracked
 * repository. A revert of a pull request in another repository is ignored.
 * GitHub treats repository names as case-insensitive, and so does the match.
 *
 * @param text - A description prepared with {@link prepareDescription}.
 * @param repository - The tracked repository in the form `owner/name`.
 * @returns The reverted pull request numbers, without duplicates, in order of first appearance.
 */
export function parseDescriptionReverts(
  text: string,
  repository: string,
): number[] {
  const pattern = new RegExp(
    `\\bReverts[ \\t]+${escapeRegExp(repository)}#(\\d+)\\b`,
    'gi',
  );
  const numbers: number[] = [];
  for (const match of text.matchAll(pattern)) {
    const number = toPrNumber(match[1]);
    if (number !== null) {
      numbers.push(number);
    }
  }
  return unique(numbers);
}

/**
 * Reads all markers of a pull request description.
 *
 * @remarks
 * The description is untrusted input: only the extracted values are returned.
 * Reverts named in commit messages are read by the commit parser and resolved
 * by the write step, not here.
 *
 * @param body - The description; `null` or `undefined` if it is empty.
 * @param repository - The tracked repository in the form `owner/name`.
 * @returns The spec references and the fix links of the description.
 */
export function parseDescription(
  body: string | null | undefined,
  repository: string,
): ParsedDescription {
  const text = prepareDescription(body);
  return {
    specRefs: parseSpecRefs(text),
    fixLinks: [
      ...parseFixesChange(text).map((fixedPrNumber): ParsedFixLink => ({
        fixedPrNumber,
        kind: 'fixes_change',
      })),
      ...parseDescriptionReverts(text, repository).map(
        (fixedPrNumber): ParsedFixLink => ({ fixedPrNumber, kind: 'revert' }),
      ),
    ],
  };
}

/** Converts matched digits to a pull request number, or `null` if no pull request can have it. */
function toPrNumber(digits: string): number | null {
  const number = Number(digits);
  return number >= 1 && number <= MAX_PR_NUMBER ? number : null;
}

/** Removes duplicates and keeps the order of first appearance. */
function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/** Escapes the characters that have a meaning in a regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
