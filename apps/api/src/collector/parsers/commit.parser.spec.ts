import { describe, expect, it } from 'vitest';
import {
  parseAssistedBy,
  parseCommits,
  parseFirstAuthoredAt,
  parseRevertedShas,
  type CommitInput,
} from './commit.parser';
import { MAX_MARKER_TEXT_LENGTH } from './description.parser';

const SHA = '0123456789abcdef0123456789abcdef01234567';

/** A commit with the given message and author date. */
function commit(
  message: string,
  authoredAt: string | null = null,
): CommitInput {
  return { message, authoredAt };
}

describe('parseAssistedBy', () => {
  it('reads the trailer and its workflow version', () => {
    expect(
      parseAssistedBy(
        'feat(001): add the parser\n\nBody.\n\nAssisted-by: claude-code; workflow=v2\nCo-Authored-By: Someone <x@example.com>',
      ),
    ).toEqual({ assisted: true, workflowVersion: 'v2' });
  });

  it('reads a trailer without a version as assisted with no version', () => {
    expect(parseAssistedBy('fix: x\n\nAssisted-by: claude-code')).toEqual({
      assisted: true,
      workflowVersion: null,
    });
  });

  it('matches the trailer key and the version key case-insensitively, and keeps the case of the version', () => {
    expect(
      parseAssistedBy('x\n\nassisted-BY: agent ; WORKFLOW=V2.1_rc-3'),
    ).toEqual({
      assisted: true,
      workflowVersion: 'V2.1_rc-3',
    });
  });

  it('reads the version from any field after a semicolon', () => {
    expect(
      parseAssistedBy('x\n\nAssisted-by: agent; model=m1; workflow=v3; extra'),
    ).toEqual({ assisted: true, workflowVersion: 'v3' });
  });

  it('ignores a version that does not follow a semicolon', () => {
    expect(parseAssistedBy('x\n\nAssisted-by: workflow=v2')).toEqual({
      assisted: true,
      workflowVersion: null,
    });
  });

  it('ignores a version that is too long or has other characters', () => {
    expect(
      parseAssistedBy(`x\n\nAssisted-by: agent; workflow=${'a'.repeat(33)}`),
    ).toEqual({ assisted: true, workflowVersion: null });
    expect(parseAssistedBy('x\n\nAssisted-by: agent; workflow=v2+1')).toEqual({
      assisted: true,
      workflowVersion: null,
    });
    expect(parseAssistedBy('x\n\nAssisted-by: agent; workflow=')).toEqual({
      assisted: true,
      workflowVersion: null,
    });
  });

  it('accepts a version of the maximum length', () => {
    const version = 'a'.repeat(32);

    expect(
      parseAssistedBy(`x\n\nAssisted-by: agent; workflow=${version}`),
    ).toEqual({ assisted: true, workflowVersion: version });
  });

  it('takes the last version named in one message', () => {
    expect(
      parseAssistedBy(
        'x\n\nAssisted-by: a; workflow=v1\nAssisted-by: b; workflow=v2\nAssisted-by: c',
      ),
    ).toEqual({ assisted: true, workflowVersion: 'v2' });
  });

  it('matches only a line that starts with the key and has a value', () => {
    expect(
      parseAssistedBy(
        'x\n\nNot Assisted-by: a; workflow=v1\nAssisted-by:   \n Assisted-by: b',
      ),
    ).toEqual({ assisted: false, workflowVersion: null });
  });

  it('matches lines separated by CRLF or CR', () => {
    expect(
      parseAssistedBy('x\r\n\r\nAssisted-by: a; workflow=v2\r\nOther: y'),
    ).toEqual({ assisted: true, workflowVersion: 'v2' });
    expect(parseAssistedBy('x\r\rAssisted-by: a; workflow=v2\r')).toEqual({
      assisted: true,
      workflowVersion: 'v2',
    });
  });

  it('ignores a trailer after the length limit', () => {
    const message = `${'x'.repeat(MAX_MARKER_TEXT_LENGTH)}\nAssisted-by: a; workflow=v2`;

    expect(parseAssistedBy(message)).toEqual({
      assisted: false,
      workflowVersion: null,
    });
  });
});

