import { Inflate } from 'fflate';

/**
 * Room for the structure of a zip archive, on top of the size limit of its
 * file.
 *
 * @remarks
 * specs/001-delivery-metrics/contracts/deployment-record.md and
 * traceability-report.md, "Consumer behavior": an archive that GitHub lists
 * as larger than the limit plus this room is not downloaded, and an entry
 * whose compressed size is larger than that is not decompressed. An honest
 * artifact holds one small file: its headers, and the few bytes that deflate
 * adds to content it cannot compress, fit easily.
 */
export const ZIP_STRUCTURE_ALLOWANCE = 4 * 1024;

/** The signature of the end of the central directory. */
const END_OF_DIRECTORY = 0x06054b50;
/** The signature of an entry of the central directory. */
const DIRECTORY_ENTRY = 0x02014b50;
/** The signature of a local file header. */
const LOCAL_HEADER = 0x04034b50;
/** The size of the end of the central directory without its comment. */
const END_OF_DIRECTORY_SIZE = 22;
/** The longest comment of an archive. */
const MAX_COMMENT_SIZE = 0xffff;
/** The compression method of an entry that is stored as it is. */
const STORED = 0;
/** The compression method deflate. */
const DEFLATE = 8;
/**
 * The bytes of compressed data handed to the decompressor at a time.
 *
 * @remarks
 * With dynamic Huffman codes, deflate turns one byte into at most about 1,032
 * bytes, so the content can pass the limit by at most about 1 MiB before the
 * next check stops it. fflate copies the input that it has not used yet
 * together with each new chunk, so a larger chunk means fewer copies.
 */
const INFLATE_CHUNK_SIZE = 1024;
/**
 * The most compressed data that may give no content before the entry is
 * refused.
 *
 * @remarks
 * fflate gives the content of a stored block only when the whole block is
 * there: at most 65,535 bytes and a header of 5 bytes. Deflate data that gives
 * no content for longer, also data after the end of the deflate stream, is not
 * the data of a valid entry. The bound also limits how much unused input
 * fflate copies again.
 */
const MAX_INPUT_WITHOUT_CONTENT = 65_535 + 5 + INFLATE_CHUNK_SIZE;

/** An entry of the central directory with the expected name. */
interface DirectoryEntry {
  readonly method: number;
  readonly compressedSize: number;
  readonly declaredSize: number;
  readonly localHeaderOffset: number;
}

/**
 * Reads one file from the archive of a workflow artifact.
 *
 * @remarks
 * The consumer behavior is fixed in
 * specs/001-delivery-metrics/contracts/deployment-record.md and
 * traceability-report.md: the archive is read in memory, only the entry with
 * the expected name is used, and nothing is written to disk.
 *
 * The archive is untrusted input, so the work is bounded by the limit and not
 * by the archive. The entry is found in the central directory. It is refused
 * before anything is decompressed if the size it declares is larger than
 * `maxBytes`, or if its compressed size is larger than `maxBytes` plus
 * {@link ZIP_STRUCTURE_ALLOWANCE}. Decompression stops as soon as the content
 * is larger than the declared size or than `maxBytes`, and the entry is then
 * refused too. Deflate data that gives no content for longer than a stored
 * block can hold back is damaged, and the entry is refused. The other entries
 * are not decompressed. The content itself is
 * not checked: the caller validates it against the schema of the artifact.
 *
 * @param archive - The bytes of the zip archive.
 * @param entryName - The exact name of the expected entry.
 * @param maxBytes - The largest allowed size of the decompressed entry.
 * @returns The bytes of the entry, or `null` if the archive cannot be read,
 * does not contain exactly one entry with the name, or the entry is larger
 * than `maxBytes` or than it declares.
 */
export function readArtifactEntry(
  archive: Uint8Array,
  entryName: string,
  maxBytes: number,
): Uint8Array | null {
  try {
    const view = new DataView(
      archive.buffer,
      archive.byteOffset,
      archive.byteLength,
    );
    const entry = findEntry(view, entryName);
    if (
      !entry ||
      entry.declaredSize > maxBytes ||
      entry.compressedSize > maxBytes + ZIP_STRUCTURE_ALLOWANCE
    ) {
      return null;
    }
    const data = entryData(archive, view, entry);
    if (!data) {
      return null;
    }
    const limit = Math.min(maxBytes, entry.declaredSize);
    if (entry.method === STORED) {
      return data.length > limit ? null : data.slice();
    }
    return entry.method === DEFLATE ? inflate(data, limit) : null;
  } catch {
    // A field outside the archive, or damaged deflate data.
    return null;
  }
}

