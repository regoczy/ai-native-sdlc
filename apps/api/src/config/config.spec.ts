import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from './config';

const VALID_ENV = {
  APP_ENV: 'production',
  DATABASE_URL: 'postgres://metrics:s3cret-password@db:5432/metrics',
  PRODUCT_NAME: 'Delivery Metrics',
  GITHUB_REPOSITORY: 'owner/repo.name_1',
  PUBLIC_BASE_URL: 'https://metrics.example.com',
  COLLECT_INTERVAL_MINUTES: '15',
  COLLECTOR_ENABLED: 'true',
};

function parseError(env: Record<string, string | undefined>): ConfigError {
  try {
    parseConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error('parseConfig accepted the environment');
}

describe('parseConfig', () => {
  it('returns the typed configuration of a valid environment', () => {
    expect(parseConfig(VALID_ENV)).toEqual({
      appEnv: 'production',
      databaseUrl: 'postgres://metrics:s3cret-password@db:5432/metrics',
      productName: 'Delivery Metrics',
      githubRepository: 'owner/repo.name_1',
      publicBaseUrl: 'https://metrics.example.com',
      collectIntervalMinutes: 15,
      collectorEnabled: true,
    });
  });

  it('accepts the values of .env.example', () => {
    const config = parseConfig({
      APP_ENV: 'development',
      COLLECTOR_ENABLED: 'false',
      DATABASE_URL: 'postgres://metrics:metrics@localhost:5432/metrics',
      PRODUCT_NAME: 'Delivery Metrics',
      GITHUB_REPOSITORY: 'owner/name',
      PUBLIC_BASE_URL: 'http://localhost:4200',
    });
    expect(config.appEnv).toBe('development');
    expect(config.collectorEnabled).toBe(false);
  });

  it('defaults the collection interval to 60 minutes', () => {
    const env = { ...VALID_ENV, COLLECT_INTERVAL_MINUTES: undefined };
    expect(parseConfig(env).collectIntervalMinutes).toBe(60);
    expect(
      parseConfig({ ...env, COLLECT_INTERVAL_MINUTES: '' })
        .collectIntervalMinutes,
    ).toBe(60);
  });

  it('ignores variables it does not know', () => {
    expect(
      parseConfig({ ...VALID_ENV, SESSION_SECRET: 'x' }),
    ).not.toHaveProperty('SESSION_SECRET');
  });

  it.each([
    'APP_ENV',
    'DATABASE_URL',
    'PRODUCT_NAME',
    'GITHUB_REPOSITORY',
    'PUBLIC_BASE_URL',
    'COLLECTOR_ENABLED',
  ])('fails when %s is missing or empty', (name) => {
    expect(parseError({ ...VALID_ENV, [name]: undefined }).message).toContain(
      `${name} is required`,
    );
    expect(parseError({ ...VALID_ENV, [name]: '' }).message).toContain(
      `${name} is required`,
    );
  });

  it.each([
    ['APP_ENV', 'staging'],
    ['DATABASE_URL', 'mysql://user:pass@db/metrics'],
    ['DATABASE_URL', 'not a url'],
    ['PRODUCT_NAME', '   '],
    ['GITHUB_REPOSITORY', 'owner'],
    ['GITHUB_REPOSITORY', 'owner/name/extra'],
    ['GITHUB_REPOSITORY', '-owner/name'],
    ['PUBLIC_BASE_URL', 'ftp://metrics.example.com'],
    ['PUBLIC_BASE_URL', 'metrics.example.com'],
    ['COLLECT_INTERVAL_MINUTES', '0'],
    ['COLLECT_INTERVAL_MINUTES', '-5'],
    ['COLLECT_INTERVAL_MINUTES', '1.5'],
    ['COLLECT_INTERVAL_MINUTES', 'hourly'],
    ['COLLECTOR_ENABLED', 'yes'],
  ])('fails when %s is %j', (name, value) => {
    const error = parseError({ ...VALID_ENV, [name]: value });
    expect(error.message).toMatch(new RegExp(`\\b${name} `));
  });

  it('names every invalid variable in one error', () => {
    const error = parseError({
      ...VALID_ENV,
      APP_ENV: 'staging',
      COLLECTOR_ENABLED: 'yes',
    });
    expect(error.message).toContain('APP_ENV');
    expect(error.message).toContain('COLLECTOR_ENABLED');
  });

  // FR-023: an error message never contains a value, which may be a credential.
  it.each([
    ['DATABASE_URL', 'mysql://metrics:s3cret-password@db/metrics'],
    ['APP_ENV', 's3cret-password'],
    ['GITHUB_REPOSITORY', 's3cret-password'],
    ['PUBLIC_BASE_URL', 's3cret-password'],
    ['COLLECT_INTERVAL_MINUTES', 's3cret-password'],
    ['COLLECTOR_ENABLED', 's3cret-password'],
  ])('does not print the value of an invalid %s', (name, value) => {
    const error = parseError({ ...VALID_ENV, [name]: value });
    expect(error.message).not.toContain('s3cret');
    expect(error.stack ?? '').not.toContain('s3cret');
  });

  it('does not print the values of the valid variables', () => {
    const error = parseError({ ...VALID_ENV, APP_ENV: 'staging' });
    expect(error.message).not.toContain('s3cret');
    expect(error.message).not.toContain('metrics.example.com');
  });
});
