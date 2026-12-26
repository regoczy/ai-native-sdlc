import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  InvalidTestReportError,
  readPassedPlaywrightReports,
  readPassedPlaywrightTests,
  readPassedVitestReports,
  readPassedVitestTests,
} from './test-reports';

/** A test of a Vitest JSON report, with the fields Vitest writes. */
function vitestTest(
  ancestorTitles: string[],
  title: string,
  status: string,
): object {
  return {
    ancestorTitles,
    fullName: [...ancestorTitles, title].join(' '),
    status,
    title,
    duration: 3,
    failureMessages: [],
    meta: {},
    tags: [],
    benchmarks: [],
  };
}

/** A Vitest JSON report with one test file. */
function vitestReport(...tests: object[]): object {
  return {
    numTotalTests: tests.length,
    success: true,
    startTime: 0,
    testResults: [
      {
        name: '/repo/apps/api/src/dashboard/dashboard.spec.ts',
        status: 'passed',
        message: '',
        startTime: 0,
        endTime: 1,
        assertionResults: tests,
      },
    ],
  };
}

/** A test of a Playwright JSON report in one project, with its attempts. */
function playwrightTest(
  results: string[],
  expectedStatus = 'passed',
  projectName = 'chromium',
): object {
  return {
    timeout: 30_000,
    annotations: [],
    expectedStatus,
    projectName,
    projectId: projectName,
    results: results.map((status, retry) => ({
      workerIndex: 0,
      status,
      duration: 10,
      errors: [],
      stdout: [],
      stderr: [],
      retry,
      startTime: '2026-12-29T13:52:40.000Z',
      attachments: [],
      annotations: [],
    })),
    status: 'expected',
  };
}

/** A test of a Playwright JSON report: one spec with its runs per project. */
function playwrightSpec(title: string, ...tests: object[]): object {
  return {
    title,
    ok: true,
    tags: [],
    tests,
    id: title,
    file: 'dashboard.spec.ts',
    line: 1,
    column: 1,
  };
}

/** A suite of a Playwright JSON report: a file or a `describe` block. */
function playwrightSuite(
  title: string,
  specs: object[],
  suites?: object[],
): object {
  return {
    title,
    file: 'dashboard.spec.ts',
    line: 0,
    column: 0,
    specs,
    ...(suites === undefined ? {} : { suites }),
  };
}

/** A Playwright JSON report with the given file suites. */
function playwrightReport(...suites: object[]): object {
  return {
    config: { projects: [] },
    suites,
    errors: [],
    stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0 },
  };
}

describe('readPassedVitestTests', () => {
  it('joins the describe titles and the test title with " > ", without the file', () => {
    const report = vitestReport(
      vitestTest(['dashboard', 'window'], 'shows seven days', 'passed'),
      vitestTest([], 'reads the configuration', 'passed'),
    );

    expect(readPassedVitestTests(report)).toEqual([
      'dashboard > window > shows seven days',
      'reads the configuration',
    ]);
  });

  it('keeps only passed tests', () => {
    const report = vitestReport(
      vitestTest(['suite'], 'passes', 'passed'),
      vitestTest(['suite'], 'fails', 'failed'),
      vitestTest(['suite'], 'is skipped', 'skipped'),
      vitestTest(['suite'], 'is pending', 'pending'),
      vitestTest(['suite'], 'is a todo', 'todo'),
      vitestTest(['suite'], 'is disabled', 'disabled'),
    );

    expect(readPassedVitestTests(report)).toEqual(['suite > passes']);
  });

  it('fails for a document that is not a Vitest JSON report', () => {
    expect(() => readPassedVitestTests(playwrightReport())).toThrow(
      InvalidTestReportError,
    );
    expect(() =>
      readPassedVitestTests({ testResults: [{ assertionResults: [{}] }] }),
    ).toThrow(/Not a Vitest JSON report: testResults\.0\.assertionResults\.0/);
  });
});

