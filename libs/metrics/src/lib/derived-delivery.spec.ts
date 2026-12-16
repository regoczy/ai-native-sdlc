import { describe, expect, it } from 'vitest';
import {
  failedRunNumbers,
  incidentLinkProblem,
  isAwaitingDeployment,
  isBotChange,
  isFailedDeployment,
  isUnplannedLinkBroken,
  withoutBotChanges,
} from './derived-delivery';
import type {
  AuthorType,
  ChangeFact,
  DeploymentFact,
  IncidentFact,
} from './facts';

/** A change with the given number, author type, and first deployment. */
function change(
  prNumber: number,
  authorType: AuthorType,
  firstDeploymentRunNumber: number | null = 10,
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date('2026-12-01T00:00:00Z'),
    mergedAt: new Date('2026-12-02T00:00:00Z'),
    firstCommitAuthoredAt: new Date('2026-11-30T00:00:00Z'),
    mergeCommitSha: `sha-${prNumber}`,
    authorType,
    aiAssisted: false,
    workflowVersion: null,
    specRefs: [],
    firstDeploymentRunNumber,
  };
}

/** An incident with the given number and causing run number. */
function incident(
  issueNumber: number,
  causedByRunNumber: number | null,
): IncidentFact {
  return {
    issueNumber,
    openedAt: new Date('2026-12-03T00:00:00Z'),
    closedAt: null,
    causedByRunNumber,
  };
}

const deployedAt = new Date('2026-12-02T12:00:00Z');

const planned: DeploymentFact = {
  runNumber: 10,
  sha: 'sha-a',
  deployedAt,
  recordStatus: 'valid',
  type: 'planned',
  resolvesIncidentNumber: null,
};

const unplanned: DeploymentFact = {
  runNumber: 11,
  sha: 'sha-b',
  deployedAt,
  recordStatus: 'valid',
  type: 'unplanned',
  resolvesIncidentNumber: 200,
};

const withoutRecord: DeploymentFact = {
  runNumber: 12,
  sha: 'sha-c',
  deployedAt,
  recordStatus: 'missing',
  type: null,
  resolvesIncidentNumber: null,
};

describe('failed deployment (data-model.md "Derived values")', () => {
  it('is a deployment that at least one incident names as its cause', () => {
    const failedRuns = failedRunNumbers([
      incident(200, 10),
      incident(201, 10),
      incident(202, null),
    ]);

    expect(isFailedDeployment(planned, failedRuns)).toBe(true);
    expect(isFailedDeployment(unplanned, failedRuns)).toBe(false);
    expect(isFailedDeployment(withoutRecord, failedRuns)).toBe(false);
  });

  it('can be a deployment without a readable record', () => {
    const failedRuns = failedRunNumbers([incident(200, 12)]);

    expect(isFailedDeployment(withoutRecord, failedRuns)).toBe(true);
  });

  it('can be an unplanned deployment that fails itself', () => {
    const failedRuns = failedRunNumbers([incident(203, 11)]);

    expect(isFailedDeployment(unplanned, failedRuns)).toBe(true);
  });

  it('is no deployment when there are no incidents', () => {
    expect(failedRunNumbers([]).size).toBe(0);
  });
});

describe('broken incident link (data-model.md "Derived values")', () => {
  const runNumbers = new Set([10, 11, 12]);

  it('is valid when the incident names a stored deployment', () => {
    expect(incidentLinkProblem(incident(200, 11), runNumbers)).toBeNull();
  });

  it('is missing when the incident names no deployment', () => {
    expect(incidentLinkProblem(incident(200, null), runNumbers)).toBe(
      'missing',
    );
  });

  it('is unknown when the incident names a run number without a stored deployment', () => {
    expect(incidentLinkProblem(incident(200, 99), runNumbers)).toBe('unknown');
  });
});

describe('broken unplanned deployment link (data-model.md "Derived values")', () => {
  it('is not broken when the unplanned deployment names a stored incident', () => {
    expect(isUnplannedLinkBroken(unplanned, new Set([200]))).toBe(false);
  });

  it('is broken when the unplanned deployment names no stored incident', () => {
    expect(isUnplannedLinkBroken(unplanned, new Set([201]))).toBe(true);
  });

  it('is never broken for a planned deployment or one without a readable record', () => {
    expect(isUnplannedLinkBroken(planned, new Set())).toBe(false);
    expect(isUnplannedLinkBroken(withoutRecord, new Set())).toBe(false);
  });
});

describe('change awaiting deployment (data-model.md "Derived values")', () => {
  it('is a change without a first deployment', () => {
    expect(isAwaitingDeployment(change(1, 'person', null))).toBe(true);
    expect(isAwaitingDeployment(change(2, 'person', 10))).toBe(false);
  });
});

describe('bot changes (FR-021)', () => {
  it('are the changes whose author type is bot', () => {
    expect(isBotChange(change(1, 'bot'))).toBe(true);
    expect(isBotChange(change(2, 'person'))).toBe(false);
    expect(isBotChange(change(3, 'agent'))).toBe(false);
  });

  it('are left out, and the order of the other changes is kept', () => {
    const changes = [
      change(1, 'agent'),
      change(2, 'bot'),
      change(3, 'person'),
      change(4, 'bot'),
    ];

    expect(withoutBotChanges(changes).map((c) => c.prNumber)).toEqual([1, 3]);
  });

  it('leave an empty list when every change is a bot change', () => {
    expect(withoutBotChanges([change(1, 'bot')])).toEqual([]);
  });
});
