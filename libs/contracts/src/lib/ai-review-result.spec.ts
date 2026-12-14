import { describe, expect, it } from 'vitest';
import { aiReviewResultSchema } from './ai-review-result';

/** The JSON of the first example of contracts/ai-review-result.md. */
const twoFindings = {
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

/** The JSON of the second example of contracts/ai-review-result.md. */
const noFindings = { schemaVersion: 1, findings: [] };

const finding = (overrides: Record<string, unknown>): unknown => ({
  schemaVersion: 1,
  findings: [{ title: 'A finding', ...overrides }],
});

describe('aiReviewResultSchema', () => {
  describe('valid cases', () => {
    it('accepts the example with two findings', () => {
      expect(aiReviewResultSchema.parse(twoFindings)).toEqual(twoFindings);
    });

    it('accepts the example without findings', () => {
      expect(aiReviewResultSchema.parse(noFindings)).toEqual(noFindings);
    });

    it('accepts the example JSON as written in the block, with > escaped', () => {
      const json =
        '{"schemaVersion":1,"findings":[{"title":"a \\u003e b","severity":"low"}]}';
      expect(aiReviewResultSchema.parse(JSON.parse(json))).toEqual({
        schemaVersion: 1,
        findings: [{ title: 'a > b', severity: 'low' }],
      });
    });

    it('accepts a finding with path and no line', () => {
      expect(
        aiReviewResultSchema.safeParse(finding({ path: 'a.ts' })).success,
      ).toBe(true);
    });

    it('accepts the limits: 200 findings, 200-character title, 500-character path', () => {
      const result = {
        schemaVersion: 1,
        findings: Array.from({ length: 200 }, () => ({
          title: 't'.repeat(200),
          path: 'p'.repeat(500),
          line: 1,
        })),
      };
      expect(aiReviewResultSchema.safeParse(result).success).toBe(true);
    });

    it('strips unknown fields', () => {
      const parsed = aiReviewResultSchema.parse({
        schemaVersion: 1,
        extra: true,
        findings: [{ title: 'A finding', body: 'not stored' }],
      });
      expect(parsed).toEqual({
        schemaVersion: 1,
        findings: [{ title: 'A finding' }],
      });
    });
  });

  describe('invalid cases', () => {
    it.each([
      ['schemaVersion is missing', { findings: [] }],
      ['schemaVersion is not 1', { schemaVersion: 2, findings: [] }],
      ['schemaVersion is a string', { schemaVersion: '1', findings: [] }],
      ['findings is missing', { schemaVersion: 1 }],
      ['findings is not an array', { schemaVersion: 1, findings: {} }],
      [
        'findings has more than 200 entries',
        {
          schemaVersion: 1,
          findings: Array.from({ length: 201 }, () => ({ title: 't' })),
        },
      ],
      ['title is missing', finding({ title: undefined })],
      ['title is empty', finding({ title: '' })],
      [
        'title is longer than 200 characters',
        finding({ title: 't'.repeat(201) }),
      ],
      [
        'severity is not high, medium, or low',
        finding({ severity: 'critical' }),
      ],
      [
        'path is longer than 500 characters',
        finding({ path: 'p'.repeat(501) }),
      ],
      ['line is 0', finding({ path: 'a.ts', line: 0 })],
      ['line is not an integer', finding({ path: 'a.ts', line: 1.5 })],
      ['line is given without path', finding({ line: 3 })],
      ['the document is not an object', []],
    ])('rejects a block where %s', (_rule, input) => {
      expect(aiReviewResultSchema.safeParse(input).success).toBe(false);
    });
  });
});
