import { describe, expect, it } from 'vitest';
import {
  MAX_RESULT_BLOCK_JSON_BYTES,
  parseAiReviewResult,
} from './ai-review-result.parser';

/** Wraps a JSON text in a result block inside a review body. */
function body(json: string): string {
  return `**AI review**: 2 findings.\n\n<!-- ai-review-result: ${json} -->\n`;
}

describe('parseAiReviewResult', () => {
  it('returns the severity and line attachment of each finding of a valid block, in order', () => {
    const result = parseAiReviewResult(
      body(
        JSON.stringify({
          schemaVersion: 1,
          findings: [
            {
              title: 'Session cookie is missing the Secure attribute',
              severity: 'high',
              path: 'apps/api/src/auth/session.ts',
              line: 42,
            },
            {
              title: 'No test covers the empty-window case',
              severity: 'medium',
            },
            { title: 'Unclear name', path: 'apps/api/src/main.ts' },
          ],
        }),
      ),
    );

    expect(result).toEqual({
      status: 'valid',
      findings: [
        { severity: 'high', attachedToLine: true },
        { severity: 'medium', attachedToLine: false },
        { severity: null, attachedToLine: false },
      ],
    });
  });

  it('returns no title or path of a finding', () => {
    const result = parseAiReviewResult(
      body(
        JSON.stringify({
          schemaVersion: 1,
          findings: [
            { title: 'Secret title', path: 'secret/path.ts', line: 1 },
          ],
        }),
      ),
    );

    expect(JSON.stringify(result)).not.toContain('Secret title');
    expect(JSON.stringify(result)).not.toContain('secret/path.ts');
  });

  it('accepts a block with no findings', () => {
    expect(
      parseAiReviewResult(
        '<!-- ai-review-result: {"schemaVersion":1,"findings":[]} -->',
      ),
    ).toEqual({ status: 'valid', findings: [] });
  });

  it('accepts JSON over several lines, no whitespace after <!--, and unknown fields', () => {
    const result = parseAiReviewResult(
      '<!--ai-review-result: {\n  "schemaVersion": 1,\n  "model": "x",\n  "findings": [\n    { "title": "A", "severity": "low", "extra": true }\n  ]\n} -->',
    );

    expect(result).toEqual({
      status: 'valid',
      findings: [{ severity: 'low', attachedToLine: false }],
    });
  });

  it('reads > written as the JSON escape \\u003e inside a string', () => {
    const result = parseAiReviewResult(
      body(
        '{"schemaVersion":1,"findings":[{"title":"a --\\u003e b","severity":"low"}]}',
      ),
    );

    expect(result.status).toBe('valid');
  });

  it.each([
    ['an empty body', ''],
    ['a null body', null],
    ['an undefined body', undefined],
    ['a body without a block', 'Looks good to me.'],
    [
      'a block with another marker',
      '<!-- ai-review: {"schemaVersion":1,"findings":[]} -->',
    ],
  ])('returns missing for %s', (_name, text) => {
    expect(parseAiReviewResult(text)).toEqual({ status: 'missing' });
  });

  it('returns missing for more than one block, even if both are valid', () => {
    const block =
      '<!-- ai-review-result: {"schemaVersion":1,"findings":[]} -->';

    expect(parseAiReviewResult(`${block}\n${block}`)).toEqual({
      status: 'missing',
    });
  });

  it('returns missing for a second block that starts inside the JSON of the first', () => {
    expect(
      parseAiReviewResult(
        '<!-- ai-review-result: {"schemaVersion":1,"findings":[], "x":"<!-- ai-review-result: "} -->',
      ),
    ).toEqual({ status: 'missing' });
  });

  it.each([
    ['JSON that does not parse', body('{"schemaVersion":1,"findings":[')],
    ['an empty JSON text', body('')],
    ['JSON that is not an object', body('[]')],
    ['an unknown schema version', body('{"schemaVersion":2,"findings":[]}')],
    ['missing findings', body('{"schemaVersion":1}')],
    [
      'an unknown severity',
      body(
        '{"schemaVersion":1,"findings":[{"title":"A","severity":"critical"}]}',
      ),
    ],
    ['an empty title', body('{"schemaVersion":1,"findings":[{"title":""}]}')],
    [
      'a line without a path',
      body('{"schemaVersion":1,"findings":[{"title":"A","line":3}]}'),
    ],
    [
      'a line below 1',
      body(
        '{"schemaVersion":1,"findings":[{"title":"A","path":"a.ts","line":0}]}',
      ),
    ],
    [
      'a block without a closing -->',
      '<!-- ai-review-result: {"schemaVersion":1,"findings":[]}',
    ],
    [
      'a --> inside a JSON string',
      body('{"schemaVersion":1,"findings":[{"title":"a --> b"}]}'),
    ],
  ])('returns invalid for %s', (_name, text) => {
    expect(parseAiReviewResult(text)).toEqual({ status: 'invalid' });
  });

  it('returns invalid for more than 200 findings', () => {
    const findings = Array.from({ length: 201 }, () => ({ title: 'A' }));

    expect(
      parseAiReviewResult(body(JSON.stringify({ schemaVersion: 1, findings }))),
    ).toEqual({ status: 'invalid' });
  });

  it('accepts JSON of exactly the size limit and rejects one byte more', () => {
    const prefix = '{"schemaVersion":1,"findings":[],"pad":"';
    const suffix = '"}';
    const json = (size: number): string =>
      `${prefix}${'x'.repeat(size - prefix.length - suffix.length)}${suffix}`;
    const atLimit = json(MAX_RESULT_BLOCK_JSON_BYTES);
    const overLimit = json(MAX_RESULT_BLOCK_JSON_BYTES + 1);

    expect(Buffer.byteLength(atLimit, 'utf8')).toBe(
      MAX_RESULT_BLOCK_JSON_BYTES,
    );
    expect(
      parseAiReviewResult(`<!-- ai-review-result:${atLimit}-->`).status,
    ).toBe('valid');
    expect(
      parseAiReviewResult(`<!-- ai-review-result:${overLimit}-->`),
    ).toEqual({
      status: 'invalid',
    });
  });

  it('measures the size limit in bytes of UTF-8, not in characters', () => {
    const prefix = '{"schemaVersion":1,"findings":[],"pad":"';
    const suffix = '"}';
    // "é" is one character and two bytes of UTF-8.
    const characters =
      MAX_RESULT_BLOCK_JSON_BYTES - prefix.length - suffix.length;
    const json = `${prefix}${'é'.repeat(characters)}${suffix}`;

    expect(json.length).toBe(MAX_RESULT_BLOCK_JSON_BYTES);
    expect(parseAiReviewResult(`<!-- ai-review-result:${json}-->`)).toEqual({
      status: 'invalid',
    });
  });
});
