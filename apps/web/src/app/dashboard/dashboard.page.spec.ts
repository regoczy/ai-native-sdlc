import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { DashboardResponse, Metric } from '@ai-native-sdlc/contracts';
import { DashboardPage } from './dashboard.page';
import { DASHBOARD_URL, DashboardService } from './dashboard.service';

/** A delivery metric without data. */
const noData: Metric = {
  status: 'no_data',
  value: null,
  unit: 'hours',
  sampleSize: 0,
  sampleOf: 'deployments',
  attribution: 'deployment_time',
  trend: [],
};

/** A response with the fields that the page shows. */
const response = {
  meta: {
    productName: 'Delivery Metrics',
    repository: 'regoczy/ai-native-sdlc',
    timezone: 'UTC',
  },
  delivery: {
    changeLeadTime: noData,
    deploymentFrequency: noData,
    failedDeploymentRecoveryTime: noData,
    changeFailRate: noData,
    deploymentReworkRate: noData,
  },
  context: { botChangesExcluded: 0, awaitingDeployment: [], openIncidents: 0 },
  dataQuality: [],
} as unknown as DashboardResponse;

describe('DashboardPage', () => {
  let fixture: ComponentFixture<DashboardPage>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
  });

  const page = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    page().querySelector(selector)?.textContent?.trim();
  const dashboardRequest = () =>
    http.expectOne((request) => request.url === DASHBOARD_URL);

  it('shows the loading state until the data arrives', async () => {
    expect(text('[role="status"]')).toBe('Loading the dashboard data…');

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(page().querySelector('[role="status"]')).toBeNull();
  });

  it('names the product and the repository in the header', async () => {
    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(text('header h1')).toBe('Delivery Metrics');
    expect(text('.page-header__repository')).toBe(
      'Repository: regoczy/ai-native-sdlc',
    );
  });

  it('states that all times are UTC, also before the data arrives', async () => {
    expect(text('header .page-header__timezone')).toBe('All times are in UTC.');

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(text('header .page-header__timezone')).toBe('All times are in UTC.');
  });

  it('shows the delivery section once the data arrives', async () => {
    expect(page().querySelector('app-delivery-section')).toBeNull();

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(
      page().querySelectorAll('app-delivery-section app-metric-card'),
    ).toHaveLength(5);
  });

  it('shows the context panel once the data arrives', async () => {
    expect(page().querySelector('app-context-panel')).toBeNull();

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(text('app-context-panel h2')).toBe('Context');
  });

  it('shows an error when the data cannot be loaded', async () => {
    dashboardRequest().flush(null, {
      status: 503,
      statusText: 'Service Unavailable',
    });
    await fixture.whenStable();

    expect(text('[role="alert"]')).toBe(
      'The dashboard data could not be loaded. Try again later.',
    );
    expect(page().querySelector('[role="status"]')).toBeNull();
    expect(page().querySelector('app-delivery-section')).toBeNull();
    expect(page().querySelector('app-context-panel')).toBeNull();
  });

  it('keeps the header while the data of another window loads', async () => {
    dashboardRequest().flush(response);
    await fixture.whenStable();

    fixture.debugElement.injector.get(DashboardService).selectWindow(7);
    fixture.detectChanges();

    expect(text('[role="status"]')).toBe('Loading the dashboard data…');
    expect(text('header h1')).toBe('Delivery Metrics');

    dashboardRequest().flush(response);
    await fixture.whenStable();
  });
});
