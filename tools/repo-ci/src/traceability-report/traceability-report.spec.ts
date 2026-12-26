import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  traceabilityReportSchema,
  type TraceabilityReport,
} from '@ai-native-sdlc/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildTraceabilityReport,
  DEFAULT_TRACEABILITY_REPORT_PATHS,
  InvalidTraceabilityReportError,
  MAX_REPORT_BYTES,
  parseTraceabilityReportOptions,
  readTestProjects,
  resolveCommitSha,
  runTraceabilityReport,
  serializeTraceabilityReport,
} from './traceability-report';
import { InvalidTestReportError } from './test-reports';

/** The `specs` directory of this repository. */
const REPOSITORY_SPECS = fileURLToPath(
  new URL('../../../../specs', import.meta.url),
);

/** A commit SHA in the form GitHub gives it. */
const COMMIT = '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901';

/** The time of the report in the tests. */
const GENERATED_AT = new Date('2026-12-29T13:52:40Z');

/**
 * Builds a scenario ID from its parts.
 *
 * @remarks
 * The titles of these tests hold no scenario ID, so that the traceability
 * report of this repository does not count them.
 */
function scenarioId(spec: string, story: number, scenario: number): string {
  return `${spec}/US${story}-AS${scenario}`;
}

/** A spec with one user story and the given number of scenarios. */
function specMarkdown(story: number, scenarios: number): string {
  return [
    `### User Story ${story} - A story (Priority: P1)`,
    '',
    '**Acceptance Scenarios**:',
    '',
    ...Array.from(
      { length: scenarios },
      (_, index) => `${index + 1}. **Given** a, **When** b, **Then** c.`,
    ),
    '',
  ].join('\n');
}

/** A Vitest JSON report with the given tests in one file. */
function vitestReport(
  tests: { ancestorTitles: string[]; title: string; status: string }[],
): object {
  return { testResults: [{ name: 'a.spec.ts', assertionResults: tests }] };
}

/** A Playwright JSON report with the given tests in one file. */
function playwrightReport(tests: { title: string; status: string }[]): object {
  return {
    suites: [
      {
        title: 'a.spec.ts',
        specs: tests.map((test) => ({
          title: test.title,
          tests: [
            { expectedStatus: 'passed', results: [{ status: test.status }] },
          ],
        })),
      },
    ],
  };
}

/**
 * The largest file the collector reads, in bytes.
 *
 * @remarks
 * contracts/traceability-report.md, "Where it appears": 1 MB. The collector
 * counts the bytes of the decompressed file, so the producer counts UTF-8
 * bytes too. The value is written out here, not taken from
 * {@link MAX_REPORT_BYTES}, so that a change of that constant fails a test.
 */
const COLLECTOR_LIMIT_BYTES = 1024 * 1024;

