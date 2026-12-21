import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

const EXAMPLE_ENV = parseEnv(
  readFileSync(resolve(__dirname, '../../../../.env.example'), 'utf8'),
);

function exampleValue(name: string): string {
  const value = EXAMPLE_ENV[name];
  if (!value) {
    throw new Error(`.env.example has no value for ${name}.`);
  }
  return value;
}

/**
 * The sign-in variables of the test environment: the public placeholders of
 * `.env.example`.
 *
 * @remarks
 * The API and its migration command need them to start. The tests set them, so
 * that they do not depend on the `.env` file of the machine or on the
 * environment of the CI job.
 */
export const SIGN_IN_ENV = {
  SESSION_SECRET: exampleValue('SESSION_SECRET'),
  MAINTAINER_GITHUB_USER_IDS: exampleValue('MAINTAINER_GITHUB_USER_IDS'),
  GITHUB_OAUTH_CLIENT_ID: exampleValue('GITHUB_OAUTH_CLIENT_ID'),
  GITHUB_OAUTH_CLIENT_SECRET: exampleValue('GITHUB_OAUTH_CLIENT_SECRET'),
};
