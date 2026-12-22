import {
  commitShaSchema,
  traceabilityReportSchema,
} from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import { buildBaseDataset, type GoldenDataset, startOfUtcDay } from './base';

const DAY_MS = 24 * 60 * 60 * 1000;
const LOAD_DAY = new Date('2026-12-14T00:00:00.000Z');
const LOAD_TIME = new Date('2026-12-14T09:30:00.000Z');
const dataset = buildBaseDataset(LOAD_TIME);

/** The day offset of `time` from the load day: 0 is the load day, -1 the day before. */
function dayOffset(time: Date, loadDay: Date = LOAD_DAY): number {
  return Math.floor((time.getTime() - loadDay.getTime()) / DAY_MS);
}

/** Every timestamp of the dataset except those of the last collection run. */
function factTimestamps(data: GoldenDataset): Date[] {
  return [
    ...data.changes.flatMap((change) => [
      change.openedAt,
      change.mergedAt,
      change.firstCommitAuthoredAt,
      change.sourceUpdatedAt,
    ]),
    ...data.aiReviewRounds.map((round) => round.firstSubmittedAt),
    ...data.reviewFindings.map((finding) => finding.raisedAt),
    ...data.deployments.map((deployment) => deployment.deployedAt),
    ...data.incidents.flatMap((incident) =>
      incident.closedAt === null
        ? [incident.openedAt]
        : [incident.openedAt, incident.closedAt],
    ),
    data.traceabilitySnapshot.generatedAt,
    ...data.collectionRuns
      .slice(0, -1)
      .flatMap((run) =>
        run.finishedAt === null
          ? [run.startedAt]
          : [run.startedAt, run.finishedAt],
      ),
  ];
}

/** The dataset without its last collection run, with every time as an offset from the load day. */
function relativeToLoadDay(data: GoldenDataset, loadDay: Date): unknown {
  const facts = { ...data, collectionRuns: data.collectionRuns.slice(0, -1) };
  return JSON.parse(
    JSON.stringify(facts, function (key, value: unknown) {
      const original: unknown = (this as Record<string, unknown>)[key];
      return original instanceof Date
        ? original.getTime() - loadDay.getTime()
        : value;
    }),
  );
}

const nonBotChanges = dataset.changes.filter(
  (change) => change.authorType !== 'bot',
);
const lastRun = dataset.collectionRuns.at(-1);

describe('golden dataset base: anchoring', () => {
  it('gives the same facts for any time of day of the load', () => {
    const early = buildBaseDataset(new Date('2026-12-14T00:00:30.000Z'));
    const late = buildBaseDataset(new Date('2026-12-14T23:59:00.000Z'));
    const { collectionRuns: earlyRuns, ...earlyFacts } = early;
    const { collectionRuns: lateRuns, ...lateFacts } = late;
    expect(earlyFacts).toEqual(lateFacts);
    expect(earlyRuns.slice(0, -1)).toEqual(lateRuns.slice(0, -1));
  });

  it('moves every fact with the load day', () => {
    const nextLoadTime = new Date(LOAD_TIME.getTime() + 41 * DAY_MS);
    const next = buildBaseDataset(nextLoadTime);
    expect(relativeToLoadDay(next, startOfUtcDay(nextLoadTime))).toEqual(
      relativeToLoadDay(dataset, LOAD_DAY),
    );
  });

  it('puts no timestamp on the load day or on the day before a window', () => {
    const offsets = new Set(
      factTimestamps(dataset).map((time) => dayOffset(time)),
    );
    for (const ambiguous of [0, -7, -30, -90]) {
      expect(offsets.has(ambiguous)).toBe(false);
    }
    expect(Math.max(...offsets)).toBeLessThan(0);
  });

  it('ends no observation period on the load day or on the day before a window', () => {
    for (const change of dataset.changes) {
      expect([-14, -21, -44, -104]).not.toContain(dayOffset(change.mergedAt));
    }
  });

  it('finishes the last successful collection run at the load time', () => {
    expect(lastRun?.outcome).toBe('succeeded');
    expect(lastRun?.finishedAt).toEqual(LOAD_TIME);
    for (const run of dataset.collectionRuns.slice(0, -1)) {
      expect(run.finishedAt?.getTime()).toBeLessThan(
        lastRun?.startedAt.getTime() ?? 0,
      );
    }
  });
});

