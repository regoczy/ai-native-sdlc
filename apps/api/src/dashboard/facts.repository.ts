import type {
  AcceptanceScenarioFact,
  AiReviewRoundFact,
  ChangeFact,
  ChangeFixLinkFact,
  DeploymentCommitFact,
  DeploymentFact,
  Facts,
  IncidentFact,
  ReviewFindingFact,
  TraceabilitySnapshotFact,
} from '@ai-native-sdlc/metrics';
import { Inject, Injectable } from '@nestjs/common';
import type { Selectable, Transaction } from 'kysely';
import type { Db } from '../db/db';
import { DB } from '../db/db.module';
import type {
  ChangeTable,
  Database,
  DeploymentTable,
  IncidentTable,
  ReviewFindingTable,
} from '../db/tables';

/** The length of the horizon of the facts, in days (research.md R15). */
export const HORIZON_DAYS = 120;

/** The length of a day in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** `asOf` and the facts that describe the same completed collection run. */
export interface FactsSnapshot {
  /** The finish time of the last succeeded collection run. */
  readonly asOf: Date;
  /** The facts of the horizon before `asOf` and the older rows they refer to. */
  readonly facts: Facts;
}

/**
 * The start of the horizon of the facts: {@link HORIZON_DAYS} days before
 * `asOf`.
 *
 * @param asOf - The finish time of the last succeeded collection run.
 * @returns The earliest time that is in the horizon.
 */
export function horizonStart(asOf: Date): Date {
  return new Date(asOf.getTime() - HORIZON_DAYS * DAY_MS);
}

/**
 * The distinct numbers of a list, without `null`.
 *
 * @param values - The numbers.
 */
function distinctNumbers(values: readonly (number | null)[]): number[] {
  return [...new Set(values.filter((value) => value !== null))];
}

/**
 * A change fact from its row.
 *
 * @param row - The row of the table `change`.
 */
function toChange(row: Selectable<ChangeTable>): ChangeFact {
  return {
    prNumber: row.pr_number,
    openedAt: row.opened_at,
    mergedAt: row.merged_at,
    firstCommitAuthoredAt: row.first_commit_authored_at,
    mergeCommitSha: row.merge_commit_sha,
    authorType: row.author_type,
    aiAssisted: row.ai_assisted,
    workflowVersion: row.workflow_version,
    specRefs: row.spec_refs,
    firstDeploymentRunNumber: row.first_deployment_run_number,
  };
}

/**
 * A review finding fact from its row.
 *
 * @param row - The row of the table `review_finding`.
 * @throws Error if an AI finding has no commit, which the schema forbids.
 */
function toReviewFinding(
  row: Selectable<ReviewFindingTable>,
): ReviewFindingFact {
  const base = {
    prNumber: row.pr_number,
    attachedToLine: row.attached_to_line,
    raisedAt: row.raised_at,
  };
  if (row.source === 'human') {
    return {
      ...base,
      source: 'human',
      commitSha: row.commit_sha,
      severity: null,
    };
  }
  if (row.commit_sha === null) {
    throw new Error(`AI finding ${row.id} has no commit`);
  }
  return {
    ...base,
    source: 'ai',
    commitSha: row.commit_sha,
    severity: row.severity,
  };
}

/**
 * A deployment fact from its row.
 *
 * @param row - The row of the table `deployment`.
 * @throws Error if the type and the resolved incident break the rules of the
 * record status, which the schema forbids.
 */
function toDeployment(row: Selectable<DeploymentTable>): DeploymentFact {
  const base = {
    runNumber: row.run_number,
    sha: row.sha,
    deployedAt: row.deployed_at,
  };
  if (row.record_status !== 'valid' && row.type === null) {
    return {
      ...base,
      recordStatus: row.record_status,
      type: null,
      resolvesIncidentNumber: null,
    };
  }
  if (row.record_status === 'valid' && row.type === 'planned') {
    return {
      ...base,
      recordStatus: 'valid',
      type: 'planned',
      resolvesIncidentNumber: null,
    };
  }
  if (
    row.record_status === 'valid' &&
    row.type === 'unplanned' &&
    row.resolves_incident_number !== null
  ) {
    return {
      ...base,
      recordStatus: 'valid',
      type: 'unplanned',
      resolvesIncidentNumber: row.resolves_incident_number,
    };
  }
  throw new Error(
    `deployment ${row.run_number} breaks the rules of its record`,
  );
}

/**
 * An incident fact from its row.
 *
 * @param row - The row of the table `incident`.
 */
function toIncident(row: Selectable<IncidentTable>): IncidentFact {
  return {
    issueNumber: row.issue_number,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    causedByRunNumber: row.caused_by_run_number,
  };
}

/**
 * Reads `asOf` and the facts of the dashboard from the database.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md, "Facts read for the
 * dashboard", and research.md R15. `asOf` and the facts are read in one
 * read-only transaction, so that a collection run that commits in between
 * cannot mix two states.
 */
@Injectable()
export class FactsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Reads `asOf` and the facts it describes.
   *
   * @returns The snapshot, or `null` before the first succeeded collection
   * run.
   */
  async read(): Promise<FactsSnapshot | null> {
    return this.db
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (trx) => {
        const asOf = await readAsOf(trx);
        return asOf === null
          ? null
          : { asOf, facts: await readFacts(trx, asOf) };
      });
  }
}

