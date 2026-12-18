import { FIXTURE_ACCOUNTS } from './pull-requests';

/** The fields of an issue of the GitHub REST API that the collector reads. */
export interface IssueFixture {
  readonly number: number;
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

/** The body of an incident as the issue form renders it. */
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
