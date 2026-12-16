import type { Facts } from '@ai-native-sdlc/metrics';
import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ChangeTable,
  CollectionRunTable,
  DeploymentTable,
  IncidentTable,
} from '../db/tables';
import { createTestDatabase, type TestDatabase } from '../db/testing';
import { FactsRepository, horizonStart } from './facts.repository';

/** The finish time of the last succeeded run in the tests. */
const AS_OF = new Date('2026-12-01T12:00:00Z');

/** The start of the horizon: 120 days before {@link AS_OF}. */
const HORIZON = new Date('2026-08-03T12:00:00Z');

/** A time before the horizon. */
const OLD = '2026-06-01T09:00:00Z';

/** A commit SHA made of one repeated hexadecimal character. */
function sha(character: string): string {
  return character.repeat(40);
}

/** A collection run that finished with the given outcome. */
function run(
  outcome: 'succeeded' | 'failed',
  finishedAt: string,
): Insertable<CollectionRunTable> {
  return {
    trigger: 'scheduled',
    started_at: new Date(Date.parse(finishedAt) - 60_000),
    finished_at: finishedAt,
    outcome,
    item_counts:
      outcome === 'succeeded'
        ? {
            changes: 0,
            aiReviewRounds: 0,
            findings: 0,
            deployments: 0,
            incidents: 0,
            scenarios: 0,
          }
        : null,
    error_summary: outcome === 'failed' ? 'GitHubError: rate limited' : null,
  };
}

/** A deployment with a valid record of a planned deployment. */
function deployment(
  runNumber: number,
  deployedAt: string,
  overrides: Partial<Insertable<DeploymentTable>> = {},
): Insertable<DeploymentTable> {
  return {
    run_number: runNumber,
    run_id: 9_000_000 + runNumber,
    sha: sha('d'),
    deployed_at: deployedAt,
    record_status: 'valid',
    type: 'planned',
    resolves_incident_number: null,
    ...overrides,
  };
}

/** A change of a person, merged at `mergedAt` and awaiting deployment. */
function change(
  prNumber: number,
  mergedAt: string,
  overrides: Partial<Insertable<ChangeTable>> = {},
): Insertable<ChangeTable> {
  return {
    pr_number: prNumber,
    opened_at: mergedAt,
    merged_at: mergedAt,
    first_commit_authored_at: mergedAt,
    merge_commit_sha: `${prNumber}`.padStart(40, '0'),
    author_type: 'person',
    ai_assisted: false,
    workflow_version: null,
    spec_refs: [],
    first_deployment_run_number: null,
    source_updated_at: mergedAt,
    ...overrides,
  };
}

/** A closed incident with a link to the deployment that caused it. */
function incident(
  issueNumber: number,
  openedAt: string,
  overrides: Partial<Insertable<IncidentTable>> = {},
): Insertable<IncidentTable> {
  return {
    issue_number: issueNumber,
    opened_at: openedAt,
    closed_at: new Date(Date.parse(openedAt) + 3_600_000),
    caused_by_run_number: null,
    ...overrides,
  };
}

