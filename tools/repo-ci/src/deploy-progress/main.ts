import { appendFile } from 'node:fs/promises';
import { describeDeployProgress, readDeployProgress } from './deploy-progress';

/**
 * Entry point of `nx run repo-ci:deploy-progress`: writes into the summary of
 * a deploy run that did not succeed how far the run came.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:deploy-progress`. The values come from the
 * environment variables `TAG_OUTCOME`, `DEPLOY_OUTCOME`, and `SERVER_RESULT`.
 * GitHub Actions sets `GITHUB_STEP_SUMMARY`; without it the text goes to the
 * log only.
 */
async function run(): Promise<void> {
  const text = describeDeployProgress(readDeployProgress(process.env));
  console.log(text);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) {
    await appendFile(summary, text);
  }
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Writing the progress of the deploy run failed',
  );
  process.exitCode = 1;
});
