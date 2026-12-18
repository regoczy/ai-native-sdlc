import { App, Octokit } from 'octokit';

/** The status codes the retry plugin of `octokit` does not retry. */
const DO_NOT_RETRY = [400, 401, 403, 404, 410, 422, 429, 451];

/**
 * The permissions of the installation token: read-only, and only those that
 * the collector needs (research.md R13).
 */
const READ_PERMISSIONS = {
  metadata: 'read',
  contents: 'read',
  pull_requests: 'read',
  issues: 'read',
  actions: 'read',
} as const;

/** The settings of {@link createGitHubClient}. */
export interface GitHubClientOptions {
  /** The ID of the read-only GitHub App. */
  readonly appId: number;
  /** The ID of the installation of the App on the tracked repository. */
  readonly installationId: number;
  /** The private key of the App in PEM format. */
  readonly privateKey: string;
  /** The tracked repository as `owner/name`. */
  readonly repository: string;
  /**
   * The end of the time limit of the collection run.
   *
   * @remarks
   * A rate limit is waited out only if it ends before this time; otherwise
   * the request fails at once (research.md R13).
   */
  readonly deadline: Date;
  /**
   * The `fetch` function of every request, the token request included.
   *
   * @remarks
   * Tests pass the fixture-backed `fetch` of `../testing/fixture-fetch.ts`, so
   * no test uses the network (research.md R19). Defaults to the global
   * `fetch`.
   */
  readonly fetch?: typeof fetch;
  /**
   * The length in milliseconds of one second of a wait before a retry.
   *
   * @remarks
   * Defaults to 1000. Tests pass 0, so that a retry does not wait; the
   * decision whether to wait for a rate limit still uses real seconds.
   */
  readonly waitUnitMs?: number;
}

/** The `octokit` instance of the client: REST methods, pagination, throttling, and retry. */
export type GitHubOctokit = Octokit;

/** An authenticated client of the GitHub REST API for one repository. */
export interface GitHubClient {
  /**
   * The `octokit` instance, authenticated with an installation token of the
   * App.
   *
   * @remarks
   * The token is limited to the tracked repository and to read permissions,
   * and it is valid for one hour, longer than the time limit of a run. A run
   * creates its own client.
   */
  readonly octokit: GitHubOctokit;
  /** The owner and the name of the tracked repository, as the REST methods take them. */
  readonly repo: { readonly owner: string; readonly repo: string };
}

/**
 * Creates the GitHub client of the collector (research.md R13).
 *
 * @remarks
 * The client requests an installation token of the GitHub App that is
 * limited to the tracked repository and to read permissions, so that access
 * is read-only even if the App is granted more (FR-022). It pages through
 * lists with
 * `octokit.paginate`, retries server errors and network failures, and waits
 * out a rate limit when GitHub asks for it and the wait ends before
 * `deadline`. A rate limit that outlasts the deadline makes the request fail
 * with the `RequestError` of the rate-limited response.
 *
 * @param options - The App credentials, the repository, the deadline, and the
 * `fetch` function.
 * @returns The client, with its installation token.
 * @throws `Error` if `repository` is not of the form `owner/name`, and the
 * `RequestError` of GitHub if the token cannot be created.
 */
export async function createGitHubClient(
  options: GitHubClientOptions,
): Promise<GitHubClient> {
  const [owner, repo, ...rest] = options.repository.split('/');
  if (!owner || !repo || rest.length > 0) {
    throw new Error('The repository must be of the form owner/name');
  }
  const waitUnitMs = options.waitUnitMs ?? 1000;
  // Waits out a rate limit only if the wait ends before the deadline.
  const waitIfBeforeDeadline = (retryAfterSeconds: number): boolean =>
    Date.now() + retryAfterSeconds * 1000 < options.deadline.getTime();

  const ClientOctokit = Octokit.defaults({
    request: options.fetch ? { fetch: options.fetch } : {},
    throttle: {
      onRateLimit: waitIfBeforeDeadline,
      onSecondaryRateLimit: waitIfBeforeDeadline,
      retryAfterBaseValue: waitUnitMs,
    },
    // A rate limit (403 or 429) is handled only by the throttling plugin,
    // which knows the deadline.
    retry: { doNotRetry: DO_NOT_RETRY, retryAfterBaseValue: waitUnitMs },
  });
  const app = new App({
    appId: options.appId,
    privateKey: options.privateKey,
    Octokit: ClientOctokit,
  });
  // The App authenticates the token request with a JWT signed by its key.
  const { data } = await app.octokit.rest.apps.createInstallationAccessToken({
    installation_id: options.installationId,
    repositories: [repo],
    permissions: READ_PERMISSIONS,
  });
  const octokit = new ClientOctokit({ auth: data.token });
  return { octokit, repo: { owner, repo } };
}
