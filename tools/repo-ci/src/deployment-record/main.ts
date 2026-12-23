import {
  parseDeploymentRecordOptions,
  runDeploymentRecord,
} from './deployment-record';

/**
 * Entry point of `nx run repo-ci:deployment-record`: writes
 * `deployment-record.json` for the deploy run.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:deployment-record -- [--output=<file>]`. The
 * target runs in the root of the workspace, and the default output is
 * `dist/deployment-record/deployment-record.json` there. The deploy workflow
 * runs it after the deploy step has succeeded, so the time of the record is
 * the time at which the command runs. The values come from the environment
 * variables `GITHUB_RUN_NUMBER`, `GITHUB_RUN_ID`, `GITHUB_SHA`, `DEPLOY_TYPE`,
 * and `DEPLOY_RESOLVES_INCIDENT`. A missing value or an invalid record fails
 * the command and nothing is written
 * (specs/001-delivery-metrics/contracts/deployment-record.md, obligation 5).
 */
async function run(): Promise<void> {
  const { output } = parseDeploymentRecordOptions(process.argv.slice(2));
  const record = await runDeploymentRecord({
    output,
    environment: process.env,
    deployedAt: new Date(),
  });
  console.log(
    `Wrote the deployment record of ${record.deploymentId} (${record.type}) to ${output}.`,
  );
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Building the deployment record failed',
  );
  process.exitCode = 1;
});
