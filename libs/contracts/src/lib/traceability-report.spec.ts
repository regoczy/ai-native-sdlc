import { describe, expect, it } from 'vitest';
import { traceabilityReportSchema } from './traceability-report';

/** The example of contracts/traceability-report.md. */
const example = {
  schemaVersion: 1,
  commitSha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
  generatedAt: '2026-12-29T13:52:40Z',
  scenarios: [
    {
      id: '001/US1-AS1',
      spec: '001',
      tests: [
        'dashboard > 001/US1-AS1 shows the five delivery metrics with sample sizes',
      ],
    },
    {
      id: '001/US1-AS2',
      spec: '001',
      tests: [],
    },
  ],
  unknownScenarioIds: ['001/US7-AS1'],
};

const withReport = (overrides: Record<string, unknown>): unknown => ({
  ...example,
  ...overrides,
});

const without = (field: keyof typeof example): unknown => {
  const { [field]: _removed, ...rest } = example;
  return rest;
};

/** A scenario entry with the given ID, its matching spec, and no tests. */
const scenario = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  spec: id.slice(0, 3),
  tests: [],
  ...overrides,
});

const withScenarios = (...scenarios: unknown[]): unknown =>
  withReport({ scenarios });

/** `count` scenarios of spec 001, sorted by ID. */
const manyScenarios = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    scenario(`001/US1-AS${index + 1}`),
  ).sort((a, b) => (a.id < b.id ? -1 : 1));

describe('traceabilityReportSchema', () => {
  describe('valid cases', () => {
    it('accepts the example', () => {
      expect(traceabilityReportSchema.parse(example)).toEqual(example);
    });

    it('accepts a report without scenarios or unknown IDs', () => {
      expect(
        traceabilityReportSchema.safeParse(
          withReport({ scenarios: [], unknownScenarioIds: [] }),
        ).success,
      ).toBe(true);
    });

    it('accepts generatedAt with fractional seconds', () => {
      expect(
        traceabilityReportSchema.safeParse(
          withReport({ generatedAt: '2026-12-29T13:52:40.125Z' }),
        ).success,
      ).toBe(true);
    });

    it('accepts scenarios sorted by id in character code order', () => {
      expect(
        traceabilityReportSchema.safeParse(
          withScenarios(
            scenario('001/US1-AS1'),
            scenario('001/US10-AS1'),
            scenario('001/US2-AS1'),
            scenario('002/US1-AS1'),
          ),
        ).success,
      ).toBe(true);
    });

    it('accepts 2,000 scenarios', () => {
      expect(
        traceabilityReportSchema.safeParse(
          withScenarios(...manyScenarios(2000)),
        ).success,
      ).toBe(true);
    });

    it('accepts a scenario with 50 tests of 300 characters', () => {
      const tests = Array.from({ length: 50 }, () => 'x'.repeat(300));
      expect(
        traceabilityReportSchema.safeParse(
          withScenarios(scenario('001/US1-AS1', { tests })),
        ).success,
      ).toBe(true);
    });

    it('strips unknown fields', () => {
      const parsed = traceabilityReportSchema.parse({
        ...example,
        runId: 20481733921,
        scenarios: [{ ...example.scenarios[0], title: 'x' }],
      });
      expect(parsed).toEqual({ ...example, scenarios: [example.scenarios[0]] });
    });
  });

  describe('invalid cases', () => {
    it.each([
      ['schemaVersion is not 1', withReport({ schemaVersion: 2 })],
      ['schemaVersion is a string', withReport({ schemaVersion: '1' })],
      ['schemaVersion is missing', without('schemaVersion')],
      ['commitSha is missing', without('commitSha')],
      ['generatedAt is missing', without('generatedAt')],
      ['scenarios is missing', without('scenarios')],
      ['unknownScenarioIds is missing', without('unknownScenarioIds')],
      [
        'commitSha is shorter than 40 characters',
        withReport({ commitSha: '3f9c2a7' }),
      ],
      [
        'commitSha has a non-hexadecimal character',
        withReport({ commitSha: 'g'.repeat(40) }),
      ],
      [
        'commitSha has uppercase characters',
        withReport({ commitSha: '3F9C2A7D1E4B5A6978C0D1E2F3A4B5C6D7E8F901' }),
      ],
      [
        'generatedAt has an offset instead of Z',
        withReport({ generatedAt: '2026-12-29T14:52:40+01:00' }),
      ],
      [
        'generatedAt has no time zone',
        withReport({ generatedAt: '2026-12-29T13:52:40' }),
      ],
      ['generatedAt is a date only', withReport({ generatedAt: '2026-12-29' })],
      ['scenarios is not an array', withReport({ scenarios: {} })],
      [
        'scenarios has more than 2,000 entries',
        withScenarios(...manyScenarios(2001)),
      ],
      [
        'scenarios are not sorted by id',
        withScenarios(scenario('001/US1-AS2'), scenario('001/US1-AS1')),
      ],
      [
        'a scenario ID occurs twice',
        withScenarios(scenario('001/US1-AS1'), scenario('001/US1-AS1')),
      ],
      ['a scenario has no id', withScenarios({ spec: '001', tests: [] })],
      [
        'a scenario has no spec',
        withScenarios({ id: '001/US1-AS1', tests: [] }),
      ],
      [
        'a scenario has no tests',
        withScenarios({ id: '001/US1-AS1', spec: '001' }),
      ],
      [
        'a scenario ID has a two-digit spec number',
        withScenarios(scenario('01/US1-AS1')),
      ],
      [
        'a scenario ID has no scenario number',
        withScenarios(scenario('001/US1')),
      ],
      [
        'a scenario ID has lowercase letters',
        withScenarios(scenario('001/us1-as1')),
      ],
      [
        'a scenario ID has surrounding text',
        withScenarios(scenario('see 001/US1-AS1')),
      ],
      [
        'spec is not the prefix of id',
        withScenarios(scenario('001/US1-AS1', { spec: '002' })),
      ],
      ['spec is a number', withScenarios(scenario('001/US1-AS1', { spec: 1 }))],
      [
        'a test name is longer than 300 characters',
        withScenarios(scenario('001/US1-AS1', { tests: ['x'.repeat(301)] })),
      ],
      [
        'a scenario has more than 50 tests',
        withScenarios(
          scenario('001/US1-AS1', {
            tests: Array.from({ length: 51 }, (_, index) => `test ${index}`),
          }),
        ),
      ],
      [
        'a test name is not a string',
        withScenarios(scenario('001/US1-AS1', { tests: [42] })),
      ],
      [
        'an unknown scenario ID does not match the pattern',
        withReport({ unknownScenarioIds: ['001/US7'] }),
      ],
      [
        'unknownScenarioIds is not an array',
        withReport({ unknownScenarioIds: '001/US7-AS1' }),
      ],
      ['the document is not an object', []],
    ])('rejects a report where %s', (_rule, input) => {
      expect(traceabilityReportSchema.safeParse(input).success).toBe(false);
    });
  });
});
