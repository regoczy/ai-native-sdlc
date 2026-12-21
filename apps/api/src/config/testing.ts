import type { AppConfig } from './config';

/**
 * A valid configuration for tests that create the application.
 *
 * @remarks
 * Override the `APP_CONFIG` provider with it, so that the test does not depend
 * on the environment of the machine that runs it.
 */
export const TEST_CONFIG: AppConfig = {
  appEnv: 'development',
  databaseUrl: 'postgres://metrics:metrics@localhost:55432/metrics',
  productName: 'Delivery Metrics',
  githubRepository: 'owner/name',
  publicBaseUrl: 'http://localhost:4200',
  collectIntervalMinutes: 60,
  collector: { enabled: false },
  signIn: {
    sessionSecret: 'test-only-session-secret-with-enough-bytes',
    maintainerGithubUserIds: [2001],
    githubOauthClientId: 'test-client-id',
    githubOauthClientSecret: 'test-client-secret',
  },
};
