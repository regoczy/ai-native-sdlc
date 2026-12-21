import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { CollectionRun } from '@ai-native-sdlc/contracts';
import { formatUtcTime } from '../dashboard/utc-time';

/** The name of each trigger on the page. */
const TRIGGER_TEXT: Readonly<Record<CollectionRun['trigger'], string>> = {
  scheduled: 'Scheduled',
  manual: 'Manual',
};

/** The name of each outcome on the page. */
const OUTCOME_TEXT: Readonly<Record<CollectionRun['outcome'], string>> = {
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
};

/** The item counts of a run in the order of the page, with their names. */
const ITEM_COUNTS: readonly {
  readonly key: keyof NonNullable<CollectionRun['itemCounts']>;
  readonly label: string;
}[] = [
  { key: 'changes', label: 'Changes' },
  { key: 'aiReviewRounds', label: 'AI review rounds' },
  { key: 'findings', label: 'Findings' },
  { key: 'deployments', label: 'Deployments' },
  { key: 'incidents', label: 'Incidents' },
  { key: 'scenarios', label: 'Scenarios' },
];

/** A time of a run: exact, and as the page shows it. */
function timeOf(timestamp: string) {
  return { exact: timestamp, text: formatUtcTime(timestamp) };
}

/**
 * The recent collection runs as a table: trigger, times in UTC, outcome, and
 * item counts (FR-024, FR-025).
 *
 * @remarks
 * A run in progress has no end time and no item counts, and a failed run has
 * no item counts (contracts/dashboard-api.md); a text says so. A failed run
 * shows its error summary under the outcome. The table shows a time to the
 * minute; the `datetime` attribute holds the exact time.
 */
@Component({
  selector: 'app-collection-runs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-runs.component.html',
})
export class CollectionRunsComponent {
  /** The collection runs, newest first. */
  readonly runs = input.required<readonly CollectionRun[]>();

  /** The rows of the table, in the order of the runs. */
  protected readonly rows = computed(() =>
    this.runs().map((run) => {
      const { itemCounts } = run;
      return {
        id: run.id,
        started: timeOf(run.startedAt),
        finished: run.finishedAt === null ? null : timeOf(run.finishedAt),
        trigger: TRIGGER_TEXT[run.trigger],
        outcome: OUTCOME_TEXT[run.outcome],
        errorSummary: run.errorSummary,
        itemCounts:
          itemCounts === null
            ? null
            : ITEM_COUNTS.map(({ key, label }) => ({
                key,
                label,
                count: itemCounts[key],
              })),
      };
    }),
  );
}