describe('golden dataset base: rules of data-model.md', () => {
  it('has unique keys', () => {
    const unique = (values: readonly unknown[]): boolean =>
      new Set(values).size === values.length;
    expect(unique(dataset.changes.map((change) => change.prNumber))).toBe(true);
    expect(unique(dataset.changes.map((change) => change.mergeCommitSha))).toBe(
      true,
    );
    expect(
      unique(
        dataset.aiReviewRounds.map(
          (round) => `${round.prNumber}:${round.commitSha}`,
        ),
      ),
    ).toBe(true);
    expect(
      unique(dataset.deployments.map((deployment) => deployment.runNumber)),
    ).toBe(true);
    expect(
      unique(dataset.deployments.map((deployment) => deployment.runId)),
    ).toBe(true);
    expect(
      unique(dataset.incidents.map((incident) => incident.issueNumber)),
    ).toBe(true);
    const issueNumbers = [
      ...dataset.changes.map((change) => change.prNumber),
      ...dataset.incidents.map((incident) => incident.issueNumber),
    ];
    expect(unique(issueNumbers)).toBe(true);
  });

  it('orders the times of each change', () => {
    for (const change of dataset.changes) {
      expect(change.firstCommitAuthoredAt <= change.openedAt).toBe(true);
      expect(change.openedAt <= change.mergedAt).toBe(true);
      expect(change.mergedAt <= change.sourceUpdatedAt).toBe(true);
    }
  });

  it('gives every AI finding a valid round of the same change and commit', () => {
    for (const finding of dataset.reviewFindings) {
      if (finding.source === 'ai') {
        const round = dataset.aiReviewRounds.find(
          (candidate) =>
            candidate.prNumber === finding.prNumber &&
            candidate.commitSha === finding.commitSha,
        );
        expect(round?.resultStatus).toBe('valid');
      } else {
        expect(finding.severity).toBeNull();
      }
    }
  });

  it('reviews each change before it is merged', () => {
    for (const round of dataset.aiReviewRounds) {
      const change = dataset.changes.find((c) => c.prNumber === round.prNumber);
      expect(change).toBeDefined();
      expect(
        round.firstSubmittedAt < (change?.mergedAt ?? round.firstSubmittedAt),
      ).toBe(true);
    }
  });

  it('links no change to itself and starts every link from a stored change', () => {
    const stored = new Set(dataset.changes.map((change) => change.prNumber));
    for (const link of dataset.changeFixLinks) {
      expect(link.fixingPrNumber).not.toBe(link.fixedPrNumber);
      expect(stored.has(link.fixingPrNumber)).toBe(true);
    }
  });

  it('deploys each change first with the next deployment that brings new commits', () => {
    const forward = dataset.deployments.filter((deployment) =>
      dataset.deploymentCommits.some(
        (c) => c.runNumber === deployment.runNumber,
      ),
    );
    for (const change of dataset.changes) {
      const next = forward.find((d) => d.deployedAt > change.mergedAt);
      expect(change.firstDeploymentRunNumber).toBe(next?.runNumber ?? null);
      const containing = dataset.deploymentCommits
        .filter((commit) => commit.sha === change.mergeCommitSha)
        .map((commit) => commit.runNumber);
      expect(containing).toEqual(
        change.firstDeploymentRunNumber === null
          ? []
          : [change.firstDeploymentRunNumber],
      );
    }
  });

  it('deploys the latest commit a deployment brings', () => {
    for (const deployment of dataset.deployments) {
      const commits = dataset.deploymentCommits
        .filter((commit) => commit.runNumber === deployment.runNumber)
        .map((commit) => commit.sha);
      if (commits.length > 0) {
        expect(deployment.sha).toBe(commits.at(-1));
      }
    }
  });

  it('describes the scenarios in a form the traceability report accepts', () => {
    const report = traceabilityReportSchema.safeParse({
      schemaVersion: 1,
      commitSha: dataset.traceabilitySnapshot.commitSha,
      generatedAt: dataset.traceabilitySnapshot.generatedAt.toISOString(),
      scenarios: dataset.acceptanceScenarios.map((scenario) => ({
        id: scenario.scenarioId,
        spec: scenario.specId,
        tests: scenario.coveringTests,
      })),
      unknownScenarioIds: dataset.traceabilitySnapshot.unknownScenarioIds,
    });
    expect(report.error).toBeUndefined();
  });

  // data-model.md `collection_run.item_counts`: a run writes the changes and
  // incidents of the horizon again, and only the new deployments and scenarios.
  it('counts in the first successful run every item that existed when it started', () => {
    const [firstRun] = dataset.collectionRuns;
    expect(firstRun.outcome).toBe('succeeded');
    const before = (time: Date): boolean => time < firstRun.startedAt;
    const merged = new Set(
      dataset.changes
        .filter((change) => before(change.mergedAt))
        .map((change) => change.prNumber),
    );
    expect(firstRun.itemCounts).toEqual({
      changes: merged.size,
      aiReviewRounds: dataset.aiReviewRounds.filter((round) =>
        merged.has(round.prNumber),
      ).length,
      findings: dataset.reviewFindings.filter((finding) =>
        merged.has(finding.prNumber),
      ).length,
      deployments: dataset.deployments.filter((deployment) =>
        before(deployment.deployedAt),
      ).length,
      incidents: dataset.incidents.filter((incident) =>
        before(incident.openedAt),
      ).length,
      scenarios: dataset.acceptanceScenarios.length,
    });
  });

  it('counts in the last successful run every change and incident, and only the deployments since the run before it', () => {
    const [firstRun] = dataset.collectionRuns;
    expect(lastRun?.itemCounts).toEqual({
      changes: dataset.changes.length,
      aiReviewRounds: dataset.aiReviewRounds.length,
      findings: dataset.reviewFindings.length,
      deployments: dataset.deployments.filter(
        (deployment) => deployment.deployedAt >= firstRun.startedAt,
      ).length,
      incidents: dataset.incidents.length,
      scenarios: 0,
    });
    expect(lastRun?.itemCounts?.deployments).toBe(1);
  });

  it('records no item counts for a failed run', () => {
    for (const run of dataset.collectionRuns) {
      expect(run.itemCounts === null).toBe(run.outcome !== 'succeeded');
    }
  });
});

