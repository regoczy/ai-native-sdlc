import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readArtifactEntry } from './artifact.reader';

const NAME = 'deployment-record.json';
const LIMIT = 1024;

/** The signature of an entry in the central directory of a zip archive. */
const DIRECTORY_ENTRY = [0x50, 0x4b, 0x01, 0x02];
/** The offset of the compression method in a central directory entry. */
const METHOD_OFFSET = 10;
/** The offset of the original size in a central directory entry. */
const ORIGINAL_SIZE_OFFSET = 24;
/** The offset of the file name in a central directory entry. */
const NAME_OFFSET = 46;

/** Builds an archive from text files. */
function zip(files: Record<string, string>, level: 0 | 6 = 6): Uint8Array {
  const input: Zippable = {};
  for (const [name, text] of Object.entries(files)) {
    input[name] = strToU8(text);
  }
  return zipSync(input, { level });
}

/** Returns the position of the central directory entry with the given index. */
function directoryEntry(archive: Uint8Array, index = 0): number {
  let position = -1;
  for (let found = 0; found <= index; found += 1) {
    position = archive.findIndex(
      (_, i) =>
        i > position &&
        DIRECTORY_ENTRY.every((byte, offset) => archive[i + offset] === byte),
    );
    if (position === -1) {
      throw new Error(`The archive has no directory entry ${index}`);
    }
  }
  return position;
}

/** Changes the original size that the first directory entry declares. */
function declareSize(archive: Uint8Array, size: number): Uint8Array {
  const changed = archive.slice();
  new DataView(changed.buffer).setUint32(
    directoryEntry(changed) + ORIGINAL_SIZE_OFFSET,
    size,
    true,
  );
  return changed;
}

/** Reads the expected entry as text, or returns `null`. */
function read(archive: Uint8Array, maxBytes = LIMIT): string | null {
  const content = readArtifactEntry(archive, NAME, maxBytes);
  return content && strFromU8(content);
}

describe('readArtifactEntry', () => {
  it.each([
    ['compressed', 6],
    ['stored', 0],
  ] as const)('returns the bytes of a %s entry', (_, level) => {
    const json = '{"note":"árvíztűrő"}';

    expect(read(zip({ [NAME]: json }, level))).toBe(json);
  });

  it('returns an empty entry as empty content, not as a missing one', () => {
    expect(read(zip({ [NAME]: '' }))).toBe('');
  });

  it('returns only the expected entry of an archive with several', () => {
    const archive = zip({ 'a.json': 'a', [NAME]: 'expected', 'z.json': 'z' });

    expect(read(archive)).toBe('expected');
  });

  it('ignores the size of the other entries', () => {
    const archive = zip({ 'a.json': 'a'.repeat(LIMIT + 1), [NAME]: 'ok' });

    expect(read(archive)).toBe('ok');
  });

  it('does not decompress the other entries', () => {
    const archive = zip({ 'a.json': 'a', [NAME]: 'ok' });
    // Decompressing an entry with an unknown method would fail.
    archive[directoryEntry(archive) + METHOD_OFFSET] = 99;

    expect(read(archive)).toBe('ok');
  });

  it.each([
    'other.json',
    `nested/${NAME}`,
    `../${NAME}`,
    NAME.toUpperCase(),
    `${NAME}.bak`,
  ])('returns null if the only entry is named %s', (name) => {
    expect(read(zip({ [name]: 'x' }))).toBeNull();
  });

  it('returns null for an archive without entries', () => {
    expect(read(zip({}))).toBeNull();
  });

  it('returns null if two entries have the expected name', () => {
    const other = NAME.replace('deployment', 'deploymenT');
    const archive = zip({ [NAME]: 'first', [other]: 'second' });
    archive.set(strToU8(NAME), directoryEntry(archive, 1) + NAME_OFFSET);

    expect(read(archive)).toBeNull();
  });

  it.each([
    ['compressed', 6],
    ['stored', 0],
  ] as const)('applies the size limit to a %s entry', (_, level) => {
    const atLimit = 'x'.repeat(LIMIT);

    expect(read(zip({ [NAME]: atLimit }, level))).toBe(atLimit);
    expect(read(zip({ [NAME]: `${atLimit}x` }, level))).toBeNull();
  });

  it('never returns more than the limit if a compressed entry declares too small a size', () => {
    const archive = declareSize(zip({ [NAME]: 'x'.repeat(100_000) }), LIMIT);

    expect(read(archive)).toHaveLength(LIMIT);
  });

  it('returns null if a stored entry over the limit declares too small a size', () => {
    const archive = declareSize(zip({ [NAME]: 'x'.repeat(LIMIT + 1) }, 0), 1);

    expect(read(archive)).toBeNull();
  });

  it('returns null for bytes that are not a zip archive', () => {
    expect(read(new Uint8Array())).toBeNull();
    expect(read(strToU8('{"message":"Not Found"}'))).toBeNull();
  });

  it('returns null for a truncated archive', () => {
    const archive = zip({ [NAME]: 'content' });

    expect(read(archive.subarray(0, archive.length - 10))).toBeNull();
  });

  it('returns null for an unsupported compression method', () => {
    const archive = zip({ [NAME]: 'content' });
    archive[directoryEntry(archive) + METHOD_OFFSET] = 99;

    expect(read(archive)).toBeNull();
  });
});
