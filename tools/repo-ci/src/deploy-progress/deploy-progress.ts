/**
 * Names of the environment variables that the deploy progress reads.
 *
 * @remarks
 * The deploy workflow passes the outcomes of two of its steps, as GitHub
 * Actions names them (`success`, `failure`, `cancelled`, or `skipped`), and
 * the answer of the server, which the deploy step writes as its output.
 */
export const DEPLOY_PROGRESS_ENVIRONMENT_VARIABLES = {
  tagOutcome: 'TAG_OUTCOME',
  deployOutcome: 'DEPLOY_OUTCOME',
  serverResult: 'SERVER_RESULT',
} as const;

/**
 * The answer of the server when no connection to it was made, so that the
 * deploy command never started.
 */
const NOT_CONNECTED = 'not-connected';

/**
 * The exit codes with which the deploy command says that it started nothing:
 * 2 for a call that it refused, 4 for a pull that failed or that brought
 * another image (deploy/README.md, "What the command must do").
 */
const NOTHING_STARTED_EXIT_CODES: readonly string[] = ['2', '4'];

/** Whether the tag `production` names the image of the run. */
export type TagState = 'moved' | 'not_moved' | 'unknown';

/**
 * What the server did with the image of the run: it started nothing, it runs
 * the image, or the run cannot tell.
 */
export type ServerState = 'nothing_started' | 'runs_image' | 'unknown';

/** How far a deploy run came that did not succeed. */
export interface DeployProgress {
  /** The state of the tag `production`. */
  readonly tag: TagState;
  /** The state of the server. */
  readonly server: ServerState;
}

/**
 * Says how far a deploy run came that did not succeed
 * (docs/adr/0012-deploy-path.md, "A run that fails").
 *
 * @remarks
 * Everything that does not prove a state is `unknown`: a step that was stopped
 * while it ran, a connection that broke, and an exit code that the deploy
 * command does not define.
 *
 * @param environment - The environment variables, see
 *   {@link DEPLOY_PROGRESS_ENVIRONMENT_VARIABLES}.
 * @returns The state of the tag and of the server.
 */
export function readDeployProgress(
  environment: Readonly<Record<string, string | undefined>>,
): DeployProgress {
  const names = DEPLOY_PROGRESS_ENVIRONMENT_VARIABLES;
  return {
    tag: tagState(environment[names.tagOutcome]),
    server: serverState(
      environment[names.deployOutcome],
      environment[names.serverResult],
    ),
  };
}

/**
 * Describes the progress for the summary of the run.
 *
 * @param progress - How far the run came.
 * @returns Markdown that ends with a line break.
 */
export function describeDeployProgress(progress: DeployProgress): string {
  return [
    '### This run is not a deployment',
    '',
    `- ${TAG_TEXT[progress.tag]}`,
    `- ${SERVER_TEXT[progress.server]}`,
    '',
    'Start a new run of the deploy workflow before other work, and do not re-run this one (docs/adr/0012-deploy-path.md, "A run that fails").',
    '',
  ].join('\n');
}

/** The sentence of the summary for each state of the tag. */
const TAG_TEXT: Readonly<Record<TagState, string>> = {
  moved: 'The tag `production` has moved to the image of this run.',
  not_moved: 'The tag `production` has not moved.',
  unknown:
    'It is not known whether the tag `production` has moved: the step that moves it did not finish.',
};

/** The sentence of the summary for each state of the server. */
const SERVER_TEXT: Readonly<Record<ServerState, string>> = {
  nothing_started:
    'The server has started nothing for this run. It runs what it ran before.',
  runs_image:
    'The server has started the stack and runs the image of this run. The run failed after that.',
  unknown:
    'It is not known what the server runs: the image from before, the image of this run, or none. The log of the deploy step has the messages of the server.',
};

/** The state of the tag after the step that moves it. */
function tagState(outcome: string | undefined): TagState {
  switch (outcome) {
    case 'success':
      return 'moved';
    case 'skipped':
      return 'not_moved';
    default:
      return 'unknown';
  }
}

/** The state of the server after the deploy step. */
function serverState(
  outcome: string | undefined,
  result: string | undefined,
): ServerState {
  if (outcome === 'success') {
    return 'runs_image';
  }
  const nothingStarted =
    outcome === 'skipped' ||
    result === NOT_CONNECTED ||
    (result !== undefined && NOTHING_STARTED_EXIT_CODES.includes(result));
  return nothingStarted ? 'nothing_started' : 'unknown';
}