describe('FactsRepository', () => {
  let database: TestDatabase;
  let repository: FactsRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
    repository = new FactsRepository(database.db);
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await sql`
      truncate change, deployment, incident, acceptance_scenario,
        traceability_snapshot, collection_run cascade
    `.execute(database.db);
  });

  /** Reads the facts and fails the test if there is no `asOf`. */
  async function readFacts(): Promise<Facts> {
    const snapshot = await repository.read();
    expect(snapshot?.asOf).toEqual(AS_OF);
    return snapshot?.facts as Facts;
  }

  it('starts the horizon 120 days before asOf', () => {
    expect(horizonStart(AS_OF)).toEqual(HORIZON);
  });

  it('returns null before the first succeeded collection run', async () => {
    await database.db
      .insertInto('collection_run')
      .values([
        run('failed', '2026-11-30T12:00:00Z'),
        {
          trigger: 'manual',
          started_at: '2026-12-01T13:00:00Z',
          finished_at: null,
          outcome: 'running',
          item_counts: null,
          error_summary: null,
        },
      ])
      .execute();
    await database.db
      .insertInto('deployment')
      .values(deployment(1, '2026-11-20T10:00:00Z'))
      .execute();

    expect(await repository.read()).toBeNull();
  });

  it('takes asOf from the latest finish time of a succeeded run', async () => {
    await database.db
      .insertInto('collection_run')
      .values([
        run('succeeded', '2026-11-30T12:00:00Z'),
        run('succeeded', AS_OF.toISOString()),
        run('failed', '2026-12-02T12:00:00Z'),
      ])
      .execute();

    expect(await repository.read()).toEqual({
      asOf: AS_OF,
      facts: {
        changes: [],
        aiReviewRounds: [],
        reviewFindings: [],
        changeFixLinks: [],
        deployments: [],
        deploymentCommits: [],
        incidents: [],
        acceptanceScenarios: [],
        traceabilitySnapshot: null,
      },
    });
  });

  it('maps every column of the fact tables to its fact', async () => {
    const db = database.db;
    await db
      .insertInto('collection_run')
      .values(run('succeeded', AS_OF.toISOString()))
      .execute();
    await db
      .insertInto('deployment')
      .values([
        deployment(10, '2026-11-20T10:00:00Z', { sha: sha('a') }),
        deployment(11, '2026-11-25T10:00:00Z', {
          sha: sha('b'),
          type: 'unplanned',
          resolves_incident_number: 500,
        }),
        deployment(12, '2026-11-26T10:00:00Z', {
          sha: sha('c'),
          record_status: 'invalid',
          type: null,
        }),
      ])
      .execute();
    await db
      .insertInto('deployment_commit')
      .values([
        { run_number: 10, sha: sha('1') },
        { run_number: 10, sha: sha('2') },
      ])
      .execute();
    await db
      .insertInto('change')
      .values([
        change(100, '2026-11-19T15:00:00Z', {
          opened_at: '2026-11-18T08:00:00Z',
          first_commit_authored_at: '2026-11-17T07:30:00Z',
          merge_commit_sha: sha('1'),
          author_type: 'agent',
          ai_assisted: true,
          workflow_version: 'v1',
          spec_refs: ['001/US1', '001/FR-003'],
          first_deployment_run_number: 10,
        }),
        change(101, '2026-11-27T15:00:00Z', { author_type: 'bot' }),
      ])
      .execute();
    await db
      .insertInto('ai_review_round')
      .values([
        {
          pr_number: 100,
          commit_sha: sha('e'),
          first_submitted_at: '2026-11-18T09:00:00Z',
          result_status: 'valid',
        },
        {
          pr_number: 100,
          commit_sha: sha('f'),
          first_submitted_at: '2026-11-19T09:00:00Z',
          result_status: 'missing',
        },
      ])
      .execute();
    await db
      .insertInto('review_finding')
      .values([
        {
          pr_number: 100,
          source: 'ai',
          commit_sha: sha('e'),
          severity: 'high',
          attached_to_line: true,
          raised_at: '2026-11-18T09:00:00Z',
        },
        {
          pr_number: 100,
          source: 'ai',
          commit_sha: sha('e'),
          severity: null,
          attached_to_line: false,
          raised_at: '2026-11-18T09:00:00Z',
        },
        {
          pr_number: 100,
          source: 'human',
          commit_sha: null,
          severity: null,
          attached_to_line: true,
          raised_at: '2026-11-19T10:00:00Z',
        },
      ])
      .execute();
    await db
      .insertInto('change_fix_link')
      .values({ fixing_pr_number: 100, fixed_pr_number: 7, kind: 'revert' })
      .execute();
    await db
      .insertInto('incident')
      .values([
        incident(500, '2026-11-21T10:00:00Z', {
          closed_at: '2026-11-25T11:00:00Z',
          caused_by_run_number: 10,
        }),
        incident(501, '2026-11-28T10:00:00Z', { closed_at: null }),
      ])
      .execute();
    await db
      .insertInto('acceptance_scenario')
      .values([
        {
          scenario_id: '001/US1-AS1',
          spec_id: '001',
          covering_tests: ['dashboard > 001/US1-AS1 shows the metrics'],
        },
        { scenario_id: '001/US1-AS2', spec_id: '001', covering_tests: [] },
      ])
      .execute();
    await db
      .insertInto('traceability_snapshot')
      .values({
        id: 1,
        commit_sha: sha('9'),
        generated_at: '2026-11-30T13:52:40Z',
        unknown_scenario_ids: ['001/US7-AS1'],
        report_available: false,
      })
      .execute();

    expect(await readFacts()).toEqual({
      changes: [
        {
          prNumber: 100,
          openedAt: new Date('2026-11-18T08:00:00Z'),
          mergedAt: new Date('2026-11-19T15:00:00Z'),
          firstCommitAuthoredAt: new Date('2026-11-17T07:30:00Z'),
          mergeCommitSha: sha('1'),
          authorType: 'agent',
          aiAssisted: true,
          workflowVersion: 'v1',
          specRefs: ['001/US1', '001/FR-003'],
          firstDeploymentRunNumber: 10,
        },
        {
          prNumber: 101,
          openedAt: new Date('2026-11-27T15:00:00Z'),
          mergedAt: new Date('2026-11-27T15:00:00Z'),
          firstCommitAuthoredAt: new Date('2026-11-27T15:00:00Z'),
          mergeCommitSha: '101'.padStart(40, '0'),
          authorType: 'bot',
          aiAssisted: false,
          workflowVersion: null,
          specRefs: [],
          firstDeploymentRunNumber: null,
        },
      ],
      aiReviewRounds: [
        {
          prNumber: 100,
          commitSha: sha('e'),
          firstSubmittedAt: new Date('2026-11-18T09:00:00Z'),
          resultStatus: 'valid',
        },
        {
          prNumber: 100,
          commitSha: sha('f'),
          firstSubmittedAt: new Date('2026-11-19T09:00:00Z'),
          resultStatus: 'missing',
        },
      ],
      reviewFindings: [
        {
          prNumber: 100,
          source: 'ai',
          commitSha: sha('e'),
          severity: 'high',
          attachedToLine: true,
          raisedAt: new Date('2026-11-18T09:00:00Z'),
        },
        {
          prNumber: 100,
          source: 'ai',
          commitSha: sha('e'),
          severity: null,
          attachedToLine: false,
          raisedAt: new Date('2026-11-18T09:00:00Z'),
        },
        {
          prNumber: 100,
          source: 'human',
          commitSha: null,
          severity: null,
          attachedToLine: true,
          raisedAt: new Date('2026-11-19T10:00:00Z'),
        },
      ],
      changeFixLinks: [
        { fixingPrNumber: 100, fixedPrNumber: 7, kind: 'revert' },
      ],
      deployments: [
        {
          runNumber: 10,
          sha: sha('a'),
          deployedAt: new Date('2026-11-20T10:00:00Z'),
          recordStatus: 'valid',
          type: 'planned',
          resolvesIncidentNumber: null,
        },
        {
          runNumber: 11,
          sha: sha('b'),
          deployedAt: new Date('2026-11-25T10:00:00Z'),
          recordStatus: 'valid',
          type: 'unplanned',
          resolvesIncidentNumber: 500,
        },
        {
          runNumber: 12,
          sha: sha('c'),
          deployedAt: new Date('2026-11-26T10:00:00Z'),
          recordStatus: 'invalid',
          type: null,
          resolvesIncidentNumber: null,
        },
      ],
      deploymentCommits: [
        { runNumber: 10, sha: sha('1') },
        { runNumber: 10, sha: sha('2') },
      ],
      incidents: [
        {
          issueNumber: 500,
          openedAt: new Date('2026-11-21T10:00:00Z'),
          closedAt: new Date('2026-11-25T11:00:00Z'),
          causedByRunNumber: 10,
        },
        {
          issueNumber: 501,
          openedAt: new Date('2026-11-28T10:00:00Z'),
          closedAt: null,
          causedByRunNumber: null,
        },
      ],
      acceptanceScenarios: [
        {
          scenarioId: '001/US1-AS1',
          specId: '001',
          coveringTests: ['dashboard > 001/US1-AS1 shows the metrics'],
        },
        { scenarioId: '001/US1-AS2', specId: '001', coveringTests: [] },
      ],
      traceabilitySnapshot: {
        commitSha: sha('9'),
        generatedAt: new Date('2026-11-30T13:52:40Z'),
        unknownScenarioIds: ['001/US7-AS1'],
        reportAvailable: false,
      },
    });
  });

  it('reads the rows of the horizon and the older rows they refer to, and no other row', async () => {
    const db = database.db;
    const justBefore = new Date(HORIZON.getTime() - 1).toISOString();
    await db
      .insertInto('collection_run')
      .values(run('succeeded', AS_OF.toISOString()))
      .execute();
    await db
      .insertInto('deployment')
      .values([
        // In the horizon; 21 resolves the old incident 600.
        deployment(20, HORIZON.toISOString()),
        deployment(21, '2026-11-25T10:00:00Z', {
          type: 'unplanned',
          resolves_incident_number: 600,
        }),
        // Before the horizon: 1 caused an incident of the horizon, 2 is the
        // first deployment of a change of the horizon, 3 caused an open
        // incident. 4, 5, and 6 are named by no row read.
        deployment(1, OLD),
        deployment(2, OLD),
        deployment(3, OLD),
        deployment(4, justBefore),
        deployment(5, OLD),
        deployment(6, OLD),
      ])
      .execute();
    await db
      .insertInto('deployment_commit')
      .values([
        { run_number: 20, sha: sha('1') },
        { run_number: 2, sha: sha('2') },
        { run_number: 5, sha: sha('5') },
      ])
      .execute();
    await db
      .insertInto('change')
      .values([
        // In the horizon, one of them deployed by the old deployment 2.
        change(200, HORIZON.toISOString(), { first_deployment_run_number: 20 }),
        change(201, '2026-09-01T10:00:00Z', { first_deployment_run_number: 2 }),
        // Before the horizon: 101 awaits deployment, 102 was deployed in the
        // horizon, 103 was deployed before it.
        change(101, OLD),
        change(102, OLD, { first_deployment_run_number: 21 }),
        change(103, justBefore, { first_deployment_run_number: 5 }),
      ])
      .execute();
    await db
      .insertInto('ai_review_round')
      .values(
        [200, 103].map((prNumber) => ({
          pr_number: prNumber,
          commit_sha: sha('e'),
          first_submitted_at: OLD,
          result_status: 'valid' as const,
        })),
      )
      .execute();
    await db
      .insertInto('review_finding')
      .values(
        [200, 103].map((prNumber) => ({
          pr_number: prNumber,
          source: 'human' as const,
          commit_sha: sha('e'),
          severity: null,
          attached_to_line: false,
          raised_at: OLD,
        })),
      )
      .execute();
    await db
      .insertInto('change_fix_link')
      .values([
        { fixing_pr_number: 200, fixed_pr_number: 103, kind: 'fixes_change' },
        { fixing_pr_number: 103, fixed_pr_number: 99, kind: 'revert' },
      ])
      .execute();
    await db
      .insertInto('incident')
      .values([
        // In the horizon, caused by the old deployment 1.
        incident(500, HORIZON.toISOString(), { caused_by_run_number: 1 }),
        // Before the horizon: 600 is resolved by 21, 601 was caused by 20,
        // 602 is open and caused by 3. 603 and 604 are closed and named by no
        // deployment of the horizon.
        incident(600, OLD),
        incident(601, OLD, { caused_by_run_number: 20 }),
        incident(602, OLD, { closed_at: null, caused_by_run_number: 3 }),
        incident(603, justBefore, { caused_by_run_number: 6 }),
        incident(604, OLD, { caused_by_run_number: 4 }),
      ])
      .execute();

    const facts = await readFacts();

    expect(facts.changes.map((row) => row.prNumber)).toEqual([
      101, 102, 200, 201,
    ]);
    expect(facts.incidents.map((row) => row.issueNumber)).toEqual([
      500, 600, 601, 602,
    ]);
    expect(facts.deployments.map((row) => row.runNumber)).toEqual([
      1, 2, 3, 20, 21,
    ]);
    expect(facts.deploymentCommits).toEqual([
      { runNumber: 2, sha: sha('2') },
      { runNumber: 20, sha: sha('1') },
    ]);
    expect(facts.aiReviewRounds.map((row) => row.prNumber)).toEqual([200]);
    expect(facts.reviewFindings.map((row) => row.prNumber)).toEqual([200]);
    expect(facts.changeFixLinks).toEqual([
      { fixingPrNumber: 200, fixedPrNumber: 103, kind: 'fixes_change' },
    ]);
  });
});
