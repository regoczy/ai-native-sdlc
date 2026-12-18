import { App, Octokit } from 'octokit';

/** The status codes the retry plugin of `octokit` does not retry. */
const DO_NOT_RETRY = [400, 401, 403, 404, 410, 422, 429, 451];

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
   * The `octokit` instance, authenticated as the installation of the App.
   *
   * @remarks
   * It requests an installation token on its first request and a new one
   * before the token expires.
   */
  readonly octokit: GitHubOctokit;
  /** The owner and the name of the tracked repository, as the REST methods take them. */
  readonly repo: { readonly owner: string; readonly repo: string };
}

/**
 * Creates the GitHub client of the collector (research.md R13).
 *
 * @remarks
 * The client authenticates as the installation of the GitHub App with
 * short-lived installation tokens. It pages through lists with
 * `octokit.paginate`, retries server errors and network failures, and waits
 * out a rate limit when GitHub asks for it and the wait ends before
 * `deadline`. A rate limit that outlasts the deadline makes the request fail
 * with the `RequestError` of the rate-limited response.
 *
 * @param options - The App credentials, the repository, the deadline, and the
 * `fetch` function.
 * @returns The client. No request is made until the first API call.
 * @throws `Error` if `repository` is not of the form `owner/name`.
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
  const octokit = await app.getInstallationOctokit(options.installationId);
  return { octokit, repo: { owner, repo } };
}
