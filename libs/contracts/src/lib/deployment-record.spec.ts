import { describe, expect, it } from 'vitest';
import { deploymentRecordSchema } from './deployment-record';

/** The first example of contracts/deployment-record.md. */
const planned = {
  schemaVersion: 1,
  deploymentId: 'deploy-57',
  runNumber: 57,
  runId: 20481733921,
  sha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
  type: 'planned',
  resolvesIncident: null,
  deployedAt: '2026-12-29T14:03:11Z',
};

/** The second example of contracts/deployment-record.md. */
const unplanned = {
  schemaVersion: 1,
  deploymentId: 'deploy-58',
  runNumber: 58,
  runId: 20490112345,
  sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  type: 'unplanned',
  resolvesIncident: 142,
  deployedAt: '2026-12-30T09:41:27Z',
};

const withPlanned = (overrides: Record<string, unknown>): unknown => ({
  ...planned,
  ...overrides,
});

const without = (field: keyof typeof planned): unknown => {
  const { [field]: _removed, ...rest } = planned;
  return rest;
};

describe('deploymentRecordSchema', () => {
  describe('valid cases', () => {
    it('accepts the planned example', () => {
      expect(deploymentRecordSchema.parse(planned)).toEqual(planned);
    });

    it('accepts the unplanned example', () => {
      expect(deploymentRecordSchema.parse(unplanned)).toEqual(unplanned);
    });

    it('accepts deployedAt with fractional seconds', () => {
      expect(
        deploymentRecordSchema.safeParse(
          withPlanned({ deployedAt: '2026-12-29T14:03:11.250Z' }),
        ).success,
      ).toBe(true);
    });

    it('strips unknown fields', () => {
      expect(
        deploymentRecordSchema.parse({ ...planned, environment: 'production' }),
      ).toEqual(planned);
    });
  });

  describe('invalid cases', () => {
    it.each([
      ['schemaVersion is not 1', withPlanned({ schemaVersion: 2 })],
      ['schemaVersion is a string', withPlanned({ schemaVersion: '1' })],
      ['schemaVersion is missing', without('schemaVersion')],
      ['deploymentId is missing', without('deploymentId')],
      ['runNumber is missing', without('runNumber')],
      ['runId is missing', without('runId')],
      ['sha is missing', without('sha')],
      ['type is missing', without('type')],
      ['resolvesIncident is missing', without('resolvesIncident')],
      ['deployedAt is missing', without('deployedAt')],
      [
        'deploymentId does not match runNumber',
        withPlanned({ deploymentId: 'deploy-58' }),
      ],
      ['deploymentId has no prefix', withPlanned({ deploymentId: '57' })],
      [
        'runNumber is 0',
        withPlanned({ runNumber: 0, deploymentId: 'deploy-0' }),
      ],
      [
        'runNumber is not an integer',
        withPlanned({ runNumber: 57.5, deploymentId: 'deploy-57.5' }),
      ],
      ['runId is a string', withPlanned({ runId: '20481733921' })],
      ['runId is 0', withPlanned({ runId: 0 })],
      ['sha is shorter than 40 characters', withPlanned({ sha: 'abc123' })],
      [
        'sha has a non-hexadecimal character',
        withPlanned({ sha: 'g'.repeat(40) }),
      ],
      [
        'sha has uppercase characters',
        withPlanned({ sha: '3F9C2A7D1E4B5A6978C0D1E2F3A4B5C6D7E8F901' }),
      ],
      [
        'type is neither planned nor unplanned',
        withPlanned({ type: 'hotfix' }),
      ],
      [
        'an unplanned deployment has no incident',
        { ...unplanned, resolvesIncident: null },
      ],
      [
        'an unplanned deployment has an issue reference string',
        { ...unplanned, resolvesIncident: '#142' },
      ],
      [
        'an unplanned deployment has incident 0',
        { ...unplanned, resolvesIncident: 0 },
      ],
      [
        'a planned deployment names an incident',
        withPlanned({ resolvesIncident: 142 }),
      ],
      [
        'deployedAt has an offset instead of Z',
        withPlanned({ deployedAt: '2026-12-29T15:03:11+01:00' }),
      ],
      [
        'deployedAt has no time zone',
        withPlanned({ deployedAt: '2026-12-29T14:03:11' }),
      ],
      ['deployedAt is a date only', withPlanned({ deployedAt: '2026-12-29' })],
      ['the document is not an object', []],
    ])('rejects a record where %s', (_rule, input) => {
      expect(deploymentRecordSchema.safeParse(input).success).toBe(false);
    });
  });
});