describe('parseRevertedShas', () => {
  it('reads the revert text that git writes', () => {
    expect(
      parseRevertedShas(`Revert "feat: x"\n\nThis reverts commit ${SHA}.`),
    ).toEqual([SHA]);
  });

  it('accepts 7 to 40 hexadecimal characters and returns them in lowercase', () => {
    expect(
      parseRevertedShas(
        'this REVERTS commit ABCDEF1 and This reverts commit 0123456789',
      ),
    ).toEqual(['abcdef1', '0123456789']);
  });

  it('ignores a SHA that is too short, too long, or not hexadecimal', () => {
    expect(
      parseRevertedShas(
        `This reverts commit abcdef\nThis reverts commit ${SHA}0\nThis reverts commit abcdefg1`,
      ),
    ).toEqual([]);
  });

  it('returns each SHA once, in order of first appearance', () => {
    expect(
      parseRevertedShas(
        'This reverts commit bbbbbbb.\nThis reverts commit aaaaaaa.\nThis reverts commit BBBBBBB.',
      ),
    ).toEqual(['bbbbbbb', 'aaaaaaa']);
  });

  it('ignores a revert text after the length limit', () => {
    const message = `${'x'.repeat(MAX_MARKER_TEXT_LENGTH - 10)} This reverts commit ${SHA}`;

    expect(parseRevertedShas(message)).toEqual([]);
  });
});

describe('parseFirstAuthoredAt', () => {
  it('returns the earliest author date, whatever the order of the commits', () => {
    expect(
      parseFirstAuthoredAt([
        commit('b', '2026-03-02T10:00:00Z'),
        commit('a', '2026-03-01T23:30:00-02:00'),
        commit('c', '2026-03-02T00:00:00.500Z'),
      ]),
    ).toEqual(new Date('2026-03-02T00:00:00.500Z'));
  });

  it('compares dates with different offsets in UTC', () => {
    expect(
      parseFirstAuthoredAt([
        commit('a', '2026-03-02T01:00:00+02:00'),
        commit('b', '2026-03-01T23:30:00Z'),
      ]),
    ).toEqual(new Date('2026-03-01T23:00:00Z'));
  });

  it('skips a missing date and one without a zone or not a timestamp', () => {
    expect(
      parseFirstAuthoredAt([
        commit('a', null),
        commit('b', '2026-01-01T00:00:00'),
        commit('c', '2026-01-01'),
        commit('d', 'yesterday'),
        commit('e', '2026-13-01T00:00:00Z'),
        commit('f', '2026-03-01T00:00:00Z'),
      ]),
    ).toEqual(new Date('2026-03-01T00:00:00Z'));
  });

  it('returns null if no commit has a usable date', () => {
    expect(parseFirstAuthoredAt([])).toBeNull();
    expect(parseFirstAuthoredAt([commit('a', null)])).toBeNull();
  });
});

describe('parseCommits', () => {
  it('lets the latest commit that names a version win', () => {
    expect(
      parseCommits([
        commit('a\n\nAssisted-by: x; workflow=v1', '2026-03-01T00:00:00Z'),
        commit('b\n\nAssisted-by: x; workflow=v2', '2026-03-02T00:00:00Z'),
        commit('c\n\nAssisted-by: x', '2026-03-03T00:00:00Z'),
        commit('d', '2026-03-04T00:00:00Z'),
      ]),
    ).toEqual({
      assisted: true,
      workflowVersion: 'v2',
      revertedShas: [],
      firstCommitAuthoredAt: new Date('2026-03-01T00:00:00Z'),
    });
  });

  it('decides the latest commit by list order, not by author date', () => {
    expect(
      parseCommits([
        commit('a\n\nAssisted-by: x; workflow=v1', '2026-03-05T00:00:00Z'),
        commit('b\n\nAssisted-by: x; workflow=v2', '2026-03-01T00:00:00Z'),
      ]).workflowVersion,
    ).toBe('v2');
  });

  it('is assisted if any commit has a trailer', () => {
    expect(
      parseCommits([commit('a'), commit('b\n\nAssisted-by: x'), commit('c')])
        .assisted,
    ).toBe(true);
  });

  it('is not assisted and has no version without a trailer', () => {
    expect(
      parseCommits([
        commit('feat: x\n\nworkflow=v2'),
        commit('fix: y; workflow=v3'),
      ]),
    ).toEqual({
      assisted: false,
      workflowVersion: null,
      revertedShas: [],
      firstCommitAuthoredAt: null,
    });
  });

  it('collects the reverted SHAs of all commits without duplicates', () => {
    expect(
      parseCommits([
        commit('This reverts commit aaaaaaa.'),
        commit('This reverts commit bbbbbbb.\nThis reverts commit AAAAAAA.'),
      ]).revertedShas,
    ).toEqual(['aaaaaaa', 'bbbbbbb']);
  });

  it('returns nothing for a pull request without commits', () => {
    expect(parseCommits([])).toEqual({
      assisted: false,
      workflowVersion: null,
      revertedShas: [],
      firstCommitAuthoredAt: null,
    });
  });
});
