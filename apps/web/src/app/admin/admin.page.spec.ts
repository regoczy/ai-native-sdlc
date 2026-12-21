import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type {
  CollectionRun,
  CollectionRunList,
  SessionResponse,
} from '@ai-native-sdlc/contracts';
import { AdminPage } from './admin.page';
import { COLLECTION_RUNS_URL, SESSION_URL } from './admin.service';

const signedOut: SessionResponse = { authenticated: false, expiresAt: null };
const signedIn: SessionResponse = {
  authenticated: true,
  expiresAt: '2026-12-21T10:30:00.000Z',
};

const oldRun: CollectionRun = {
  id: 1,
  trigger: 'scheduled',
  startedAt: '2026-12-21T09:00:00.000Z',
  finishedAt: '2026-12-21T09:01:00.000Z',
  outcome: 'succeeded',
  itemCounts: {
    changes: 1,
    aiReviewRounds: 2,
    findings: 3,
    deployments: 4,
    incidents: 5,
    scenarios: 6,
  },
  errorSummary: null,
};
const newRun: CollectionRun = {
  ...oldRun,
  id: 2,
  trigger: 'manual',
  finishedAt: null,
  outcome: 'running',
  itemCounts: null,
};
const list = (...items: CollectionRun[]): CollectionRunList => ({ items });

const EXPIRED = 'Your session has expired. Sign in again.';
const FAILED =
  'The refresh request failed. Check the list of runs to see whether a run has started.';

