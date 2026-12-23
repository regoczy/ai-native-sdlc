import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deploymentRecordSchema } from '@ai-native-sdlc/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildDeploymentRecord,
  DEFAULT_DEPLOYMENT_RECORD_OUTPUT,
  type DeploymentInputs,
  InvalidDeploymentRecordError,
  parseDeploymentRecordOptions,
  parseIncidentReference,
  readDeploymentInputs,
  runDeploymentRecord,
} from './deployment-record';

/** The time at which the deploy step finished in the tests. */
const DEPLOYED_AT = new Date('2026-12-29T14:03:11Z');

/**
 * The environment of the planned deploy run of the first example of
 * contracts/deployment-record.md.
 */
const PLANNED_ENVIRONMENT: Readonly<Record<string, string>> = {
  GITHUB_RUN_NUMBER: '57',
  GITHUB_RUN_ID: '20481733921',
  GITHUB_SHA: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
  DEPLOY_TYPE: 'planned',
  DEPLOY_RESOLVES_INCIDENT: '',
};

/**
 * The environment of the unplanned deploy run of the second example of
 * contracts/deployment-record.md.
 */
const UNPLANNED_ENVIRONMENT: Readonly<Record<string, string>> = {
  GITHUB_RUN_NUMBER: '58',
  GITHUB_RUN_ID: '20490112345',
  GITHUB_SHA: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  DEPLOY_TYPE: 'unplanned',
  DEPLOY_RESOLVES_INCIDENT: '#142',
};

/** The values of the first example of contracts/deployment-record.md. */
const PLANNED_INPUTS: DeploymentInputs = {
  runNumber: 57,
  runId: 20481733921,
  sha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
  type: 'planned',
  resolvesIncident: null,
};

describe('parseIncidentReference', () => {
  it('reads the issue number of a reference', () => {
    expect(parseIncidentReference('#142')).toBe(142);
    expect(parseIncidentReference(' #7\n')).toBe(7);
  });

  it('reads an empty or missing input as no reference', () => {
    expect(parseIncidentReference('')).toBeNull();
    expect(parseIncidentReference('  ')).toBeNull();
    expect(parseIncidentReference(undefined)).toBeNull();
  });

  it.each([
    ['a number without #', '142'],
    ['issue zero', '#0'],
    ['a leading zero', '#0142'],
    ['a negative number', '#-1'],
    ['a fraction', '#1.5'],
    ['two references', '#1 #2'],
    ['a reference to another repository', 'owner/repo#142'],
    ['a URL', 'https://github.com/owner/repo/issues/142'],
    ['a number beyond the safe integers', '#9007199254740993'],
  ])('fails for %s', (_, value) => {
    expect(() => parseIncidentReference(value)).toThrow(
      InvalidDeploymentRecordError,
    );
  });

  it('names the variable but not the value in the error', () => {
    expect(() => parseIncidentReference('secret-looking text')).toThrow(
      /^DEPLOY_RESOLVES_INCIDENT must be empty or an issue reference such as #142\.$/,
    );
  });
});

describe('readDeploymentInputs', () => {
  it('reads the values of a planned run', () => {
    expect(readDeploymentInputs(PLANNED_ENVIRONMENT)).toEqual(PLANNED_INPUTS);
  });

  it('reads the values of an unplanned run', () => {
    expect(readDeploymentInputs(UNPLANNED_ENVIRONMENT)).toEqual({
      runNumber: 58,
      runId: 20490112345,
      sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      type: 'unplanned',
      resolvesIncident: 142,
    });
  });

  it('reads a missing incident reference as no reference', () => {
    const environment: Record<string, string> = { ...PLANNED_ENVIRONMENT };
    delete environment['DEPLOY_RESOLVES_INCIDENT'];
    expect(readDeploymentInputs(environment).resolvesIncident).toBeNull();
  });

  it.each(['GITHUB_RUN_NUMBER', 'GITHUB_RUN_ID', 'GITHUB_SHA', 'DEPLOY_TYPE'])(
    'fails and names %s when it is missing or empty',
    (name) => {
      const missing: Record<string, string> = { ...PLANNED_ENVIRONMENT };
      delete missing[name];
      expect(() => readDeploymentInputs(missing)).toThrow(
        new InvalidDeploymentRecordError(`${name} is not set.`),
      );
      expect(() =>
        readDeploymentInputs({ ...PLANNED_ENVIRONMENT, [name]: '' }),
      ).toThrow(new InvalidDeploymentRecordError(`${name} is not set.`));
    },
  );

  it.each([
    ['GITHUB_RUN_NUMBER', 'abc'],
    ['GITHUB_RUN_NUMBER', '-1'],
    ['GITHUB_RUN_NUMBER', '1.5'],
    ['GITHUB_RUN_NUMBER', ' 57'],
    ['GITHUB_RUN_ID', '1e10'],
    ['GITHUB_RUN_ID', '9007199254740993'],
  ])('fails when %s is %j', (name, value) => {
    expect(() =>
      readDeploymentInputs({ ...PLANNED_ENVIRONMENT, [name]: value }),
    ).toThrow(
      new InvalidDeploymentRecordError(`${name} must be a whole number.`),
    );
  });

  it('fails for an incident reference that cannot be read', () => {
    expect(() =>
      readDeploymentInputs({
        ...UNPLANNED_ENVIRONMENT,
        DEPLOY_RESOLVES_INCIDENT: '142',
      }),
    ).toThrow(InvalidDeploymentRecordError);
  });
});

