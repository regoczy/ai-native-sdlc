import { describe, expect, it } from 'vitest';
import {
  DEPLOY_INPUT_ENVIRONMENT_VARIABLES,
  INCIDENT_LABEL,
  InvalidDeployInputsError,
  validateDeployInputs,
} from './validate-inputs';

/** The token of the tests; no message may contain it. */
const TOKEN = 'test-token-that-must-not-leak';

/** The environment of a planned first attempt of a deploy run. */
const PLANNED_ENVIRONMENT: Readonly<Record<string, string>> = {
  DEPLOY_TYPE: 'planned',
  DEPLOY_RESOLVES_INCIDENT: '',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_REPOSITORY: 'octo-org/octo-repo',
  GITHUB_API_URL: 'https://api.github.com',
  GITHUB_TOKEN: TOKEN,
};

/** The environment of an unplanned first attempt that names issue 142. */
const UNPLANNED_ENVIRONMENT: Readonly<Record<string, string>> = {
  ...PLANNED_ENVIRONMENT,
  DEPLOY_TYPE: 'unplanned',
  DEPLOY_RESOLVES_INCIDENT: '#142',
};

/** The API URL of issue 142 of the repository of the tests. */
const ISSUE_URL = 'https://api.github.com/repos/octo-org/octo-repo/issues/142';

/** An open incident, opened by the owner of the repository, as GitHub returns it. */
const OPEN_INCIDENT = {
  number: 142,
  state: 'open',
  labels: [{ name: 'bug' }, { name: INCIDENT_LABEL }],
  author_association: 'OWNER',
};

/** A request that the fake `fetch` received. */
interface SentRequest {
  url: string;
  init: RequestInit | undefined;
}

/**
 * Builds a fake `fetch` that answers every request with one status and body,
 * and records the requests.
 */
function fakeFetch(
  status: number,
  body: unknown,
): { fetch: typeof fetch; requests: SentRequest[] } {
  const requests: SentRequest[] = [];
  const fake = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(input), init });
    return new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      { status, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  return { fetch: fake, requests };
}

/** A fake `fetch` that fails the test if the check sends a request. */
const NO_REQUEST = (async () => {
  throw new Error('The check must not send a request.');
}) as typeof fetch;

/** Runs the check and returns the error it throws. */
async function failure(
  environment: Readonly<Record<string, string | undefined>>,
  send: typeof fetch = NO_REQUEST,
): Promise<Error> {
  const error = await validateDeployInputs({ environment, fetch: send }).then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof Error)) {
    throw new Error('Expected the check to fail.');
  }
  expect(error.message).not.toContain(TOKEN);
  return error;
}

