import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TraceabilityScenario } from '@ai-native-sdlc/contracts';

/**
 * Name of a spec directory: a three-digit prefix, a hyphen, and a name.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/traceability-report.md, "How the
 * producer builds it": `<NNN>` is the three-digit prefix of the directory name.
 */
const SPEC_DIRECTORY_PATTERN = /^(\d{3})-./;

/** The heading that starts user story `N`: `### User Story <N> - …`. */
const USER_STORY_HEADING_PATTERN = /^### User Story (\d+) - /;

/** A heading of level 1 to 3, which ends the user story before it. */
const STORY_ENDING_HEADING_PATTERN = /^#{1,3} /;

/** The line under which the scenarios of a user story are listed. */
const ACCEPTANCE_SCENARIOS_LINE = '**Acceptance Scenarios**:';

/** An item of a numbered list at the start of a line, such as `3. **Given** …`. */
const NUMBERED_ITEM_PATTERN = /^\d+[.)] /;

/**
 * A line that can open or close a fenced code block: its indentation, its
 * fence of three or more backticks or tildes, and the rest of the line.
 *
 * @remarks
 * Any indentation is accepted, so that a fence inside an item of a list is
 * recognized too.
 */
const CODE_FENCE_PATTERN = /^(\s*)(`{3,}|~{3,})(.*)$/;

/** The fence that opened the code block a line is in. */
interface OpenFence {
  /** The fence character: a backtick or a tilde. */
  character: string;
  /** The number of fence characters of the opening line. */
  length: number;
}

/**
 * A scenario ID as a whole token of a test name.
 *
 * @remarks
 * The token is not followed by another digit (contracts/traceability-report.md,
 * "How the producer builds it"): the greedy `\d+` takes every digit, so
 * `001/US1-AS10` is read as itself and never as `001/US1-AS1`. It is not
 * preceded by a digit either, so `1001/US1-AS1` holds no scenario ID.
 */
const SCENARIO_ID_TOKEN_PATTERN = /(?<!\d)\d{3}\/US\d+-AS\d+/g;

/** The scenarios of a report and the scenario IDs of tests that match none. */
export interface ScenarioMatch {
  /** One entry per scenario, sorted by `id` in character code order. */
  scenarios: TraceabilityScenario[];
  /** IDs found in test names that match no scenario, unique and sorted. */
  unknownScenarioIds: string[];
}

/**
 * Lists the acceptance scenario IDs of one spec.
 *
 * @remarks
 * A heading `### User Story <N> - …` starts user story `N`. Under the line
 * `**Acceptance Scenarios**:` of that story, item `K` of the numbered list has
 * the ID `<spec>/US<N>-AS<K>`, where `K` is the position of the item in the
 * list (contracts/traceability-report.md, "How the producer builds it"). The
 * story ends at the next heading of level 1 to 3. The list ends at the first
 * line that is neither blank, nor an item, nor an indented continuation of an
 * item. Lines inside a fenced code block are not read. A fenced code block is
 * closed only by a fence of the same character that is at least as long as
 * its opening fence and has nothing after it. A backtick fence with another
 * backtick after it opens no block. An indented fence is part of the item
 * before it and does not end the list.
 *
 * @param spec - The three-digit prefix of the spec directory, such as `001`.
 * @param content - The Markdown of the spec's `spec.md`.
 * @returns The scenario IDs in the order of the spec.
 */
export function extractScenarioIds(spec: string, content: string): string[] {
  const ids: string[] = [];
  let story: string | undefined;
  let inList = false;
  let position = 0;
  let fence: OpenFence | undefined;

  for (const line of content.split(/\r?\n/)) {
    const fenceLine = CODE_FENCE_PATTERN.exec(line);
    if (fence !== undefined) {
      if (
        fenceLine !== null &&
        fenceLine[2][0] === fence.character &&
        fenceLine[2].length >= fence.length &&
        fenceLine[3].trim() === ''
      ) {
        fence = undefined;
      }
      continue;
    }
    if (
      fenceLine !== null &&
      !(fenceLine[2][0] === '`' && fenceLine[3].includes('`'))
    ) {
      fence = { character: fenceLine[2][0], length: fenceLine[2].length };
      if (fenceLine[1] === '') {
        inList = false;
      }
      continue;
    }

    if (STORY_ENDING_HEADING_PATTERN.test(line)) {
      story = USER_STORY_HEADING_PATTERN.exec(line)?.[1];
      inList = false;
      continue;
    }

    if (line.trim() === ACCEPTANCE_SCENARIOS_LINE) {
      inList = story !== undefined;
      position = 0;
      continue;
    }

    if (!inList || line.trim() === '' || /^\s/.test(line)) {
      continue;
    }
    if (NUMBERED_ITEM_PATTERN.test(line)) {
      position += 1;
      ids.push(`${spec}/US${story}-AS${position}`);
    } else {
      inList = false;
    }
  }

  return ids;
}

/**
 * Reads the acceptance scenario IDs of every spec under a specs directory.
 *
 * @remarks
 * A spec is a directory `<NNN>-<name>` with a file `spec.md`. Other entries,
 * and spec directories without `spec.md`, are skipped. Two spec directories
 * with a `spec.md` and the same prefix fail (contracts/traceability-report.md,
 * "How the producer builds it"): a scenario ID starts with the prefix, so
 * their IDs would name no single spec.
 *
 * @param specsDirectory - Path of the `specs` directory of the repository.
 * @returns The scenario IDs of all specs, in the order of the directory names
 * and of each spec.
 * @throws When the specs directory, or a `spec.md` in it, cannot be read, or
 * when two spec directories with a `spec.md` have the same prefix.
 */
export async function readScenarioIds(
  specsDirectory: string,
): Promise<string[]> {
  const entries = await readdir(specsDirectory, { withFileTypes: true });
  const directories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort(compareCodeUnits);

  const ids: string[] = [];
  const directoryBySpec = new Map<string, string>();
  for (const directory of directories) {
    const spec = SPEC_DIRECTORY_PATTERN.exec(directory)?.[1];
    if (spec === undefined) {
      continue;
    }
    const content = await readSpec(join(specsDirectory, directory, 'spec.md'));
    if (content === undefined) {
      continue;
    }
    const other = directoryBySpec.get(spec);
    if (other !== undefined) {
      throw new Error(
        `The spec directories ${other} and ${directory} have the same number ${spec}; each spec needs a number of its own.`,
      );
    }
    directoryBySpec.set(spec, directory);
    ids.push(...extractScenarioIds(spec, content));
  }
  return ids;
}

/**
 * Lists the scenario IDs that a test name contains as whole tokens.
 *
 * @param testName - The full name of a test: its suite titles and its own
 * title joined with ` > `.
 * @returns The IDs in the order of the name, each once.
 */
export function findScenarioIdsInTestName(testName: string): string[] {
  return [
    ...new Set(
      Array.from(testName.matchAll(SCENARIO_ID_TOKEN_PATTERN), (m) => m[0]),
    ),
  ];
}

/**
 * Matches passed tests to the acceptance scenarios they cover.
 *
 * @remarks
 * A test covers a scenario if its full name contains the scenario ID as a
 * whole token. An ID in a test name that matches no scenario is listed in
 * `unknownScenarioIds` (contracts/traceability-report.md, "How the producer
 * builds it"). The caller passes only the tests whose result is passed. A test
 * name is listed once per scenario, in the order of the input. Duplicate
 * scenario IDs are kept, so that the schema of the report rejects them.
 *
 * @param scenarioIds - The scenario IDs of all specs.
 * @param passedTestNames - The full names of the passed tests.
 * @returns The scenario entries sorted by `id` in character code order, and
 * the unknown IDs, unique and sorted the same way.
 */
export function matchTestsToScenarios(
  scenarioIds: readonly string[],
  passedTestNames: readonly string[],
): ScenarioMatch {
  const testsById = new Map<string, Set<string>>(
    scenarioIds.map((id) => [id, new Set<string>()]),
  );
  const unknown = new Set<string>();

  for (const testName of passedTestNames) {
    for (const id of findScenarioIdsInTestName(testName)) {
      const tests = testsById.get(id);
      if (tests === undefined) {
        unknown.add(id);
      } else {
        tests.add(testName);
      }
    }
  }

  const scenarios = [...scenarioIds].sort(compareCodeUnits).map((id) => ({
    id,
    spec: id.slice(0, 3),
    tests: [...(testsById.get(id) ?? [])],
  }));

  return {
    scenarios,
    unknownScenarioIds: [...unknown].sort(compareCodeUnits),
  };
}

/**
 * Compares two strings in character code order, as the report sorts its IDs.
 *
 * @remarks
 * Unlike `localeCompare`, the result does not depend on the locale:
 * `001/US10-AS1` comes before `001/US2-AS1`.
 */
function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

/**
 * Reads a `spec.md`, or returns `undefined` if the file does not exist.
 *
 * @throws When the file exists but cannot be read.
 */
async function readSpec(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}
