import {
  parseAiReviewBodyOptions,
  parseAiReviewRound,
  ROUND_ENVIRONMENT_VARIABLE,
  runAiReviewBody,
} from './ai-review-body';

/**
 * Entry point of `nx run repo-ci:ai-review-body`: builds the review of one AI
 * review round from its findings.
 *
 * @remarks
 * Usage: `pnpm nx run repo-ci:ai-review-body -- --input=<findings.json>
 * --output=<review.json>`. The output holds the review `body` with one result
 * block and the inline `comments`; relative paths resolve from
 * `tools/repo-ci`, so a workflow passes absolute paths. If the environment
 * variable `AI_REVIEW_ROUND` holds the number of the review round, every
 * finding gets an ID in the visible text. Invalid findings fail
 * the command and nothing is written, so a review with an unreadable block is
 * never submitted (contracts/ai-review-result.md).
 */
async function run(): Promise<void> {
  const options = parseAiReviewBodyOptions(process.argv.slice(2));
  const round = parseAiReviewRound(process.env[ROUND_ENVIRONMENT_VARIABLE]);
  const review = await runAiReviewBody({ ...options, round });
  console.log(
    `Wrote the AI review to ${options.output}: ${review.comments.length} inline comments.`,
  );
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Building the AI review failed',
  );
  process.exitCode = 1;
});
