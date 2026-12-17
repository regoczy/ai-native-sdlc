import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import {
  aiReviewRoundsByChange,
  hasIncompleteAiReviewData,
  isReviewedChange,
} from '../derived-review';
import type { ChangeFact, Facts, ReviewFindingFact } from '../facts';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/**
 * The published definition of the AI review findings per change (FR-006,
 * FR-009).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-009 and the "AI review
 * result" assumption; data-model.md "Derived values" and "Metric inputs";
 * research.md R18, whose limitations the definition states.
 */
export const aiReviewFindingsDefinition = {
  name: 'AI review findings per change',
  calculation:
    'Mean number of AI review findings per reviewed change merged in the window. The findings of a change are the findings in the AI review result blocks of all its review rounds; a round is one reviewed commit, and a commit reviewed more than once counts with its latest review. The number of these findings by severity (high, medium, low, or unspecified where the reviewer gave none) is shown next to the mean.',
  countedEvents:
    'Reviewed changes merged into the main branch in the window: changes on which the AI reviewer reviewed at least one commit. Changes opened by a bot are left out. A change with a missing or unreadable result block in any of its rounds has incomplete AI review data: it is left out, because the findings of that round are unknown, not zero, and it is reported as one count.',
  attribution: {
    basis: 'merge_time',
    rule: 'Merge time of the change',
  },
  limitations: [
    'A finding that the AI reviewer raises again in a later round is counted again.',
    'What the AI reviewer finds depends on its model, its effort, and its prompt. A change of these changes what the metric measures. The version comparison separates the periods only if the workflow version changes; the model and the effort changed together with the version from v1 to v2 (ADR-0009). A reviewed change without a workflow version, such as a change of a person or one marked only by the ai-assisted label, is in no version; for such changes the merge date of ADR-0009 is the boundary.',
    'The AI reviewer reads untrusted pull request content, so a crafted pull request could influence the result block it writes. Only blocks in reviews from the configured reviewer account are read, which stops direct forgery but not this indirect path.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/** The number of AI review findings for each severity, `unspecified` where the reviewer gave none. */
export interface FindingsBySeverity {
  /** Findings with severity `high`. */
  readonly high: number;
  /** Findings with severity `medium`. */
  readonly medium: number;
  /** Findings with severity `low`. */
  readonly low: number;
  /** Findings without a severity. */
  readonly unspecified: number;
}

/**
 * The AI review findings per change as the dashboard response carries it: the
 * metric and the findings by severity (contracts/dashboard-api.md,
 * `aiWorkflow.aiReviewFindings`).
 */
export type AiReviewFindingsMetric = Metric & {
  /** The AI findings of the changes in the sample by severity, whatever the status. */
  readonly bySeverity: FindingsBySeverity;
};

/**
 * The AI review findings per change in a window: the mean number of AI
 * findings per reviewed change, with its trend and the findings by severity
 * (FR-009).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Derived values" and
 * "Metric inputs", research.md R18, and plan.md "Window attribution". The
 * sample is the reviewed changes merged in the window without incomplete AI
 * review data; bot changes are never reviewed (FR-021). The value follows the
 * status rule; `bySeverity` counts the AI findings of the sample and is given
 * for every status, all zero when the sample is empty. Human findings do not
 * count.
 *
 * @param facts - The changes, their AI review rounds, and their review findings.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric with the findings by severity.
 */
export function aiReviewFindings(
  facts: Pick<Facts, 'changes' | 'aiReviewRounds' | 'reviewFindings'>,
  window: MetricWindow,
): AiReviewFindingsMetric {
  const roundsByChange = aiReviewRoundsByChange(facts.aiReviewRounds);
  const sample = facts.changes.filter(
    (change) =>
      isInWindow(window, change.mergedAt) &&
      isReviewedChange(change, roundsByChange) &&
      !hasIncompleteAiReviewData(change, roundsByChange),
  );
  const findingsByChange = aiFindingsByChange(facts.reviewFindings);
  const findingsOf = (change: ChangeFact) =>
    findingsByChange.get(change.prNumber) ?? [];

  const meanOf = (items: readonly ChangeFact[]) =>
    items.reduce((sum, change) => sum + findingsOf(change).length, 0) /
    items.length;
  return {
    ...headline(sample.length, () => meanOf(sample)),
    unit: 'per_change',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: aiReviewFindingsDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (change) => change.mergedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => meanOf(items)),
    ),
    bySeverity: countBySeverity(sample.flatMap(findingsOf)),
  };
}

/**
 * The AI findings of each change, keyed by pull request number.
 *
 * @param findings - All review findings; human findings are skipped.
 * @returns The AI findings of each change that has at least one.
 */
function aiFindingsByChange(
  findings: readonly ReviewFindingFact[],
): ReadonlyMap<number, readonly ReviewFindingFact[]> {
  const byChange = new Map<number, ReviewFindingFact[]>();
  for (const finding of findings) {
    if (finding.source !== 'ai') {
      continue;
    }
    const ofChange = byChange.get(finding.prNumber);
    if (ofChange) {
      ofChange.push(finding);
    } else {
      byChange.set(finding.prNumber, [finding]);
    }
  }
  return byChange;
}

/**
 * The number of findings for each severity.
 *
 * @param findings - The findings to count.
 * @returns The counts, `unspecified` for findings without a severity.
 */
function countBySeverity(
  findings: readonly ReviewFindingFact[],
): FindingsBySeverity {
  const counts = { high: 0, medium: 0, low: 0, unspecified: 0 };
  for (const finding of findings) {
    counts[finding.severity ?? 'unspecified']++;
  }
  return counts;
}