describe('AdminPage', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'admin', component: AdminPage }]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  // No test may leave a request open, so an unexpected request to a
  // maintainer endpoint fails the test.
  afterEach(() => {
    http.verify();
  });

  const page = () => harness.routeNativeElement as HTMLElement;
  /** The texts of all elements that match, without the empty ones. */
  const texts = (selector: string) =>
    [...page().querySelectorAll(selector)]
      .map((node) => node.textContent?.replace(/\s+/g, ' ').trim())
      .filter((text) => text !== '');
  const settle = () => harness.fixture.whenStable();
  const button = () => page().querySelector('button');
  const signInLink = () => page().querySelector('a');

  const open = (url = '/admin') => harness.navigateByUrl(url, AdminPage);
  const answerSession = async (session: SessionResponse) => {
    http.expectOne({ method: 'GET', url: SESSION_URL }).flush(session);
    await settle();
  };
  /** Waits until the page has sent a request for the list, and returns it. */
  const runsRequest = () =>
    vi.waitFor(() => {
      TestBed.tick();
      return http.expectOne({ method: 'GET', url: COLLECTION_RUNS_URL });
    });
  const refreshRequest = () =>
    http.expectOne({ method: 'POST', url: COLLECTION_RUNS_URL });
  /** Opens the page with a session and leaves the first list request open. */
  const openWithSession = async (url?: string) => {
    await open(url);
    http.expectOne({ method: 'GET', url: SESSION_URL }).flush(signedIn);
    return runsRequest();
  };
  /** Opens the page with a session and one run in the list. */
  const openSignedIn = async (url?: string) => {
    (await openWithSession(url)).flush(list(oldRun));
    await settle();
  };
  /** Presses the refresh button and answers the request with an error. */
  const refuseRefresh = (status: number) => {
    button()?.click();
    refreshRequest().flush(null, { status, statusText: 'Refused' });
    TestBed.tick();
  };

  it('states that all times are UTC and shows that the sign-in is checked', async () => {
    await open();

    expect(texts('header')).toEqual(['MaintainerAll times are in UTC.']);
    expect(texts('[role="status"]')).toEqual(['Checking the sign-in…']);
    expect(signInLink()).toBeNull();
    expect(button()).toBeNull();

    await answerSession(signedOut);
    expect(texts('[role="status"]')).toEqual([]);
  });

  it('offers the sign-in without a session and requests no maintainer endpoint (FR-024)', async () => {
    await open();
    await answerSession(signedOut);

    expect(signInLink()?.textContent).toBe('Sign in with GitHub');
    expect(signInLink()?.getAttribute('href')).toBe('/api/auth/login');
    expect(button()).toBeNull();
    expect(page().querySelector('table')).toBeNull();
    expect(texts('[role="alert"]')).toEqual([]);
  });

  it('shows the access denied message with the sign-in after a refused sign-in', async () => {
    await open('/admin?error=access_denied');
    await answerSession(signedOut);

    expect(texts('[role="alert"]')).toEqual([
      'Access denied. The sign-in did not succeed. Only the maintainer can sign in.',
    ]);
    expect(signInLink()).not.toBeNull();
  });

  it('ignores any other value of the error parameter and does not show it', async () => {
    await open('/admin?error=call-this-number');
    await answerSession(signedOut);

    expect(texts('[role="alert"]')).toEqual([]);
    expect(page().textContent).not.toContain('call-this-number');
  });

  it('shows an error when the session cannot be checked', async () => {
    await open();
    http
      .expectOne(SESSION_URL)
      .flush(null, { status: 500, statusText: 'Internal Server Error' });
    await settle();

    expect(texts('[role="alert"]')).toEqual([
      'The sign-in could not be checked. Try again later.',
    ]);
    expect(signInLink()).toBeNull();
    expect(button()).toBeNull();
  });

  it('shows the refresh button and the recent runs with a session', async () => {
    await openSignedIn();

    expect(button()?.textContent?.trim()).toBe('Refresh the data');
    expect(texts('h2')).toEqual(['Manual refresh', 'Recent collection runs']);
    expect(page().querySelectorAll('tbody tr')).toHaveLength(1);
    expect(signInLink()).toBeNull();
    expect(texts('[role="alert"], [role="status"]')).toEqual([]);
  });

  it('does not show the access denied message with a session', async () => {
    await openSignedIn('/admin?error=access_denied');

    expect(texts('[role="alert"]')).toEqual([]);
  });

  it('shows that the runs are loading', async () => {
    const request = await openWithSession();

    expect(texts('[role="status"]')).toEqual(['Loading the collection runs…']);
    expect(button()).not.toBeNull();

    request.flush(list());
    await settle();
    expect(texts('app-collection-runs')).toEqual([
      'No collection run has been recorded yet.',
    ]);
    expect(texts('[role="status"]')).toEqual([]);
  });

  it('shows an error when the runs cannot be loaded, and keeps the refresh button', async () => {
    (await openWithSession()).flush(null, {
      status: 500,
      statusText: 'Internal Server Error',
    });
    await settle();

    expect(texts('[role="alert"]')).toEqual([
      'The collection runs could not be loaded. Try again later.',
    ]);
    expect(button()).not.toBeNull();
  });

  it('says that the session has expired when the list answers 401', async () => {
    (await openWithSession('/admin?error=access_denied')).flush(null, {
      status: 401,
      statusText: 'Unauthorized',
    });
    await settle();

    expect(texts('[role="alert"]')).toEqual([EXPIRED]);
    expect(signInLink()).not.toBeNull();
    expect(button()).toBeNull();
  });

  it('starts a refresh and loads the list again, which stays visible meanwhile (FR-024)', async () => {
    await openSignedIn();

    button()?.click();
    refreshRequest().flush(
      { runId: 2 },
      { status: 202, statusText: 'Accepted' },
    );
    const request = await runsRequest();

    expect(texts('[role="status"]')).toEqual(['The refresh has started.']);
    expect(page().querySelectorAll('tbody tr')).toHaveLength(1);

    request.flush(list(newRun, oldRun));
    await settle();
    expect(page().querySelectorAll('tbody tr')).toHaveLength(2);
    expect(texts('[role="status"]')).toEqual(['The refresh has started.']);
    expect(texts('[role="alert"]')).toEqual([]);
  });

  it('sends one request while a refresh is running, and marks the button', async () => {
    await openSignedIn();

    button()?.click();
    button()?.click();
    TestBed.tick();

    expect(button()?.getAttribute('aria-disabled')).toBe('true');
    refreshRequest().flush(null, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(button()?.getAttribute('aria-disabled')).toBe('false');
  });

  it.each([
    [409, 'A collection run is already in progress.'],
    [503, 'The collector is switched off.'],
  ])(
    'says why a refresh was refused with %i, without loading the list again',
    async (status, message) => {
      await openSignedIn();

      refuseRefresh(status);
      await settle();

      expect(texts('[role="alert"]')).toEqual([message]);
      expect(texts('[role="status"]')).toEqual([]);
      expect(page().querySelectorAll('tbody tr')).toHaveLength(1);
    },
  );

  it.each([403, 429, 500])(
    'says that a refresh failed with %i and loads the list again, because a run may have started',
    async (status) => {
      await openSignedIn();

      refuseRefresh(status);
      (await runsRequest()).flush(list(newRun, oldRun));
      await settle();

      expect(texts('[role="alert"]')).toEqual([FAILED]);
      expect(page().querySelectorAll('tbody tr')).toHaveLength(2);
    },
  );

  it('says that a refresh failed and loads the list again when no answer arrives', async () => {
    await openSignedIn();

    button()?.click();
    refreshRequest().error(new ProgressEvent('error'));
    (await runsRequest()).flush(list(oldRun));
    await settle();

    expect(texts('[role="alert"]')).toEqual([FAILED]);
  });

  it('offers the sign-in again when a refresh answers 401, and sends no further request', async () => {
    await openSignedIn();

    refuseRefresh(401);
    await settle();

    expect(texts('[role="alert"]')).toEqual([EXPIRED]);
    expect(signInLink()?.getAttribute('href')).toBe('/api/auth/login');
    expect(button()).toBeNull();
    expect(page().querySelector('table')).toBeNull();
  });

  it('removes the message of the last refresh when a new one starts', async () => {
    await openSignedIn();
    refuseRefresh(503);
    await settle();

    button()?.click();
    TestBed.tick();
    expect(texts('[role="alert"]')).toEqual([]);

    refreshRequest().flush(null, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(texts('[role="alert"]')).toEqual([
      'A collection run is already in progress.',
    ]);
  });

  it('shows the new list although the first one was still loading when the refresh started', async () => {
    const first = await openWithSession();

    button()?.click();
    refreshRequest().flush(
      { runId: 2 },
      { status: 202, statusText: 'Accepted' },
    );
    const second = await runsRequest();

    expect(first.cancelled).toBe(true);
    second.flush(list(newRun, oldRun));
    await settle();
    expect(page().querySelectorAll('tbody tr')).toHaveLength(2);
  });
});
