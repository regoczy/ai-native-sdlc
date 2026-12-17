import {
  aiWorkflowSchema,
  deliverySchema,
  traceabilitySchema,
} from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import { metricDefinitions, type MetricName } from './definitions';

const deliveryNames = Object.keys(deliverySchema.shape);
const aiWorkflowNames = Object.keys(aiWorkflowSchema.shape);
const traceabilityNames = Object.keys(traceabilitySchema.shape);

/** The definition registered under a metric name of the response. */
const definitionOf = (name: string) => metricDefinitions[name as MetricName];

describe('metricDefinitions', () => {
  it('has one definition per metric of the delivery, AI workflow, and traceability sections, under the same name', () => {
    expect(Object.keys(metricDefinitions).sort()).toEqual(
      [...deliveryNames, ...aiWorkflowNames, ...traceabilityNames].sort(),
    );
    expect(Object.keys(metricDefinitions)).toHaveLength(12);
  });

  it.each(deliveryNames)(
    '%s is a DORA metric attributed by deployment time',
    (name) => {
      expect(definitionOf(name).origin).toBe('dora');
      expect(definitionOf(name).attribution.basis).toBe('deployment_time');
    },
  );

  it.each([...aiWorkflowNames, ...traceabilityNames])(
    '%s is labelled project-specific',
    (name) => {
      expect(definitionOf(name).origin).toBe('project_specific');
    },
  );

  it.each([
    ['aiAssistedShare', 'merge_time'],
    ['aiReviewFindings', 'merge_time'],
    ['reviewFixRounds', 'merge_time'],
    ['aiReviewEscapeRate', 'merge_time'],
    ['followUpFixRate', 'observation_end'],
    ['specReferenceShare', 'merge_time'],
    ['scenarioCoverage', 'snapshot'],
  ] as const)('%s is attributed by %s', (name, basis) => {
    expect(metricDefinitions[name].attribution.basis).toBe(basis);
  });
});
