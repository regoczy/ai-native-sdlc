import { describe, expect, it } from 'vitest';
import {
  auditRecordListSchema,
  auditRecordSchema,
  collectionRunListSchema,
  collectionRunSchema,
  collectionRunStartedSchema,
  listQuerySchema,
  sessionResponseSchema,
} from './admin';

const itemCounts = {
  changes: 42,
  aiReviewRounds: 61,
  findings: 88,
  deployments: 0,
  incidents: 2,
  scenarios: 18,
};

const succeededRun = {
  id: 7,
  trigger: 'scheduled',
  startedAt: '2026-12-29T14:03:01Z',
  finishedAt: '2026-12-29T14:03:11.250Z',
  outcome: 'succeeded',
  itemCounts,
  errorSummary: null,
};

const runningRun = {
  ...succeededRun,
  trigger: 'manual',
  finishedAt: null,
  outcome: 'running',
  itemCounts: null,
};

const failedRun = {
  ...succeededRun,
  outcome: 'failed',
  itemCounts: null,
  errorSummary: 'GitHubRequestError: GitHub answered a request with status 502',
};

const auditRecord = {
  id: 3,
  occurredAt: '2026-12-29T14:03:01Z',
  action: 'collection.trigger',
  actor: 'maintainer:1234567',
  outcome: 'allowed',
  detail: '7',
};

/** The object without one of its fields. */
function without(value: object, field: string): object {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== field),
  );
}

