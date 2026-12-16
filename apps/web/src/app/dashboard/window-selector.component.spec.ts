import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import {
  convertToParamMap,
  NavigationEnd,
  provideRouter,
  Router,
} from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { RouterTestingHarness } from '@angular/router/testing';
import type { DashboardResponse } from '@ai-native-sdlc/contracts';
import { DashboardPage } from './dashboard.page';
import { DASHBOARD_URL } from './dashboard.service';
import { windowFromQuery } from './window-selector.component';

/** A response with the fields that the page shell reads. */
const response = {
  meta: { productName: 'Delivery Metrics', repository: 'owner/repository' },
} as unknown as DashboardResponse;

describe('windowFromQuery', () => {
  const windowOf = (params: Record<string, string | string[]>) =>
    windowFromQuery(convertToParamMap(params));

  it('reads 7, 30, and 90 days', () => {
    expect(windowOf({ window: '7' })).toBe(7);
    expect(windowOf({ window: '30' })).toBe(30);
    expect(windowOf({ window: '90' })).toBe(90);
  });

  it('gives 30 days without the parameter', () => {
    expect(windowOf({})).toBe(30);
  });

  it('gives 30 days for a value the endpoint would reject', () => {
    expect(windowOf({ window: '14' })).toBe(30);
    expect(windowOf({ window: '' })).toBe(30);
    expect(windowOf({ window: '7days' })).toBe(30);
    expect(windowOf({ window: ['7', '90'] })).toBe(30);
  });
});

describe('WindowSelectorComponent', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '', component: DashboardPage }]),
        provideLocationMocks(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    http.verify();
  });

  /** Opens the page at the URL and lets it send its requests. */
  const open = async (url: string) => {
    await harness.navigateByUrl(url, DashboardPage);
    harness.detectChanges();
  };

  /**
   * Answers the dashboard requests sent since the last call and returns their
   * windows, including the windows of cancelled requests.
   */
  const answerRequests = () =>
    http
      .match((request) => request.url === DASHBOARD_URL)
      .map((request) => {
        if (!request.cancelled) {
          request.flush(response);
        }
        return request.request.params.get('window');
      });

  /**
   * Runs an action that navigates, waits until the navigation has ended, and
   * lets the page send its requests.
   *
   * @remarks
   * `whenStable` would also wait for the open request of the new window.
   */
  const navigateBy = async (action: () => void) => {
    const ended = firstValueFrom(
      TestBed.inject(Router).events.pipe(
        filter((event) => event instanceof NavigationEnd),
      ),
    );
    action();
    await ended;
    harness.detectChanges();
  };

  const radio = (days: number) => {
    const input = (
      harness.routeNativeElement as HTMLElement
    ).querySelector<HTMLInputElement>(`input[type="radio"][value="${days}"]`);
    if (!input) {
      throw new Error(`No radio button for ${days} days.`);
    }
    return input;
  };
  const checkedWindows = () =>
    [7, 30, 90].filter((days) => radio(days).checked);
  const labels = () =>
    Array.from(
      (harness.routeNativeElement as HTMLElement).querySelectorAll('label'),
      (label) => label.textContent?.trim(),
    );

  it('offers 7, 30, and 90 days in a group named "Time window"', async () => {
    await open('/');
    answerRequests();

    const legend = (harness.routeNativeElement as HTMLElement).querySelector(
      'fieldset legend',
    );
    expect(legend?.textContent?.trim()).toBe('Time window');
    expect(labels()).toEqual(['7 days', '30 days', '90 days']);
  });

  it('selects 30 days when the URL has no window', async () => {
    await open('/');

    expect(answerRequests()).toEqual(['30']);
    expect(checkedWindows()).toEqual([30]);
  });

  it('opens the window of the URL with one request', async () => {
    await open('/?window=7');

    expect(answerRequests()).toEqual(['7']);
    expect(checkedWindows()).toEqual([7]);
  });

  it('selects 30 days when the window in the URL is not 7, 30, or 90', async () => {
    await open('/?window=14');

    expect(answerRequests()).toEqual(['30']);
    expect(checkedWindows()).toEqual([30]);
  });

  it('puts the chosen window into the URL and loads it', async () => {
    await open('/?other=kept');
    answerRequests();

    await navigateBy(() => radio(90).click());

    expect(TestBed.inject(Router).url).toBe('/?other=kept&window=90');
    expect(answerRequests()).toEqual(['90']);
    expect(checkedWindows()).toEqual([90]);
  });

  it('follows the URL when the visitor goes back', async () => {
    // The application does this in its initial navigation, which the harness
    // skips.
    TestBed.inject(Router).setUpLocationChangeListener();
    await open('/?window=7');
    answerRequests();
    await navigateBy(() => radio(90).click());
    answerRequests();

    await navigateBy(() => TestBed.inject(Location).back());

    expect(TestBed.inject(Router).url).toBe('/?window=7');
    expect(answerRequests()).toEqual(['7']);
    expect(checkedWindows()).toEqual([7]);
  });
});
