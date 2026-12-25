import { RequestError } from 'octokit';
import type { z } from 'zod';
import { readArtifactEntry, ZIP_STRUCTURE_ALLOWANCE } from '../artifact.reader';
import type { GitHubClient } from '../github/github.client';

/** A workflow artifact that holds one JSON document. */
export interface JsonArtifact<T> {
  /** The name of the workflow artifact. */
  readonly name: string;
  /** The name of the only file that is read from the artifact. */
  readonly fileName: string;
  /** The largest allowed size of the file. */
  readonly maxBytes: number;
  /** The schema of the document. */
  readonly schema: z.ZodType<T>;
}

/** The document of a workflow run, or why there is none. */
export type JsonArtifactResult<T> =
  | { readonly status: 'valid'; readonly document: T }
  | { readonly status: 'missing' | 'invalid' };

/**
 * Downloads and validates the JSON document that a workflow run published as
 * an artifact (research.md R11).
 *
 * @remarks
 * The archive is read in memory. An artifact that is absent, expired, or gone
 * at the download is `missing`. An artifact whose archive GitHub lists as
 * larger than the size limit of the file plus {@link ZIP_STRUCTURE_ALLOWANCE}
 * is `invalid` and is not downloaded. Whether the document describes the run
 * is checked by the caller.
 *
 * @param client - The client of the tracked repository.
 * @param runId - The ID of the workflow run.
 * @param artifact - The artifact and the schema of its document.
 * @returns The document, or the status `missing` or `invalid`.
 * @throws The `RequestError` of GitHub if a request fails for another reason.
 */
export async function fetchJsonArtifact<T>(
  { octokit, repo }: GitHubClient,
  runId: number,
  artifact: JsonArtifact<T>,
): Promise<JsonArtifactResult<T>> {
  const { data } = await octokit.rest.actions.listWorkflowRunArtifacts({
    ...repo,
    run_id: runId,
    name: artifact.name,
  });
  const available = data.artifacts.find(({ expired }) => !expired);
  if (!available) {
    return { status: 'missing' };
  }
  if (available.size_in_bytes > artifact.maxBytes + ZIP_STRUCTURE_ALLOWANCE) {
    return { status: 'invalid' };
  }
  let archive: Uint8Array;
  try {
    const response = await octokit.rest.actions.downloadArtifact({
      ...repo,
      artifact_id: available.id,
      archive_format: 'zip',
    });
    // The types of octokit do not describe the binary body.
    archive = new Uint8Array(response.data as ArrayBuffer);
  } catch (error) {
    // The artifact expired or was deleted after it was listed.
    if (
      error instanceof RequestError &&
      (error.status === 404 || error.status === 410)
    ) {
      return { status: 'missing' };
    }
    throw error;
  }
  return parseDocument(archive, artifact);
}

/** Reads the document from the archive and validates it. */
function parseDocument<T>(
  archive: Uint8Array,
  { fileName, maxBytes, schema }: JsonArtifact<T>,
): JsonArtifactResult<T> {
  const content = readArtifactEntry(archive, fileName, maxBytes);
  if (!content) {
    return { status: 'invalid' };
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(content));
  } catch {
    return { status: 'invalid' };
  }
  const parsed = schema.safeParse(json);
  return parsed.success
    ? { status: 'valid', document: parsed.data }
    : { status: 'invalid' };
}
