import { describe, expect, it } from 'vitest';
import {
  aiReviewRoundsByChange,
  fixedChangeNumbers,
  hasIncompleteAiReviewData,
  isEscapedFinding,
  isFollowedByFix,
  isReviewedChange,
  isUnderObservation,
  observationEnd,
} from './derived-review';
import type {
  AiReviewRoundFact,
  AuthorType,
  ChangeFact,
  ChangeFixLinkFact,
  RecordStatus,
  ReviewFindingFact,
} from './facts';

/** A change with the given number, merge time, and author type. */
function change(
  prNumber: number,
  mergedAt: string,
  authorType: AuthorType = 'agent',
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date('2026-11-01T00:00:00Z'),
    mergedAt: new Date(mergedAt),
    firstCommitAuthoredAt: new Date('2026-11-01T00:00:00Z'),
    mergeCommitSha: `merge-${prNumber}`,
    authorType,
    aiAssisted: true,
    workflowVersion: 'v2',
    specRefs: [],
    firstDeploymentRunNumber: null,
  };
}

/** An AI review round of a change on a commit. */
function round(
  prNumber: number,
  commitSha: string,
  firstSubmittedAt: string,
  resultStatus: RecordStatus = 'valid',
): AiReviewRoundFact {
  return {
    prNumber,
    commitSha,
    firstSubmittedAt: new Date(firstSubmittedAt),
    resultStatus,
  };
}

/** A human finding on a change, raised on a commit at a time. */
function humanFinding(
  prNumber: number,
  commitSha: string | null,
  raisedAt: string,
): ReviewFindingFact {
  return {
    prNumber,
    source: 'human',
    commitSha,
    severity: null,
    attachedToLine: true,
    raisedAt: new Date(raisedAt),
  };
}

/** A fix link from one change to another. */
function link(
  fixingPrNumber: number,
  fixedPrNumber: number,
  kind: ChangeFixLinkFact['kind'] = 'fixes_change',
): ChangeFixLinkFact {
  return { fixingPrNumber, fixedPrNumber, kind };
}

describe('AI review rounds by change', () => {
  it('groups the rounds by pull request number and keeps their order', () => {
    const rounds = [
      round(1, 'a', '2026-12-01T10:00:00Z'),
      round(2, 'b', '2026-12-01T11:00:00Z'),
      round(1, 'c', '2026-12-01T12:00:00Z'),
    ];

    const byChange = aiReviewRoundsByChange(rounds);

    expect(byChange.get(1)?.map((r) => r.commitSha)).toEqual(['a', 'c']);
    expect(byChange.get(2)?.map((r) => r.commitSha)).toEqual(['b']);
    expect(byChange.has(3)).toBe(false);
  });
});

describe('reviewed change (data-model.md "Derived values")', () => {
  const byChange = aiReviewRoundsByChange([
    round(1, 'a', '2026-12-01T10:00:00Z', 'missing'),
  ]);

  it('is a change with at least one AI review round, whatever its status', () => {
    expect(isReviewedChange(change(1, '2026-12-02T00:00:00Z'), byChange)).toBe(
      true,
    );
  });

  it('is not a change without an AI review round', () => {
    expect(isReviewedChange(change(2, '2026-12-02T00:00:00Z'), byChange)).toBe(
      false,
    );
  });

  it('is never a bot change, even with an AI review round (FR-021)', () => {
    expect(
      isReviewedChange(change(1, '2026-12-02T00:00:00Z', 'bot'), byChange),
    ).toBe(false);
  });

  it('can be a change opened by a person', () => {
    expect(
      isReviewedChange(change(1, '2026-12-02T00:00:00Z', 'person'), byChange),
    ).toBe(true);
  });
});

describe('incomplete AI review data (data-model.md "Derived values")', () => {
  const byChange = aiReviewRoundsByChange([
    round(1, 'a', '2026-12-01T10:00:00Z'),
    round(1, 'b', '2026-12-01T11:00:00Z'),
    round(2, 'c', '2026-12-01T10:00:00Z'),
    round(2, 'd', '2026-12-01T11:00:00Z', 'missing'),
    round(3, 'e', '2026-12-01T10:00:00Z', 'invalid'),
  ]);

  it('is absent when every round has a valid result', () => {
    expect(
      hasIncompleteAiReviewData(change(1, '2026-12-02T00:00:00Z'), byChange),
    ).toBe(false);
  });

  it('is present when one round has a missing result block', () => {
    expect(
      hasIncompleteAiReviewData(change(2, '2026-12-02T00:00:00Z'), byChange),
    ).toBe(true);
  });

  it('is present when one round has an invalid result block', () => {
    expect(
      hasIncompleteAiReviewData(change(3, '2026-12-02T00:00:00Z'), byChange),
    ).toBe(true);
  });

  it('is absent for a change without a round', () => {
    expect(
      hasIncompleteAiReviewData(change(4, '2026-12-02T00:00:00Z'), byChange),
    ).toBe(false);
  });

  it('is absent for a bot change, even with an invalid round (FR-021)', () => {
    expect(
      hasIncompleteAiReviewData(
        change(3, '2026-12-02T00:00:00Z', 'bot'),
        byChange,
      ),
    ).toBe(false);
  });
});

