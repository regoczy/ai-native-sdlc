import { z } from 'zod';

/**
 * Fields that a deployment record has whatever its type.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/contracts/deployment-record.md,
 * "Fields".
 */
const deploymentRecordBase = z.object({
  schemaVersion: z.literal(1),
  deploymentId: z.string(),
  runNumber: z.number().int().min(1),
  runId: z.number().int().min(1),
  sha: z
    .string()
    .regex(/^[0-9a-f]{40}$/, 'sha must be 40 lowercase hexadecimal characters'),
  deployedAt: z.iso.datetime(),
});

/**
 * The content of `deployment-record.json`, version 1.
 *
 * @remarks
 * The deploy workflow publishes this record because the workflow runs API does
 * not return `workflow_dispatch` inputs. Field rules:
 * specs/001-delivery-metrics/contracts/deployment-record.md, "Fields". A
 * `planned` deployment has `resolvesIncident` null; an `unplanned` one has the
 * issue number of the incident it resolves. `deploymentId` is
 * `deploy-<runNumber>`. Unknown fields are stripped. Whether the record matches
 * the run, and the file size limit, belong to the consumer, not to this schema.
 */
export const deploymentRecordSchema = z
  .discriminatedUnion('type', [
    deploymentRecordBase.extend({
      type: z.literal('planned'),
      resolvesIncident: z.null(),
    }),
    deploymentRecordBase.extend({
      type: z.literal('unplanned'),
      resolvesIncident: z.number().int().min(1),
    }),
  ])
  .refine((record) => record.deploymentId === `deploy-${record.runNumber}`, {
    message: 'deploymentId must be deploy-<runNumber>',
    path: ['deploymentId'],
  });

/** A validated deployment record. */
export type DeploymentRecord = z.infer<typeof deploymentRecordSchema>;
