import {
  buildBaseDataset,
  type GoldenChange,
  type GoldenDataset,
} from './base';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The AI-assisted changes of `base` that the variant `mixed` turns into
 * changes that are not AI-assisted.
 *
 * @remarks
 * Each of them is in the sample of change lead time and of follow-up fix
 * rate in the 30- and 90-day windows. With #124 and #110, which are not
 * AI-assisted in `base`, each comparison metric has exactly 5 changes that
 * are not AI-assisted in those windows.
 */
export const MIXED_OTHER_CHANGES: readonly number[] = [115, 116, 119, 121];

/**
 * Builds the golden dataset variant `mixed` for a load at `loadTime`.
 *
 * @remarks
 * It is `base` with the changes of {@link MIXED_OTHER_CHANGES} written by a
 * person without AI assistance: no `ai-assisted` label, no `Assisted-by:`
 * trailer, and so no workflow version. Their AI review rounds stay, because
 * the AI reviewer reviews every pull request. `README.md` describes the
 * comparison groups this produces.
 *
 * @param loadTime - The time the dataset is loaded.
 * @returns The rows of every fact table and of `collection_run`.
 */
export function buildMixedDataset(loadTime: Date): GoldenDataset {
  const base = buildBaseDataset(loadTime);
  const other = new Set(MIXED_OTHER_CHANGES);
  const changes = base.changes.map((change): GoldenChange =>
    other.has(change.prNumber)
      ? {
          ...change,
          authorType: 'person',
          aiAssisted: false,
          workflowVersion: null,
        }
      : change,
  );
  return { ...base, changes };
}

/**
 * Builds the golden dataset variant `stale` for a load at `loadTime`.
 *
 * @remarks
 * It is `base` with every timestamp, the last successful collection run
 * included, moved back by 24 hours. The last successful run is then older
 * than twice any refresh interval below 12 hours, so the data is stale. Every
 * fact keeps its distance to `asOf`, so every metric value equals that of
 * `base`.
 *
 * @param loadTime - The time the dataset is loaded.
 * @returns The rows of every fact table and of `collection_run`.
 */
export function buildStaleDataset(loadTime: Date): GoldenDataset {
  return buildBaseDataset(new Date(loadTime.getTime() - DAY_MS));
}
