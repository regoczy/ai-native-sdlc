import { z } from 'zod';

/**
 * Severity a reviewer may give to an AI review finding.
 */
export const aiReviewSeveritySchema = z.enum(['high', 'medium', 'low']);

/**
 * One finding of an AI review result block.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/contracts/ai-review-result.md,
 * "Fields". `line` is allowed only together with `path`. Unknown fields are
 * stripped.
 */
export const aiReviewFindingSchema = z
  .object({
    title: z.string().min(1).max(200),
    severity: aiReviewSeveritySchema.optional(),
    path: z.string().max(500).optional(),
    line: z.number().int().min(1).optional(),
  })
  .refine(
    (finding) => finding.line === undefined || finding.path !== undefined,
    {
      message: 'line is allowed only together with path',
      path: ['line'],
    },
  );

/**
 * The JSON object of the AI review result block, version 1.
 *
 * @remarks
 * The block is untrusted input: the consumer parses it as JSON and validates it
 * with this schema, and uses none of it if validation fails. Field rules:
 * specs/001-delivery-metrics/contracts/ai-review-result.md, "Fields". The
 * syntax of the surrounding HTML comment and the size limit belong to the
 * consumer, not to this schema.
 */
export const aiReviewResultSchema = z.object({
  schemaVersion: z.literal(1),
  findings: z.array(aiReviewFindingSchema).max(200),
});

/** A validated AI review result block. */
export type AiReviewResult = z.infer<typeof aiReviewResultSchema>;

/** A validated finding of an AI review result block. */
export type AiReviewFinding = z.infer<typeof aiReviewFindingSchema>;
