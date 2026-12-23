import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_MARKER_TEXT_LENGTH,
  parseDescription,
  parseDescriptionReverts,
  parseFixesChange,
  parseSpecRefs,
  prepareDescription,
} from './description.parser';

const REPOSITORY = 'acme/delivery';

describe('prepareDescription', () => {
  it('returns an empty text for a missing description', () => {
    expect(prepareDescription(null)).toBe('');
    expect(prepareDescription(undefined)).toBe('');
    expect(prepareDescription('')).toBe('');
  });

  it('removes HTML comments, also over several lines', () => {
    expect(
      prepareDescription(
        'Implements 001/US1.\n<!-- Example: 001/FR-003\nFixes-change: #12 -->\nDone.<!--x-->',
      ),
    ).toBe('Implements 001/US1.\n\nDone.');
  });

  it('removes comments in one pass, as GitHub renders them', () => {
    expect(prepareDescription('<!<!-- x -->-- 001/US<!-- -->1 -->')).toBe(
      '<!-- 001/US1 -->',
    );
  });

  it('leaves an unclosed HTML comment in the text', () => {
    expect(prepareDescription('Before <!-- Fixes-change: #12')).toBe(
      'Before <!-- Fixes-change: #12',
    );
  });

  it('leaves many unclosed HTML comments in the text', () => {
    const body = `${'<!--'.repeat(20_000)} 001/US1`;

    expect(prepareDescription(body)).toBe(body);
  });

  it('removes the comments before the first unclosed one and keeps the rest', () => {
    expect(prepareDescription('a<!-- x -->b<!--<!-- y -->c<!--<!--d<!--')).toBe(
      'abc<!--<!--d<!--',
    );
  });

  it('gives the result of the comment pattern for every text of comment characters', () => {
    // Every text of up to 7 of these characters. The pattern is the rule that
    // the TSDoc describes; the expected text is what lies outside its matches.
    const pattern = /<!--[\s\S]*?-->/g;
    const outsideMatches = (text: string): string => {
      let outside = '';
      let position = 0;
      for (const match of text.matchAll(pattern)) {
        outside += text.slice(position, match.index);
        position = match.index + match[0].length;
      }
      return outside + text.slice(position);
    };
    const alphabet = ['<', '!', '-', '>', 'a'];
    let texts = [''];
    for (let length = 1; length <= 7; length++) {
      texts = texts.flatMap((text) => alphabet.map((char) => text + char));
      for (const text of texts) {
        expect(prepareDescription(text)).toBe(outsideMatches(text));
      }
    }
  });

  it('cuts the description at the length limit before removing comments', () => {
    // Removing the comment first would move 001/US1 into the limit.
    const body = `<!--${'b'.repeat(MAX_MARKER_TEXT_LENGTH)}-->001/US1`;

    expect(prepareDescription(body)).toBe(
      `<!--${'b'.repeat(MAX_MARKER_TEXT_LENGTH - 4)}`,
    );
  });
});

describe('parseSpecRefs', () => {
  it('returns every form of spec ID in order of first appearance, without duplicates', () => {
    expect(
      parseSpecRefs(
        'Implements 001/US2, 001/FR-003 and 001/US1-AS3 (SC: 002/SC-008). Again 001/US2.',
      ),
    ).toEqual(['001/US2', '001/FR-003', '001/US1-AS3', '002/SC-008']);
  });

  it('matches case-sensitively', () => {
    expect(parseSpecRefs('001/us1 001/fr-003 001/Sc-001')).toEqual([]);
  });

  it('ignores IDs without a word boundary or with the wrong number of digits', () => {
    expect(
      parseSpecRefs('x001/US1 01/US1 001/FR-03 001/FR-0031 001/US1x 001/US'),
    ).toEqual([]);
  });

  it('returns nothing for a text without references', () => {
    expect(parseSpecRefs('')).toEqual([]);
  });

  it('ignores the ID of a phase review finding (ADR-0008)', () => {
    // ADR-0008, "Consequences": the ID of a finding starts like a spec ID,
    // and a change of the pattern must keep it from matching.
    expect(parseSpecRefs('Fixes 001/PH5-12.')).toEqual([]);
    expect(parseSpecRefs('Fixes 001/PH5-12 and restores 001/US3.')).toEqual([
      '001/US3',
    ]);
  });
});

