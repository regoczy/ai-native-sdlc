import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * The separator of the titles in the full name of a test.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/traceability-report.md, "How the
 * producer builds it": the full name of a test is its suite titles and its own
 * title joined with ` > `.
 */
export const TEST_NAME_SEPARATOR = ' > ';

/** The test runner that wrote a JSON report. */
export type TestRunner = 'vitest' | 'playwright';

/**
 * Error for a test report that the command cannot read.
 *
 * @remarks
 * The message names the file and the failed rules, never the content of the
 * report.
 */
export class InvalidTestReportError extends Error {
  /** Creates the error with a message that names the file and the rules. */
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTestReportError';
  }
}

/**
 * The fields of a Vitest JSON report that the command reads.
 *
 * @remarks
 * Vitest writes this report with the reporter `json`. Each entry of
 * `testResults` is one test file; `ancestorTitles` are the titles of the
 * `describe` blocks around a test, outermost first. The file is not a suite
 * title. Other fields are ignored.
 */
const vitestReportSchema = z.object({
  testResults: z.array(
    z.object({
      assertionResults: z.array(
        z.object({
          ancestorTitles: z.array(z.string()),
          title: z.string(),
          status: z.string(),
        }),
      ),
    }),
  ),
});

/** A suite of a Playwright JSON report: a test file or a `describe` block. */
interface PlaywrightSuite {
  title: string;
  specs: PlaywrightSpec[];
  suites?: PlaywrightSuite[];
}

/** A test of a Playwright JSON report, with its runs in each project. */
interface PlaywrightSpec {
  title: string;
  tests: {
    expectedStatus: string;
    results: { status?: string }[];
  }[];
}

/** The fields of a suite of a Playwright JSON report that the command reads. */
const playwrightSuiteSchema: z.ZodType<PlaywrightSuite> = z.lazy(() =>
  z.object({
    title: z.string(),
    specs: z.array(
      z.object({
        title: z.string(),
        tests: z.array(
          z.object({
            expectedStatus: z.string(),
            results: z.array(z.object({ status: z.string().optional() })),
          }),
        ),
      }),
    ),
    suites: z.array(playwrightSuiteSchema).optional(),
  }),
);

/**
 * The fields of a Playwright JSON report that the command reads.
 *
 * @remarks
 * Playwright writes this report with the reporter `json`. Each entry of the
 * top-level `suites` is one test file; its `suites` are the `describe` blocks.
 * Other fields are ignored.
 */
const playwrightReportSchema = z.object({
  suites: z.array(playwrightSuiteSchema),
});

/**
 * Lists the full names of the passed tests of a Vitest JSON report.
 *
 * @remarks
 * A test is passed if its status is `passed`. Skipped, pending, todo,
 * disabled, and failed tests cover nothing
 * (contracts/traceability-report.md, "How the producer builds it"). The full
 * name is the titles of the `describe` blocks and the title of the test,
 * joined with {@link TEST_NAME_SEPARATOR}; the file name is not part of it.
 *
 * Limit: a test that is expected to fail (`it.fails`) covers nothing, but
 * Vitest writes `passed` for such a test when its body throws, and the report
 * does not show the mark. Such a test is listed as passed, so the contract
 * says that a test that names a scenario ID is never marked as expected to
 * fail.
 *
 * @param report - The parsed JSON of the report.
 * @returns The full names in the order of the report.
 * @throws {@link InvalidTestReportError} If the report does not have the form
 *   of a Vitest JSON report.
 */
export function readPassedVitestTests(report: unknown): string[] {
  const parsed = parseReport(vitestReportSchema, report, 'Vitest');
  return parsed.testResults.flatMap((file) =>
    file.assertionResults
      .filter((test) => test.status === 'passed')
      .map((test) =>
        [...test.ancestorTitles, test.title].join(TEST_NAME_SEPARATOR),
      ),
  );
}