describe('validateDeployInputs', () => {
  it('uses the input variables of the deployment record command', () => {
    expect(DEPLOY_INPUT_ENVIRONMENT_VARIABLES.type).toBe('DEPLOY_TYPE');
    expect(DEPLOY_INPUT_ENVIRONMENT_VARIABLES.resolvesIncident).toBe(
      'DEPLOY_RESOLVES_INCIDENT',
    );
  });

  describe('planned deployment', () => {
    it('passes without a reference and sends no request', async () => {
      await expect(
        validateDeployInputs({
          environment: PLANNED_ENVIRONMENT,
          fetch: NO_REQUEST,
        }),
      ).resolves.toEqual({ type: 'planned', resolvesIncident: null });
    });

    it('passes with the reference unset or only whitespace', async () => {
      const unset = { ...PLANNED_ENVIRONMENT };
      delete unset['DEPLOY_RESOLVES_INCIDENT'];
      for (const environment of [
        unset,
        { ...PLANNED_ENVIRONMENT, DEPLOY_RESOLVES_INCIDENT: '  \n' },
      ]) {
        await expect(
          validateDeployInputs({ environment, fetch: NO_REQUEST }),
        ).resolves.toEqual({ type: 'planned', resolvesIncident: null });
      }
    });

    it('needs no token, repository, or API URL', async () => {
      await expect(
        validateDeployInputs({
          environment: {
            DEPLOY_TYPE: 'planned',
            GITHUB_RUN_ATTEMPT: '1',
          },
          fetch: NO_REQUEST,
        }),
      ).resolves.toEqual({ type: 'planned', resolvesIncident: null });
    });

    it('fails with a reference and sends no request', async () => {
      const error = await failure({
        ...PLANNED_ENVIRONMENT,
        DEPLOY_RESOLVES_INCIDENT: '#142',
      });
      expect(error).toBeInstanceOf(InvalidDeployInputsError);
      expect(error.message).toContain('DEPLOY_RESOLVES_INCIDENT must be empty');
      expect(error.message).not.toContain('#142');
    });
  });

  describe('unplanned deployment', () => {
    it.each(['OWNER', 'MEMBER', 'COLLABORATOR'])(
      'passes for an open issue labelled incident whose author has the association %s',
      async (author_association) => {
        const github = fakeFetch(200, { ...OPEN_INCIDENT, author_association });
        await expect(
          validateDeployInputs({
            environment: UNPLANNED_ENVIRONMENT,
            fetch: github.fetch,
          }),
        ).resolves.toEqual({ type: 'unplanned', resolvesIncident: 142 });
        expect(github.requests).toHaveLength(1);
      },
    );

    it('reads the issue with the token and follows no redirect', async () => {
      const github = fakeFetch(200, OPEN_INCIDENT);
      await validateDeployInputs({
        environment: {
          ...UNPLANNED_ENVIRONMENT,
          GITHUB_API_URL: 'https://api.github.com/',
          DEPLOY_RESOLVES_INCIDENT: ' #142\n',
        },
        fetch: github.fetch,
      });
      const [request] = github.requests;
      expect(request.url).toBe(ISSUE_URL);
      expect(request.init?.method ?? 'GET').toBe('GET');
      expect(request.init?.redirect).toBe('manual');
      expect(request.init?.signal).toBeInstanceOf(AbortSignal);
      expect(new Headers(request.init?.headers).get('authorization')).toBe(
        `Bearer ${TOKEN}`,
      );
    });

    it('accepts labels that GitHub gives as names', async () => {
      const github = fakeFetch(200, {
        ...OPEN_INCIDENT,
        labels: [INCIDENT_LABEL],
      });
      await expect(
        validateDeployInputs({
          environment: UNPLANNED_ENVIRONMENT,
          fetch: github.fetch,
        }),
      ).resolves.toEqual({ type: 'unplanned', resolvesIncident: 142 });
    });

    it('fails without a reference and sends no request', async () => {
      for (const reference of ['', '   ', undefined]) {
        const error = await failure({
          ...UNPLANNED_ENVIRONMENT,
          DEPLOY_RESOLVES_INCIDENT: reference,
        });
        expect(error).toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toContain(
          'An unplanned deployment needs DEPLOY_RESOLVES_INCIDENT',
        );
      }
    });

    it('fails for a reference that is not of the form #<issue>', async () => {
      for (const reference of ['99', '#0', '#abc', '#99 #98']) {
        const error = await failure({
          ...UNPLANNED_ENVIRONMENT,
          DEPLOY_RESOLVES_INCIDENT: reference,
        });
        expect(error).toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toContain('DEPLOY_RESOLVES_INCIDENT must be');
        expect(error.message).not.toContain(reference);
      }
    });

    it.each([
      ['a closed issue', { ...OPEN_INCIDENT, state: 'closed' }],
      ['an issue without the label', { ...OPEN_INCIDENT, labels: [] }],
      [
        'an issue whose label differs in case',
        { ...OPEN_INCIDENT, labels: [{ name: 'Incident' }] },
      ],
      [
        'a pull request labelled incident',
        {
          ...OPEN_INCIDENT,
          pull_request: {
            url: 'https://api.github.com/repos/octo-org/octo-repo/pulls/142',
          },
        },
      ],
      ...[
        'CONTRIBUTOR',
        'FIRST_TIME_CONTRIBUTOR',
        'FIRST_TIMER',
        'MANNEQUIN',
        'NONE',
        'owner',
      ].map((author_association): [string, object] => [
        `an issue whose author has the association ${author_association}`,
        { ...OPEN_INCIDENT, author_association },
      ]),
      [
        'an issue without an association',
        { ...OPEN_INCIDENT, author_association: undefined },
      ],
      [
        'an issue whose association is null',
        { ...OPEN_INCIDENT, author_association: null },
      ],
    ])('fails for %s', async (_case, issue) => {
      const error = await failure(
        UNPLANNED_ENVIRONMENT,
        fakeFetch(200, issue).fetch,
      );
      expect(error).toBeInstanceOf(InvalidDeployInputsError);
      expect(error.message).toBe(
        'DEPLOY_RESOLVES_INCIDENT does not name an open incident of the repository: an open issue labelled incident whose author is an owner, a member, or a collaborator of the repository.',
      );
    });

    it.each([
      [301, 'transferred to another repository'],
      [404, 'not found'],
      [410, 'deleted'],
    ])(
      'fails when GitHub answers %i for an issue that was %s',
      async (status) => {
        const error = await failure(
          UNPLANNED_ENVIRONMENT,
          fakeFetch(status, { message: 'no issue' }).fetch,
        );
        expect(error).toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toContain(
          'DEPLOY_RESOLVES_INCIDENT does not name an open incident',
        );
      },
    );

    it.each([401, 403, 500])(
      'fails when GitHub answers %i, naming the status',
      async (status) => {
        const error = await failure(
          UNPLANNED_ENVIRONMENT,
          fakeFetch(status, { message: 'refused' }).fetch,
        );
        expect(error).not.toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toContain(`with status ${status}`);
      },
    );

    it('fails when GitHub answers with a body that is not an issue', async () => {
      for (const body of ['not json', { state: 'open' }]) {
        const error = await failure(
          UNPLANNED_ENVIRONMENT,
          fakeFetch(200, body).fetch,
        );
        expect(error.message).toContain('a body that is not an issue');
      }
    });

    it('fails when the request fails', async () => {
      const error = await failure(UNPLANNED_ENVIRONMENT, (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch);
      expect(error.message).toBe(
        'The request for the incident issue to GitHub failed: fetch failed.',
      );
    });

    it('fails when GitHub does not answer within the time limit', async () => {
      const hanging = ((_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          );
        })) as typeof fetch;
      const error = await validateDeployInputs({
        environment: UNPLANNED_ENVIRONMENT,
        fetch: hanging,
        timeLimitMs: 10,
      }).then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(
        'The request for the incident issue to GitHub failed',
      );
    });

    it.each(['GITHUB_TOKEN', 'GITHUB_REPOSITORY', 'GITHUB_API_URL'])(
      'fails without %s and sends no request',
      async (name) => {
        const error = await failure({
          ...UNPLANNED_ENVIRONMENT,
          [name]: undefined,
        });
        expect(error).toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toBe(`${name} is not set.`);
      },
    );

    it('fails for a repository that is not <owner>/<name>', async () => {
      for (const repository of [
        'octo-repo',
        'octo-org/octo-repo/issues',
        'a b/c',
        // One `/` and no white space, but not a name that libs/contracts
        // allows.
        '../x',
      ]) {
        const error = await failure({
          ...UNPLANNED_ENVIRONMENT,
          GITHUB_REPOSITORY: repository,
        });
        expect(error.message).toBe(
          'GITHUB_REPOSITORY must be of the form <owner>/<name>.',
        );
      }
    });

    it('fails for an API URL that is not https, so the token is not sent', async () => {
      for (const apiUrl of ['http://api.github.com', 'api.github.com']) {
        const error = await failure({
          ...UNPLANNED_ENVIRONMENT,
          GITHUB_API_URL: apiUrl,
        });
        expect(error.message).toBe('GITHUB_API_URL must be an https URL.');
      }
    });
  });

  describe('run attempt', () => {
    it('fails for an attempt greater than 1 before any other check', async () => {
      for (const environment of [
        { ...PLANNED_ENVIRONMENT, GITHUB_RUN_ATTEMPT: '2' },
        { ...UNPLANNED_ENVIRONMENT, GITHUB_RUN_ATTEMPT: '3' },
        { ...PLANNED_ENVIRONMENT, GITHUB_RUN_ATTEMPT: '2', DEPLOY_TYPE: 'x' },
      ]) {
        const error = await failure(environment);
        expect(error).toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toContain('GITHUB_RUN_ATTEMPT is greater than 1');
      }
    });

    it('fails when the attempt is not set or not a whole number of at least 1', async () => {
      const unset = await failure({
        ...PLANNED_ENVIRONMENT,
        GITHUB_RUN_ATTEMPT: undefined,
      });
      expect(unset.message).toBe('GITHUB_RUN_ATTEMPT is not set.');
      for (const attempt of ['0', '1.0', 'one', '-1']) {
        const error = await failure({
          ...PLANNED_ENVIRONMENT,
          GITHUB_RUN_ATTEMPT: attempt,
        });
        expect(error.message).toBe(
          'GITHUB_RUN_ATTEMPT must be a whole number of at least 1.',
        );
      }
    });
  });

  describe('type', () => {
    it('fails when the type is not set', async () => {
      const error = await failure({
        ...PLANNED_ENVIRONMENT,
        DEPLOY_TYPE: '',
      });
      expect(error.message).toBe('DEPLOY_TYPE is not set.');
    });

    it('fails for a type other than planned or unplanned', async () => {
      for (const type of ['Planned', 'hotfix', ' planned']) {
        const error = await failure({
          ...PLANNED_ENVIRONMENT,
          DEPLOY_TYPE: type,
        });
        expect(error).toBeInstanceOf(InvalidDeployInputsError);
        expect(error.message).toBe('DEPLOY_TYPE must be planned or unplanned.');
      }
    });
  });
});
