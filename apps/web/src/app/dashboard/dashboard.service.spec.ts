import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { DashboardResponse } from '@ai-native-sdlc/contracts';
import { DASHBOARD_URL, DashboardService } from './dashboard.service';

/** A response body; the service passes it on without reading its fields. */
const response = (days: number) =>
  ({ meta: { window: { days } } }) as unknown as DashboardResponse;

describe('DashboardService', () => {
  let service: DashboardService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        DashboardService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(DashboardService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  /** Expects exactly one dashboard request for the window and returns it. */
  const expectRequest = (days: number) =>
    http.expectOne(
      (request) =>
        request.method === 'GET' &&
        request.url === DASHBOARD_URL &&
        request.params.get('window') === String(days),
    );

  /** Waits until the resource has taken the answer of a flushed request. */
  const settle = () => TestBed.inject(ApplicationRef).whenStable();

  it('requests the 30-day window when no window is selected', async () => {
    TestBed.tick();
    expect(service.window()).toBe(30);
    expect(service.loading()).toBe(true);
    expect(service.data()).toBeUndefined();

    expectRequest(30).flush(response(30));
    await settle();

    expect(service.loading()).toBe(false);
    expect(service.failed()).toBe(false);
    expect(service.data()).toEqual(response(30));
  });

  it('sends one request when another window is selected', async () => {
    TestBed.tick();
    expectRequest(30).flush(response(30));
    await settle();

    service.selectWindow(7);
    TestBed.tick();
    expect(service.loading()).toBe(true);
    expectRequest(7).flush(response(7));
    await settle();

    expect(service.data()).toEqual(response(7));
  });

  it('sends no request when the current window is selected again', async () => {
    TestBed.tick();
    expectRequest(30).flush(response(30));
    await settle();

    service.selectWindow(30);
    TestBed.tick();

    http.expectNone(
      (request) => request.url === DASHBOARD_URL,
      'request for the same window',
    );
    expect(service.loading()).toBe(false);
  });

  it('cancels the request of the previous window', () => {
    TestBed.tick();
    const first = expectRequest(30);

    service.selectWindow(90);
    TestBed.tick();

    expect(first.cancelled).toBe(true);
    expectRequest(90).flush(response(90));
  });

  it('reports a failed request without data', async () => {
    TestBed.tick();
    expectRequest(30).flush(
      { error: { code: 'internal', message: 'Internal error' } },
      { status: 500, statusText: 'Internal Server Error' },
    );
    await settle();

    expect(service.loading()).toBe(false);
    expect(service.failed()).toBe(true);
    expect(service.data()).toBeUndefined();
  });
});