describe('sessionResponseSchema', () => {
  it.each([
    ['a session', { authenticated: true, expiresAt: '2026-12-29T14:33:11Z' }],
    ['no session', { authenticated: false, expiresAt: null }],
  ])('accepts the response for %s', (_case, body) => {
    expect(sessionResponseSchema.parse(body)).toEqual(body);
  });

  it('strips an identity', () => {
    const body = { authenticated: true, expiresAt: '2026-12-29T14:33:11Z' };
    expect(
      sessionResponseSchema.parse({ ...body, userId: 1234567, login: 'x' }),
    ).toEqual(body);
  });

  it.each([
    ['a session has no end', { authenticated: true, expiresAt: null }],
    [
      'an end is given without a session',
      { authenticated: false, expiresAt: '2026-12-29T14:33:11Z' },
    ],
    ['expiresAt is missing', { authenticated: false }],
    ['authenticated is missing', { expiresAt: null }],
    ['authenticated is text', { authenticated: 'false', expiresAt: null }],
    [
      'expiresAt has an offset instead of Z',
      { authenticated: true, expiresAt: '2026-12-29T15:33:11+01:00' },
    ],
    [
      'expiresAt is a number',
      { authenticated: true, expiresAt: 1_798_554_791 },
    ],
  ])('rejects a response where %s', (_case, body) => {
    expect(sessionResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe('collectionRunSchema', () => {
  it.each([
    ['succeeded', succeededRun],
    ['is still running', runningRun],
    ['failed', failedRun],
  ])('accepts a run that %s', (_case, run) => {
    expect(collectionRunSchema.parse(run)).toEqual(run);
  });

  it.each(Object.keys(succeededRun))('rejects a run without %s', (field) => {
    expect(
      collectionRunSchema.safeParse(without(succeededRun, field)).success,
    ).toBe(false);
  });

  it.each(Object.keys(itemCounts))(
    'rejects item counts without %s',
    (field) => {
      const run = { ...succeededRun, itemCounts: without(itemCounts, field) };
      expect(collectionRunSchema.safeParse(run).success).toBe(false);
    },
  );

  it.each([
    ['the ID is text', { ...succeededRun, id: '7' }],
    ['the ID is 0', { ...succeededRun, id: 0 }],
    ['the trigger is unknown', { ...succeededRun, trigger: 'webhook' }],
    ['the outcome is unknown', { ...succeededRun, outcome: 'cancelled' }],
    [
      'startedAt has an offset instead of Z',
      { ...succeededRun, startedAt: '2026-12-29T15:03:01+01:00' },
    ],
    [
      'finishedAt is a date only',
      { ...succeededRun, finishedAt: '2026-12-29' },
    ],
    [
      'an item count is negative',
      { ...succeededRun, itemCounts: { ...itemCounts, changes: -1 } },
    ],
    [
      'an item count is a fraction',
      { ...succeededRun, itemCounts: { ...itemCounts, findings: 1.5 } },
    ],
  ])('rejects a run where %s', (_case, run) => {
    expect(collectionRunSchema.safeParse(run).success).toBe(false);
  });

  it.each([
    [
      'a running run has an end time',
      { ...runningRun, finishedAt: '2026-12-29T14:03:11Z' },
      'finishedAt',
    ],
    [
      'a succeeded run has no end time',
      { ...succeededRun, finishedAt: null },
      'finishedAt',
    ],
    [
      'a failed run has no end time',
      { ...failedRun, finishedAt: null },
      'finishedAt',
    ],
    [
      'a succeeded run has no item counts',
      { ...succeededRun, itemCounts: null },
      'itemCounts',
    ],
    [
      'a failed run has item counts',
      { ...failedRun, itemCounts },
      'itemCounts',
    ],
    [
      'a running run has item counts',
      { ...runningRun, itemCounts },
      'itemCounts',
    ],
    [
      'a failed run has no error summary',
      { ...failedRun, errorSummary: null },
      'errorSummary',
    ],
    [
      'a succeeded run has an error summary',
      { ...succeededRun, errorSummary: 'Error' },
      'errorSummary',
    ],
  ])('rejects a run where %s', (_case, run, field) => {
    const result = collectionRunSchema.safeParse(run);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([[field]]);
  });
});

describe('collectionRunStartedSchema', () => {
  it('accepts the ID of the run and strips other fields', () => {
    expect(
      collectionRunStartedSchema.parse({ runId: 7, status: 'started' }),
    ).toEqual({ runId: 7 });
  });

  it.each([
    ['the ID is missing', {}],
    ['the ID is text', { runId: '7' }],
    ['the ID is 0', { runId: 0 }],
    ['the ID is a fraction', { runId: 1.5 }],
    ['the ID is null', { runId: null }],
  ])('rejects a response where %s', (_case, body) => {
    expect(collectionRunStartedSchema.safeParse(body).success).toBe(false);
  });
});

describe('auditRecordSchema', () => {
  it.each(['auth.login', 'auth.logout', 'collection.trigger', 'admin.access'])(
    'accepts the action %s',
    (action) => {
      const record = { ...auditRecord, action };
      expect(auditRecordSchema.parse(record)).toEqual(record);
    },
  );

  it.each(['maintainer:1234567', 'github:7654321', 'anonymous'])(
    'accepts the actor %s',
    (actor) => {
      const record = { ...auditRecord, actor };
      expect(auditRecordSchema.parse(record)).toEqual(record);
    },
  );

  it('accepts a refused attempt without a detail', () => {
    const record = { ...auditRecord, outcome: 'refused', detail: null };
    expect(auditRecordSchema.parse(record)).toEqual(record);
  });

  it.each(Object.keys(auditRecord))('rejects a record without %s', (field) => {
    expect(
      auditRecordSchema.safeParse(without(auditRecord, field)).success,
    ).toBe(false);
  });

  it.each([
    ['the ID is text', { id: '3' }],
    ['the time has no time zone', { occurredAt: '2026-12-29T14:03:01' }],
    ['the action is unknown', { action: 'auth.refresh' }],
    ['the outcome is unknown', { outcome: 'failed' }],
    ['the actor is a login', { actor: 'github:some-login' }],
    ['the actor has no ID', { actor: 'maintainer:' }],
    ['the actor has an unknown kind', { actor: 'user:1234567' }],
    ['the actor has text around it', { actor: 'anonymous visitor' }],
    ['the detail is a number', { detail: 7 }],
  ])('rejects a record where %s', (_case, overrides) => {
    expect(
      auditRecordSchema.safeParse({ ...auditRecord, ...overrides }).success,
    ).toBe(false);
  });
});

describe.each([
  ['collectionRunListSchema', collectionRunListSchema, succeededRun],
  ['auditRecordListSchema', auditRecordListSchema, auditRecord],
])('%s', (_name, schema, item) => {
  it.each([0, 1, 200])('accepts a list of %d entries', (length) => {
    const body = { items: Array.from({ length }, () => item) };
    expect(schema.parse(body)).toEqual(body);
  });

  it.each([
    [
      'it has more than 200 entries',
      { items: Array.from({ length: 201 }, () => item) },
    ],
    ['an entry is invalid', { items: [item, { ...item, id: 0 }] }],
    ['items is missing', {}],
    ['the list has no wrapper', [item]],
  ])('rejects a response where %s', (_case, body) => {
    expect(schema.safeParse(body).success).toBe(false);
  });
});

describe('listQuerySchema', () => {
  it.each([
    ['1', 1],
    ['50', 50],
    ['200', 200],
  ])('parses limit=%s as %d', (text, limit) => {
    expect(listQuerySchema.parse({ limit: text })).toEqual({ limit });
  });

  it('defaults to 50 when limit is missing', () => {
    expect(listQuerySchema.parse({})).toEqual({ limit: 50 });
  });

  it('strips other query parameters', () => {
    expect(listQuerySchema.parse({ limit: '10', page: '2' })).toEqual({
      limit: 10,
    });
  });

  it.each([
    ['zero', '0'],
    ['more than 200', '201'],
    ['a negative number', '-1'],
    ['a fraction', '1.5'],
    ['another notation', '1e2'],
    ['a leading zero', '010'],
    ['an empty value', ''],
    ['a value with spaces', ' 50'],
    ['text', 'all'],
    ['a number instead of text', 50],
    ['a repeated parameter', ['10', '20']],
  ])('rejects %s', (_case, limit) => {
    expect(listQuerySchema.safeParse({ limit }).success).toBe(false);
  });
});
