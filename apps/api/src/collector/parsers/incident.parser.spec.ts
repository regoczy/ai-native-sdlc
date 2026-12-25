import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_MARKER_TEXT_LENGTH } from './description.parser';
import { parseCausedByRunNumber } from './incident.parser';

/**
 * An incident issue body with the given value of the field "Caused by deployment".
 *
 * @remarks
 * The incident form renders only that field. The sections before and after it
 * stand for text that a person adds to the issue later, so that the tests show
 * that the parser reads the field between other sections. The test of the
 * incident form of the repository renders the body from the form itself.
 */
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
    'Rolled back with the previous deployment.',
  ].join('\n');
}

/** A field of an issue form: its type, its label, and whether it is required. */
interface IssueFormField {
  readonly type: string;
  readonly label: string | null;
  readonly required: boolean;
}

/**
 * Reads the labels of an issue form and its fields.
 *
 * @remarks
 * The workspace has no YAML parser, so this is a small, strict text read of
 * the layout that `.github/ISSUE_TEMPLATE/incident.yml` uses: a top-level
 * `labels:` list of plain values, and `body:` items that start with
 * `  - type: <type>`, with `label: <label>` under `attributes:` and
 * `required: true` under `validations:`. A quoted or multi-line label is not
 * read.
 *
 * @param text - The text of the form.
 * @returns The labels that the form gives an issue, and its fields in order.
 * @throws Error if the form has no `labels:` list or no `body:` items, or a
 * label is quoted or multi-line, so that a form of another layout fails the
 * test instead of passing it unread.
 */
function readIssueForm(text: string): {
  labels: string[];
  fields: IssueFormField[];
} {
  const lines = text.split(/\r\n|\r|\n/);

  const labelsStart = lines.indexOf('labels:');
  if (labelsStart === -1) {
    throw new Error('The form has no top-level "labels:" list.');
  }
  const labels: string[] = [];
  for (const line of lines.slice(labelsStart + 1)) {
    const item = /^ {2}- (\S.*)$/.exec(line);
    if (!item) {
      break;
    }
    labels.push(plainValue(item[1]));
  }

  const bodyStart = lines.indexOf('body:');
  if (bodyStart === -1) {
    throw new Error('The form has no top-level "body:" list.');
  }
  const fields: { type: string; label: string | null; required: boolean }[] =
    [];
  // The key of the item that the indented lines below it belong to.
  let section: string | null = null;
  for (const line of lines.slice(bodyStart + 1)) {
    if (/^\S/.test(line)) {
      break;
    }
    const type = /^ {2}- type: (\S+)$/.exec(line);
    if (type) {
      fields.push({ type: type[1], label: null, required: false });
      section = null;
      continue;
    }
    const key = /^ {4}(\w+):/.exec(line);
    if (key) {
      section = key[1];
      continue;
    }
    const field = fields.at(-1);
    const label = /^ {6}label: (.*)$/.exec(line);
    if (field && section === 'attributes' && label) {
      field.label = plainValue(label[1]);
    } else if (
      field &&
      section === 'validations' &&
      /^ {6}required: true$/.test(line)
    ) {
      field.required = true;
    }
  }

  if (labels.length === 0 || fields.length === 0) {
    throw new Error('The form has no labels or no fields.');
  }
  return { labels, fields };
}

/**
 * Returns a YAML value that is written without quotes and on one line.
 *
 * @throws Error if the value is quoted, multi-line, or empty.
 */
function plainValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '' || /^['"|>]/.test(trimmed)) {
    throw new Error(`Not a plain one-line value: ${value}`);
  }
  return trimmed;
}

describe('the incident form of the repository', () => {
  const form = readIssueForm(
    readFileSync(
      new URL(
        '../../../../../.github/ISSUE_TEMPLATE/incident.yml',
        import.meta.url,
      ),
      'utf8',
    ),
  );

  it('gives an issue the label incident', () => {
    // The fetcher of incidents reads the issues with this label
    // (contracts/repository-conventions.md, "Incident").
    expect(form.labels).toContain('incident');
  });

  it('renders its required field into a body from which the parser reads the deployment', () => {
    const required = form.fields.filter((field) => field.required);
    expect(required).toHaveLength(1);

    // GitHub renders each field that is not a markdown text as a level-3
    // heading of its label, an empty line, and the value; an optional field
    // that is left empty gets "_No response_".
    const body = form.fields
      .filter((field) => field.type !== 'markdown')
      .map(
        (field) =>
          `### ${field.label}\n\n${field.required ? 'deploy-57' : '_No response_'}`,
      )
      .join('\n\n');

    expect(parseCausedByRunNumber(body)).toBe(57);
  });
});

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
