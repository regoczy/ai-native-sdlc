import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type {
  DashboardContext,
  DataQualityWarning,
} from '@ai-native-sdlc/contracts';
import {
  ContextPanelComponent,
  dataQualityText,
  formatAwaitingDeployment,
  formatDataQualityRefs,
} from './context-panel.component';

describe('formatAwaitingDeployment', () => {
  it('lists the pull request numbers in ascending order', () => {
    expect(formatAwaitingDeployment([15, 3, 12])).toBe('#3, #12, #15');
  });

  it('says "none" when no change awaits deployment', () => {
    expect(formatAwaitingDeployment([])).toBe('none');
  });
});

describe('formatDataQualityRefs', () => {
  it('lists the references in the order of the response', () => {
    expect(
      formatDataQualityRefs({
        code: 'deployment_record_missing',
        count: 2,
        refs: ['deploy-57', 'deploy-61'],
      }),
    ).toBe('deploy-57, deploy-61');
  });

  it('says how many affected items the references do not name', () => {
    const refs = Array.from({ length: 20 }, (_, index) => `#${index + 1}`);

    expect(
      formatDataQualityRefs({
        code: 'incident_unknown_deployment',
        count: 23,
        refs,
      }),
    ).toBe(`${refs.join(', ')} and 3 more`);
  });

  it('says how many items are affected when no reference is named', () => {
    expect(
      formatDataQualityRefs({
        code: 'deployment_record_invalid',
        count: 2,
        refs: [],
      }),
    ).toBe('2 not named');
  });
});

describe('dataQualityText', () => {
  it('names what is wrong and the metrics that leave the items out', () => {
    expect(dataQualityText('incident_missing_deployment')).toBe(
      'Incidents that name no deployment, left out of change fail rate and failed deployment recovery time',
    );
  });

  it('names the AI review results that leave changes out of the findings average', () => {
    expect(dataQualityText('ai_review_result_unreadable')).toBe(
      'Changes with a missing or unreadable AI review result, left out of AI review findings per reviewed change',
    );
  });

  it('says that scenario coverage shows an older snapshot while no report is readable', () => {
    expect(dataQualityText('traceability_report_unavailable')).toBe(
      'No readable traceability report for the latest CI run on main, scenario coverage shows the snapshot of an older commit',
    );
  });

  it('names the scenario IDs in test names that match no scenario', () => {
    expect(dataQualityText('unknown_scenario_id_in_tests')).toBe(
      'Scenario IDs in test names that match no acceptance scenario, not counted in scenario coverage',
    );
  });
});

describe('ContextPanelComponent', () => {
  let fixture: ComponentFixture<ContextPanelComponent>;

  const context: DashboardContext = {
    botChangesExcluded: 4,
    awaitingDeployment: [42, 40],
    changesWithoutAiReview: 3,
    changesWithIncompleteAiReviewData: 2,
    openIncidents: 1,
  };

  const render = async (
    values: DashboardContext,
    dataQuality: readonly DataQualityWarning[],
  ) => {
    fixture = TestBed.createComponent(ContextPanelComponent);
    fixture.componentRef.setInput('context', values);
    fixture.componentRef.setInput('dataQuality', dataQuality);
    await fixture.whenStable();
  };

  const panel = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    panel().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows the changes awaiting deployment, the excluded bot changes, and the open incidents', async () => {
    await render(context, []);

    expect(text('[data-context="awaitingDeployment"] dt')).toBe(
      'Changes awaiting deployment (2)',
    );
    expect(text('[data-context="awaitingDeployment"] dd')).toBe('#40, #42');
    expect(text('[data-context="botChangesExcluded"] dt')).toBe(
      'Bot changes merged in this period, excluded from all metrics',
    );
    expect(text('[data-context="botChangesExcluded"] dd')).toBe('4');
    expect(text('[data-context="openIncidents"] dt')).toBe('Open incidents');
    expect(text('[data-context="openIncidents"] dd')).toBe('1');
  });

  it('shows the changes without an AI review and the changes with incomplete AI review data', async () => {
    await render(context, []);

    expect(text('[data-context="changesWithoutAiReview"] dt')).toBe(
      'Changes merged in this period without an AI review, excluded from the AI review metrics',
    );
    expect(text('[data-context="changesWithoutAiReview"] dd')).toBe('3');
    expect(text('[data-context="changesWithIncompleteAiReviewData"] dt')).toBe(
      'Reviewed changes merged in this period with incomplete AI review data, excluded from AI review findings per reviewed change',
    );
    expect(text('[data-context="changesWithIncompleteAiReviewData"] dd')).toBe(
      '2',
    );
  });

  it('shows the pull request numbers as plain text, not as links', async () => {
    await render(context, []);

    expect(panel().querySelector('a')).toBeNull();
  });

  it('says so when no data-quality problem occurs', async () => {
    await render(context, []);

    expect(text('.context-panel__none')).toBe('No data-quality warnings.');
    expect(panel().querySelector('.context-panel__warning')).toBeNull();
  });

  it('shows each data-quality warning with its count and its references as plain text', async () => {
    await render(context, [
      {
        code: 'deployment_record_missing',
        count: 2,
        refs: ['deploy-57', 'deploy-61'],
      },
      { code: 'incident_unknown_deployment', count: 1, refs: ['#142'] },
      { code: 'traceability_report_unavailable', count: 1, refs: ['3f9c2a7'] },
    ]);

    expect(text('[data-warning="deployment_record_missing"]')).toBe(
      'Deployments without a deployment record, left out of deployment rework rate: 2 deploy-57, deploy-61',
    );
    expect(text('[data-warning="incident_unknown_deployment"]')).toBe(
      'Incidents that name an unknown deployment, left out of change fail rate and failed deployment recovery time: 1 #142',
    );
    expect(text('[data-warning="traceability_report_unavailable"]')).toBe(
      'No readable traceability report for the latest CI run on main, scenario coverage shows the snapshot of an older commit: 1 3f9c2a7',
    );
    expect(panel().querySelector('a')).toBeNull();
    expect(panel().querySelector('.context-panel__none')).toBeNull();
  });
});
