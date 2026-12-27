import { appendFile } from 'node:fs/promises';
import { checkHealth, formatWarning } from './check-health';

/**
 * Entry point of `nx run repo-ci:check-health`: reads `/api/health` at the
 * public address after a deployment and writes the outcome into the summary
 * of the run.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:check-health`. The address comes from the
 * environment variable `PUBLIC_BASE_URL`. GitHub Actions sets
 * `GITHUB_STEP_SUMMARY`; without it the outcome goes to the log only. Every
 * outcome that is not the answer `200` gives a warning, and none fails the
 * command (docs/adr/0012-deploy-path.md).
 */
async function run(): Promise<void> {
  const { healthy, message } = await checkHealth({ environment: process.env });
  console.log(healthy ? message : formatWarning(message));
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) {
    await appendFile(
      summary,
      `\nHealth check: ${healthy ? '' : '**warning.** '}${message}\n`,
    );
  }
}

run().catch((error: unknown) => {
  console.log(
    formatWarning(
      error instanceof Error ? error.message : 'The health check failed',
    ),
  );
});
