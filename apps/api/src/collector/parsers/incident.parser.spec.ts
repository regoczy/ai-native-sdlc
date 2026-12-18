import { describe, expect, it } from 'vitest';
import { MAX_MARKER_TEXT_LENGTH } from './description.parser';
import { parseCausedByRunNumber } from './incident.parser';

/** An issue body as GitHub renders the incident form, with the given field value. */
function formBody(value: string): string {
  return [
    '### What happened',
    '',
    'The dashboard shows no data.',
    '',
    '### Caused by deployment',
    '',
    value,
    '',
    '### Notes',
    '',
    '_No response_',
  ].join('\n');
}

describe('parseCausedByRunNumber', () => {
  it('reads the run number of the field value', () => {
    expect(parseCausedByRunNumber(formBody('deploy-57'))).toBe(57);
  });

  it('reads the first deployment ID in the field, also inside other text', () => {
    expect(
      parseCausedByRunNumber(formBody('Probably deploy-12, or deploy-13')),
    ).toBe(12);
  });

  it('reads a field that is the last section of the body', () => {
    expect(
      parseCausedByRunNumber('### Caused by deployment\n\ndeploy-8\n'),
    ).toBe(8);
  });

  it('reads a body with Windows line breaks', () => {
    expect(
      parseCausedByRunNumber(formBody('deploy-57').replace(/\n/g, '\r\n')),
    ).toBe(57);
  });

  it('matches the heading and the deployment ID case-insensitively', () => {
    expect(
      parseCausedByRunNumber('### caused BY Deployment  \n\nDEPLOY-9'),
    ).toBe(9);
  });

  it('returns null for a missing body', () => {
    expect(parseCausedByRunNumber(null)).toBeNull();
    expect(parseCausedByRunNumber(undefined)).toBeNull();
    expect(parseCausedByRunNumber('')).toBeNull();
  });

  it('returns null when the heading is missing', () => {
    expect(
      parseCausedByRunNumber('The incident came with deploy-57.'),
    ).toBeNull();
  });

  it('returns null when the heading is not a level-3 heading', () => {
    expect(
      parseCausedByRunNumber('## Caused by deployment\n\ndeploy-57'),
    ).toBeNull();
    expect(
      parseCausedByRunNumber('#### Caused by deployment\n\ndeploy-57'),
    ).toBeNull();
    expect(
      parseCausedByRunNumber('### Caused by deployment ID\n\ndeploy-57'),
    ).toBeNull();
  });

  it('returns null when the value is missing', () => {
    expect(parseCausedByRunNumber(formBody('_No response_'))).toBeNull();
    expect(parseCausedByRunNumber(formBody('57'))).toBeNull();
  });

  it('does not read a deployment ID after the next heading', () => {
    expect(
      parseCausedByRunNumber(
        '### Caused by deployment\n\nunknown\n\n# Timeline\n\ndeploy-57',
      ),
    ).toBeNull();
  });

  it('does not read a deployment ID before the heading', () => {
    expect(
      parseCausedByRunNumber('deploy-3\n\n### Caused by deployment\n\nunknown'),
    ).toBeNull();
  });

  it('reads only the first field heading', () => {
    expect(
      parseCausedByRunNumber(
        '### Caused by deployment\n\nunknown\n\n### Caused by deployment\n\ndeploy-57',
      ),
    ).toBeNull();
  });

  it('treats a line that only starts with # as text, not as a heading', () => {
    expect(
      parseCausedByRunNumber('### Caused by deployment\n\n#42 then deploy-57'),
    ).toBe(57);
  });

  it('returns a run number that names no deployment, so that it is reported as unknown', () => {
    expect(parseCausedByRunNumber(formBody('deploy-0'))).toBe(0);
  });

  it('returns null for a run number that the column cannot store', () => {
    expect(parseCausedByRunNumber(formBody('deploy-2147483648'))).toBeNull();
    expect(parseCausedByRunNumber(formBody('deploy-2147483647'))).toBe(
      2_147_483_647,
    );
  });

  it('cuts the body at the length limit before matching', () => {
    const heading = '### Caused by deployment\n\n';
    const filler = 'x'.repeat(
      MAX_MARKER_TEXT_LENGTH - heading.length - 'deploy-1'.length,
    );

    expect(parseCausedByRunNumber(`${heading}${filler}deploy-12`)).toBe(1);
    expect(parseCausedByRunNumber(`${heading}${filler}x deploy-12`)).toBeNull();
  });
});
