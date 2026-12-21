import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { DashboardMeta } from '@ai-native-sdlc/contracts';
import { FreshnessComponent } from './freshness.component';

/** The metadata that the component shows. */
type FreshnessMeta = Pick<
  DashboardMeta,
  'asOf' | 'stale' | 'refreshIntervalMinutes'
>;

describe('FreshnessComponent', () => {
  let fixture: ComponentFixture<FreshnessComponent>;

  const fresh: FreshnessMeta = {
    asOf: '2026-12-16T23:30:42.123Z',
    stale: false,
    refreshIntervalMinutes: 60,
  };

  const render = async (meta: FreshnessMeta) => {
    fixture = TestBed.createComponent(FreshnessComponent);
    fixture.componentRef.setInput('meta', meta);
    await fixture.whenStable();
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows the time of the last successful collection in UTC (FR-019)', async () => {
    await render(fresh);

    expect(text('.freshness__last-updated')).toBe(
      'Last updated: Dec 16, 2026, 23:30 UTC',
    );
    expect(element().querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-12-16T23:30:42.123Z',
    );
  });

  it('shows no warning while the data is not stale', async () => {
    await render(fresh);

    expect(element().querySelector('[role="alert"]')).toBeNull();
    expect(element().querySelector('.freshness__no-data')).toBeNull();
  });

  it('shows a staleness warning together with the time of the last successful collection (FR-019, FR-020)', async () => {
    await render({ ...fresh, stale: true, refreshIntervalMinutes: 30 });

    expect(text('[role="alert"]')).toBe(
      'Warning: the data is out of date. The last successful collection is older than twice the refresh interval of 30 min.',
    );
    expect(text('.freshness__last-updated')).toBe(
      'Last updated: Dec 16, 2026, 23:30 UTC',
    );
  });

  it('removes the warning once newer data has arrived', async () => {
    await render({ ...fresh, stale: true });

    fixture.componentRef.setInput('meta', {
      ...fresh,
      asOf: '2026-12-17T08:00:00.000Z',
    });
    await fixture.whenStable();

    expect(element().querySelector('[role="alert"]')).toBeNull();
    expect(text('.freshness__last-updated')).toBe(
      'Last updated: Dec 17, 2026, 08:00 UTC',
    );
  });

  it('says so before the first successful collection, without a time and without a warning', async () => {
    await render({ ...fresh, asOf: null });

    expect(text('.freshness__no-data')).toBe(
      'No data yet: no collection run has succeeded so far.',
    );
    expect(element().querySelector('time')).toBeNull();
    expect(element().querySelector('.freshness__last-updated')).toBeNull();
    expect(element().querySelector('[role="alert"]')).toBeNull();
  });
});
