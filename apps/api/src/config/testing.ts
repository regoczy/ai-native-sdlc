import type { AppConfig } from './config';

// A valid configuration for tests that create the application, so that they
// do not depend on the environment of the machine that runs them. Override the
// APP_CONFIG provider with it.
export const TEST_CONFIG: AppConfig = {
  appEnv: 'development',
  databaseUrl: 'postgres://metrics:metrics@localhost:5432/metrics',
  productName: 'Delivery Metrics',
  githubRepository: 'owner/name',
  publicBaseUrl: 'http://localhost:4200',
  collectIntervalMinutes: 60,
  collectorEnabled: false,
};