describe('escaped finding (data-model.md "Derived values", research.md R18)', () => {
  const byChange = aiReviewRoundsByChange([
    round(1, 'a', '2026-12-01T10:00:00Z'),
    round(1, 'b', '2026-12-01T12:00:00Z', 'invalid'),
  ]);

  it('is a human finding raised on a reviewed commit after its first AI review', () => {
    expect(
      isEscapedFinding(humanFinding(1, 'a', '2026-12-01T10:30:00Z'), byChange),
    ).toBe(true);
  });

  it('stays escaped when a later round reviews a newer commit', () => {
    const withNewer = aiReviewRoundsByChange([
      round(1, 'a', '2026-12-01T10:00:00Z'),
      round(1, 'c', '2026-12-01T14:00:00Z'),
    ]);

    expect(
      isEscapedFinding(humanFinding(1, 'a', '2026-12-01T10:30:00Z'), withNewer),
    ).toBe(true);
  });

  it('does not depend on the status of the round', () => {
    expect(
      isEscapedFinding(humanFinding(1, 'b', '2026-12-01T12:30:00Z'), byChange),
    ).toBe(true);
  });

  it('is not a human finding raised before the first AI review of its commit', () => {
    expect(
      isEscapedFinding(humanFinding(1, 'b', '2026-12-01T11:00:00Z'), byChange),
    ).toBe(false);
  });

  it('is not a human finding raised at the same time as the first AI review', () => {
    expect(
      isEscapedFinding(humanFinding(1, 'a', '2026-12-01T10:00:00Z'), byChange),
    ).toBe(false);
  });

  it('is not a human finding on a commit without an AI review round', () => {
    expect(
      isEscapedFinding(humanFinding(1, 'z', '2026-12-02T00:00:00Z'), byChange),
    ).toBe(false);
  });

  it('is not a human finding whose commit GitHub no longer reports', () => {
    expect(
      isEscapedFinding(humanFinding(1, null, '2026-12-02T00:00:00Z'), byChange),
    ).toBe(false);
  });

  it('is not a human finding on another change with the same commit', () => {
    expect(
      isEscapedFinding(humanFinding(2, 'a', '2026-12-01T10:30:00Z'), byChange),
    ).toBe(false);
  });

  it('is never an AI finding', () => {
    const aiFinding: ReviewFindingFact = {
      prNumber: 1,
      source: 'ai',
      commitSha: 'a',
      severity: 'high',
      attachedToLine: true,
      raisedAt: new Date('2026-12-01T10:30:00Z'),
    };

    expect(isEscapedFinding(aiFinding, byChange)).toBe(false);
  });
});

describe('observation period (data-model.md "Derived values", research.md R10)', () => {
  const merged = change(1, '2026-12-01T09:30:00Z');

  it('ends 14 days after the merge', () => {
    expect(observationEnd(merged)).toEqual(new Date('2026-12-15T09:30:00Z'));
  });

  it('keeps a change under observation while its end is later than asOf', () => {
    expect(isUnderObservation(merged, new Date('2026-12-15T09:29:59Z'))).toBe(
      true,
    );
  });

  it('has ended when asOf is the end of the period or later', () => {
    expect(isUnderObservation(merged, new Date('2026-12-15T09:30:00Z'))).toBe(
      false,
    );
    expect(isUnderObservation(merged, new Date('2026-12-16T00:00:00Z'))).toBe(
      false,
    );
  });
});

describe('change followed by a fix (data-model.md "Derived values")', () => {
  const fixed = change(1, '2026-12-01T00:00:00Z');

  it('is a change that another change fixes with a Fixes-change line within 14 days', () => {
    const changes = [fixed, change(2, '2026-12-05T00:00:00Z')];

    const numbers = fixedChangeNumbers(changes, [link(2, 1)]);

    expect(isFollowedByFix(fixed, numbers)).toBe(true);
    expect(isFollowedByFix(changes[1], numbers)).toBe(false);
  });

  it('is a change that another change reverts within 14 days', () => {
    const changes = [fixed, change(2, '2026-12-02T00:00:00Z')];

    expect(fixedChangeNumbers(changes, [link(2, 1, 'revert')])).toEqual(
      new Set([1]),
    );
  });

  it('counts a fix merged exactly 14 days after the merge', () => {
    const changes = [fixed, change(2, '2026-12-15T00:00:00Z')];

    expect(fixedChangeNumbers(changes, [link(2, 1)])).toEqual(new Set([1]));
  });

  it('does not count a fix merged later than 14 days after the merge', () => {
    const changes = [fixed, change(2, '2026-12-15T00:00:01Z')];

    expect(fixedChangeNumbers(changes, [link(2, 1)]).size).toBe(0);
  });

  it('does not count a linking change merged before the change', () => {
    const changes = [fixed, change(2, '2026-11-30T00:00:00Z')];

    expect(fixedChangeNumbers(changes, [link(2, 1)]).size).toBe(0);
  });

  it('does not count a link whose fixing change is not stored', () => {
    expect(fixedChangeNumbers([fixed], [link(2, 1)]).size).toBe(0);
  });

  it('does not count a link whose fixed change is not stored', () => {
    const changes = [change(2, '2026-12-05T00:00:00Z')];

    expect(fixedChangeNumbers(changes, [link(2, 1)]).size).toBe(0);
  });

  it('ignores a link from a change to itself', () => {
    expect(fixedChangeNumbers([fixed], [link(1, 1)]).size).toBe(0);
  });

  it('is counted once when several changes fix it', () => {
    const changes = [
      fixed,
      change(2, '2026-12-02T00:00:00Z'),
      change(3, '2026-12-03T00:00:00Z'),
    ];

    expect(
      fixedChangeNumbers(changes, [link(2, 1), link(3, 1, 'revert')]),
    ).toEqual(new Set([1]));
  });
});
