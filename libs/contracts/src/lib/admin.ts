import { z } from 'zod';

/** The most entries that a maintainer list returns, and the highest `limit`. */
export const MAX_LIST_LIMIT = 200;

/** The number of entries of a maintainer list when the request names none. */
export const DEFAULT_LIST_LIMIT = 50;

/** A UTC timestamp in ISO 8601 form, for example `2026-12-29T14:03:11Z`. */
const timestampSchema = z.iso.datetime();

/** A count of items: an integer of 0 or more. */
const countSchema = z.number().int().min(0);

/** The ID of a stored row: an integer of 1 or more. */
const rowIdSchema = z.number().int().min(1);

/**
 * The response of `GET /api/auth/session`.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md,
 * "Authentication". `expiresAt` is the end of the session, and `null` without
 * a session. The response never holds an identity; unknown fields are
 * stripped.
 */
export const sessionResponseSchema = z.discriminatedUnion('authenticated', [
  z.object({ authenticated: z.literal(true), expiresAt: timestampSchema }),
  z.object({ authenticated: z.literal(false), expiresAt: z.null() }),
]);

/** The response of `GET /api/auth/session`. */
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/**
 * One collection run, as the maintainer endpoints return it (FR-025).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Maintainer
 * endpoints", and data-model.md `collection_run`. `finishedAt` is `null`
 * exactly while the run is `running`, `itemCounts` is set exactly for a
 * `succeeded` run, and `errorSummary` exactly for a `failed` one. That the
 * summary holds no token, header, or response body (FR-023) belongs to the
 * producer.
 */
export const collectionRunSchema = z
  .object({
    id: rowIdSchema,
    trigger: z.enum(['scheduled', 'manual']),
    startedAt: timestampSchema,
    finishedAt: timestampSchema.nullable(),
    outcome: z.enum(['running', 'succeeded', 'failed']),
    itemCounts: z
      .object({
        changes: countSchema,
        aiReviewRounds: countSchema,
        findings: countSchema,
        deployments: countSchema,
        incidents: countSchema,
        scenarios: countSchema,
      })
      .nullable(),
    errorSummary: z.string().nullable(),
  })
  .refine((run) => (run.finishedAt === null) === (run.outcome === 'running'), {
    message: 'finishedAt must be null exactly while the outcome is running',
    path: ['finishedAt'],
  })
  .refine(
    (run) => (run.itemCounts !== null) === (run.outcome === 'succeeded'),
    {
      message: 'itemCounts must be set exactly if the outcome is succeeded',
      path: ['itemCounts'],
    },
  )
  .refine((run) => (run.errorSummary !== null) === (run.outcome === 'failed'), {
    message: 'errorSummary must be set exactly if the outcome is failed',
    path: ['errorSummary'],
  });

/** One collection run, as the maintainer endpoints return it. */
export type CollectionRun = z.infer<typeof collectionRunSchema>;

/**
 * The response of `POST /api/admin/collection-runs` when it started a run.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Maintainer
 * endpoints". `runId` is the `id` of the run in the {@link CollectionRunList}.
 */
export const collectionRunStartedSchema = z.object({ runId: rowIdSchema });

/** The response of `POST /api/admin/collection-runs` when it started a run. */
export type CollectionRunStarted = z.infer<typeof collectionRunStartedSchema>;

/**
 * One audit record, as the maintainer endpoints return it (FR-025).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Maintainer
 * endpoints", and data-model.md `audit_record`. The actor is
 * `maintainer:<id>`, `github:<id>`, or `anonymous`, where the ID is a numeric
 * GitHub user ID, never a login or a name.
 */
export const auditRecordSchema = z.object({
  id: rowIdSchema,
  occurredAt: timestampSchema,
  action: z.enum([
    'auth.login',
    'auth.logout',
    'collection.trigger',
    'admin.access',
  ]),
  actor: z
    .string()
    .regex(
      /^(?:(?:maintainer|github):[0-9]+|anonymous)$/,
      'actor must be maintainer:<id>, github:<id>, or anonymous',
    ),
  outcome: z.enum(['allowed', 'refused']),
  detail: z.string().nullable(),
});

/** One audit record, as the maintainer endpoints return it. */
export type AuditRecord = z.infer<typeof auditRecordSchema>;

/**
 * Wraps the entries of a maintainer list as `{ "items": [...] }`.
 *
 * @remarks
 * A list has at most {@link MAX_LIST_LIMIT} entries. That they are the newest
 * ones, newest first, belongs to the producer.
 */
function listResponseSchema<Item extends z.ZodType>(item: Item) {
  return z.object({ items: z.array(item).max(MAX_LIST_LIMIT) });
}

/** The response of `GET /api/admin/collection-runs`, newest run first. */
export const collectionRunListSchema = listResponseSchema(collectionRunSchema);

/** The response of `GET /api/admin/collection-runs`. */
export type CollectionRunList = z.infer<typeof collectionRunListSchema>;

/** The response of `GET /api/admin/audit-records`, newest record first. */
export const auditRecordListSchema = listResponseSchema(auditRecordSchema);

/** The response of `GET /api/admin/audit-records`. */
export type AuditRecordList = z.infer<typeof auditRecordListSchema>;

/**
 * The query parameters of the maintainer lists.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Maintainer
 * endpoints". `limit` is a whole number from 1 to {@link MAX_LIST_LIMIT} as
 * plain decimal text; a missing `limit` means {@link DEFAULT_LIST_LIMIT}. Any
 * other value, an empty one, or a repeated parameter fails. Other parameters
 * are stripped.
 */
export const listQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'limit must be a whole number of 1 or more')
    .transform(Number)
    .pipe(z.number().max(MAX_LIST_LIMIT))
    .default(DEFAULT_LIST_LIMIT),
});

/** The parsed query parameters of the maintainer lists. */
export type ListQuery = z.infer<typeof listQuerySchema>;