describe('golden dataset base: display states of research.md R7', () => {
  const deploymentsWithin = (days: number) =>
    dataset.deployments.filter((d) => dayOffset(d.deployedAt) > -days);

  it('has changes awaiting deployment', () => {
    const awaiting = nonBotChanges.filter(
      (change) => change.firstDeploymentRunNumber === null,
    );
    expect(awaiting.length).toBeGreaterThan(0);
  });

  it('has changes under observation, one of them already fixed', () => {
    const underObservation = nonBotChanges.filter(
      (change) => dayOffset(change.mergedAt) > -14,
    );
    expect(underObservation.length).toBeGreaterThan(0);
    expect(
      underObservation.some((change) =>
        dataset.changeFixLinks.some((l) => l.fixedPrNumber === change.prNumber),
      ),
    ).toBe(true);
  });

  it('has fewer than 5 changes that are not AI-assisted, so no comparison group', () => {
    const other = nonBotChanges.filter((change) => !change.aiAssisted);
    expect(other.length).toBeGreaterThan(0);
    expect(other.length).toBeLessThan(5);
  });

  it('has bot changes in the 30-day window', () => {
    expect(
      dataset.changes.some(
        (change) =>
          change.authorType === 'bot' && dayOffset(change.mergedAt) > -30,
      ),
    ).toBe(true);
  });

  it('has 1 to 4 resolved incidents of deployments in the 7-day window', () => {
    const runs = new Set(deploymentsWithin(7).map((d) => d.runNumber));
    const resolved = dataset.incidents.filter(
      (incident) =>
        incident.closedAt !== null &&
        incident.causedByRunNumber !== null &&
        runs.has(incident.causedByRunNumber),
    );
    expect(resolved.length).toBeGreaterThanOrEqual(1);
    expect(resolved.length).toBeLessThan(5);
    expect(deploymentsWithin(7).length).toBeGreaterThanOrEqual(5);
  });

  it('has an open incident', () => {
    expect(
      dataset.incidents.some((incident) => incident.closedAt === null),
    ).toBe(true);
  });

  it('has a rollback and a deployment that resolves one incident and causes another', () => {
    expect(
      dataset.deployments.some(
        (d) =>
          !dataset.deploymentCommits.some((c) => c.runNumber === d.runNumber),
      ),
    ).toBe(true);
    expect(
      dataset.deployments.some(
        (d) =>
          d.type === 'unplanned' &&
          dataset.incidents.some((i) => i.causedByRunNumber === d.runNumber),
      ),
    ).toBe(true);
  });

  it('has two workflow versions, one of them with fewer than 5 changes', () => {
    const counts = new Map<string, number>();
    for (const change of nonBotChanges) {
      if (change.workflowVersion !== null) {
        counts.set(
          change.workflowVersion,
          (counts.get(change.workflowVersion) ?? 0) + 1,
        );
      }
    }
    expect([...counts.keys()].sort()).toEqual(['v1', 'v2']);
    expect(counts.get('v1')).toBeGreaterThanOrEqual(5);
    expect(counts.get('v2')).toBeLessThan(5);
  });

  it('covers both sides of the escape rule', () => {
    const humanOnCommit = dataset.reviewFindings.filter(
      (finding) => finding.source === 'human' && finding.commitSha !== null,
    );
    const roundOf = (prNumber: number, commitSha: string | null) =>
      dataset.aiReviewRounds.find(
        (round) => round.prNumber === prNumber && round.commitSha === commitSha,
      );
    const escaped = humanOnCommit.filter((finding) => {
      const round = roundOf(finding.prNumber, finding.commitSha);
      return round !== undefined && round.firstSubmittedAt < finding.raisedAt;
    });
    const notYetReviewed = humanOnCommit.filter((finding) => {
      const round = roundOf(finding.prNumber, finding.commitSha);
      return round === undefined || round.firstSubmittedAt >= finding.raisedAt;
    });
    expect(escaped.length).toBeGreaterThan(0);
    expect(notYetReviewed.length).toBeGreaterThan(0);
    // The escaped finding is fixed in a commit that the AI reviewer reviews again.
    expect(
      escaped.some((finding) =>
        dataset.aiReviewRounds.some(
          (round) =>
            round.prNumber === finding.prNumber &&
            round.firstSubmittedAt > finding.raisedAt,
        ),
      ),
    ).toBe(true);
    expect(
      dataset.reviewFindings.some(
        (finding) => finding.source === 'human' && finding.commitSha === null,
      ),
    ).toBe(true);
  });

  it('has fixes within and after 14 days, a revert, and a link to a change that is not stored', () => {
    const mergedAt = new Map(
      dataset.changes.map((change) => [change.prNumber, change.mergedAt]),
    );
    const gaps = dataset.changeFixLinks.flatMap((link) => {
      const fixed = mergedAt.get(link.fixedPrNumber);
      const fixing = mergedAt.get(link.fixingPrNumber);
      return fixed && fixing
        ? [(fixing.getTime() - fixed.getTime()) / DAY_MS]
        : [];
    });
    expect(gaps.some((gap) => gap <= 14)).toBe(true);
    expect(gaps.some((gap) => gap > 14)).toBe(true);
    expect(dataset.changeFixLinks.some((link) => link.kind === 'revert')).toBe(
      true,
    );
    expect(
      dataset.changeFixLinks.some((link) => !mergedAt.has(link.fixedPrNumber)),
    ).toBe(true);
  });

  it('has changes without an AI review and changes with incomplete AI review data', () => {
    const reviewed = new Set(
      dataset.aiReviewRounds.map((round) => round.prNumber),
    );
    expect(
      nonBotChanges.some(
        (change) =>
          !reviewed.has(change.prNumber) && dayOffset(change.mergedAt) > -30,
      ),
    ).toBe(true);
    expect(
      dataset.aiReviewRounds.some((round) => round.resultStatus !== 'valid'),
    ).toBe(true);
  });

  it('has findings of every severity and without one', () => {
    const severities = new Set(
      dataset.reviewFindings
        .filter((finding) => finding.source === 'ai')
        .map((finding) => finding.severity),
    );
    expect(severities).toEqual(new Set(['high', 'medium', 'low', null]));
  });

  it('has covered and uncovered scenarios', () => {
    const covered = dataset.acceptanceScenarios.filter(
      (scenario) => scenario.coveringTests.length > 0,
    );
    expect(covered.length).toBeGreaterThan(0);
    expect(covered.length).toBeLessThan(dataset.acceptanceScenarios.length);
  });

  it('tells every commit apart by the first 7 characters the page shows', () => {
    const shas = new Set([
      ...dataset.changes.map((change) => change.mergeCommitSha),
      ...dataset.aiReviewRounds.map((round) => round.commitSha),
      ...dataset.reviewFindings.flatMap((finding) =>
        finding.commitSha === null ? [] : [finding.commitSha],
      ),
      ...dataset.deployments.map((deployment) => deployment.sha),
      ...dataset.deploymentCommits.map((commit) => commit.sha),
      dataset.traceabilitySnapshot.commitSha,
    ]);
    for (const sha of shas) {
      expect(commitShaSchema.safeParse(sha).error).toBeUndefined();
    }
    const shortIds = new Set([...shas].map((sha) => sha.slice(0, 7)));
    expect(shortIds.size).toBe(shas.size);
  });
});

