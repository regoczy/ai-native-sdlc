import { formatUtcTime } from './utc-time';

// The tests below fail with a formatter in local time only where the local
// zone is not UTC. The Vitest configuration of the project sets that zone
// (apps/web/vitest-base.config.mts); this test fails if it does not reach the
// worker.
describe('the time zone of the unit tests', () => {
  it('has an offset that is not 0, in winter and in summer', () => {
    const offsetInMinutes = (timestamp: string) =>
      new Date(timestamp).getTimezoneOffset();

    expect(offsetInMinutes('2026-12-16T09:05:00Z')).not.toBe(0);
    expect(offsetInMinutes('2026-06-16T09:05:00Z')).not.toBe(0);
  });
});

describe('formatUtcTime', () => {
  it('shows the date and the time to the minute, and names the time zone', () => {
    expect(formatUtcTime('2026-12-16T09:05:42.123Z')).toBe(
      'Dec 16, 2026, 09:05 UTC',
    );
  });

  it('shows midnight as 00:00 of the new day', () => {
    expect(formatUtcTime('2026-12-17T00:00:00Z')).toBe(
      'Dec 17, 2026, 00:00 UTC',
    );
  });

  it('gives the time in UTC when the timestamp has another offset', () => {
    expect(formatUtcTime('2026-12-17T01:30:00+02:00')).toBe(
      'Dec 16, 2026, 23:30 UTC',
    );
  });
});
