import { describe, expect, it } from 'vitest';
import { describeDeployProgress, readDeployProgress } from './deploy-progress';

/** The progress of a run whose tag has moved and whose deploy step failed. */
function failedDeploy(serverResult: string | undefined) {
  return readDeployProgress({
    TAG_OUTCOME: 'success',
    DEPLOY_OUTCOME: 'failure',
    SERVER_RESULT: serverResult,
  });
}

describe('readDeployProgress', () => {
  it.each([
    ['success', 'moved'],
    ['skipped', 'not_moved'],
    // The registry may have taken the tag before the step ended.
    ['failure', 'unknown'],
    ['cancelled', 'unknown'],
    [undefined, 'unknown'],
  ])('reads the outcome %s of the tag step as %s', (outcome, tag) => {
    expect(
      readDeployProgress({ TAG_OUTCOME: outcome, DEPLOY_OUTCOME: 'skipped' }),
    ).toEqual({ tag, server: 'nothing_started' });
  });

  it.each(['not-connected', '2', '4'])(
    'says that nothing was started for the server result %s',
    (result) => {
      expect(failedDeploy(result)).toEqual({
        tag: 'moved',
        server: 'nothing_started',
      });
    },
  );

  it.each([
    ['another digest runs', '3'],
    ['the start failed', '5'],
    ['the command failed in a way it does not define', '1'],
    ['the connection broke', '255'],
    ['the step was stopped before it wrote a result', ''],
    ['the result is missing', undefined],
  ])('does not know the state of the server when %s', (_case, result) => {
    expect(failedDeploy(result).server).toBe('unknown');
  });

  it('knows that the server runs the image when a later step failed', () => {
    expect(
      readDeployProgress({
        TAG_OUTCOME: 'success',
        DEPLOY_OUTCOME: 'success',
        SERVER_RESULT: '0',
      }),
    ).toEqual({ tag: 'moved', server: 'runs_image' });
  });
});

describe('describeDeployProgress', () => {
  it('names the tag, the server, and the next step', () => {
    const text = describeDeployProgress({
      tag: 'moved',
      server: 'nothing_started',
    });
    expect(text).toContain('The tag `production` has moved');
    expect(text).toContain('The server has started nothing');
    expect(text).toContain('Start a new run');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('has a different text for each state of the server', () => {
    const texts = (['nothing_started', 'runs_image', 'unknown'] as const).map(
      (server) => describeDeployProgress({ tag: 'moved', server }),
    );
    expect(new Set(texts).size).toBe(3);
  });
});
