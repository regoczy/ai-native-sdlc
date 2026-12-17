import { z } from 'zod';

/**
 * Pattern of an acceptance scenario ID, for example `001/US1-AS3`.
 *
 * @remarks
 * The first three digits are the spec number; the producer derives the ID from
 * the spec directory, the user story heading, and the position of the scenario
 * in its list.
 */
const scenarioIdPattern = /^\d{3}\/US\d+-AS\d+$/;

/** An acceptance scenario ID, for example `001/US1-AS3`. */
export const scenarioIdSchema = z
  .string()
  .regex(scenarioIdPattern, 'must be a scenario ID such as 001/US1-AS3');

/**
 * One acceptance scenario of a traceability report and the passed tests that
 * cover it.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/contracts/traceability-report.md,
 * "Fields". `spec` must be the three-digit prefix of `id`. Unknown fields are
 * stripped.
 */
export const traceabilityScenarioSchema = z
  .object({
    id: scenarioIdSchema,
    spec: z.string(),
    tests: z.array(z.string().max(300)).max(50),
  })
  .refine((scenario) => scenario.spec === scenario.id.slice(0, 3), {
    message: 'spec must be the three-digit prefix of id',
    path: ['spec'],
  });

/** The SHA of a commit: 40 lowercase hexadecimal characters. */
export const commitShaSchema = z
  .string()
  .regex(
    /^[0-9a-f]{40}$/,
    'commitSha must be 40 lowercase hexadecimal characters',
  );

/**
 * The content of `traceability-report.json`, version 1.
 *
 * @remarks
 * The CI workflow on main publishes this report as the source of scenario
 * coverage (FR-013). Field rules:
 * specs/001-delivery-metrics/contracts/traceability-report.md, "Fields".
 * `scenarios` is sorted by `id` in character code order, and each `id` occurs
 * once. Unknown fields are stripped. Whether `commitSha` matches the run, and
 * the file size limit, belong to the consumer, not to this schema.
 */
export const traceabilityReportSchema = z.object({
  schemaVersion: z.literal(1),
  commitSha: commitShaSchema,
  generatedAt: z.iso.datetime(),
  scenarios: z
    .array(traceabilityScenarioSchema)
    .max(2000)
    .superRefine((scenarios, ctx) => {
      for (let index = 1; index < scenarios.length; index++) {
        const previous = scenarios[index - 1].id;
        const current = scenarios[index].id;
        if (current === previous) {
          ctx.addIssue({
            code: 'custom',
            message: `scenario ID ${current} occurs more than once`,
            path: [index, 'id'],
          });
        } else if (current < previous) {
          ctx.addIssue({
            code: 'custom',
            message: 'scenarios must be sorted by id',
            path: [index, 'id'],
          });
        }
      }
    }),
  unknownScenarioIds: z.array(scenarioIdSchema),
});

/** A validated traceability report. */
export type TraceabilityReport = z.infer<typeof traceabilityReportSchema>;

/** A validated scenario entry of a traceability report. */
export type TraceabilityScenario = z.infer<typeof traceabilityScenarioSchema>;
