import type { WorkflowRunFixture } from './deployments';

/**
 * The valid traceability report of a CI run, with one covered and one
 * uncovered scenario.
 *
 * @param run - The run that published the report.
 * @param overrides - The fields that differ.
 */
export function traceabilityReportFixture(
  run: WorkflowRunFixture,
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    commitSha: run.head_sha,
    generatedAt: '2026-12-10T10:25:00Z',
    scenarios: [
      {
        id: '001/US1-AS1',
        spec: '001',
        tests: ['dashboard > 001/US1-AS1 shows the delivery metrics'],
      },
      { id: '001/US1-AS2', spec: '001', tests: [] },
    ],
    unknownScenarioIds: ['001/US7-AS1'],
    ...overrides,
  };
}
