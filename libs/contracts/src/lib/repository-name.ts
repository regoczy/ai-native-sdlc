import { z } from 'zod';

/**
 * The name of a GitHub repository in the form `owner/name`.
 *
 * @remarks
 * The owner has the characters GitHub allows in an account name: letters,
 * digits, and inner hyphens. The name has letters, digits, `.`, `_`, and `-`.
 * The configuration of the API validates `GITHUB_REPOSITORY` with this schema,
 * and the dashboard response carries the same value as `meta.repository`
 * (contracts/dashboard-api.md), so both use this one definition.
 */
export const repositoryNameSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/,
    'must have the form owner/name',
  );
