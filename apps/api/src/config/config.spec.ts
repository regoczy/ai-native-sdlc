import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ConfigError, listenHost, parseConfig } from './config';

// A key made for the test run, so that no key is stored in the repository.
const PRIVATE_KEY = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
}).privateKey;

const COLLECTOR_ENV = {
  GITHUB_APP_ID: '123456',
  GITHUB_APP_INSTALLATION_ID: '7890123',
  GITHUB_APP_PRIVATE_KEY: PRIVATE_KEY,
  AGENT_ACCOUNT_ID: '1001',
  AI_REVIEWER_ACCOUNT_ID: '1002',
  DEPLOY_WORKFLOW_FILE: 'deploy.yml',
  CI_WORKFLOW_FILE: 'ci.yaml',
};

const SIGN_IN_ENV = {
  SESSION_SECRET: 's3cret-session-key-of-at-least-32-bytes',
  MAINTAINER_GITHUB_USER_IDS: '2001,2002',
  GITHUB_OAUTH_CLIENT_ID: 'Ov23liExampleClientId',
  GITHUB_OAUTH_CLIENT_SECRET: 's3cret-client-secret',
};

const VALID_ENV = {
  APP_ENV: 'production',
  DATABASE_URL: 'postgres://metrics:s3cret-password@db:5432/metrics',
  PRODUCT_NAME: 'Delivery Metrics',
  GITHUB_REPOSITORY: 'owner/repo.name_1',
  PUBLIC_BASE_URL: 'https://metrics.example.com',
  COLLECT_INTERVAL_MINUTES: '15',
  COLLECTOR_ENABLED: 'true',
  ...COLLECTOR_ENV,
  ...SIGN_IN_ENV,
};

