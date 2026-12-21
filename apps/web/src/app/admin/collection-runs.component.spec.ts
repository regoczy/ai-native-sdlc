import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { CollectionRun } from '@ai-native-sdlc/contracts';
import { CollectionRunsComponent } from './collection-runs.component';

const succeeded: CollectionRun = {
  id: 7,
  trigger: 'scheduled',
  startedAt: '2026-12-20T23:58:42.123Z',
  finishedAt: '2026-12-21T00:01:05.000Z',
  outcome: 'succeeded',
  itemCounts: {
    changes: 24,
    aiReviewRounds: 31,
    findings: 0,
    deployments: 9,
    incidents: 2,
    scenarios: 18,
  },
  errorSummary: null,
};

const failed: CollectionRun = {
  ...succeeded,
  id: 8,
  outcome: 'failed',
  itemCounts: null,
  errorSummary: 'GitHubRequestError: <b>status 502</b>',
};

const running: CollectionRun = {
  ...succeeded,
  id: 9,
  trigger: 'manual',
  finishedAt: null,
  outcome: 'running',
  itemCounts: null,
};

describe('CollectionRunsComponent', () => {
  let fixture: ComponentFixture<CollectionRunsComponent>;

  const render = async (runs: readonly CollectionRun[]) => {
    fixture = TestBed.createComponent(CollectionRunsComponent);
    fixture.componentRef.setInput('runs', runs);
    await fixture.whenStable();
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const textOf = (node: Element) =>
    node.textContent?.replace(/\s+/g, ' ').trim();
  /** The texts of the cells of each row. */
  const rows = () =>
    [...element().querySelectorAll('tbody tr')].map((row) =>
      [...row.children].map(textOf),
    );

  it('names the columns', async () => {
    await render([succeeded]);

    expect([...element().querySelectorAll('thead th')].map(textOf)).toEqual([
      'Started',
      'Finished',
      'Trigger',
      'Outcome',
      'Item counts',
    ]);
  });

  it('shows a succeeded run with its times in UTC and every item count, also a count of 0', async () => {
    await render([succeeded]);

    expect(rows()[0].slice(0, 4)).toEqual([
      'Dec 20, 2026, 23:58 UTC',
      'Dec 21, 2026, 00:01 UTC',
      'Scheduled',
      'Succeeded',
    ]);
    expect(
      [...element().querySelectorAll('dl > div')].map((count) =>
        [...count.children].map(textOf),
      ),
    ).toEqual([
      ['Changes', '24'],
      ['AI review rounds', '31'],
      ['Findings', '0'],
      ['Deployments', '9'],
      ['Incidents', '2'],
      ['Scenarios', '18'],
    ]);
    expect(
      [...element().querySelectorAll('time')].map((time) =>
        time.getAttribute('datetime'),
      ),
    ).toEqual([succeeded.startedAt, succeeded.finishedAt]);
  });

  it('shows a failed run with its error summary as text and without item counts', async () => {
    await render([failed]);

    expect(rows()[0].slice(3)).toEqual([
      'Failed GitHubRequestError: <b>status 502</b>',
      'Not recorded',
    ]);
    expect(element().querySelector('b')).toBeNull();
  });

  it('shows a run in progress without an end time and without item counts', async () => {
    await render([running]);

    expect(rows()).toEqual([
      [
        'Dec 20, 2026, 23:58 UTC',
        'Not finished',
        'Manual',
        'Running',
        'Not recorded',
      ],
    ]);
  });

  it('keeps the order of the runs', async () => {
    await render([running, failed, succeeded]);

    expect(rows().map((cells) => cells[2])).toEqual([
      'Manual',
      'Scheduled',
      'Scheduled',
    ]);
    expect(rows().map((cells) => cells[3]?.split(' ')[0])).toEqual([
      'Running',
      'Failed',
      'Succeeded',
    ]);
  });

  it('says so when there is no run, without a table', async () => {
    await render([]);

    expect(textOf(element())).toBe('No collection run has been recorded yet.');
    expect(element().querySelector('table')).toBeNull();
  });
});
