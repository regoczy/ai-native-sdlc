/** The format of a time on the page, in UTC. */
const utcTimeFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

/**
 * Formats a timestamp of the dashboard response for the page.
 *
 * @param timestamp - The timestamp in ISO 8601 form.
 * @returns The time in UTC to the minute, for example
 *   `Dec 16, 2026, 09:05 UTC`.
 */
export function formatUtcTime(timestamp: string): string {
  return `${utcTimeFormat.format(new Date(timestamp))} UTC`;
}
