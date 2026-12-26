import {
  FIXES_CHANGE_ENVIRONMENT_VARIABLES,
  checkFixesChange,
  describeFixesChangeProblem,
} from './check-fixes-change';

/**
 * Entry point of `nx run repo-ci:check-fixes-change`: fails a pull request
 * whose description has a `Fixes-change` line that names no change.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:check-fixes-change`. The values come from the
 * environment variables `PR_DESCRIPTION`, `PR_NUMBER`, `MAIN_BRANCH`,
 * `GITHUB_REPOSITORY`, `GITHUB_API_URL`, and `GITHUB_TOKEN`, which needs only
 * `pull-requests: read`. A refused line, a missing variable, or a failed
 * request to GitHub fails the command
 * (specs/001-delivery-metrics/contracts/repository-conventions.md,
 * "Follow-up fix: `Fixes-change`"). The output of the command names the
 * numbers of the lines, never other text of the description.
 */
async function run(): Promise<void> {
  const { numbers, problems } = await checkFixesChange({
    environment: process.env,
  });
  if (problems.length > 0) {
    const mainBranch =
      process.env[FIXES_CHANGE_ENVIRONMENT_VARIABLES.mainBranch] ?? 'main';
    for (const problem of problems) {
      console.error(describeFixesChangeProblem(problem, mainBranch));
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    numbers.length === 0
      ? 'The description has no Fixes-change line with a number.'
      : `Every Fixes-change line names a pull request merged into the main branch: ${numbers.map((number) => `#${number}`).join(', ')}.`,
  );
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Checking the Fixes-change lines failed',
  );
  process.exitCode = 1;
});
