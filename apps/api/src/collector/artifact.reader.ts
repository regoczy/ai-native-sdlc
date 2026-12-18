import { unzipSync } from 'fflate';

/**
 * Reads one file from the archive of a workflow artifact.
 *
 * @remarks
 * The consumer behavior is fixed in
 * specs/001-delivery-metrics/contracts/deployment-record.md and
 * traceability-report.md: the archive is read in memory, only the entry with
 * the expected name is used, and nothing is written to disk.
 *
 * The archive is untrusted input. The size limit is checked against the size
 * that the archive declares, before anything is decompressed. An entry that
 * holds more than it declares is cut at the declared size, so the content is
 * never larger than the limit. The other entries are not decompressed. The
 * content itself is not checked: the caller validates it against the schema of
 * the artifact.
 *
 * @param archive - The bytes of the zip archive.
 * @param entryName - The exact name of the expected entry.
 * @param maxBytes - The largest allowed size of the decompressed entry.
 * @returns The bytes of the entry, or `null` if the archive cannot be read,
 * does not contain exactly one entry with the name, or the entry is larger
 * than `maxBytes`.
 */
export function readArtifactEntry(
  archive: Uint8Array,
  entryName: string,
  maxBytes: number,
): Uint8Array | null {
  let matches = 0;
  let tooLarge = false;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(archive, {
      filter: ({ name, originalSize }) => {
        if (name !== entryName) {
          return false;
        }
        matches += 1;
        tooLarge ||= originalSize > maxBytes;
        return matches === 1 && !tooLarge;
      },
    });
  } catch {
    // Not a zip archive, a damaged one, or an unsupported compression method.
    return null;
  }
  if (matches !== 1 || tooLarge) {
    return null;
  }
  const content = entries[entryName];
  // An entry stored without compression is copied by its stored size, not by
  // the declared one, so the length is checked again.
  return content.length > maxBytes ? null : content;
}