describe('readPassedPlaywrightTests', () => {
  it('joins the describe titles and the test title with " > ", without the file', () => {
    const report = playwrightReport(
      playwrightSuite(
        'dashboard.spec.ts',
        [playwrightSpec('shows the header', playwrightTest(['passed']))],
        [
          playwrightSuite(
            'the dashboard',
            [],
            [
              playwrightSuite('on a wide screen', [
                playwrightSpec(
                  'shows five metrics',
                  playwrightTest(['passed']),
                ),
              ]),
            ],
          ),
        ],
      ),
    );

    expect(readPassedPlaywrightTests(report)).toEqual([
      'shows the header',
      'the dashboard > on a wide screen > shows five metrics',
    ]);
  });

  it('keeps only tests whose last attempt passed as expected', () => {
    const report = playwrightReport(
      playwrightSuite('dashboard.spec.ts', [
        playwrightSpec('passes', playwrightTest(['passed'])),
        playwrightSpec('passes on retry', playwrightTest(['failed', 'passed'])),
        playwrightSpec('fails', playwrightTest(['failed'])),
        playwrightSpec('fails on retry', playwrightTest(['passed', 'failed'])),
        playwrightSpec('times out', playwrightTest(['timedOut'])),
        playwrightSpec('is interrupted', playwrightTest(['interrupted'])),
        playwrightSpec('is skipped', playwrightTest(['skipped'], 'skipped')),
        playwrightSpec('did not run', playwrightTest([])),
        playwrightSpec(
          'is expected to fail',
          playwrightTest(['failed'], 'failed'),
        ),
        playwrightSpec(
          'passes although expected to fail',
          playwrightTest(['passed'], 'failed'),
        ),
      ]),
    );

    expect(readPassedPlaywrightTests(report)).toEqual([
      'passes',
      'passes on retry',
    ]);
  });

  it('lists a test once if it passed in at least one project', () => {
    const report = playwrightReport(
      playwrightSuite('dashboard.spec.ts', [
        playwrightSpec(
          'passes in both projects',
          playwrightTest(['passed'], 'passed', 'chromium'),
          playwrightTest(['passed'], 'passed', 'variants'),
        ),
        playwrightSpec(
          'passes in one project',
          playwrightTest(['failed'], 'passed', 'chromium'),
          playwrightTest(['passed'], 'passed', 'variants'),
        ),
      ]),
      playwrightSuite('other.spec.ts', [
        playwrightSpec('passes in both projects', playwrightTest(['passed'])),
      ]),
    );

    expect(readPassedPlaywrightTests(report)).toEqual([
      'passes in both projects',
      'passes in one project',
    ]);
  });

  it('fails for a document that is not a Playwright JSON report', () => {
    expect(() => readPassedPlaywrightTests(vitestReport())).toThrow(
      /Not a Playwright JSON report: suites/,
    );
  });
});

