import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { traceabilityReportSchema } from '@ai-native-sdlc/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  extractScenarioIds,
  findScenarioIdsInTestName,
  matchTestsToScenarios,
  readScenarioIds,
} from './scenarios';

/** The `specs` directory of this repository. */
const REPOSITORY_SPECS = fileURLToPath(
  new URL('../../../../specs', import.meta.url),
);

/** The 18 acceptance scenarios of specs/001-delivery-metrics/spec.md. */
const SPEC_001_SCENARIOS = [
  '001/US1-AS1',
  '001/US1-AS2',
  '001/US1-AS3',
  '001/US1-AS4',
  '001/US2-AS1',
  '001/US2-AS2',
  '001/US2-AS3',
  '001/US2-AS4',
  '001/US2-AS5',
  '001/US2-AS6',
  '001/US2-AS7',
  '001/US3-AS1',
  '001/US3-AS2',
  '001/US3-AS3',
  '001/US3-AS4',
  '001/US4-AS1',
  '001/US4-AS2',
  '001/US4-AS3',
];

describe('extractScenarioIds', () => {
  it('finds the 18 scenarios of this repository’s spec 001', async () => {
    const content = await readFile(
      join(REPOSITORY_SPECS, '001-delivery-metrics', 'spec.md'),
      'utf8',
    );
    expect(extractScenarioIds('001', content)).toEqual(SPEC_001_SCENARIOS);
  });

  it('numbers the items of each story by their position in the list', () => {
    const content = [
      '### User Story 2 - Second (Priority: P2)',
      '',
      '**Acceptance Scenarios**:',
      '',
      '1. **Given** a, **When** b, **Then** c.',
      '1. **Given** d, **When** e, **Then** f.',
      '7. **Given** g, **When** h, **Then** i.',
      '',
      '### User Story 10 - Tenth (Priority: P3)',
      '',
      '**Acceptance Scenarios**:',
      '',
      '1. **Given** j, **When** k, **Then** l.',
    ].join('\n');
    expect(extractScenarioIds('007', content)).toEqual([
      '007/US2-AS1',
      '007/US2-AS2',
      '007/US2-AS3',
      '007/US10-AS1',
    ]);
  });

  it('reads Windows line endings and items with continuation lines', () => {
    const content = [
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a,',
      '   **When** b, **Then** c.',
      '',
      '2. **Given** d, **When** e, **Then** f.',
    ].join('\r\n');
    expect(extractScenarioIds('001', content)).toEqual([
      '001/US1-AS1',
      '001/US1-AS2',
    ]);
  });

  it('ends the list at the first line that is not an item', () => {
    const content = [
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '',
      '---',
      '',
      '1. A numbered list that is not a scenario list.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('reads no scenarios outside a user story', () => {
    const content = [
      '## User Scenarios & Testing',
      '**Acceptance Scenarios**:',
      '1. Before the first story.',
      '### User Story 1 - First',
      '1. A numbered list before the acceptance scenarios line.',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '### Edge Cases',
      '**Acceptance Scenarios**:',
      '1. After the story ended.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('keeps the story across a heading of level 4', () => {
    const content = [
      '### User Story 3 - Third',
      '#### Notes',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US3-AS1']);
  });

  it.each([1, 2])('ends the story at a heading of level %i', (level) => {
    const content = [
      '### User Story 1 - First',
      `${'#'.repeat(level)} Next section`,
      '**Acceptance Scenarios**:',
      '1. After the story ended.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual([]);
  });

  it('skips lines inside a fenced code block', () => {
    const content = [
      '```markdown',
      '### User Story 9 - An example',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '```',
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('keeps the list across a code block inside an item', () => {
    const content = [
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** the input',
      '   ```json',
      '   {"value": 1}',
      '   ```',
      '   **When** b, **Then** c.',
      '2. **Given** d, **When** e, **Then** f.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual([
      '001/US1-AS1',
      '001/US1-AS2',
    ]);
  });

  it('ends the list at a code block that is not indented', () => {
    const content = [
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '```',
      'code',
      '```',
      '2. A numbered list after the code block.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('closes a code block only with a fence of its character and length', () => {
    const content = [
      '````markdown',
      '```',
      '~~~',
      '### User Story 9 - An example',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '```` not a closing fence',
      '````',
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('does not close a code block with a fence of the other character', () => {
    const content = [
      '```',
      '~~~',
      '### User Story 9 - An example',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '```',
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('closes a code block with a fence that is longer than its opening fence', () => {
    const content = [
      '~~~',
      'code',
      '~~~~~',
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('reads the fences of a code block with Windows line endings', () => {
    const content = [
      '```markdown',
      '### User Story 9 - An example',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
      '```',
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\r\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('opens no code block with a backtick fence that a backtick follows', () => {
    const content = [
      '```inline` code',
      '### User Story 1 - First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual(['001/US1-AS1']);
  });

  it('reads no story from a heading without the hyphen after its number', () => {
    const content = [
      '### User Story 1: First',
      '**Acceptance Scenarios**:',
      '1. **Given** a, **When** b, **Then** c.',
    ].join('\n');
    expect(extractScenarioIds('001', content)).toEqual([]);
  });
});

describe('readScenarioIds', () => {
  let specsDirectory: string;

  beforeEach(async () => {
    specsDirectory = await mkdtemp(join(tmpdir(), 'repo-ci-specs-'));
  });

  afterEach(async () => {
    await rm(specsDirectory, { recursive: true, force: true });
  });

  /** Writes a spec with one story and the given number of scenarios. */
  async function writeSpec(directory: string, scenarios: number) {
    await mkdir(join(specsDirectory, directory));
    const items = Array.from(
      { length: scenarios },
      (_, index) => `${index + 1}. **Given** ${index}.`,
    );
    await writeFile(
      join(specsDirectory, directory, 'spec.md'),
      ['### User Story 1 - One', '**Acceptance Scenarios**:', ...items].join(
        '\n',
      ),
    );
  }

  it('reads the 18 scenarios of this repository’s specs', async () => {
    const ids = await readScenarioIds(REPOSITORY_SPECS);
    expect(ids.filter((id) => id.startsWith('001/'))).toEqual(
      SPEC_001_SCENARIOS,
    );
  });

  it('reads every spec directory and takes the spec from its prefix', async () => {
    await writeSpec('010-later', 1);
    await writeSpec('002-second', 2);
    expect(await readScenarioIds(specsDirectory)).toEqual([
      '002/US1-AS1',
      '002/US1-AS2',
      '010/US1-AS1',
    ]);
  });

  it('skips entries that are not spec directories with a spec.md', async () => {
    await writeSpec('003-third', 1);
    await writeSpec('drafts', 1);
    await writeSpec('04-short-prefix', 1);
    await mkdir(join(specsDirectory, '005-no-spec'));
    await writeFile(join(specsDirectory, '006-a-file'), 'not a directory');
    expect(await readScenarioIds(specsDirectory)).toEqual(['003/US1-AS1']);
  });

  it('skips a directory whose three-digit prefix no hyphen follows', async () => {
    await writeSpec('003-third', 1);
    await writeSpec('0040-four-digits', 1);
    await writeSpec('005_underscore', 1);
    expect(await readScenarioIds(specsDirectory)).toEqual(['003/US1-AS1']);
  });

  it('fails when the specs directory cannot be read', async () => {
    await expect(
      readScenarioIds(join(specsDirectory, 'missing')),
    ).rejects.toThrow();
  });

  it('fails when a spec.md exists but cannot be read', async () => {
    await writeSpec('001-first', 1);
    // A directory in the place of the file: it exists, and reading it fails.
    await mkdir(join(specsDirectory, '002-unreadable', 'spec.md'), {
      recursive: true,
    });
    await expect(readScenarioIds(specsDirectory)).rejects.toThrow();
  });

  it('fails for two spec directories with the same number and names both', async () => {
    await writeSpec('001-a', 1);
    await mkdir(join(specsDirectory, '001-b'));
    await writeFile(
      join(specsDirectory, '001-b', 'spec.md'),
      [
        '### User Story 2 - Two',
        '**Acceptance Scenarios**:',
        '1. **Given** a.',
      ].join('\n'),
    );
    await expect(readScenarioIds(specsDirectory)).rejects.toThrow(
      'The spec directories 001-a and 001-b have the same number 001',
    );
  });

  it('counts only spec directories with a spec.md for the same number', async () => {
    await writeSpec('001-a', 1);
    await mkdir(join(specsDirectory, '001-b-draft'));
    expect(await readScenarioIds(specsDirectory)).toEqual(['001/US1-AS1']);
  });
});

describe('findScenarioIdsInTestName', () => {
  it('finds a scenario ID in the full name of a test', () => {
    expect(
      findScenarioIdsInTestName(
        'dashboard > 001/US1-AS1 shows the five delivery metrics',
      ),
    ).toEqual(['001/US1-AS1']);
  });

  it('reads a following digit as part of the ID', () => {
    expect(findScenarioIdsInTestName('suite > 001/US1-AS10 more')).toEqual([
      '001/US1-AS10',
    ]);
  });

  it('finds no ID that is preceded by a digit', () => {
    expect(findScenarioIdsInTestName('suite > 1001/US1-AS1')).toEqual([]);
  });

  it('finds an ID that a letter or a sign follows', () => {
    expect(
      findScenarioIdsInTestName('001/US2-AS3a, (001/US3-AS4): 001/US4-AS1.'),
    ).toEqual(['001/US2-AS3', '001/US3-AS4', '001/US4-AS1']);
  });

  it('lists each ID of a name once', () => {
    expect(
      findScenarioIdsInTestName('001/US1-AS1 > 001/US1-AS2 001/US1-AS1'),
    ).toEqual(['001/US1-AS1', '001/US1-AS2']);
  });

  it('finds nothing in a name without a scenario ID', () => {
    expect(findScenarioIdsInTestName('001/FR-013 > 001/US1 > US1-AS1')).toEqual(
      [],
    );
  });
});

describe('matchTestsToScenarios', () => {
  it('lists the tests that cover each scenario and the unknown IDs', () => {
    const result = matchTestsToScenarios(
      ['001/US1-AS1', '001/US1-AS2', '001/US2-AS1'],
      [
        'dashboard > 001/US1-AS1 shows the five delivery metrics',
        'dashboard > 001/US1-AS1 and 001/US2-AS1 share a page',
        'workflow > 001/US7-AS1 names a story that does not exist',
        'unit > a test without a scenario',
      ],
    );
    expect(result).toEqual({
      scenarios: [
        {
          id: '001/US1-AS1',
          spec: '001',
          tests: [
            'dashboard > 001/US1-AS1 shows the five delivery metrics',
            'dashboard > 001/US1-AS1 and 001/US2-AS1 share a page',
          ],
        },
        { id: '001/US1-AS2', spec: '001', tests: [] },
        {
          id: '001/US2-AS1',
          spec: '001',
          tests: ['dashboard > 001/US1-AS1 and 001/US2-AS1 share a page'],
        },
      ],
      unknownScenarioIds: ['001/US7-AS1'],
    });
  });

  it('does not let a scenario ID cover the scenario whose ID it extends', () => {
    const result = matchTestsToScenarios(
      ['001/US1-AS1'],
      ['suite > 001/US1-AS10 a test of another scenario'],
    );
    expect(result.scenarios).toEqual([
      { id: '001/US1-AS1', spec: '001', tests: [] },
    ]);
    expect(result.unknownScenarioIds).toEqual(['001/US1-AS10']);
  });

  it('sorts the scenarios and the unknown IDs in character code order', () => {
    const result = matchTestsToScenarios(
      ['002/US1-AS1', '001/US2-AS1', '001/US10-AS1'],
      ['001/US9-AS1', '001/US10-AS9', '003/US1-AS1'],
    );
    expect(result.scenarios.map((scenario) => scenario.id)).toEqual([
      '001/US10-AS1',
      '001/US2-AS1',
      '002/US1-AS1',
    ]);
    expect(result.scenarios.map((scenario) => scenario.spec)).toEqual([
      '001',
      '001',
      '002',
    ]);
    expect(result.unknownScenarioIds).toEqual([
      '001/US10-AS9',
      '001/US9-AS1',
      '003/US1-AS1',
    ]);
  });

  it('lists a test name once per scenario and an unknown ID once', () => {
    const name = 'e2e > 001/US1-AS1 runs in two browsers';
    const result = matchTestsToScenarios(
      ['001/US1-AS1'],
      [name, name, '001/US5-AS1 a', '001/US5-AS1 b'],
    );
    expect(result.scenarios[0].tests).toEqual([name]);
    expect(result.unknownScenarioIds).toEqual(['001/US5-AS1']);
  });

  it('gives a scenario entry to every scenario of spec 001 for a valid report', async () => {
    const ids = await readScenarioIds(REPOSITORY_SPECS);
    const result = matchTestsToScenarios(ids, [
      'dashboard > 001/US1-AS3 shows the definition of a metric',
    ]);
    const report = traceabilityReportSchema.parse({
      schemaVersion: 1,
      commitSha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
      generatedAt: '2026-12-29T13:52:40Z',
      ...result,
    });
    const spec001 = report.scenarios.filter((s) => s.spec === '001');
    expect(spec001).toHaveLength(18);
    expect(
      spec001.filter((scenario) => scenario.tests.length > 0).map((s) => s.id),
    ).toEqual(['001/US1-AS3']);
  });
});