describe('golden dataset base: data-quality warnings in the 30-day window', () => {
  const in30Days = (time: Date): boolean => dayOffset(time) > -30;
  const runs = new Set(dataset.deployments.map((d) => d.runNumber));
  const incidentNumbers = new Set(dataset.incidents.map((i) => i.issueNumber));

  it.each(['missing', 'invalid'] as const)('deployment_record_%s', (status) => {
    expect(
      dataset.deployments.some(
        (d) => d.recordStatus === status && in30Days(d.deployedAt),
      ),
    ).toBe(true);
  });

  it('unplanned_deployment_not_incident', () => {
    expect(
      dataset.deployments.some(
        (d) =>
          d.type === 'unplanned' &&
          !incidentNumbers.has(d.resolvesIncidentNumber) &&
          in30Days(d.deployedAt),
      ),
    ).toBe(true);
  });

  it('incident_missing_deployment and incident_unknown_deployment', () => {
    const recent = dataset.incidents.filter((i) => in30Days(i.openedAt));
    expect(recent.some((i) => i.causedByRunNumber === null)).toBe(true);
    expect(
      recent.some(
        (i) => i.causedByRunNumber !== null && !runs.has(i.causedByRunNumber),
      ),
    ).toBe(true);
  });

  it('ai_review_result_unreadable', () => {
    const merged = new Map(
      dataset.changes.map((change) => [change.prNumber, change.mergedAt]),
    );
    const unreadable = dataset.aiReviewRounds.filter(
      (round) =>
        round.resultStatus !== 'valid' &&
        in30Days(merged.get(round.prNumber) ?? new Date(0)),
    );
    expect(new Set(unreadable.map((round) => round.resultStatus))).toEqual(
      new Set(['missing', 'invalid']),
    );
  });

  it('traceability_report_unavailable and unknown_scenario_id_in_tests', () => {
    expect(dataset.traceabilitySnapshot.reportAvailable).toBe(false);
    expect(
      dataset.traceabilitySnapshot.unknownScenarioIds.length,
    ).toBeGreaterThan(0);
  });
});