describe('readPassedVitestReports and readPassedPlaywrightReports', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'test-reports-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads the Vitest report of each project of a directory in the order of the names', async () => {
    const reports = join(dir, 'vitest');
    await mkdir(join(reports, 'nested'), { recursive: true });
    await writeFile(
      join(reports, 'web.json'),
      JSON.stringify(vitestReport(vitestTest([], 'from web', 'passed'))),
    );
    await writeFile(
      join(reports, 'api.json'),
      JSON.stringify(vitestReport(vitestTest([], 'from api', 'passed'))),
    );
    await writeFile(
      join(reports, 'removed-project.json'),
      JSON.stringify(vitestReport(vitestTest([], 'stale', 'passed'))),
    );
    await writeFile(join(reports, 'notes.txt'), 'not a report');
    await writeFile(
      join(reports, 'nested', 'metrics.json'),
      JSON.stringify(vitestReport(vitestTest([], 'nested', 'passed'))),
    );

    await expect(
      readPassedVitestReports([reports], ['web', 'api']),
    ).resolves.toEqual(['from api', 'from web']);
  });

  it('fails when the Vitest report of one project is missing, and names the project', async () => {
    const reports = join(dir, 'vitest');
    await mkdir(reports);
    await writeFile(
      join(reports, 'web.json'),
      JSON.stringify(vitestReport(vitestTest([], 'from web', 'passed'))),
    );

    await expect(
      readPassedVitestReports([reports], ['api', 'web']),
    ).rejects.toThrow(
      /The vitest report of the Nx project api is missing: .*api\.json does not exist/,
    );
  });

  it('fails for a directory of Vitest reports when no project has a test target', async () => {
    await writeFile(
      join(dir, 'api.json'),
      JSON.stringify(vitestReport(vitestTest([], 'from api', 'passed'))),
    );

    await expect(readPassedVitestReports([dir], [])).rejects.toThrow(
      /No Nx project has a test target/,
    );
  });

  it('reads a Vitest report file that is given by its path', async () => {
    const file = join(dir, 'any-name.json');
    await writeFile(
      file,
      JSON.stringify(vitestReport(vitestTest([], 'from a file', 'passed'))),
    );

    await expect(readPassedVitestReports([file], ['api'])).resolves.toEqual([
      'from a file',
    ]);
  });

  it('reads every .json file of a directory of Playwright reports in the order of the names', async () => {
    const reports = join(dir, 'playwright');
    await mkdir(join(reports, 'nested'), { recursive: true });
    for (const [name, title] of [
      ['shard-2.json', 'from shard 2'],
      ['shard-1.json', 'from shard 1'],
      [join('nested', 'shard-0.json'), 'nested'],
    ]) {
      await writeFile(
        join(reports, name),
        JSON.stringify(
          playwrightReport(
            playwrightSuite('a.spec.ts', [
              playwrightSpec(title, playwrightTest(['passed'])),
            ]),
          ),
        ),
      );
    }
    await writeFile(join(reports, 'notes.txt'), 'not a report');

    await expect(readPassedPlaywrightReports([reports])).resolves.toEqual([
      'from shard 1',
      'from shard 2',
    ]);
  });

  it('reads Playwright report files and directories together', async () => {
    const file = join(dir, 'playwright.json');
    await writeFile(
      file,
      JSON.stringify(
        playwrightReport(
          playwrightSuite('a.spec.ts', [
            playwrightSpec('end to end', playwrightTest(['passed'])),
          ]),
        ),
      ),
    );
    const directory = join(dir, 'more');
    await mkdir(directory);
    await writeFile(
      join(directory, 'shard.json'),
      JSON.stringify(
        playwrightReport(
          playwrightSuite('b.spec.ts', [
            playwrightSpec('from a shard', playwrightTest(['passed'])),
          ]),
        ),
      ),
    );

    await expect(
      readPassedPlaywrightReports([file, directory]),
    ).resolves.toEqual(['end to end', 'from a shard']);
  });

  it('fails when a report does not exist', async () => {
    await expect(
      readPassedPlaywrightReports([join(dir, 'missing.json')]),
    ).rejects.toThrow(/The playwright report .*missing\.json does not exist/);
    await expect(
      readPassedVitestReports([join(dir, 'missing.json')], ['api']),
    ).rejects.toThrow(/The vitest report .*missing\.json does not exist/);
  });

  it('fails when a directory of Playwright reports holds no .json file', async () => {
    await writeFile(join(dir, 'notes.txt'), 'not a report');

    await expect(readPassedPlaywrightReports([dir])).rejects.toThrow(
      /holds no \.json file/,
    );
  });

  it('fails when a report is not JSON, and names the file', async () => {
    const file = join(dir, 'broken.json');
    await writeFile(file, '{ "testResults": [');

    await expect(readPassedVitestReports([file], ['api'])).rejects.toThrow(
      /The vitest report .*broken\.json is not valid JSON/,
    );
  });

  it('fails when a report has the form of the other runner, and names the file', async () => {
    const file = join(dir, 'vitest.json');
    await writeFile(file, JSON.stringify(vitestReport()));

    await expect(readPassedPlaywrightReports([file])).rejects.toThrow(
      /vitest\.json: Not a Playwright JSON report/,
    );
  });
});
