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

/** An AI workflow metric without data. */
const noAiWorkflowData = {
  ...noData,
  unit: 'ratio',
  sampleOf: 'changes',
  attribution: 'merge_time',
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
  aiWorkflow: {
    aiAssistedShare: { ...noAiWorkflowData, count: 0 },
    aiReviewFindings: {
      ...noAiWorkflowData,
      unit: 'per_change',
      bySeverity: { high: 0, medium: 0, low: 0, unspecified: 0 },
    },
    reviewFixRounds: { ...noAiWorkflowData, unit: 'per_change', max: null },
    aiReviewEscapeRate: { ...noAiWorkflowData, findingCount: 0 },
    followUpFixRate: {
      ...noAiWorkflowData,
      attribution: 'observation_end',
      underObservation: { count: 0, alreadyFixed: 0 },
    },
  },
  traceability: {
    specReferenceShare: noAiWorkflowData,
    scenarioCoverage: {
      ...noAiWorkflowData,
      sampleOf: 'scenarios',
      attribution: 'snapshot',
      trend: null,
      snapshot: null,
      uncoveredScenarioIds: [],
    },
  },
  comparison: {
    changeLeadTime: {
      status: 'no_comparison_group',
      reason:
        'Fewer than 5 changes in both groups count for change lead time in this period.',
      sampleSizes: { aiAssisted: 0, other: 0 },
    },
    followUpFixRate: {
      status: 'no_comparison_group',
      reason:
        'Fewer than 5 changes in both groups count for follow-up fix rate in this period.',
      sampleSizes: { aiAssisted: 0, other: 0 },
    },
    note: 'This comparison shows correlation, not cause.',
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

  it('shows the AI workflow section after the delivery section once the data arrives', async () => {
    expect(page().querySelector('app-ai-workflow-section')).toBeNull();

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(
      page().querySelectorAll('app-ai-workflow-section app-metric-card'),
    ).toHaveLength(5);
    expect(
      page().querySelector('app-delivery-section + app-ai-workflow-section'),
    ).not.toBeNull();
  });

  it('shows the traceability section after the AI workflow section once the data arrives', async () => {
    expect(page().querySelector('app-traceability-section')).toBeNull();

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(
      page().querySelectorAll('app-traceability-section app-metric-card'),
    ).toHaveLength(2);
    expect(
      page().querySelector(
        'app-ai-workflow-section + app-traceability-section',
      ),
    ).not.toBeNull();
  });

  it('shows the comparison section after the traceability section once the data arrives', async () => {
    expect(page().querySelector('app-comparison-section')).toBeNull();

    dashboardRequest().flush(response);
    await fixture.whenStable();

    expect(
      page().querySelectorAll('app-comparison-section article'),
    ).toHaveLength(2);
    expect(
      page().querySelector('app-traceability-section + app-comparison-section'),
    ).not.toBeNull();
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
    expect(page().querySelector('app-ai-workflow-section')).toBeNull();
    expect(page().querySelector('app-traceability-section')).toBeNull();
    expect(page().querySelector('app-comparison-section')).toBeNull();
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