/** The size of a report as {@link serializeTraceabilityReport} writes it. */
function jsonBytes(report: TraceabilityReport): number {
  return Buffer.byteLength(`${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

/**
 * Builds a valid report whose JSON file has exactly the given size in bytes.
 *
 * @remarks
 * Every scenario but the last has two test names of 300 characters `é`, each
 * of two bytes in UTF-8. The test names of the last scenario are ASCII and
 * fill the rest byte by byte.
 */
function reportOfBytes(bytes: number): TraceabilityReport {
  const report: TraceabilityReport = {
    schemaVersion: 1,
    commitSha: COMMIT,
    generatedAt: GENERATED_AT.toISOString(),
    scenarios: [],
    unknownScenarioIds: [],
  };
  const wide = 'é'.repeat(300);
  // Leave room for the last scenario, so that its names fill a gap of
  // several hundred bytes.
  while (jsonBytes(report) < bytes - 2000) {
    // Numbers of four digits sort in character code order as the schema
    // asks.
    const index = 1000 + report.scenarios.length;
    report.scenarios.push({
      id: scenarioId('001', 1, index),
      spec: '001',
      tests: [wide, wide],
    });
  }
  const last = {
    id: scenarioId('001', 2, 1),
    spec: '001',
    tests: [] as string[],
  };
  report.scenarios.push(last);
  for (let count = 1; count <= 50; count += 1) {
    last.tests = Array.from({ length: count }, () => '');
    const missing = bytes - jsonBytes(report);
    if (missing >= 0 && missing <= 300 * count) {
      last.tests = last.tests.map((_, index) =>
        'a'.repeat(Math.min(300, Math.max(0, missing - 300 * index))),
      );
      return traceabilityReportSchema.parse(report);
    }
  }
  throw new Error(`No report of ${bytes} bytes could be built.`);
}

describe('buildTraceabilityReport', () => {
  it('lists every scenario sorted by ID with the passed tests that cover it', () => {
    const us1as1 = scenarioId('001', 1, 1);
    const us2as1 = scenarioId('001', 2, 1);
    const us10as1 = scenarioId('001', 10, 1);
    const unknown = scenarioId('001', 7, 1);

    const report = buildTraceabilityReport({
      scenarioIds: [us1as1, us2as1, us10as1],
      passedTestNames: [
        `dashboard > ${us1as1} shows the metrics`,
        `${us10as1} and ${unknown} in one name`,
      ],
      commitSha: COMMIT,
      generatedAt: GENERATED_AT,
    });

    expect(report).toEqual({
      schemaVersion: 1,
      commitSha: COMMIT,
      generatedAt: '2026-12-29T13:52:40.000Z',
      scenarios: [
        {
          id: us1as1,
          spec: '001',
          tests: [`dashboard > ${us1as1} shows the metrics`],
        },
        {
          id: us10as1,
          spec: '001',
          tests: [`${us10as1} and ${unknown} in one name`],
        },
        { id: us2as1, spec: '001', tests: [] },
      ],
      unknownScenarioIds: [unknown],
    });
    expect(traceabilityReportSchema.parse(report)).toEqual(report);
  });

  it('fails for a scenario ID that two specs share (FR-013)', () => {
    const id = scenarioId('001', 1, 1);

    expect(() =>
      buildTraceabilityReport({
        scenarioIds: [id, id],
        passedTestNames: [],
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).toThrow(
      new InvalidTraceabilityReportError(
        `The traceability report is invalid: scenarios.1.id: scenario ID ${id} occurs more than once`,
      ),
    );
  });

  it('fails for a covering test name longer than 300 characters', () => {
    const id = scenarioId('001', 1, 1);
    const name = `${id} ${'x'.repeat(300)}`;

    expect(() =>
      buildTraceabilityReport({
        scenarioIds: [id],
        passedTestNames: [name],
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).toThrow(/The traceability report is invalid: scenarios\.0\.tests\.0/);
  });

  it('names the failed rule but not the test name', () => {
    const id = scenarioId('001', 1, 1);
    const name = `${id} secret-looking-text ${'x'.repeat(300)}`;

    expect(() =>
      buildTraceabilityReport({
        scenarioIds: [id],
        passedTestNames: [name],
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining('secret-looking-text'),
      }),
    );
  });

  it('fails for more than 50 tests that cover one scenario', () => {
    const id = scenarioId('001', 1, 1);

    expect(() =>
      buildTraceabilityReport({
        scenarioIds: [id],
        passedTestNames: Array.from(
          { length: 51 },
          (_, index) => `${id} test ${index}`,
        ),
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).toThrow(/scenarios\.0\.tests/);
  });

  it('fails for a commit that is not 40 lowercase hexadecimal characters', () => {
    expect(() =>
      buildTraceabilityReport({
        scenarioIds: [],
        passedTestNames: [],
        commitSha: COMMIT.toUpperCase(),
        generatedAt: GENERATED_AT,
      }),
    ).toThrow(/commitSha: commitSha must be 40 lowercase hexadecimal/);
  });

  it('fails for a covering test name with the character U+0000', () => {
    const id = scenarioId('001', 1, 1);

    expect(() =>
      buildTraceabilityReport({
        scenarioIds: [id],
        passedTestNames: [`${id} with a \u0000 in it`],
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).toThrow(/a test of .* has the character U\+0000 in its name/);
  });
});

describe('serializeTraceabilityReport', () => {
  it('writes the report as JSON that the schema reads back unchanged', () => {
    const report = buildTraceabilityReport({
      scenarioIds: [scenarioId('001', 1, 1)],
      passedTestNames: [],
      commitSha: COMMIT,
      generatedAt: GENERATED_AT,
    });

    const json = serializeTraceabilityReport(report);

    expect(json.endsWith('\n')).toBe(true);
    expect(traceabilityReportSchema.parse(JSON.parse(json))).toEqual(report);
  });

  it('fails when the file would be larger than 1 MB', () => {
    const report: TraceabilityReport = {
      schemaVersion: 1,
      commitSha: COMMIT,
      generatedAt: GENERATED_AT.toISOString(),
      scenarios: Array.from({ length: 2000 }, (_, index) => ({
        id: scenarioId('001', 1, index + 1),
        spec: '001',
        tests: ['a'.repeat(300), 'b'.repeat(300)],
      })),
      unknownScenarioIds: [],
    };

    expect(() => serializeTraceabilityReport(report)).toThrow(
      new RegExp(`the limit is ${MAX_REPORT_BYTES}\\.$`),
    );
  });

  it('writes a file of exactly 1 MB in UTF-8 bytes and refuses one byte more', () => {
    const atLimit = serializeTraceabilityReport(
      reportOfBytes(COLLECTOR_LIMIT_BYTES),
    );
    expect(Buffer.byteLength(atLimit, 'utf8')).toBe(COLLECTOR_LIMIT_BYTES);
    // The non-ASCII names make the file shorter in UTF-16 code units than in
    // bytes, so a limit that counted characters would not refuse it.
    expect(atLimit.length).toBeLessThan(COLLECTOR_LIMIT_BYTES);

    expect(() =>
      serializeTraceabilityReport(reportOfBytes(COLLECTOR_LIMIT_BYTES + 1)),
    ).toThrow(
      `The traceability report is ${COLLECTOR_LIMIT_BYTES + 1} bytes; the limit is ${COLLECTOR_LIMIT_BYTES}.`,
    );
  });
});

describe('runTraceabilityReport', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'traceability-report-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Writes a spec, a Vitest report directory, and a Playwright report. */
  async function writeInputs(): Promise<{
    specs: string;
    vitest: string;
    playwright: string;
  }> {
    const specs = join(dir, 'specs');
    await mkdir(join(specs, '002-other'), { recursive: true });
    await writeFile(join(specs, '002-other', 'spec.md'), specMarkdown(1, 3));
    const vitest = join(dir, 'vitest');
    await mkdir(vitest);
    await writeFile(
      join(vitest, 'api.json'),
      JSON.stringify(
        vitestReport([
          {
            ancestorTitles: ['collector'],
            title: `${scenarioId('002', 1, 1)} passes`,
            status: 'passed',
          },
          {
            ancestorTitles: ['collector'],
            title: `${scenarioId('002', 1, 2)} is skipped`,
            status: 'skipped',
          },
        ]),
      ),
    );
    const playwright = join(dir, 'playwright.json');
    await writeFile(
      playwright,
      JSON.stringify(
        playwrightReport([
          { title: `${scenarioId('002', 1, 3)} passes`, status: 'passed' },
          { title: `${scenarioId('002', 1, 2)} fails`, status: 'failed' },
        ]),
      ),
    );
    return { specs, vitest, playwright };
  }

  it('writes the report of the passed tests of both runners', async () => {
    const inputs = await writeInputs();
    const output = join(dir, 'out', 'traceability-report.json');

    const report = await runTraceabilityReport({
      specs: inputs.specs,
      vitest: [inputs.vitest],
      testProjects: ['api'],
      playwright: [inputs.playwright],
      output,
      commitSha: COMMIT,
      generatedAt: GENERATED_AT,
    });

    const written: unknown = JSON.parse(await readFile(output, 'utf8'));
    expect(traceabilityReportSchema.parse(written)).toEqual(report);
    expect(report.scenarios).toEqual([
      {
        id: scenarioId('002', 1, 1),
        spec: '002',
        tests: [`collector > ${scenarioId('002', 1, 1)} passes`],
      },
      { id: scenarioId('002', 1, 2), spec: '002', tests: [] },
      {
        id: scenarioId('002', 1, 3),
        spec: '002',
        tests: [`${scenarioId('002', 1, 3)} passes`],
      },
    ]);
  });

  it('lists the 18 scenarios of this repository’s spec 001', async () => {
    const inputs = await writeInputs();
    const output = join(dir, 'traceability-report.json');

    const report = await runTraceabilityReport({
      specs: REPOSITORY_SPECS,
      vitest: [inputs.vitest],
      testProjects: ['api'],
      playwright: [inputs.playwright],
      output,
      commitSha: COMMIT,
      generatedAt: GENERATED_AT,
    });

    expect(
      report.scenarios.filter((scenario) => scenario.spec === '001'),
    ).toHaveLength(18);
  });

  it('fails and writes nothing when two spec directories have the same number', async () => {
    const inputs = await writeInputs();
    // Another story than that of 002-other, so that no scenario ID repeats.
    await mkdir(join(inputs.specs, '002-copy'));
    await writeFile(
      join(inputs.specs, '002-copy', 'spec.md'),
      specMarkdown(2, 1),
    );
    const output = join(dir, 'traceability-report.json');

    await expect(
      runTraceabilityReport({
        specs: inputs.specs,
        vitest: [inputs.vitest],
        testProjects: ['api'],
        playwright: [inputs.playwright],
        output,
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).rejects.toThrow(
      'The spec directories 002-copy and 002-other have the same number 002',
    );
    await expect(access(output)).rejects.toThrow();
  });

  it('fails and writes nothing when the Vitest report of one project is missing', async () => {
    const inputs = await writeInputs();
    const output = join(dir, 'traceability-report.json');

    await expect(
      runTraceabilityReport({
        specs: inputs.specs,
        vitest: [inputs.vitest],
        testProjects: ['api', 'web'],
        playwright: [inputs.playwright],
        output,
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).rejects.toThrow(/The vitest report of the Nx project web is missing/);
    await expect(access(output)).rejects.toThrow();
  });

  it('fails and writes nothing when a test report is missing', async () => {
    const inputs = await writeInputs();
    const output = join(dir, 'traceability-report.json');

    await expect(
      runTraceabilityReport({
        specs: inputs.specs,
        vitest: [inputs.vitest],
        testProjects: ['api'],
        playwright: [join(dir, 'missing')],
        output,
        commitSha: COMMIT,
        generatedAt: GENERATED_AT,
      }),
    ).rejects.toThrow(InvalidTestReportError);
    await expect(access(output)).rejects.toThrow();
  });
});

describe('parseTraceabilityReportOptions', () => {
  it('uses the default paths without options', () => {
    expect(parseTraceabilityReportOptions([])).toEqual(
      DEFAULT_TRACEABILITY_REPORT_PATHS,
    );
    expect(DEFAULT_TRACEABILITY_REPORT_PATHS).toEqual({
      specs: 'specs',
      vitest: ['dist/test-reports/vitest'],
      playwright: ['dist/test-reports/playwright'],
      output: 'dist/traceability-report/traceability-report.json',
    });
  });

  it('replaces a default with the given paths, and reads report paths more than once', () => {
    expect(
      parseTraceabilityReportOptions([
        '--vitest=reports/api.json',
        '--vitest=reports/web.json',
        '--output=out/report.json',
      ]),
    ).toEqual({
      specs: 'specs',
      vitest: ['reports/api.json', 'reports/web.json'],
      playwright: ['dist/test-reports/playwright'],
      output: 'out/report.json',
    });
    expect(
      parseTraceabilityReportOptions(['--specs=s', '--playwright=p.json']),
    ).toMatchObject({ specs: 's', playwright: ['p.json'] });
  });

  it('fails for an unknown option', () => {
    expect(() => parseTraceabilityReportOptions(['--input=x'])).toThrow(
      /Unknown option "--input=x"/,
    );
    expect(() => parseTraceabilityReportOptions(['--output='])).toThrow(
      /Unknown option/,
    );
  });

  it('fails when the output or the specs are given twice', () => {
    expect(() =>
      parseTraceabilityReportOptions(['--output=a.json', '--output=b.json']),
    ).toThrow(/--output is given more than once/);
    expect(() =>
      parseTraceabilityReportOptions(['--specs=a', '--specs=b']),
    ).toThrow(/--specs is given more than once/);
  });
});

describe('readTestProjects', () => {
  it('reads the projects that Nx lists, sorted', async () => {
    await expect(
      readTestProjects(() => Promise.resolve('["web","api","repo-ci"]\n')),
    ).resolves.toEqual(['api', 'repo-ci', 'web']);
  });

  it('fails when the output is not JSON', async () => {
    await expect(
      readTestProjects(() => Promise.resolve('api web')),
    ).rejects.toThrow(/did not give JSON/);
  });

  it('fails when the output is not a list of project names', async () => {
    await expect(
      readTestProjects(() => Promise.resolve('{"api":true}')),
    ).rejects.toThrow(/did not give a list of project names/);
    await expect(
      readTestProjects(() => Promise.resolve('["api",""]')),
    ).rejects.toThrow(/did not give a list of project names/);
  });
});

describe('resolveCommitSha', () => {
  it('takes the commit of GITHUB_SHA', async () => {
    await expect(
      resolveCommitSha({ GITHUB_SHA: COMMIT }, () =>
        Promise.reject(new Error('git must not be read')),
      ),
    ).resolves.toBe(COMMIT);
  });

  it('reads the commit of HEAD without GITHUB_SHA', async () => {
    await expect(
      resolveCommitSha({}, () => Promise.resolve(`${COMMIT}\n`)),
    ).resolves.toBe(COMMIT);
    await expect(
      resolveCommitSha({ GITHUB_SHA: '' }, () => Promise.resolve(COMMIT)),
    ).resolves.toBe(COMMIT);
  });
});
