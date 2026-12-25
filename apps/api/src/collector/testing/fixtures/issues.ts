import { FIXTURE_ACCOUNTS } from './pull-requests';

/** The fields of an issue of the GitHub REST API that the collector reads. */
export interface IssueFixture {
  readonly number: number;
  /** The API URL of the repository that has the issue. */
  readonly repository_url: string;
  readonly title: string;
  readonly body: string | null;
  readonly user: {
    readonly id: number;
    readonly login: string;
    readonly type: string;
  } | null;
  readonly labels: readonly (string | { readonly name: string })[];
  readonly state: 'open' | 'closed';
  readonly created_at: string;
  readonly updated_at: string;
  readonly closed_at: string | null;
  /** Present only if the issue is a pull request. */
  readonly pull_request?: { readonly url: string };
}

/** The API URL of the tracked repository `owner/name` of the tests. */
export const FIXTURE_REPOSITORY_URL = 'https://api.github.com/repos/owner/name';

/**
 * The body of an incident: the field "Caused by deployment" with the given value.
 *
 * @remarks
 * The field is rendered as the incident form renders it. The section
 * "What happened" after it is not a field of the form: it stands for text
 * that a person adds to the issue later.
 */
export function incidentBodyFixture(causedBy: string): string {
  return `### Caused by deployment\n\n${causedBy}\n\n### What happened\n\nFixture incident text`;
}

/**
 * An open issue with the label `incident`, caused by `deploy-57`.
 *
 * @param number - The number of the issue.
 * @param overrides - The fields that differ.
 */
export function incidentFixture(
  number: number,
  overrides: Partial<IssueFixture> = {},
): IssueFixture {
  return {
    number,
    repository_url: FIXTURE_REPOSITORY_URL,
    title: `Fixture title ${number}`,
    body: incidentBodyFixture('deploy-57'),
    user: FIXTURE_ACCOUNTS.person,
    labels: [{ name: 'incident' }],
    state: 'open',
    created_at: '2026-12-10T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    closed_at: null,
    ...overrides,
  };
}

/**
 * The repository as `GET /repos/{owner}/{repo}` returns it, with the fields
 * that the collector reads.
 *
 * @param url - The API URL of the repository.
 */
export function repositoryFixture(url: string = FIXTURE_REPOSITORY_URL) {
  return {
    id: 4242,
    full_name: url.replace('https://api.github.com/repos/', ''),
    url,
  };
}
