import { MAX_MARKER_TEXT_LENGTH } from './description.parser';

/** An `Assisted-by:` trailer line; matched against one line at a time. */
const ASSISTED_BY_LINE = /^Assisted-by:\s*(\S.*)$/i;

/**
 * The workflow version in a trailer value: `workflow=<version>` after a
 * semicolon.
 *
 * @remarks
 * The version ends at a semicolon, at whitespace, or at the end of the value.
 * A value that runs on with other characters, or with more than 32, is not a
 * version and is not cut.
 */
const WORKFLOW_VERSION = /;\s*workflow=([A-Za-z0-9._-]{1,32})(?=[\s;]|$)/gi;

/** The text git writes into the message of a revert commit. */
const REVERTS_COMMIT = /\bThis reverts commit ([0-9a-f]{7,40})\b/gi;

/**
 * A timestamp in the form GitHub returns: ISO 8601 with a UTC designator or
 * an offset.
 *
 * @remarks
 * A form without a zone would be read in the local time of the server; all
 * times are UTC, so such a value is not used.
 */
const ISO_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

/** A line break of any platform. */
const LINE_BREAK = /\r\n|\r|\n/;

/** What the collector reads of one commit of a pull request. */
export interface CommitInput {
  /** The full commit message. */
  readonly message: string;
  /** The author date as GitHub returns it; `null` if GitHub gives none. */
  readonly authoredAt: string | null;
}

/** The AI-assistance marker of one commit message. */
export interface ParsedAssistedBy {
  /** `true` if the message has an `Assisted-by:` trailer line. */
  readonly assisted: boolean;
  /** The workflow version the trailers name, or `null` if they name none. */
  readonly workflowVersion: string | null;
}

/** The markers of all commits of one pull request. */
export interface ParsedCommits {
  /** `true` if any commit has an `Assisted-by:` trailer; the label is checked by the caller. */
  readonly assisted: boolean;
  /** The workflow version of the latest commit that names one (data-model.md `change.workflow_version`). */
  readonly workflowVersion: string | null;
  /** The commits named by `This reverts commit <sha>`, in lowercase, without duplicates, in order of first appearance. */
  readonly revertedShas: readonly string[];
  /** The earliest author date, or `null` if no commit has a usable one (data-model.md `change.first_commit_authored_at`). */
  readonly firstCommitAuthoredAt: Date | null;
}

/**
 * Reads the `Assisted-by:` trailers of one commit message.
 *
 * @remarks
 * contracts/repository-conventions.md, "AI-assistance marker". The message is
 * cut at {@link MAX_MARKER_TEXT_LENGTH}, then each line is matched on its
 * own. If several trailer lines of the message name a version, the last one
 * wins, as the latest commit does among commits.
 *
 * @param message - The commit message.
 * @returns Whether the message has a trailer, and the workflow version it names.
 */
export function parseAssistedBy(message: string): ParsedAssistedBy {
  let assisted = false;
  let workflowVersion: string | null = null;
  for (const line of prepareMessage(message).split(LINE_BREAK)) {
    const match = ASSISTED_BY_LINE.exec(line);
    if (!match) {
      continue;
    }
    assisted = true;
    for (const version of match[1].matchAll(WORKFLOW_VERSION)) {
      workflowVersion = version[1];
    }
  }
  return { assisted, workflowVersion };
}

/**
 * Reads the commits that one commit message says it reverts.
 *
 * @remarks
 * contracts/repository-conventions.md, "Follow-up fix: reverts": the text
 * `This reverts commit <sha>` with 7 to 40 hexadecimal characters. A longer
 * run of hexadecimal characters is not a commit ID and is ignored. Whether a
 * SHA is the beginning of the merge commit of a stored change is decided by
 * the write step (T085), not here.
 *
 * @param message - The commit message.
 * @returns The SHAs in lowercase, without duplicates, in order of first appearance.
 */
export function parseRevertedShas(message: string): string[] {
  return unique(
    Array.from(prepareMessage(message).matchAll(REVERTS_COMMIT), (match) =>
      match[1].toLowerCase(),
    ),
  );
}

/**
 * Reads the earliest author date of a set of commits.
 *
 * @remarks
 * specs/001-delivery-metrics/spec.md, "Change lead time". A missing date, or
 * one that is not an ISO 8601 timestamp with a zone, is not used.
 *
 * @param commits - The commits of the pull request.
 * @returns The earliest author date, or `null` if no commit has a usable one.
 */
export function parseFirstAuthoredAt(
  commits: readonly CommitInput[],
): Date | null {
  let earliest: Date | null = null;
  for (const { authoredAt } of commits) {
    const date = toDate(authoredAt);
    if (date && (!earliest || date < earliest)) {
      earliest = date;
    }
  }
  return earliest;
}

/**
 * Reads all markers of the commits of one pull request.
 *
 * @remarks
 * The commit messages are untrusted input: only the extracted values are
 * returned. The commits are given in the order in which GitHub lists the
 * commits of a pull request, oldest first; the latest commit is the last one.
 * The `ai-assisted` label is not a commit marker: the caller combines it with
 * {@link ParsedCommits.assisted} (data-model.md `change.ai_assisted`).
 *
 * @param commits - The commits of the pull request, oldest first.
 * @returns The AI-assistance marker, the workflow version, the reverted SHAs, and the earliest author date.
 */
export function parseCommits(commits: readonly CommitInput[]): ParsedCommits {
  let assisted = false;
  let workflowVersion: string | null = null;
  const revertedShas: string[] = [];
  for (const commit of commits) {
    const marker = parseAssistedBy(commit.message);
    assisted ||= marker.assisted;
    workflowVersion = marker.workflowVersion ?? workflowVersion;
    revertedShas.push(...parseRevertedShas(commit.message));
  }
  return {
    assisted,
    workflowVersion,
    revertedShas: unique(revertedShas),
    firstCommitAuthoredAt: parseFirstAuthoredAt(commits),
  };
}

/** Cuts a commit message at the length limit of contracts/repository-conventions.md. */
function prepareMessage(message: string): string {
  return message.slice(0, MAX_MARKER_TEXT_LENGTH);
}

/** Converts an ISO 8601 timestamp with a zone to a date, or `null` if it is not one. */
function toDate(value: string | null): Date | null {
  if (!value || !ISO_TIMESTAMP.test(value)) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Removes duplicates and keeps the order of first appearance. */
function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}
