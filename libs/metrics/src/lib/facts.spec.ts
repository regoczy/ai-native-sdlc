import { describe, expectTypeOf, it } from 'vitest';
import type {
  ChangeFact,
  DeploymentFact,
  Facts,
  FindingSeverity,
  ReviewFindingFact,
} from './facts';

// These tests are type-level: `expectTypeOf` and `@ts-expect-error` are
// checked by the typecheck target, which includes the spec files.

const at = new Date('2026-12-01T00:00:00Z');

/** A deployment with the fields that every deployment has. */
type Deployment<Record> = {
  runNumber: number;
  sha: string;
  deployedAt: Date;
} & Record;

/** A review finding with the fields that every finding has. */
type Finding<Source> = {
  prNumber: number;
  attachedToLine: boolean;
  raisedAt: Date;
} & Source;

describe('facts', () => {
  it('accepts a change without any per-person field (FR-026)', () => {
    const change = {
      prNumber: 12,
      openedAt: at,
      mergedAt: at,
      firstCommitAuthoredAt: at,
      mergeCommitSha: 'a'.repeat(40),
      authorType: 'agent',
      aiAssisted: true,
      workflowVersion: 'v1',
      specRefs: ['001/FR-003'],
      firstDeploymentRunNumber: null,
    } satisfies ChangeFact;
    expectTypeOf(change).toExtend<ChangeFact>();

    const withLogin = {
      ...change,
      // @ts-expect-error a change fact has no login
      authorLogin: 'someone',
    } satisfies ChangeFact;
    expectTypeOf(withLogin).not.toBeNever();
  });

  it('gives an AI finding a commit and a human finding no severity', () => {
    expectTypeOf<FindingSeverity>().toEqualTypeOf<'high' | 'medium' | 'low'>();
    expectTypeOf<
      Finding<{ source: 'human'; commitSha: null; severity: null }>
    >().toExtend<ReviewFindingFact>();
    expectTypeOf<
      Finding<{ source: 'ai'; commitSha: string; severity: 'high' | null }>
    >().toExtend<ReviewFindingFact>();

    expectTypeOf<
      Finding<{ source: 'human'; commitSha: string; severity: 'high' }>
    >().not.toExtend<ReviewFindingFact>();
    expectTypeOf<
      Finding<{ source: 'ai'; commitSha: null; severity: null }>
    >().not.toExtend<ReviewFindingFact>();
  });

  it('links the deployment type to the record status and the incident', () => {
    expectTypeOf<
      Deployment<{
        recordStatus: 'valid';
        type: 'unplanned';
        resolvesIncidentNumber: number;
      }>
    >().toExtend<DeploymentFact>();
    expectTypeOf<
      Deployment<{
        recordStatus: 'missing';
        type: null;
        resolvesIncidentNumber: null;
      }>
    >().toExtend<DeploymentFact>();

    // An unplanned deployment names the incident it resolves.
    expectTypeOf<
      Deployment<{
        recordStatus: 'valid';
        type: 'unplanned';
        resolvesIncidentNumber: null;
      }>
    >().not.toExtend<DeploymentFact>();
    // A planned deployment names no incident.
    expectTypeOf<
      Deployment<{
        recordStatus: 'valid';
        type: 'planned';
        resolvesIncidentNumber: number;
      }>
    >().not.toExtend<DeploymentFact>();
    // The type is known only with a valid record.
    expectTypeOf<
      Deployment<{
        recordStatus: 'invalid';
        type: 'planned';
        resolvesIncidentNumber: null;
      }>
    >().not.toExtend<DeploymentFact>();
    expectTypeOf<
      Deployment<{
        recordStatus: 'valid';
        type: null;
        resolvesIncidentNumber: null;
      }>
    >().not.toExtend<DeploymentFact>();
  });

  it('holds one list per fact table and an optional snapshot', () => {
    const empty: Facts = {
      changes: [],
      aiReviewRounds: [],
      reviewFindings: [],
      changeFixLinks: [],
      deployments: [],
      deploymentCommits: [],
      incidents: [],
      acceptanceScenarios: [],
      traceabilitySnapshot: null,
    };
    expectTypeOf(empty).toExtend<Facts>();
  });
});
