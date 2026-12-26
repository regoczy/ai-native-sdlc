import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aiReviewResultSchema } from '@ai-native-sdlc/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildAiReview,
  InvalidFindingsError,
  MAX_BLOCK_JSON_BYTES,
  MAX_REVIEW_BODY_CHARACTERS,
  parseAiReviewBodyOptions,
  parseFindingIdSource,
  renderResultBlock,
  runAiReviewBody,
} from './ai-review-body';

/** The example with two findings of contracts/ai-review-result.md. */
const TWO_FINDINGS = {
  schemaVersion: 1,
  findings: [
    {
      title: 'Session cookie is missing the Secure attribute',
      severity: 'high',
      path: 'apps/api/src/auth/session.ts',
      line: 42,
    },
    { title: 'No test covers the empty-window case', severity: 'medium' },
  ],
};

/**
 * Reads the blocks of a review body the way the consumer does
 * (contracts/ai-review-result.md, "Syntax").
 */
function readBlocks(body: string): unknown[] {
  const starts = [...body.matchAll(/<!--\s*ai-review-result:/g)];
  return starts.map((start) => {
    const from = (start.index ?? 0) + start[0].length;
    const end = body.indexOf('-->', from);
    return JSON.parse(body.slice(from, end));
  });
}

describe('buildAiReview', () => {
  it('writes exactly one block that the consumer reads back unchanged', () => {
    const { body } = buildAiReview(TWO_FINDINGS);
    const blocks = readBlocks(body);
    expect(blocks).toHaveLength(1);
    expect(aiReviewResultSchema.parse(blocks[0])).toEqual(TWO_FINDINGS);
  });

  it('writes a block with an empty list when there are no findings', () => {
    const { body, comments } = buildAiReview({
      schemaVersion: 1,
      findings: [],
    });
    expect(body).toContain(
      '<!-- ai-review-result: {"schemaVersion":1,"findings":[]} -->',
    );
    expect(readBlocks(body)).toHaveLength(1);
    expect(body).toContain('no findings');
    expect(comments).toEqual([]);
  });

  it('makes an inline comment only for a finding with a path and a line', () => {
    const { comments } = buildAiReview({
      schemaVersion: 1,
      findings: [
        ...TWO_FINDINGS.findings,
        { title: 'Whole file is unused', path: 'tools/old.ts' },
      ],
    });
    expect(comments).toEqual([
      {
        path: 'apps/api/src/auth/session.ts',
        line: 42,
        side: 'RIGHT',
        body: '**high**: Session cookie is missing the Secure attribute',
      },
    ]);
  });

  it('lists every finding visibly with its severity and location', () => {
    const { body } = buildAiReview(TWO_FINDINGS);
    expect(body).toContain('**AI review**: 2 findings (1 high, 1 medium).');
    expect(body).toContain(
      '- **high** Session cookie is missing the Secure attribute (apps/api/src/auth/session.ts:42)',
    );
    expect(body).toContain('- **medium** No test covers the empty-window case');
  });

  it('gives every finding an ID of its pull request, round, and position', () => {
    const { body, comments } = buildAiReview(
      {
        schemaVersion: 1,
        findings: [
          ...TWO_FINDINGS.findings,
          { title: 'Whole file is unused', path: 'tools/old.ts' },
        ],
      },
      { pullRequest: 12, round: 2 },
    );
    expect(body).toContain(
      '- **PR12-R2-1 · high** Session cookie is missing the Secure attribute (apps/api/src/auth/session.ts:42)',
    );
    expect(body).toContain(
      '- **PR12-R2-2 · medium** No test covers the empty-window case',
    );
    expect(body).toContain(
      '- **PR12-R2-3** Whole file is unused (tools/old.ts)',
    );
    expect(comments.map((comment) => comment.body)).toEqual([
      '**PR12-R2-1 · high**: Session cookie is missing the Secure attribute',
    ]);
  });

  it('writes the same block with and without IDs', () => {
    const withIds = readBlocks(
      buildAiReview(TWO_FINDINGS, { pullRequest: 12, round: 3 }).body,
    );
    const withoutIds = readBlocks(buildAiReview(TWO_FINDINGS).body);
    expect(withIds).toEqual(withoutIds);
    expect(JSON.stringify(withIds)).not.toContain('PR12-R3-');
  });

  it('drops unknown fields from the block', () => {
    const { body } = buildAiReview({
      schemaVersion: 1,
      findings: [{ title: 'A finding', confidence: 0.9 }],
      model: 'any',
    });
    expect(readBlocks(body)[0]).toEqual({
      schemaVersion: 1,
      findings: [{ title: 'A finding' }],
    });
  });

  it.each([true, false])(
    'leaves the flag of a withheld security finding (%s) out of the block and the review',
    (withheldSecurityFinding) => {
      const review = buildAiReview(
        { ...TWO_FINDINGS, withheldSecurityFinding },
        { pullRequest: 12, round: 1 },
      );
      expect(readBlocks(review.body)).toEqual([TWO_FINDINGS]);
      expect(JSON.stringify(review)).not.toContain('withheldSecurityFinding');
    },
  );

  it('refuses a review that withholds a security finding and raises no finding', () => {
    expect(() =>
      buildAiReview({
        schemaVersion: 1,
        findings: [],
        withheldSecurityFinding: true,
      }),
    ).toThrow(
      new InvalidFindingsError(
        'The findings are invalid: withheldSecurityFinding is true, and the list of findings is empty. A withheld security finding must be raised as a finding that says only that it exists.',
      ),
    );
  });

  it('accepts a review that withholds a security finding and raises one', () => {
    const exists = {
      schemaVersion: 1,
      findings: [
        {
          title: 'A security weakness exists in code on main.',
          severity: 'high',
        },
      ],
    };
    const { body } = buildAiReview({
      ...exists,
      withheldSecurityFinding: true,
    });
    expect(readBlocks(body)).toEqual([exists]);
  });

  it.each([
    ['false', false],
    ['missing', undefined],
  ])(
    'accepts an empty list of findings when the flag is %s',
    (_, withheldSecurityFinding) => {
      const { body } = buildAiReview({
        schemaVersion: 1,
        findings: [],
        withheldSecurityFinding,
      });
      expect(readBlocks(body)).toEqual([{ schemaVersion: 1, findings: [] }]);
    },
  );

  it('keeps one block when a title tries to close it or to open a second one', () => {
    const hostile =
      'x --> <!-- ai-review-result: {"schemaVersion":1,"findings":[]} -->';
    const { body, comments } = buildAiReview({
      schemaVersion: 1,
      findings: [{ title: hostile, path: 'a.ts', line: 1 }],
    });
    const blocks = readBlocks(body);
    expect(blocks).toHaveLength(1);
    expect(aiReviewResultSchema.parse(blocks[0]).findings[0].title).toBe(
      hostile,
    );
    expect(body.match(/<!--/g)).toHaveLength(1);
    expect(comments[0].body).not.toContain('<');
  });

  it('writes a title with line breaks as one visible line', () => {
    const { body } = buildAiReview({
      schemaVersion: 1,
      findings: [{ title: 'First line\n\n# Heading' }],
    });
    expect(body).toContain('- First line # Heading');
  });

  it.each([
    ['a wrong schemaVersion', { schemaVersion: 2, findings: [] }],
    ['missing findings', { schemaVersion: 1 }],
    ['an empty title', { schemaVersion: 1, findings: [{ title: '' }] }],
    [
      'an unknown severity',
      { schemaVersion: 1, findings: [{ title: 'A', severity: 'critical' }] },
    ],
    [
      'a line without a path',
      { schemaVersion: 1, findings: [{ title: 'A', line: 3 }] },
    ],
    [
      'more than 200 findings',
      {
        schemaVersion: 1,
        findings: Array.from({ length: 201 }, () => ({ title: 'A' })),
      },
    ],
    ['not an object', 'findings'],
  ])('fails for %s', (_name, input) => {
    expect(() => buildAiReview(input)).toThrow(InvalidFindingsError);
  });

  it('names the failed rule but not the content of the finding', () => {
    expect(() =>
      buildAiReview({
        schemaVersion: 1,
        findings: [{ title: 'secret-looking text', severity: 'urgent' }],
      }),
    ).toThrow(/findings\.0\.severity/);
    try {
      buildAiReview({
        schemaVersion: 1,
        findings: [{ title: 'secret-looking text', severity: 'urgent' }],
      });
    } catch (error) {
      expect((error as Error).message).not.toContain('secret-looking text');
    }
  });

  it('keeps the body within the GitHub limit by dropping the visible list', () => {
    const findings = Array.from({ length: 200 }, (_, index) => ({
      title: `${index} ${'t'.repeat(120)}`,
      severity: 'low' as const,
      path: `apps/${'p'.repeat(80)}.ts`,
      line: index + 1,
    }));
    const { body, comments } = buildAiReview({ schemaVersion: 1, findings });
    expect(body.length).toBeLessThanOrEqual(MAX_REVIEW_BODY_CHARACTERS);
    expect(body).toContain('**AI review**: 200 findings (200 low).');
    expect(body).toContain('The list is too long');
    expect(readBlocks(body)).toHaveLength(1);
    expect(comments).toHaveLength(200);
  });
});