describe('buildDeploymentRecord', () => {
  it('builds the record of a planned deployment', () => {
    expect(buildDeploymentRecord(PLANNED_INPUTS, DEPLOYED_AT)).toEqual({
      schemaVersion: 1,
      deploymentId: 'deploy-57',
      runNumber: 57,
      runId: 20481733921,
      sha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
      type: 'planned',
      resolvesIncident: null,
      deployedAt: '2026-12-29T14:03:11.000Z',
    });
  });

  it('builds the record of an unplanned deployment', () => {
    const record = buildDeploymentRecord(
      readDeploymentInputs(UNPLANNED_ENVIRONMENT),
      new Date('2026-12-30T09:41:27Z'),
    );
    expect(record).toMatchObject({
      deploymentId: 'deploy-58',
      type: 'unplanned',
      resolvesIncident: 142,
    });
    expect(deploymentRecordSchema.parse(record)).toEqual(record);
  });

  it('writes the time in UTC with Z', () => {
    const record = buildDeploymentRecord(
      PLANNED_INPUTS,
      new Date('2026-12-29T15:03:11+01:00'),
    );
    expect(record.deployedAt).toBe('2026-12-29T14:03:11.000Z');
  });

  it.each<[string, Partial<DeploymentInputs>, string]>([
    [
      'an unplanned deployment without an incident',
      { type: 'unplanned', resolvesIncident: null },
      'resolvesIncident',
    ],
    [
      'a planned deployment with an incident',
      { type: 'planned', resolvesIncident: 142 },
      'resolvesIncident',
    ],
    ['an unknown type', { type: 'hotfix' }, 'type'],
    ['run number 0', { runNumber: 0 }, 'runNumber'],
    ['run ID 0', { runId: 0 }, 'runId'],
    ['an uppercase commit', { sha: 'A'.repeat(40) }, 'sha'],
    ['a short commit', { sha: 'a1b2c3d' }, 'sha'],
  ])('fails for %s and names the field', (_, change, field) => {
    expect(() =>
      buildDeploymentRecord({ ...PLANNED_INPUTS, ...change }, DEPLOYED_AT),
    ).toThrow(
      new RegExp(`^The deployment record is invalid: .*\\b${field}\\b`),
    );
  });

  it('fails with an InvalidDeploymentRecordError', () => {
    expect(() =>
      buildDeploymentRecord(
        { ...PLANNED_INPUTS, type: 'unplanned' },
        DEPLOYED_AT,
      ),
    ).toThrow(InvalidDeploymentRecordError);
  });
});

describe('runDeploymentRecord', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'deployment-record-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('writes a record that the schema reads back', async () => {
    const output = join(directory, 'nested', 'deployment-record.json');
    const record = await runDeploymentRecord({
      output,
      environment: UNPLANNED_ENVIRONMENT,
      deployedAt: DEPLOYED_AT,
    });
    const content = await readFile(output, 'utf8');
    expect(content.endsWith('\n')).toBe(true);
    expect(deploymentRecordSchema.parse(JSON.parse(content))).toEqual(record);
  });

  it('writes only the fields of the record', async () => {
    const output = join(directory, 'deployment-record.json');
    await runDeploymentRecord({
      output,
      environment: { ...PLANNED_ENVIRONMENT, GITHUB_TOKEN: 'not-a-token' },
      deployedAt: DEPLOYED_AT,
    });
    const content = await readFile(output, 'utf8');
    expect(Object.keys(JSON.parse(content)).sort()).toEqual([
      'deployedAt',
      'deploymentId',
      'resolvesIncident',
      'runId',
      'runNumber',
      'schemaVersion',
      'sha',
      'type',
    ]);
    expect(content).not.toContain('not-a-token');
  });

  it('writes nothing for an invalid record', async () => {
    const output = join(directory, 'deployment-record.json');
    await expect(
      runDeploymentRecord({
        output,
        environment: { ...PLANNED_ENVIRONMENT, DEPLOY_RESOLVES_INCIDENT: '#1' },
        deployedAt: DEPLOYED_AT,
      }),
    ).rejects.toThrow(InvalidDeploymentRecordError);
    await expect(access(output)).rejects.toThrow();
  });

  it('writes nothing when a value is missing', async () => {
    const output = join(directory, 'deployment-record.json');
    const environment: Record<string, string> = { ...PLANNED_ENVIRONMENT };
    delete environment['GITHUB_SHA'];
    await expect(
      runDeploymentRecord({ output, environment, deployedAt: DEPLOYED_AT }),
    ).rejects.toThrow(InvalidDeploymentRecordError);
    await expect(access(output)).rejects.toThrow();
  });
});

describe('parseDeploymentRecordOptions', () => {
  it('uses the default output without options', () => {
    expect(parseDeploymentRecordOptions([])).toEqual({
      output: DEFAULT_DEPLOYMENT_RECORD_OUTPUT,
    });
    expect(DEFAULT_DEPLOYMENT_RECORD_OUTPUT).toMatch(
      /\/deployment-record\.json$/,
    );
  });

  it('reads --output', () => {
    expect(parseDeploymentRecordOptions(['--output=out/record.json'])).toEqual({
      output: 'out/record.json',
    });
  });

  it('fails for an unknown option', () => {
    expect(() => parseDeploymentRecordOptions(['--type=planned'])).toThrow(
      /^Unknown option "--type=planned"/,
    );
    expect(() => parseDeploymentRecordOptions(['--output='])).toThrow(
      /^Unknown option/,
    );
  });

  it('fails for --output given twice', () => {
    expect(() =>
      parseDeploymentRecordOptions(['--output=a.json', '--output=b.json']),
    ).toThrow(/more than once/);
  });
});
