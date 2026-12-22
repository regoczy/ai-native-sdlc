import type { Insertable, Selectable } from 'kysely';
import { RequestError } from 'octokit';
import { horizonStart } from '../../dashboard/facts.repository';
import type { IncidentTable } from '../../db/tables';
import type { GitHubClient } from '../github/github.client';
import { parseCausedByRunNumber } from '../parsers/incident.parser';

/** The label that marks an issue as an incident; exact and case-sensitive. */
const INCIDENT_LABEL = 'incident';

/** The largest page GitHub returns. */
const PAGE_SIZE = 100;

/**
 * The answers to a request for an issue by its number that say the tracked
 * repository no longer has it: `404 Not Found` and `410 Gone`
 * (contracts/repository-conventions.md, "Incident").
 */
const GONE_STATUSES: readonly number[] = [404, 410];

/** A row of the table `incident` as it is read from GitHub. */
export type IncidentRow = Insertable<IncidentTable>;

/** What the fetch needs to know about an incident that is already stored. */
export type StoredIncident = Pick<
  Selectable<IncidentTable>,
  'issue_number' | 'opened_at' | 'closed_at'
>;

/** The issues of the collection horizon, by whether they are incidents. */
export interface FetchedIncidents {
  /**
   * The issues that carry the label: those of the list in the order of their
   * creation, then the stored incidents that were asked for by their number.
   */
  readonly incidents: readonly IncidentRow[];
  /**
   * The numbers of the issues that do not carry the label.
   *
   * @remarks
   * The list does not say whether an issue carried the label before. The write
   * step deletes the stored incidents with these numbers; the other numbers
   * name no stored row.
   */
  readonly unlabelledIssueNumbers: readonly number[];
  /**
   * The numbers of the stored incidents whose issue GitHub no longer returns:
   * it was deleted, or transferred to another repository
   * (contracts/repository-conventions.md, "Incident").
   *
   * @remarks
   * The write step deletes these incidents.
   */
  readonly goneIssueNumbers: readonly number[];
}

/** The settings of {@link fetchIncidents}. */
export interface FetchIncidentsOptions {
  /** The client of the tracked repository. */
  readonly client: GitHubClient;
  /** The time the horizon is counted back from. */
  readonly now: Date;
  /**
   * All stored incidents; those that the list does not hold are checked by
   * their number (data-model.md `incident`).
   */
  readonly storedIncidents: readonly StoredIncident[];
}

/** An issue as the list of GitHub returns it. */
type Issue = Awaited<
  ReturnType<GitHubClient['octokit']['rest']['issues']['listForRepo']>
>['data'][number];

/**
 * Reads the incidents of the collection horizon from GitHub (research.md R13).
 *
 * @remarks
 * The list is not filtered by the label: removing a label updates the issue,
 * so an issue that lost it since the last run is in the list without it. The
 * list holds only the issues updated in the horizon, and a page can skip an
 * issue, so a stored incident that the list does not hold is asked for by its
 * number if it is open or was opened in the horizon (data-model.md
 * `incident`). An issue that GitHub still returns then counts like one of the
 * list. Any other failed request fails the whole fetch, so that a run never
 * works with a part of the data (FR-020).
 *
 * Titles, texts, and accounts are not returned
 * (docs/adr/0005-author-type-only.md).
 *
 * @param options - The client, the current time, and the stored incidents.
 * @returns The incidents, the numbers of the issues without the label, and
 * the numbers of the stored incidents whose issue is gone.
 * @throws The `RequestError` of GitHub if a request fails, other than a
 * request for an issue by its number that GitHub answers with `404` or `410`.
 */