/**
 * Reads `asOf`: the latest finish time of a succeeded collection run.
 *
 * @param trx - The transaction.
 * @returns `asOf`, or `null` if no run has succeeded.
 */
async function readAsOf(trx: Transaction<Database>): Promise<Date | null> {
  const row = await trx
    .selectFrom('collection_run')
    .select((eb) => eb.fn.max('finished_at').as('as_of'))
    .where('outcome', '=', 'succeeded')
    .executeTakeFirst();
  return row?.as_of ?? null;
}

/**
 * Reads the facts of the horizon before `asOf` and the older rows they refer
 * to.
 *
 * @param trx - The transaction.
 * @param asOf - The finish time of the last succeeded collection run.
 * @returns The facts, each list in the order of its primary key.
 */
async function readFacts(
  trx: Transaction<Database>,
  asOf: Date,
): Promise<Facts> {
  const horizon = horizonStart(asOf);
  const horizonDeployments = trx
    .selectFrom('deployment')
    .where('deployed_at', '>=', horizon);

  const changeRows = await trx
    .selectFrom('change')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('merged_at', '>=', horizon),
        eb('first_deployment_run_number', 'is', null),
        eb(
          'first_deployment_run_number',
          'in',
          horizonDeployments.select('run_number'),
        ),
      ]),
    )
    .orderBy('pr_number')
    .execute();

  const incidentRows = await trx
    .selectFrom('incident')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('opened_at', '>=', horizon),
        eb('closed_at', 'is', null),
        eb(
          'caused_by_run_number',
          'in',
          horizonDeployments.select('run_number'),
        ),
        eb(
          'issue_number',
          'in',
          horizonDeployments
            .select('resolves_incident_number')
            .where('resolves_incident_number', 'is not', null),
        ),
      ]),
    )
    .orderBy('issue_number')
    .execute();

  const referencedRuns = distinctNumbers([
    ...changeRows.map((row) => row.first_deployment_run_number),
    ...incidentRows.map((row) => row.caused_by_run_number),
  ]);
  const deploymentRows = await trx
    .selectFrom('deployment')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('deployed_at', '>=', horizon),
        eb('run_number', '=', eb.fn.any(eb.val(referencedRuns))),
      ]),
    )
    .orderBy('run_number')
    .execute();

  const prNumbers = changeRows.map((row) => row.pr_number);
  const runNumbers = deploymentRows.map((row) => row.run_number);

  const [
    roundRows,
    findingRows,
    fixLinkRows,
    deploymentCommitRows,
    scenarioRows,
    snapshotRow,
  ] = await Promise.all([
    trx
      .selectFrom('ai_review_round')
      .selectAll()
      .where((eb) => eb('pr_number', '=', eb.fn.any(eb.val(prNumbers))))
      .orderBy(['pr_number', 'commit_sha'])
      .execute(),
    trx
      .selectFrom('review_finding')
      .selectAll()
      .where((eb) => eb('pr_number', '=', eb.fn.any(eb.val(prNumbers))))
      .orderBy('id')
      .execute(),
    trx
      .selectFrom('change_fix_link')
      .selectAll()
      .where((eb) => eb('fixing_pr_number', '=', eb.fn.any(eb.val(prNumbers))))
      .orderBy(['fixing_pr_number', 'fixed_pr_number', 'kind'])
      .execute(),
    trx
      .selectFrom('deployment_commit')
      .selectAll()
      .where((eb) => eb('run_number', '=', eb.fn.any(eb.val(runNumbers))))
      .orderBy(['run_number', 'sha'])
      .execute(),
    trx
      .selectFrom('acceptance_scenario')
      .selectAll()
      .orderBy('scenario_id')
      .execute(),
    trx.selectFrom('traceability_snapshot').selectAll().executeTakeFirst(),
  ]);

  const aiReviewRounds: AiReviewRoundFact[] = roundRows.map((row) => ({
    prNumber: row.pr_number,
    commitSha: row.commit_sha,
    firstSubmittedAt: row.first_submitted_at,
    resultStatus: row.result_status,
  }));
  const changeFixLinks: ChangeFixLinkFact[] = fixLinkRows.map((row) => ({
    fixingPrNumber: row.fixing_pr_number,
    fixedPrNumber: row.fixed_pr_number,
    kind: row.kind,
  }));
  const deploymentCommits: DeploymentCommitFact[] = deploymentCommitRows.map(
    (row) => ({ runNumber: row.run_number, sha: row.sha }),
  );
  const acceptanceScenarios: AcceptanceScenarioFact[] = scenarioRows.map(
    (row) => ({
      scenarioId: row.scenario_id,
      specId: row.spec_id,
      coveringTests: row.covering_tests,
    }),
  );
  const traceabilitySnapshot: TraceabilitySnapshotFact | null =
    snapshotRow === undefined
      ? null
      : {
          commitSha: snapshotRow.commit_sha,
          generatedAt: snapshotRow.generated_at,
          unknownScenarioIds: snapshotRow.unknown_scenario_ids,
          reportAvailable: snapshotRow.report_available,
        };

  return {
    changes: changeRows.map(toChange),
    aiReviewRounds,
    reviewFindings: findingRows.map(toReviewFinding),
    changeFixLinks,
    deployments: deploymentRows.map(toDeployment),
    deploymentCommits,
    incidents: incidentRows.map(toIncident),
    acceptanceScenarios,
    traceabilitySnapshot,
  };
}
