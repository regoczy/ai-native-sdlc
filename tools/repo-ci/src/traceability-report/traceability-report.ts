import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import {
  traceabilityReportSchema,
  type TraceabilityReport,
} from '@ai-native-sdlc/contracts';
import { z } from 'zod';
import { matchTestsToScenarios, readScenarioIds } from './scenarios';
import {
  readPassedPlaywrightReports,
  readPassedVitestReports,
} from './test-reports';

/**
 * Largest size of `traceability-report.json`, in bytes.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/traceability-report.md, "Where it
 * appears": the maximum file size is 1 MB. The consumer reads no larger file,
 * so the producer refuses to write one.
 */
export const MAX_REPORT_BYTES = 1024 * 1024;

/**
 * Name of the environment variable that holds the commit the report
 * describes.
 *
 * @remarks
 * GitHub Actions sets it to the commit of the run. Without it, the command
 * reads the commit of `HEAD` from git.
 */
export const COMMIT_ENVIRONMENT_VARIABLE = 'GITHUB_SHA';

/**
 * Where the command reads and writes, relative to the working directory.
 *
 * @remarks
 * The Nx target `repo-ci:traceability-report` runs in the root of the
 * workspace, so these are the paths there.
 */
export const DEFAULT_TRACEABILITY_REPORT_PATHS: TraceabilityReportPaths = {
  specs: 'specs',
  vitest: ['dist/test-reports/vitest'],
  playwright: ['dist/test-reports/playwright'],
  output: 'dist/traceability-report/traceability-report.json',
};

/** The files and directories the command reads and writes. */
export interface TraceabilityReportPaths {
  /** The `specs` directory, with one `<NNN>-<name>/spec.md` per spec. */
  specs: string;
  /**
   * The Vitest JSON reports: files, or directories with one
   * `<project>.json` for each Nx project with a test target.
   */
  vitest: string[];
  /** The Playwright JSON reports: files, or directories of `.json` files. */
  playwright: string[];
  /** The file the report is written to. */
  output: string;
}

/**
 * Error for a traceability report that the command refuses to write.
 *
 * @remarks
 * The message names the failed rules, never the test names.
 */
export class InvalidTraceabilityReportError extends Error {
  /** Creates the error with a message that names the failed rules. */
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTraceabilityReportError';
  }
}

/**
 * Builds the traceability report and validates it.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/contracts/traceability-report.md,
 * "Fields". An invalid report is never returned (FR-013): duplicate scenario
 * IDs, a test name longer than 300 characters, or more than 50 tests for one
 * scenario fail.
 *
 * @param input - `scenarioIds`: the scenario IDs of all specs;
 *   `passedTestNames`: the full names of the passed tests; `commitSha`: the
 *   commit of main the report describes; `generatedAt`: the time of the
 *   report.
 * @returns The validated report.
 * @throws {@link InvalidTraceabilityReportError} If the report fails
 *   `traceabilityReportSchema`, or a test name contains the character U+0000,
 *   which the consumer cannot store.
 */
export function buildTraceabilityReport(input: {
  scenarioIds: readonly string[];
  passedTestNames: readonly string[];
  commitSha: string;
  generatedAt: Date;
}): TraceabilityReport {
  const match = matchTestsToScenarios(input.scenarioIds, input.passedTestNames);
  const parsed = traceabilityReportSchema.safeParse({
    schemaVersion: 1,
    commitSha: input.commitSha,
    generatedAt: input.generatedAt.toISOString(),
    scenarios: match.scenarios,
    unknownScenarioIds: match.unknownScenarioIds,
  });
  if (!parsed.success) {
    const rules = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new InvalidTraceabilityReportError(
      `The traceability report is invalid: ${rules}`,
    );
  }
  // contracts/traceability-report.md, "Consumer behavior": the consumer
  // treats a report with U+0000 in a test name as invalid.
  const withNul = parsed.data.scenarios.find((scenario) =>
    scenario.tests.some((test) => test.includes('\u0000')),
  );
  if (withNul !== undefined) {
    throw new InvalidTraceabilityReportError(
      `The traceability report is invalid: a test of ${withNul.id} has the character U+0000 in its name.`,
    );
  }
  return parsed.data;
}

/**
 * Turns a validated report into its JSON text.
 *
 * @returns The JSON text of the file.
 * @throws {@link InvalidTraceabilityReportError} If the JSON is larger than
 *   {@link MAX_REPORT_BYTES}.
 */
export function serializeTraceabilityReport(
  report: TraceabilityReport,
): string {
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_REPORT_BYTES) {
    throw new InvalidTraceabilityReportError(
      `The traceability report is ${bytes} bytes; the limit is ${MAX_REPORT_BYTES}.`,
    );
  }
  return json;
}

/**
 * Reads the specs and the test reports, builds the traceability report, and
 * writes it.
 *
 * @remarks
 * Nothing is written when a report cannot be read or the traceability report
 * is invalid.
 *
 * @param options - The paths; `testProjects`: the Nx projects with a test
 *   target, whose Vitest reports a directory of `vitest` must hold
 *   ({@link readTestProjects}); the commit; and the time of the report.
 * @returns The written report.
 * @throws {@link InvalidTraceabilityReportError} If the report is invalid or
 *   too large.
 * @throws {@link InvalidTestReportError} If a test report is missing or
 *   cannot be read.
 * @throws Error If the specs cannot be read, or two spec directories have
 *   the same number.
 */