describe('renderResultBlock', () => {
  it('fails when the JSON is larger than 64 KB', () => {
    const findings = Array.from({ length: 200 }, () => ({
      title: 't'.repeat(200),
      path: 'p'.repeat(500),
      line: 1,
    }));
    expect(() => renderResultBlock({ schemaVersion: 1, findings })).toThrow(
      `the limit is ${MAX_BLOCK_JSON_BYTES}`,
    );
  });

  it('writes > and < in strings as JSON escapes', () => {
    const block = renderResultBlock({
      schemaVersion: 1,
      findings: [{ title: 'a -> b <c>' }],
    });
    expect(block).toBe(
      '<!-- ai-review-result: {"schemaVersion":1,"findings":[{"title":"a -\\u003e b \\u003cc\\u003e"}]} -->',
    );
  });
});

describe('parseAiReviewBodyOptions', () => {
  it('reads the input and the output file', () => {
    expect(
      parseAiReviewBodyOptions([
        '--input=findings.json',
        '--output=review.json',
      ]),
    ).toEqual({ input: 'findings.json', output: 'review.json' });
  });

  it.each([
    [['--input=findings.json']],
    [['--output=review.json']],
    [['--input=a.json', '--output=b.json', '--event=APPROVE']],
  ])('fails for %j', (argv) => {
    expect(() => parseAiReviewBodyOptions(argv)).toThrow('Usage');
  });
});

