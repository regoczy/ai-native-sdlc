import { MAX_MARKER_TEXT_LENGTH } from './description.parser';

/**
 * Largest run number the database can store.
 *
 * @remarks
 * `incident.caused_by_run_number` and `deployment.run_number` are PostgreSQL
 * `integer` columns. A larger number cannot be stored, so it is treated as
 * unreadable.
 */
const MAX_RUN_NUMBER = 2_147_483_647;

/** The heading of the "Caused by deployment" field; matched against one line at a time. */
const CAUSED_BY_HEADING = /^###[ \t]+Caused by deployment[ \t]*$/i;

/** Any ATX heading of levels 1 to 6; matched against one line at a time. */
const ANY_HEADING = /^#{1,6}(?:[ \t]|$)/;

/** A deployment ID (contracts/repository-conventions.md, "Incident"). */
const DEPLOYMENT_ID = /deploy-(\d+)/i;

/** A line break of any platform. */
const LINE_BREAK = /\r\n|\r|\n/;

/**
 * Reads the deployment that caused an incident from the body of its issue.
 *
 * @remarks
 * contracts/repository-conventions.md, "Incident": the issue form renders the
 * field **Caused by deployment** as a level-3 heading followed by the value.
 * The body is cut at {@link MAX_MARKER_TEXT_LENGTH}; then the first match of
 * `deploy-(\d+)` is read in the text between the first such heading and the
 * next heading of any level. Only the first such heading is read. The heading
 * is matched case-insensitively, as every marker is.
 *
 * The body is untrusted input: only the run number is returned. Whether a
 * deployment with that run number is stored is checked when the metrics are
 * computed (data-model.md, "Incident link is broken").
 *
 * @param body - The issue body; `null` or `undefined` if it is empty.
 * @returns The run number (data-model.md `incident.caused_by_run_number`), or
 * `null` if the heading or the value is missing, or the number is larger
 * than the column can store. A number that names no deployment, such as 0, is
 * returned, so that it is reported as an unknown deployment
 * (contracts/repository-conventions.md, "Incident").
 */
export function parseCausedByRunNumber(
  body: string | null | undefined,
): number | null {
  if (!body) {
    return null;
  }
  const lines = body.slice(0, MAX_MARKER_TEXT_LENGTH).split(LINE_BREAK);
  const start = lines.findIndex((line) => CAUSED_BY_HEADING.test(line));
  if (start === -1) {
    return null;
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => ANY_HEADING.test(line));
  const section = (end === -1 ? rest : rest.slice(0, end)).join('\n');
  const match = DEPLOYMENT_ID.exec(section);
  return match ? toRunNumber(match[1]) : null;
}

/** Converts matched digits to a run number, or `null` if the column cannot store it. */
function toRunNumber(digits: string): number | null {
  const number = Number(digits);
  return Number.isInteger(number) && number <= MAX_RUN_NUMBER ? number : null;
}