describe('parseFixesChange', () => {
  it('matches a line that started with a comment', () => {
    expect(
      parseFixesChange(prepareDescription('<!-- x -->Fixes-change: #12')),
    ).toEqual([12]);
  });

  it('returns the number of each Fixes-change line, without duplicates', () => {
    expect(
      parseFixesChange(
        'Summary\nFixes-change: #12\nfixes-change:#7  \r\nFIXES-CHANGE:\t#12\rFixes-change: #30',
      ),
    ).toEqual([12, 7, 30]);
  });

  it('ignores the empty line of the template and lines with other text', () => {
    expect(
      parseFixesChange(
        [
          'Fixes-change:',
          'Fixes-change: ',
          'Fixes-change: 12',
          'Fixes-change: #12 and #13',
          ' Fixes-change: #14',
          'See Fixes-change: #15',
          'Fixes-change: #16x',
          'Fixes-change: #0',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('does not join a marker with the number on the next line', () => {
    expect(parseFixesChange('Fixes-change:\n#12')).toEqual([]);
  });

  it('ignores a number larger than a pull request number can be', () => {
    expect(
      parseFixesChange('Fixes-change: #2147483647\nFixes-change: #2147483648'),
    ).toEqual([2_147_483_647]);
    expect(
      parseDescriptionReverts('Reverts acme/demo#2147483648', 'acme/demo'),
    ).toEqual([]);
  });
});

describe('parseDescriptionReverts', () => {
  it('returns the pull requests reverted in the tracked repository', () => {
    expect(
      parseDescriptionReverts(
        'Reverts acme/delivery#41\n\nAlso reverts ACME/Delivery#42. Reverts acme/delivery#41',
        REPOSITORY,
      ),
    ).toEqual([41, 42]);
  });

  it('ignores reverts in other repositories and lookalike names', () => {
    expect(
      parseDescriptionReverts(
        'Reverts other/delivery#1 Reverts acme/delivery-x#2 Reverts xacme/delivery#3 Reverts acme/deliveryx#4',
        REPOSITORY,
      ),
    ).toEqual([]);
  });

  it('treats the characters of the repository name literally', () => {
    expect(parseDescriptionReverts('Reverts acme/aXb#5', 'acme/a.b')).toEqual(
      [],
    );
    expect(parseDescriptionReverts('Reverts acme/a.b#5', 'acme/a.b')).toEqual([
      5,
    ]);
  });

  it('ignores text that is not the revert text', () => {
    expect(
      parseDescriptionReverts(
        'Reverts acme/delivery #1 Reverts\nacme/delivery#2 Revertsacme/delivery#3 Reverts acme/delivery#4a Reverts acme/delivery#0',
        REPOSITORY,
      ),
    ).toEqual([]);
  });
});

describe('parseDescription', () => {
  it('returns the spec references and the fix links of a description', () => {
    const body = [
      'Implements 001/US3 and 001/FR-017.',
      '',
      'Fixes-change: #12',
      'Reverts acme/delivery#40',
    ].join('\n');

    expect(parseDescription(body, REPOSITORY)).toEqual({
      specRefs: ['001/US3', '001/FR-017'],
      fixLinks: [
        { fixedPrNumber: 12, kind: 'fixes_change' },
        { fixedPrNumber: 40, kind: 'revert' },
      ],
    });
  });

  it('keeps a Fixes-change line and a revert of the same pull request as two links', () => {
    expect(
      parseDescription('Reverts acme/delivery#9\nFixes-change: #9', REPOSITORY)
        .fixLinks,
    ).toEqual([
      { fixedPrNumber: 9, kind: 'fixes_change' },
      { fixedPrNumber: 9, kind: 'revert' },
    ]);
  });

  it('counts no marker inside the comments of the pull request template', () => {
    const body = [
      '## Spec IDs',
      '<!-- Name the spec IDs, for example 001/US1 or 001/FR-003. -->',
      '',
      '## Follow-up fix',
      '<!-- If this fixes a merged change, for example:',
      'Fixes-change: #12',
      'Reverts acme/delivery#12 -->',
      'Fixes-change:',
    ].join('\n');

    expect(parseDescription(body, REPOSITORY)).toEqual({
      specRefs: [],
      fixLinks: [],
    });
  });

  it('counts no marker in the pull request template of the repository', () => {
    const template = readFileSync(
      new URL(
        '../../../../../.github/pull_request_template.md',
        import.meta.url,
      ),
      'utf8',
    );

    expect(template).toMatch(/^Fixes-change:\s*$/m);
    // The examples are markers; only the comments around them keep them out.
    expect(parseSpecRefs(template)).not.toEqual([]);
    expect(parseFixesChange(template)).not.toEqual([]);
    expect(parseDescription(template, REPOSITORY)).toEqual({
      specRefs: [],
      fixLinks: [],
    });
  });

  it('ignores markers after the length limit', () => {
    const body = `${'a'.repeat(MAX_MARKER_TEXT_LENGTH)}\n001/US1\nFixes-change: #3`;

    expect(parseDescription(body, REPOSITORY)).toEqual({
      specRefs: [],
      fixLinks: [],
    });
  });

  it('returns nothing for a missing description', () => {
    expect(parseDescription(null, REPOSITORY)).toEqual({
      specRefs: [],
      fixLinks: [],
    });
  });
});