/** The values of `.env.example`, the file a developer copies to `.env`. */
function readExampleEnv(): Record<string, string | undefined> {
  const exampleFile = new URL('../../../../.env.example', import.meta.url);
  return parseEnv(readFileSync(exampleFile, 'utf8'));
}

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
      collector: {
        enabled: true,
        githubAppId: 123456,
        githubAppInstallationId: 7890123,
        githubAppPrivateKey: PRIVATE_KEY,
        agentAccountId: 1001,
        aiReviewerAccountId: 1002,
        deployWorkflowFile: 'deploy.yml',
        ciWorkflowFile: 'ci.yaml',
      },
      signIn: {
        sessionSecret: 's3cret-session-key-of-at-least-32-bytes',
        maintainerGithubUserIds: [2001, 2002],
        githubOauthClientId: 'Ov23liExampleClientId',
        githubOauthClientSecret: 's3cret-client-secret',
      },
    });
  });

  it('accepts the values of .env.example', () => {
    const config = parseConfig(readExampleEnv());
    expect(config.appEnv).toBe('development');
    expect(config.collector).toEqual({ enabled: false });
  });

  it('refuses the public session secret of .env.example in production', () => {
    const { SESSION_SECRET } = readExampleEnv();
    for (const PUBLIC_BASE_URL of [
      'https://metrics.example.com',
      'http://localhost:4200',
    ]) {
      const error = parseError({
        ...VALID_ENV,
        PUBLIC_BASE_URL,
        SESSION_SECRET,
      });
      expect(error.message).toBe(
        'Invalid configuration: SESSION_SECRET must not be the value of .env.example in production or when PUBLIC_BASE_URL is not on a loopback host',
      );
    }
  });

  it('refuses the public session secret of .env.example in development when the base URL is not on a loopback host', () => {
    const { SESSION_SECRET } = readExampleEnv();
    for (const PUBLIC_BASE_URL of [
      'https://metrics.example.com',
      'http://192.168.1.20:4200',
      'http://localhost.example.com:4200',
      'http://0.0.0.0:4200',
    ]) {
      expect(
        parseError({
          ...VALID_ENV,
          APP_ENV: 'development',
          PUBLIC_BASE_URL,
          SESSION_SECRET,
        }).message,
      ).toContain('SESSION_SECRET must not be the value of .env.example');
    }
  });

  it('accepts the public session secret of .env.example in development on a loopback host', () => {
    const { SESSION_SECRET } = readExampleEnv();
    for (const PUBLIC_BASE_URL of [
      'http://localhost:4200',
      'http://LOCALHOST:4200/metrics/',
      'http://127.0.0.1:3000',
      'http://[::1]:4200',
    ]) {
      expect(
        parseConfig({
          ...VALID_ENV,
          APP_ENV: 'development',
          PUBLIC_BASE_URL,
          SESSION_SECRET,
        }).signIn.sessionSecret,
      ).toBe(SESSION_SECRET);
    }
  });

  it('names the public session secret together with the other problems', () => {
    const error = parseError({
      ...VALID_ENV,
      SESSION_SECRET: readExampleEnv()['SESSION_SECRET'],
      GITHUB_OAUTH_CLIENT_ID: undefined,
    });
    expect(error.message).toContain('SESSION_SECRET must not be');
    expect(error.message).toContain('GITHUB_OAUTH_CLIENT_ID is required');
  });

  it('counts the length of the session secret in bytes', () => {
    const accepted = ['x'.repeat(32), 'é'.repeat(16)];
    for (const SESSION_SECRET of accepted) {
      expect(
        parseConfig({ ...VALID_ENV, SESSION_SECRET }).signIn.sessionSecret,
      ).toBe(SESSION_SECRET);
    }
    const refused = ['x'.repeat(31), 'é'.repeat(15)];
    for (const SESSION_SECRET of refused) {
      expect(parseError({ ...VALID_ENV, SESSION_SECRET }).message).toContain(
        'SESSION_SECRET must be at least 32 bytes long',
      );
    }
  });

  it.each([
    ['2001', [2001]],
    ['2001,2002', [2001, 2002]],
    [' 2001 , 2002 ', [2001, 2002]],
  ])('reads the maintainer IDs %j', (value, expected) => {
    expect(
      parseConfig({ ...VALID_ENV, MAINTAINER_GITHUB_USER_IDS: value }).signIn
        .maintainerGithubUserIds,
    ).toEqual(expected);
  });

  it('defaults the collection interval to 60 minutes', () => {
    const env = { ...VALID_ENV, COLLECT_INTERVAL_MINUTES: undefined };
    expect(parseConfig(env).collectIntervalMinutes).toBe(60);
    expect(
      parseConfig({ ...env, COLLECT_INTERVAL_MINUTES: '' })
        .collectIntervalMinutes,
    ).toBe(60);
  });

  it('accepts the longest interval that a timer can wait', () => {
    const { collectIntervalMinutes } = parseConfig({
      ...VALID_ENV,
      COLLECT_INTERVAL_MINUTES: '35791',
    });
    expect(collectIntervalMinutes).toBe(35_791);
    expect(collectIntervalMinutes * 60_000).toBeLessThan(2 ** 31);
  });

  it('accepts a private key written on one line with \\n escapes', () => {
    const oneLine = PRIVATE_KEY.trimEnd().replaceAll('\n', '\\n');
    expect(oneLine).not.toContain('\n');
    const { collector } = parseConfig({
      ...VALID_ENV,
      GITHUB_APP_PRIVATE_KEY: oneLine,
    });
    expect(collector).toMatchObject({
      githubAppPrivateKey: PRIVATE_KEY.trimEnd(),
    });
  });

  it('ignores the collector variables when the collector is disabled', () => {
    const missing = Object.fromEntries(
      Object.keys(COLLECTOR_ENV).map((name) => [name, undefined]),
    );
    const invalid = Object.fromEntries(
      Object.keys(COLLECTOR_ENV).map((name) => [name, 'invalid']),
    );
    for (const collectorEnv of [missing, invalid]) {
      expect(
        parseConfig({
          ...VALID_ENV,
          ...collectorEnv,
          COLLECTOR_ENABLED: 'false',
        }).collector,
      ).toEqual({ enabled: false });
    }
  });

  it('ignores variables it does not know', () => {
    expect(
      parseConfig({ ...VALID_ENV, UNKNOWN_VARIABLE: 'x' }),
    ).not.toHaveProperty('UNKNOWN_VARIABLE');
  });

  it.each([
    'APP_ENV',
    'DATABASE_URL',
    'PRODUCT_NAME',
    'GITHUB_REPOSITORY',
    'PUBLIC_BASE_URL',
    'COLLECTOR_ENABLED',
    ...Object.keys(COLLECTOR_ENV),
    ...Object.keys(SIGN_IN_ENV),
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
    ['COLLECT_INTERVAL_MINUTES', '35792'],
    ['COLLECTOR_ENABLED', 'yes'],
    ['GITHUB_APP_ID', '0'],
    ['GITHUB_APP_ID', '-1'],
    ['GITHUB_APP_ID', '1.5'],
    ['GITHUB_APP_ID', 'app'],
    ['GITHUB_APP_ID', '99999999999999999999'],
    ['GITHUB_APP_INSTALLATION_ID', '012'],
    ['AGENT_ACCOUNT_ID', 'regoczy-agent'],
    ['AI_REVIEWER_ACCOUNT_ID', ' 1002'],
    ['GITHUB_APP_PRIVATE_KEY', 'not a key'],
    [
      'GITHUB_APP_PRIVATE_KEY',
      '-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----',
    ],
    ['DEPLOY_WORKFLOW_FILE', 'deploy'],
    ['DEPLOY_WORKFLOW_FILE', '.github/workflows/deploy.yml'],
    ['CI_WORKFLOW_FILE', 'ci.json'],
    ['CI_WORKFLOW_FILE', '12345'],
    ['SESSION_SECRET', 'too-short'],
    ['MAINTAINER_GITHUB_USER_IDS', 'regoczy'],
    ['MAINTAINER_GITHUB_USER_IDS', '0'],
    ['MAINTAINER_GITHUB_USER_IDS', '2001,'],
    ['MAINTAINER_GITHUB_USER_IDS', '2001,,2002'],
    ['MAINTAINER_GITHUB_USER_IDS', '2001 2002'],
    ['MAINTAINER_GITHUB_USER_IDS', '2001,octocat'],
    ['MAINTAINER_GITHUB_USER_IDS', '2001,99999999999999999999'],
    ['MAINTAINER_GITHUB_USER_IDS', ' '],
    ['GITHUB_OAUTH_CLIENT_ID', 'client id'],
    ['GITHUB_OAUTH_CLIENT_SECRET', 'client-secret\n'],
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

  it('names invalid general and collector variables in one error', () => {
    const error = parseError({
      ...VALID_ENV,
      APP_ENV: 'staging',
      GITHUB_APP_ID: undefined,
      CI_WORKFLOW_FILE: 'ci',
    });
    expect(error.message).toContain('APP_ENV');
    expect(error.message).toContain('GITHUB_APP_ID is required');
    expect(error.message).toContain('CI_WORKFLOW_FILE');
  });

  // FR-023: an error message never contains a value, which may be a credential.
  it.each([
    ['DATABASE_URL', 'mysql://metrics:s3cret-password@db/metrics'],
    ['APP_ENV', 's3cret-password'],
    ['GITHUB_REPOSITORY', 's3cret-password'],
    ['PUBLIC_BASE_URL', 's3cret-password'],
    ['COLLECT_INTERVAL_MINUTES', 's3cret-password'],
    ['COLLECTOR_ENABLED', 's3cret-password'],
    ['GITHUB_APP_ID', 's3cret-password'],
    ['AGENT_ACCOUNT_ID', 's3cret-password'],
    ['DEPLOY_WORKFLOW_FILE', 's3cret-password'],
    ['SESSION_SECRET', 's3cret-too-short'],
    ['MAINTAINER_GITHUB_USER_IDS', '2001,s3cret-password'],
    ['GITHUB_OAUTH_CLIENT_ID', 's3cret client id'],
    ['GITHUB_OAUTH_CLIENT_SECRET', 's3cret client secret'],
    [
      'GITHUB_APP_PRIVATE_KEY',
      '-----BEGIN RSA PRIVATE KEY-----\ns3cret\n-----END RSA PRIVATE KEY-----',
    ],
  ])('does not print the value of an invalid %s', (name, value) => {
    const error = parseError({ ...VALID_ENV, [name]: value });
    expect(error.message).not.toContain('s3cret');
    expect(error.stack ?? '').not.toContain('s3cret');
  });

  it('does not print the values of the valid variables', () => {
    const error = parseError({ ...VALID_ENV, APP_ENV: 'staging' });
    expect(error.message).not.toContain('s3cret');
    expect(error.message).not.toContain('metrics.example.com');
    expect(error.message).not.toContain('PRIVATE KEY');
    expect(error.message).not.toContain('123456');
    expect(error.message).not.toContain('Ov23li');
  });
});

describe('listenHost', () => {
  it('gives the loopback interface for the session secret of .env.example', () => {
    const config = parseConfig({
      ...VALID_ENV,
      APP_ENV: 'development',
      PUBLIC_BASE_URL: 'http://localhost:4200',
      SESSION_SECRET: readExampleEnv()['SESSION_SECRET'],
    });
    expect(listenHost(config)).toBe('127.0.0.1');
  });

  it('gives every interface for a session secret of its own', () => {
    expect(listenHost(parseConfig(VALID_ENV))).toBeUndefined();
  });
});