export async function fetchIncidents(
  options: FetchIncidentsOptions,
): Promise<FetchedIncidents> {
  const since = horizonStart(options.now);
  const issues = await listUpdatedSince(options.client, since);
  const listed = new Set(issues.map(({ number }) => number));
  const goneIssueNumbers: number[] = [];
  let trackedRepositoryUrl: string | undefined;
  for (const stored of options.storedIncidents) {
    if (listed.has(stored.issue_number) || !needsCheck(stored, since)) {
      continue;
    }
    const issue = await getByNumber(options.client, stored.issue_number);
    if (issue !== null) {
      trackedRepositoryUrl ??= await getRepositoryUrl(options.client);
    }
    if (
      issue === null ||
      !isSameRepository(issue.repository_url, trackedRepositoryUrl)
    ) {
      goneIssueNumbers.push(stored.issue_number);
    } else {
      issues.push(issue);
    }
  }

  const incidents: IncidentRow[] = [];
  const unlabelledIssueNumbers: number[] = [];
  for (const issue of issues) {
    if (hasIncidentLabel(issue)) {
      incidents.push(toIncidentRow(issue));
    } else {
      unlabelledIssueNumbers.push(issue.number);
    }
  }
  return { incidents, unlabelledIssueNumbers, goneIssueNumbers };
}

/** Lists the open and closed issues that were updated since `since`. */
async function listUpdatedSince(
  { octokit, repo }: GitHubClient,
  since: Date,
): Promise<Issue[]> {
  // In the order of creation, an update does not move an issue to another
  // place. An older issue that is updated while the list is read can still
  // enter it and repeat the last issue of a page, so the issues are kept by
  // number.
  const found = new Map<number, Issue>();
  const pages = octokit.paginate.iterator(octokit.rest.issues.listForRepo, {
    ...repo,
    state: 'all',
    since: since.toISOString(),
    sort: 'created',
    direction: 'asc',
    per_page: PAGE_SIZE,
  });
  for await (const { data } of pages) {
    for (const issue of data) {
      // GitHub lists pull requests as issues too.
      if (!issue.pull_request) {
        found.set(issue.number, issue);
      }
    }
  }
  return [...found.values()];
}

/**
 * Whether a stored incident that the list does not hold is asked for by its
 * number: it is open, or it was opened in the horizon (data-model.md
 * `incident`). A closed one from before the horizon is kept as it is.
 */
function needsCheck(
  { opened_at, closed_at }: StoredIncident,
  since: Date,
): boolean {
  return closed_at === null || opened_at >= since;
}

/**
 * Asks for an issue by its number.
 *
 * @remarks
 * `fetch` follows the `301` of an issue that was transferred, so the answer is
 * the issue in its new repository, or `404` if the App cannot read that
 * repository.
 *
 * @returns The issue, or `null` if GitHub answers `404` or `410`.
 * @throws The `RequestError` of GitHub for any other failure.
 */
async function getByNumber(
  { octokit, repo }: GitHubClient,
  issueNumber: number,
): Promise<Issue | null> {
  try {
    const { data } = await octokit.rest.issues.get({
      ...repo,
      issue_number: issueNumber,
    });
    return data;
  } catch (error) {
    if (error instanceof RequestError && GONE_STATUSES.includes(error.status)) {
      return null;
    }
    throw error;
  }
}

/**
 * The API URL of the tracked repository as GitHub names it now.
 *
 * @remarks
 * A renamed repository answers under its new name, as its issues do, so an
 * issue of a renamed tracked repository is not taken for a transferred one.
 */
async function getRepositoryUrl({
  octokit,
  repo,
}: GitHubClient): Promise<string> {
  const { data } = await octokit.rest.repos.get(repo);
  return data.url;
}

/** Whether two API URLs name the same repository; GitHub ignores the case of names. */
function isSameRepository(
  repositoryUrl: string,
  trackedRepositoryUrl: string | undefined,
): boolean {
  return repositoryUrl.toLowerCase() === trackedRepositoryUrl?.toLowerCase();
}

/** Whether an issue carries the label `incident`. */
function hasIncidentLabel({ labels }: Issue): boolean {
  return labels.some(
    (label) =>
      (typeof label === 'string' ? label : label.name) === INCIDENT_LABEL,
  );
}

/** Builds the row of an incident; a reopened issue has no closing time. */
function toIncidentRow(issue: Issue): IncidentRow {
  return {
    issue_number: issue.number,
    opened_at: new Date(issue.created_at),
    closed_at: issue.closed_at === null ? null : new Date(issue.closed_at),
    caused_by_run_number: parseCausedByRunNumber(issue.body),
  };
}
