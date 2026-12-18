import { generateKeyPairSync, verify } from 'node:crypto';
import { RequestError } from 'octokit';
import { describe, expect, it } from 'vitest';
import {
  createFixtureFetch,
  errorResponse,
  FIXTURE_INSTALLATION_TOKEN,
  installationTokenRoute,
  networkError,
  ok,
  paginated,
  rateLimited,
  secondaryRateLimited,
  type FixtureRoutes,
} from '../testing/fixture-fetch';
import { createGitHubClient } from './github.client';

/** A key made for the test run, so that no key is stored in the repository. */
const { privateKey: PRIVATE_KEY, publicKey: PUBLIC_KEY } = generateKeyPairSync(
  'rsa',
  {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  },
);

const APP_ID = 123456;
const INSTALLATION_ID = 7890123;
const PULLS = 'GET /repos/owner/name/pulls';
const TOKEN_ROUTE = `POST /app/installations/${INSTALLATION_ID}/access_tokens`;

function inMinutes(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

async function clientWith(routes: FixtureRoutes, deadline = inMinutes(10)) {
  const fixture = createFixtureFetch({
    ...installationTokenRoute(INSTALLATION_ID),
    ...routes,
  });
  const client = await createGitHubClient({
    appId: APP_ID,
    installationId: INSTALLATION_ID,
    privateKey: PRIVATE_KEY,
    repository: 'owner/name',
    deadline,
    fetch: fixture.fetch,
    waitUnitMs: 0,
  });
  return { client, requests: fixture.requests };
}

async function listPulls(routes: FixtureRoutes, deadline?: Date) {
  const { client, requests } = await clientWith(routes, deadline);
  const call = client.octokit.rest.pulls.list({ ...client.repo });
  return { call, requests };
}

function countOf(
  requests: readonly { method: string; url: URL }[],
  route: string,
): number {
  return requests.filter((r) => `${r.method} ${r.url.pathname}` === route)
    .length;
}

describe('createGitHubClient', () => {
  it('authenticates as the installation of the App with a token signed by its key', async () => {
    const { client, requests } = await clientWith({ [PULLS]: ok([]) });

    await client.octokit.rest.pulls.list({ ...client.repo });
    await client.octokit.rest.pulls.list({ ...client.repo });

    expect(countOf(requests, TOKEN_ROUTE)).toBe(1);
    const [tokenRequest, ...apiRequests] = requests;
    const jwt = tokenRequest.headers
      .get('authorization')
      ?.replace(/^bearer /, '');
    const [header, payload, signature] = (jwt ?? '').split('.');
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${header}.${payload}`),
        PUBLIC_KEY,
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
    expect(
      JSON.parse(Buffer.from(payload, 'base64url').toString()),
    ).toMatchObject({ iss: APP_ID });
    for (const request of apiRequests) {
      expect(request.headers.get('authorization')).toBe(
        `token ${FIXTURE_INSTALLATION_TOKEN}`,
      );
    }
  });

  it('limits the installation token to the tracked repository and to read permissions', async () => {
    const { requests } = await clientWith({});

    const tokenRequests = requests.filter(
      (r) => `${r.method} ${r.url.pathname}` === TOKEN_ROUTE,
    );
    expect(tokenRequests).toHaveLength(1);
    expect(tokenRequests[0].body).toEqual({
      repositories: ['name'],
      permissions: {
        metadata: 'read',
        contents: 'read',
        pull_requests: 'read',
        issues: 'read',
        actions: 'read',
      },
    });
  });

  it('fails when the installation token cannot be created', async () => {
    const fixture = createFixtureFetch({
      [TOKEN_ROUTE]: errorResponse(
        422,
        'The permissions requested are not granted to this installation.',
      ),
    });

    await expect(
      createGitHubClient({
        appId: APP_ID,
        installationId: INSTALLATION_ID,
        privateKey: PRIVATE_KEY,
        repository: 'owner/name',
        deadline: inMinutes(10),
        fetch: fixture.fetch,
        waitUnitMs: 0,
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('names the tracked repository for the REST methods', async () => {
    const { client, requests } = await clientWith({ [PULLS]: ok([]) });

    await client.octokit.rest.pulls.list({ ...client.repo });

    expect(client.repo).toEqual({ owner: 'owner', repo: 'name' });
    expect(countOf(requests, PULLS)).toBe(1);
  });

  it('pages through a list', async () => {
    const { client } = await clientWith({
      [PULLS]: paginated([[{ number: 1 }, { number: 2 }], [{ number: 3 }]]),
    });

    const pulls = await client.octokit.paginate(
      client.octokit.rest.pulls.list,
      {
        ...client.repo,
        per_page: 2,
      },
    );

    expect(pulls.map((pull) => pull.number)).toEqual([1, 2, 3]);
  });

  it('retries a server error and a network failure', async () => {
    const { call, requests } = await listPulls({
      [PULLS]: [errorResponse(502, 'Bad Gateway'), networkError(), ok([])],
    });

    await expect(call).resolves.toMatchObject({ status: 200 });
    expect(countOf(requests, PULLS)).toBe(3);
  });

  it('fails after the retries of a server error are used up', async () => {
    const { call, requests } = await listPulls({
      [PULLS]: errorResponse(500, 'Server Error'),
    });

    await expect(call).rejects.toMatchObject({ status: 500 });
    expect(countOf(requests, PULLS)).toBe(4);
  });

  it('does not retry a client error', async () => {
    const { call, requests } = await listPulls({
      [PULLS]: errorResponse(404, 'Not Found'),
    });

    await expect(call).rejects.toBeInstanceOf(RequestError);
    expect(countOf(requests, PULLS)).toBe(1);
  });

  it('waits out a rate limit that ends before the deadline', async () => {
    const { call, requests } = await listPulls({
      [PULLS]: [rateLimited(2), ok([])],
    });

    await expect(call).resolves.toMatchObject({ status: 200 });
    expect(countOf(requests, PULLS)).toBe(2);
  });

  it('waits out a secondary rate limit that ends before the deadline', async () => {
    const { call, requests } = await listPulls({
      [PULLS]: [secondaryRateLimited(30), ok([])],
    });

    await expect(call).resolves.toMatchObject({ status: 200 });
    expect(countOf(requests, PULLS)).toBe(2);
  });

  it('fails at once when a rate limit outlasts the deadline', async () => {
    const { call, requests } = await listPulls(
      { [PULLS]: [rateLimited(60 * 60), ok([])] },
      inMinutes(10),
    );

    await expect(call).rejects.toMatchObject({ status: 403 });
    expect(countOf(requests, PULLS)).toBe(1);
  });

  it('fails at once when a secondary rate limit outlasts the deadline', async () => {
    const { call, requests } = await listPulls(
      { [PULLS]: [secondaryRateLimited(15 * 60), ok([])] },
      inMinutes(10),
    );

    await expect(call).rejects.toMatchObject({ status: 429 });
    expect(countOf(requests, PULLS)).toBe(1);
  });

  it.each(['owner', 'owner/name/extra', '/name', 'owner/'])(
    'refuses the repository %j',
    async (repository) => {
      await expect(
        createGitHubClient({
          appId: APP_ID,
          installationId: INSTALLATION_ID,
          privateKey: PRIVATE_KEY,
          repository,
          deadline: inMinutes(10),
        }),
      ).rejects.toThrow('owner/name');
    },
  );
});