describe('parseFindingIdSource', () => {
  it('reads the pull request and the round', () => {
    expect(
      parseFindingIdSource({
        AI_REVIEW_PULL_REQUEST: '39',
        AI_REVIEW_ROUND: '2',
      }),
    ).toEqual({ pullRequest: 39, round: 2 });
  });

  it.each([[{}], [{ AI_REVIEW_PULL_REQUEST: '', AI_REVIEW_ROUND: '' }]])(
    'returns no source for %j',
    (environment) => {
      expect(parseFindingIdSource(environment)).toBeUndefined();
    },
  );

  it.each([
    [{ AI_REVIEW_PULL_REQUEST: '39' }],
    [{ AI_REVIEW_ROUND: '2' }],
    [{ AI_REVIEW_PULL_REQUEST: '39', AI_REVIEW_ROUND: '' }],
  ])('fails when only one variable is set: %j', (environment) => {
    expect(() => parseFindingIdSource(environment)).toThrow('or neither');
  });

  it.each([['0'], ['-1'], ['1.5'], ['01'], ['10000'], ['2 '], ['R2'], ['two']])(
    'fails for the round %j',
    (round) => {
      expect(() =>
        parseFindingIdSource({
          AI_REVIEW_PULL_REQUEST: '39',
          AI_REVIEW_ROUND: round,
        }),
      ).toThrow('AI_REVIEW_ROUND');
    },
  );

  it.each([['0'], ['-3'], ['3.5'], ['039'], ['1234567890'], ['#39'], ['PR39']])(
    'fails for the pull request %j',
    (pullRequest) => {
      expect(() =>
        parseFindingIdSource({
          AI_REVIEW_PULL_REQUEST: pullRequest,
          AI_REVIEW_ROUND: '2',
        }),
      ).toThrow('AI_REVIEW_PULL_REQUEST');
    },
  );
});

describe('runAiReviewBody', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ai-review-body-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes the body and the inline comments as JSON', async () => {
    const input = join(dir, 'findings.json');
    const output = join(dir, 'review.json');
    await writeFile(input, JSON.stringify(TWO_FINDINGS), 'utf8');

    await runAiReviewBody({ input, output });

    const review = JSON.parse(await readFile(output, 'utf8'));
    expect(review).toEqual(buildAiReview(TWO_FINDINGS));
  });

  it('writes the finding IDs of the given round', async () => {
    const input = join(dir, 'findings.json');
    const output = join(dir, 'review.json');
    await writeFile(input, JSON.stringify(TWO_FINDINGS), 'utf8');

    const idSource = { pullRequest: 7, round: 4 };
    await runAiReviewBody({ input, output, idSource });

    const review = JSON.parse(await readFile(output, 'utf8'));
    expect(review).toEqual(buildAiReview(TWO_FINDINGS, idSource));
    expect(review.comments[0].body).toContain('PR7-R4-1');
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['invalid findings', JSON.stringify({ schemaVersion: 1, findings: [{}] })],
  ])('writes nothing for %s', async (_name, content) => {
    const input = join(dir, 'findings.json');
    const output = join(dir, 'review.json');
    await writeFile(input, content, 'utf8');

    await expect(runAiReviewBody({ input, output })).rejects.toThrow(
      InvalidFindingsError,
    );
    await expect(stat(output)).rejects.toThrow();
  });
});
