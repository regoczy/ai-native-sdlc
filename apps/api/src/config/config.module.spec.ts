import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { ConfigError, type AppConfig } from './config';
import { APP_CONFIG } from './config.module';

const VALID_ENV = {
  APP_ENV: 'development',
  DATABASE_URL: 'postgres://metrics:s3cret-password@localhost:5432/metrics',
  PRODUCT_NAME: 'Delivery Metrics',
  GITHUB_REPOSITORY: 'owner/name',
  PUBLIC_BASE_URL: 'http://localhost:4200',
  COLLECT_INTERVAL_MINUTES: '30',
  COLLECTOR_ENABLED: 'false',
  SESSION_SECRET: 's3cret-session-key-of-at-least-32-bytes',
  MAINTAINER_GITHUB_USER_IDS: '2001',
  GITHUB_OAUTH_CLIENT_ID: 'client-id',
  GITHUB_OAUTH_CLIENT_SECRET: 's3cret-client-secret',
};

function stubEnv(env: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value);
  }
}

describe('ConfigModule', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('provides the configuration parsed from the environment', async () => {
    stubEnv(VALID_ENV);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    expect(moduleRef.get<AppConfig>(APP_CONFIG)).toMatchObject({
      appEnv: 'development',
      collectIntervalMinutes: 30,
      collector: { enabled: false },
    });
    await moduleRef.close();
  });

  it('stops the application at startup on invalid configuration', async () => {
    stubEnv({
      ...VALID_ENV,
      DATABASE_URL: 'mysql://metrics:s3cret-password@localhost/metrics',
    });

    const startup = Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    await expect(startup).rejects.toThrow(ConfigError);
    await expect(startup).rejects.toThrow(/DATABASE_URL/);
    await expect(startup).rejects.not.toThrow(/s3cret/);
  });
});
