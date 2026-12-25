import {
  parseTraceabilityReportOptions,
  readTestProjects,
  resolveCommitSha,
  runTraceabilityReport,
} from './traceability-report';

/**
 * Entry point of `nx run repo-ci:traceability-report`: writes
 * `traceability-report.json` from the specs and the test reports.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:traceability-report -- [--specs=<dir>]
 * [--vitest=<file or dir>]... [--playwright=<file or dir>]...
 * [--output=<file>]`. The target runs in the root of the workspace, and the
 * defaults are the paths there: `specs`, `dist/test-reports/vitest`,
 * `dist/test-reports/playwright`, and
 * `dist/traceability-report/traceability-report.json`. A directory of Vitest
 * reports must hold the report of each Nx project with a test target, which
 * the command asks Nx for. The commit is the value of `GITHUB_SHA`, or else
 * the commit of `HEAD`. A missing or unreadable test report, or an invalid
 * traceability report, fails the command and nothing is written (FR-013,
 * contracts/traceability-report.md).
 */
async function run(): Promise<void> {
  const paths = parseTraceabilityReportOptions(process.argv.slice(2));
  const testProjects = await readTestProjects();
  const commitSha = await resolveCommitSha(process.env);
  const report = await runTraceabilityReport({
    ...paths,
    testProjects,
    commitSha,
    generatedAt: new Date(),
  });
  const covered = report.scenarios.filter(
    (scenario) => scenario.tests.length > 0,
  ).length;
  console.log(
    `Wrote the traceability report to ${paths.output}: ${covered} of ${report.scenarios.length} scenarios covered, ${report.unknownScenarioIds.length} unknown scenario IDs.`,
  );
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Building the traceability report failed',
  );
  process.exitCode = 1;
});
