import {
  deflateSync,
  strFromU8,
  strToU8,
  zipSync,
  type Zippable,
} from 'fflate';
import { describe, expect, it } from 'vitest';
import { readArtifactEntry, ZIP_STRUCTURE_ALLOWANCE } from './artifact.reader';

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

/**
 * Writes one fixed-Huffman deflate block: the byte 0, then matches of length
 * 258 at distance 1.
 *
 * @remarks
 * fflate writes many small blocks, so it cannot build an entry whose content
 * comes from one block of a few bytes.
 *
 * @param matches - The number of matches; the content is 1 + 258 times this.
 */
function oneDeflateBlock(matches: number): Uint8Array {
  const out = new Uint8Array(Math.ceil((3 + 8 + matches * 13 + 7) / 8) + 1);
  let position = 0;
  const bit = (value: number) => {
    if (value) {
      out[position >> 3] |= 1 << (position & 7);
    }
    position += 1;
  };
  const code = (value: number, length: number) => {
    for (let k = length - 1; k >= 0; k -= 1) {
      bit((value >> k) & 1);
    }
  };
  // The last block, with fixed Huffman codes.
  bit(1);
  bit(1);
  bit(0);
  code(0b00110000, 8);
  for (let k = 0; k < matches; k += 1) {
    code(0b11000101, 8);
    code(0, 5);
  }
  code(0, 7);
  return out.subarray(0, Math.ceil(position / 8));
}

/**
 * Writes deflate data that holds the content in stored blocks of at most
 * 65,535 bytes.
 *
 * @remarks
 * fflate gives the content of a stored block only when the whole block is
 * there, so this is the longest stretch of valid data without content.
 */
function storedDeflateBlocks(content: Uint8Array): Uint8Array {
  const blockSize = 65_535;
  const count = Math.max(1, Math.ceil(content.length / blockSize));
  const out = new Uint8Array(content.length + count * 5);
  const view = new DataView(out.buffer);
  let position = 0;
  for (let index = 0; index < count; index += 1) {
    const block = content.subarray(index * blockSize, (index + 1) * blockSize);
    // BFINAL on the last block, BTYPE 00, then LEN and its complement.
    out[position] = index === count - 1 ? 1 : 0;
    view.setUint16(position + 1, block.length, true);
    view.setUint16(position + 3, ~block.length & 0xffff, true);
    out.set(block, position + 5);
    position += 5 + block.length;
  }
  return out;
}

/**
 * Builds an archive with one entry from its raw data.
 *
 * @param name - The name of the entry.
 * @param data - The data of the entry as it is stored in the archive.
 * @param declared - The original size that the entry declares.
 * @param method - The compression method: 8 for deflate, 0 for stored.
 */
function zipOf(
  name: string,
  data: Uint8Array,
  declared: number,
  method: 0 | 8 = 8,
): Uint8Array {
  const nameBytes = strToU8(name);
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const localView = new DataView(local.buffer);
  localView.setUint32(0, 0x04034b50, true);
  localView.setUint16(4, 20, true);
  localView.setUint16(8, method, true);
  localView.setUint32(18, data.length, true);
  localView.setUint32(22, declared, true);
  localView.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);
  const directory = new Uint8Array(46 + nameBytes.length);
  const directoryView = new DataView(directory.buffer);
  directoryView.setUint32(0, 0x02014b50, true);
  directoryView.setUint16(4, 20, true);
  directoryView.setUint16(6, 20, true);
  directoryView.setUint16(10, method, true);
  directoryView.setUint32(20, data.length, true);
  directoryView.setUint32(24, declared, true);
  directoryView.setUint16(28, nameBytes.length, true);
  directory.set(nameBytes, 46);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, 1, true);
  endView.setUint16(10, 1, true);
  endView.setUint32(12, directory.length, true);
  endView.setUint32(16, local.length, true);
  const archive = new Uint8Array(local.length + directory.length + end.length);
  archive.set(local, 0);
  archive.set(directory, local.length);
  archive.set(end, local.length + directory.length);
  return archive;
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

  it('returns null if a compressed entry holds more than it declares', () => {
    expect(
      read(declareSize(zip({ [NAME]: 'x'.repeat(100_000) }), LIMIT)),
    ).toBeNull();
    expect(read(declareSize(zip({ [NAME]: 'xy' }), 1))).toBeNull();
  });

  it('returns the bytes of a compressed entry larger than the window of deflate', () => {
    // Varied content, so that the compressed entry has many blocks.
    const text = Array.from({ length: 20_000 }, (_, i) => `${i * 7919},`).join(
      '',
    );

    expect(read(zip({ [NAME]: text }), text.length)).toBe(text);
  });

  it('returns null for a small entry of one deflate block that expands far beyond the limit', () => {
    // 1,300 bytes of compressed data that expand to 200 KB.
    const archive = zipOf(NAME, oneDeflateBlock(800), LIMIT);

    expect(read(archive)).toBeNull();
  });

  it('does not decompress an entry whose compressed size is larger than the limit plus the room for the zip structure', () => {
    // Valid deflate data of 2 bytes, followed by bytes that are never read.
    const data = (padding: number) => {
      const compressed = deflateSync(strToU8('ok'));
      const padded = new Uint8Array(compressed.length + padding);
      padded.set(compressed);
      return padded;
    };
    const room = LIMIT + ZIP_STRUCTURE_ALLOWANCE;

    expect(read(zipOf(NAME, data(room - 4), 2))).toBe('ok');
    expect(read(zipOf(NAME, data(room), 2))).toBeNull();
  });

  it('returns null if more data than a stored block can hold back follows the end of the deflate stream', () => {
    const compressed = deflateSync(strToU8('ok'));
    const data = new Uint8Array(compressed.length + 80 * 1024);
    data.set(compressed);

    expect(read(zipOf(NAME, data, 2), 128 * 1024)).toBeNull();
  });

  it('returns the content of deflate data made of full stored blocks', () => {
    const content = Uint8Array.from({ length: 2 * 65_535 }, (_, i) => i % 251);

    expect(
      readArtifactEntry(
        zipOf(NAME, storedDeflateBlocks(content), content.length),
        NAME,
        content.length,
      ),
    ).toEqual(content);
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