export async function runTraceabilityReport(
  options: TraceabilityReportPaths & {
    testProjects: readonly string[];
    commitSha: string;
    generatedAt: Date;
  },
): Promise<TraceabilityReport> {
  const scenarioIds = await readScenarioIds(options.specs);
  const passedTestNames = [
    ...(await readPassedVitestReports(options.vitest, options.testProjects)),
    ...(await readPassedPlaywrightReports(options.playwright)),
  ];
  const report = buildTraceabilityReport({
    scenarioIds,
    passedTestNames,
    commitSha: options.commitSha,
    generatedAt: options.generatedAt,
  });
  const json = serializeTraceabilityReport(report);
  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(options.output, json, 'utf8');
  return report;
}

/**
 * Reads the command-line options.
 *
 * @remarks
 * `--specs=<dir>` and `--output=<file>` replace their default.
 * `--vitest=<path>` and `--playwright=<path>` can be given more than once;
 * given once or more, they replace the default of their runner. A path is a
 * report file or a directory of report files.
 *
 * @param argv - The arguments after the script name.
 * @returns The paths, with {@link DEFAULT_TRACEABILITY_REPORT_PATHS} for the
 *   options not given.
 * @throws Error If an option is unknown, or `--specs` or `--output` is given
 *   more than once.
 */
export function parseTraceabilityReportOptions(
  argv: readonly string[],
): TraceabilityReportPaths {
  const usage =
    'Usage: [--specs=<dir>] [--vitest=<file or dir>]... [--playwright=<file or dir>]... [--output=<file>]';
  const given: {
    specs?: string;
    output?: string;
    vitest: string[];
    playwright: string[];
  } = { vitest: [], playwright: [] };
  for (const arg of argv) {
    const match = /^--(specs|vitest|playwright|output)=(.+)$/.exec(arg);
    if (!match) {
      throw new Error(`Unknown option "${arg}". ${usage}`);
    }
    const [, name, value] = match;
    if (name === 'vitest' || name === 'playwright') {
      given[name].push(value);
    } else if (given[name as 'specs' | 'output'] !== undefined) {
      throw new Error(`The option --${name} is given more than once. ${usage}`);
    } else {
      given[name as 'specs' | 'output'] = value;
    }
  }
  const defaults = DEFAULT_TRACEABILITY_REPORT_PATHS;
  return {
    specs: given.specs ?? defaults.specs,
    vitest: given.vitest.length > 0 ? given.vitest : [...defaults.vitest],
    playwright:
      given.playwright.length > 0 ? given.playwright : [...defaults.playwright],
    output: given.output ?? defaults.output,
  };
}

/**
 * Lists the Nx projects with a test target.
 *
 * @remarks
 * Each of them writes the Vitest report `<project>.json` (quickstart.md,
 * "Automated checks"), so the list says which reports the command expects. It
 * comes from Nx, the same source that `nx run-many -t test` runs the tests
 * from, so a new project with tests is expected without a second list to keep.
 *
 * @param listProjects - Returns the output of
 *   `nx show projects --with-target=test --json`.
 * @returns The project names, sorted.
 * @throws Error If the output is not a JSON array of project names.
 */
export async function readTestProjects(
  listProjects: () => Promise<string> = listNxTestProjects,
): Promise<string[]> {
  const output = await listProjects();
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error(
      'Listing the Nx projects with a test target did not give JSON.',
    );
  }
  const projects = z.array(z.string().min(1)).safeParse(parsed);
  if (!projects.success) {
    throw new Error(
      'Listing the Nx projects with a test target did not give a list of project names.',
    );
  }
  return [...projects.data].sort();
}

/**
 * Finds the commit the report describes.
 *
 * @param environment - The environment variables; the function reads
 *   {@link COMMIT_ENVIRONMENT_VARIABLE}.
 * @param readHead - Reads the commit of `HEAD` when the variable is not set.
 * @returns The commit as given; the schema of the report checks its form.
 */
export async function resolveCommitSha(
  environment: Readonly<Record<string, string | undefined>>,
  readHead: () => Promise<string> = readGitHead,
): Promise<string> {
  const fromEnvironment = environment[COMMIT_ENVIRONMENT_VARIABLE];
  if (fromEnvironment) {
    return fromEnvironment;
  }
  return (await readHead()).trim();
}

/** Reads the commit of `HEAD` of the git repository of the working directory. */
async function readGitHead(): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['rev-parse', 'HEAD']);
  return stdout;
}

/**
 * Runs `nx show projects --with-target=test --json` in the working directory,
 * with the Nx of the workspace.
 */
async function listNxTestProjects(): Promise<string> {
  const nx = createRequire(join(process.cwd(), 'package.json')).resolve(
    'nx/bin/nx',
  );
  const { stdout } = await promisify(execFile)(process.execPath, [
    nx,
    'show',
    'projects',
    '--with-target=test',
    '--json',
  ]);
  return stdout;
}