/**
 * Finds the only entry with the name in the central directory.
 *
 * @returns The entry, or `null` if the archive has no central directory, has
 * none or several entries with the name, or needs zip64, which a small
 * artifact never does.
 * @throws A `RangeError` if a field lies outside the archive.
 */
function findEntry(view: DataView, entryName: string): DirectoryEntry | null {
  const end = findEndOfDirectory(view);
  if (end === -1) {
    return null;
  }
  const count = view.getUint16(end + 10, true);
  let position = view.getUint32(end + 16, true);
  const expected = new TextEncoder().encode(entryName);
  let found: DirectoryEntry | null = null;
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(position, true) !== DIRECTORY_ENTRY) {
      return null;
    }
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    if (hasName(view, position + 46, nameLength, expected)) {
      if (found) {
        return null;
      }
      found = {
        method: view.getUint16(position + 10, true),
        compressedSize: view.getUint32(position + 20, true),
        declaredSize: view.getUint32(position + 24, true),
        localHeaderOffset: view.getUint32(position + 42, true),
      };
    }
    position += 46 + nameLength + extraLength + commentLength;
  }
  return found;
}

/** Returns the position of the end of the central directory, or -1. */
function findEndOfDirectory(view: DataView): number {
  const last = view.byteLength - END_OF_DIRECTORY_SIZE;
  const first = Math.max(0, last - MAX_COMMENT_SIZE);
  for (let position = last; position >= first; position -= 1) {
    if (view.getUint32(position, true) === END_OF_DIRECTORY) {
      return position;
    }
  }
  return -1;
}

/** Whether the name at the position is exactly the expected one. */
function hasName(
  view: DataView,
  position: number,
  length: number,
  expected: Uint8Array,
): boolean {
  if (length !== expected.length) {
    return false;
  }
  for (let index = 0; index < length; index += 1) {
    if (view.getUint8(position + index) !== expected[index]) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the compressed data of the entry, without a copy.
 *
 * @returns The data, or `null` if the local header is not where the central
 * directory says or the data does not fit in the archive.
 * @throws A `RangeError` if the local header lies outside the archive.
 */
function entryData(
  archive: Uint8Array,
  view: DataView,
  { localHeaderOffset, compressedSize }: DirectoryEntry,
): Uint8Array | null {
  if (view.getUint32(localHeaderOffset, true) !== LOCAL_HEADER) {
    return null;
  }
  const start =
    localHeaderOffset +
    30 +
    view.getUint16(localHeaderOffset + 26, true) +
    view.getUint16(localHeaderOffset + 28, true);
  const end = start + compressedSize;
  return end > archive.length ? null : archive.subarray(start, end);
}

/**
 * Decompresses deflate data, and stops as soon as the content is larger than
 * the limit.
 *
 * @returns The content, or `null` if it is larger than the limit, the data
 * ends before the content does, or more than
 * {@link MAX_INPUT_WITHOUT_CONTENT} bytes of the data give no content.
 * @throws The error of fflate for damaged data.
 */
function inflate(data: Uint8Array, limit: number): Uint8Array | null {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // fflate reports as final the push that is marked final, not the end of the
  // deflate stream.
  let lastPushed = false;
  const inflater = new Inflate((chunk, final) => {
    size += chunk.length;
    if (size <= limit) {
      chunks.push(chunk);
    }
    lastPushed = final;
  });
  let withoutContent = 0;
  for (
    let position = 0;
    position < data.length && size <= limit && !lastPushed;
    position += INFLATE_CHUNK_SIZE
  ) {
    const chunk = data.subarray(position, position + INFLATE_CHUNK_SIZE);
    const sizeBefore = size;
    inflater.push(chunk, position + chunk.length >= data.length);
    withoutContent = size === sizeBefore ? withoutContent + chunk.length : 0;
    if (withoutContent > MAX_INPUT_WITHOUT_CONTENT) {
      return null;
    }
  }
  if (size > limit || !lastPushed) {
    return null;
  }
  const content = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    content.set(chunk, offset);
    offset += chunk.length;
  }
  return content;
}
