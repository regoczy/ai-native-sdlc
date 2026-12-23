import { validateDeployInputs } from './validate-inputs';

/**
 * Entry point of `nx run repo-ci:validate-deploy-inputs`: checks the inputs
 * of a deploy run before the job that waits for approval.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:validate-deploy-inputs`. The values come from
 * the environment variables `DEPLOY_TYPE`, `DEPLOY_RESOLVES_INCIDENT`,
 * `GITHUB_RUN_ATTEMPT`, `GITHUB_REPOSITORY`, `GITHUB_API_URL`, and, for an
 * unplanned deployment, `GITHUB_TOKEN`, which needs only `issues: read`. An
 * input that breaks a rule, or a failed request to GitHub, fails the command
 * (specs/001-delivery-metrics/contracts/deployment-record.md, "Obligations of
 * the deploy workflow", 2).
 */
async function run(): Promise<void> {
  const inputs = await validateDeployInputs({ environment: process.env });
  console.log(
    inputs.type === 'planned'
      ? 'The deploy inputs are valid: a planned deployment.'
      : `The deploy inputs are valid: an unplanned deployment that resolves the open incident #${inputs.resolvesIncident}.`,
  );
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Checking the deploy inputs failed',
  );
  process.exitCode = 1;
});