/**
 * Lists the full names of the passed tests of a Playwright JSON report.
 *
 * @remarks
 * A test is passed in a project if it is expected to pass and the result of
 * its last attempt is `passed`. A test that passes in at least one project is
 * listed once. Skipped, interrupted, failed, and timed-out tests cover
 * nothing, and so does a test that is expected to fail
 * (contracts/traceability-report.md, "How the producer builds it"). The full
 * name is the titles of the `describe` blocks and the title of the test,
 * joined with {@link TEST_NAME_SEPARATOR}; as in a Vitest report, the file
 * name is not part of it.
 *
 * @param report - The parsed JSON of the report.
 * @returns The full names in the order of the report, each once.
 * @throws {@link InvalidTestReportError} If the report does not have the form
 *   of a Playwright JSON report.
 */
export function readPassedPlaywrightTests(report: unknown): string[] {
  const parsed = parseReport(playwrightReportSchema, report, 'Playwright');
  const names = new Set<string>();
  // The top-level suites are the test files: their titles are not suite
  // titles of the full name.
  for (const file of parsed.suites) {
    collectPassedPlaywrightTests(file, [], names);
  }
  return [...names];
}

/**
 * Reads the passed tests of the JSON reports of one test runner.
 *
 * @remarks
 * Each path is a report file or a directory. Of a directory, every file whose
 * name ends with `.json` is read, in the order of the names; subdirectories
 * are not read. Every path must lead to at least one report, so that a
 * missing report fails the command and is never read as a run without tests.
 *
 * @param runner - The runner that wrote the reports.
 * @param paths - The report files and directories.
 * @returns The full names of the passed tests of all reports, in the order of
 *   the files.
 * @throws {@link InvalidTestReportError} If a path leads to no report, or a
 *   report is not JSON or does not have the form of a report of the runner.
 */
export async function readPassedTests(
  runner: TestRunner,
  paths: readonly string[],
): Promise<string[]> {
  const files: string[] = [];
  for (const path of paths) {
    files.push(...(await listReportFiles(runner, path)));
  }

  const names: string[] = [];
  for (const file of files) {
    let report: unknown;
    try {
      report = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      throw new InvalidTestReportError(
        `The ${runner} report ${file} is not valid JSON.`,
      );
    }
    try {
      names.push(
        ...(runner === 'vitest'
          ? readPassedVitestTests(report)
          : readPassedPlaywrightTests(report)),
      );
    } catch (error) {
      if (error instanceof InvalidTestReportError) {
        throw new InvalidTestReportError(`${file}: ${error.message}`);
      }
      throw error;
    }
  }
  return names;
}

/** Adds the passed tests of a suite and of the suites in it to `names`. */
function collectPassedPlaywrightTests(
  suite: PlaywrightSuite,
  titles: readonly string[],
  names: Set<string>,
): void {
  for (const spec of suite.specs) {
    const passed = spec.tests.some(
      (test) =>
        test.expectedStatus === 'passed' &&
        test.results.at(-1)?.status === 'passed',
    );
    if (passed) {
      names.add([...titles, spec.title].join(TEST_NAME_SEPARATOR));
    }
  }
  for (const child of suite.suites ?? []) {
    collectPassedPlaywrightTests(child, [...titles, child.title], names);
  }
}

/**
 * Validates a report against the fields the command reads.
 *
 * @throws {@link InvalidTestReportError} With the paths of the failed fields.
 */
function parseReport<T>(
  schema: z.ZodType<T>,
  report: unknown,
  runner: string,
): T {
  const parsed = schema.safeParse(report);
  if (!parsed.success) {
    const rules = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new InvalidTestReportError(`Not a ${runner} JSON report: ${rules}`);
  }
  return parsed.data;
}

/**
 * Lists the report files of a path: the file itself, or the `.json` files of
 * a directory.
 *
 * @throws {@link InvalidTestReportError} If the path does not exist, or the
 *   directory has no `.json` file.
 */
async function listReportFiles(
  runner: TestRunner,
  path: string,
): Promise<string[]> {
  let isDirectory: boolean;
  try {
    isDirectory = (await stat(path)).isDirectory();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new InvalidTestReportError(
        `The ${runner} report ${path} does not exist.`,
      );
    }
    throw error;
  }
  if (!isDirectory) {
    return [path];
  }
  const entries = await readdir(path, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort()
    .map((name) => join(path, name));
  if (files.length === 0) {
    throw new InvalidTestReportError(
      `The ${runner} report directory ${path} holds no .json file.`,
    );
  }
  return files;
}
