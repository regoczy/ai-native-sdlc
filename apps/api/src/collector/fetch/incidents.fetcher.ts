import type { Insertable } from 'kysely';
import { horizonStart } from '../../dashboard/facts.repository';
import type { IncidentTable } from '../../db/tables';
import type { GitHubClient } from '../github/github.client';
import { parseCausedByRunNumber } from '../parsers/incident.parser';

/** The label that marks an issue as an incident; exact and case-sensitive. */
const INCIDENT_LABEL = 'incident';

/** The largest page GitHub returns. */
const PAGE_SIZE = 100;

/** A row of the table `incident` as it is read from GitHub. */
export type IncidentRow = Insertable<IncidentTable>;

/** The issues of the collection horizon, by whether they are incidents. */
export interface FetchedIncidents {
  /** The issues that carry the label, in the order of their creation. */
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
}

/** The settings of {@link fetchIncidents}. */
export interface FetchIncidentsOptions {
  /** The client of the tracked repository. */
  readonly client: GitHubClient;
  /** The time the horizon is counted back from. */
  readonly now: Date;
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
 * so an issue that lost it since the last run is in the list without it. Any
 * failed request fails the whole fetch, so that a run never works with a part
 * of the data (FR-020).
 *
 * Titles, texts, and accounts are not returned
 * (docs/adr/0005-author-type-only.md).
 *
 * @param options - The client and the current time.
 * @returns The incidents, and the numbers of the issues without the label.
 * @throws The `RequestError` of GitHub if a request fails.
 */
export async function fetchIncidents(
  options: FetchIncidentsOptions,
): Promise<FetchedIncidents> {
  const incidents: IncidentRow[] = [];
  const unlabelledIssueNumbers: number[] = [];
  for (const issue of await listUpdatedSince(
    options.client,
    horizonStart(options.now),
  )) {
    if (hasIncidentLabel(issue)) {
      incidents.push(toIncidentRow(issue));
    } else {
      unlabelledIssueNumbers.push(issue.number);
    }
  }
  return { incidents, unlabelledIssueNumbers };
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
