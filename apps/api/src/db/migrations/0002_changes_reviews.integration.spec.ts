import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  AiReviewRoundTable,
  ChangeFixLinkTable,
  ChangeTable,
  ReviewFindingTable,
} from '../tables';
import { createTestDatabase, type TestDatabase } from '../testing';

type NewChange = Insertable<ChangeTable>;
type NewRound = Insertable<AiReviewRoundTable>;
type NewFinding = Insertable<ReviewFindingTable>;
type NewFixLink = Insertable<ChangeFixLinkTable>;

/** Column values of a row, not type-checked, so that a test can break a rule. */
type Loose<T> = Partial<Record<keyof T, unknown>>;

/** A change that meets every rule of the table. */
const CHANGE: NewChange = {
  pr_number: 12,
  opened_at: '2026-12-01T08:00:00Z',
  merged_at: '2026-12-01T12:00:00Z',
  first_commit_authored_at: '2026-12-01T07:30:00Z',
  merge_commit_sha: 'a'.repeat(40),
  author_type: 'agent',
  ai_assisted: true,
  workflow_version: 'v1',
  spec_refs: ['001/US1', '001/FR-003'],
  first_deployment_run_number: null,
  source_updated_at: '2026-12-01T12:00:05Z',
};

/** A round of {@link CHANGE} with a valid result. */
const ROUND: NewRound = {
  pr_number: 12,
  commit_sha: 'b'.repeat(40),
  first_submitted_at: '2026-12-01T09:00:00Z',
  result_status: 'valid',
};

/** An AI finding of {@link ROUND}. */
const AI_FINDING: NewFinding = {
  pr_number: 12,
  source: 'ai',
  commit_sha: 'b'.repeat(40),
  severity: 'medium',
  attached_to_line: true,
  raised_at: '2026-12-01T09:00:00Z',
};

/** A human finding of {@link CHANGE}. */
const HUMAN_FINDING: NewFinding = {
  pr_number: 12,
  source: 'human',
  commit_sha: 'b'.repeat(40),
  severity: null,
  attached_to_line: false,
  raised_at: '2026-12-01T10:00:00Z',
};

/** A link by which {@link CHANGE} fixes an earlier change. */
const FIX_LINK: NewFixLink = {
  fixing_pr_number: 12,
  fixed_pr_number: 9,
  kind: 'fixes_change',
};

describe('migration 0002_changes_reviews', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await sql`truncate change, deployment cascade`.execute(database.db);
  });

  async function insertChange(overrides: Loose<NewChange> = {}): Promise<void> {
    await database.db
      .insertInto('change')
      .values({ ...CHANGE, ...overrides } as NewChange)
      .execute();
  }

  async function insertRound(overrides: Loose<NewRound> = {}): Promise<void> {
    await database.db
      .insertInto('ai_review_round')
      .values({ ...ROUND, ...overrides } as NewRound)
      .execute();
  }

  async function insertFinding(
    base: NewFinding,
    overrides: Loose<NewFinding> = {},
  ): Promise<void> {
    await database.db
      .insertInto('review_finding')
      .values({ ...base, ...overrides } as NewFinding)
      .execute();
  }

  async function insertFixLink(
    overrides: Loose<NewFixLink> = {},
  ): Promise<void> {
    await database.db
      .insertInto('change_fix_link')
      .values({ ...FIX_LINK, ...overrides } as NewFixLink)
      .execute();
  }

  /** Returns the definitions of the named index, as `pg_indexes` gives them. */
  async function indexDefinitions(name: string): Promise<string[]> {
    const indexes = await sql<{ indexdef: string }>`
      select indexdef from pg_indexes where indexname = ${name}
    `.execute(database.db);
    return indexes.rows.map((row) => row.indexdef);
  }

  describe('change', () => {
    it.each<[string, Partial<NewChange>]>([
      ['an AI-assisted change of the agent', {}],
      [
        'a change of a person without a workflow version or spec references',
        {
          author_type: 'person',
          ai_assisted: false,
          workflow_version: null,
          spec_refs: [],
        },
      ],
      ['a change of a bot', { author_type: 'bot' }],
      [
        'a change merged at the moment it was opened',
        { merged_at: '2026-12-01T08:00:00Z' },
      ],
      [
        'a workflow version of 32 characters from the whole allowed set',
        { workflow_version: 'Az09._-' + 'x'.repeat(25) },
      ],
      [
        'every form of spec reference',
        { spec_refs: ['001/US2', '001/US1-AS3', '001/FR-003', '002/SC-010'] },
      ],
    ])('accepts %s', async (_name, overrides) => {
      await insertChange(overrides);

      const row = await database.db
        .selectFrom('change')
        .selectAll()
        .executeTakeFirstOrThrow();
      expect(row).toEqual({
        ...CHANGE,
        ...overrides,
        opened_at: new Date(String(CHANGE.opened_at)),
        merged_at: new Date(String(overrides.merged_at ?? CHANGE.merged_at)),
        first_commit_authored_at: new Date(
          String(CHANGE.first_commit_authored_at),
        ),
        source_updated_at: new Date(String(CHANGE.source_updated_at)),
      });
    });

    it('accepts a change that links to a stored deployment', async () => {
      await database.db
        .insertInto('deployment')
        .values({
          run_number: 3,
          run_id: '9000000003',
          sha: 'a'.repeat(40),
          deployed_at: '2026-12-01T13:00:00Z',
          record_status: 'valid',
          type: 'planned',
          resolves_incident_number: null,
        })
        .execute();

      await insertChange({ first_deployment_run_number: 3 });

      const row = await database.db
        .selectFrom('change')
        .select('first_deployment_run_number')
        .executeTakeFirstOrThrow();
      expect(row.first_deployment_run_number).toBe(3);
    });

    it.each<[string, Loose<NewChange>, string]>([
      [
        'a merge before the pull request was opened',
        { merged_at: '2026-12-01T07:59:59Z' },
        'change_merged_after_opened_check',
      ],
      [
        'an author type outside the closed set',
        { author_type: 'maintainer' },
        'change_author_type_check',
      ],
      [
        'an empty workflow version',
        { workflow_version: '' },
        'change_workflow_version_check',
      ],
      [
        'a workflow version longer than 32 characters',
        { workflow_version: 'v'.repeat(33) },
        'change_workflow_version_check',
      ],
      [
        'a workflow version with a character outside the allowed set',
        { workflow_version: 'v1 beta' },
        'change_workflow_version_check',
      ],
      [
        'a spec reference that does not match the pattern',
        { spec_refs: ['001/US1', '1/FR-003'] },
        'change_spec_refs_check',
      ],
      [
        'a spec reference in lower case',
        { spec_refs: ['001/us1'] },
        'change_spec_refs_check',
      ],
      [
        'a spec reference with text around the ID',
        { spec_refs: ['see 001/US1'] },
        'change_spec_refs_check',
      ],
      [
        'a spec reference that is null',
        { spec_refs: sql`array[null]::text[]` },
        'change_spec_refs_check',
      ],
      [
        'a deployment that is not stored',
        { first_deployment_run_number: 99 },
        'change_first_deployment_run_number_fkey',
      ],
    ])('rejects %s', async (_name, overrides, constraint) => {
      await expect(insertChange(overrides)).rejects.toMatchObject({
        constraint,
      });
    });

    it.each<keyof NewChange>([
      'pr_number',
      'opened_at',
      'merged_at',
      'first_commit_authored_at',
      'merge_commit_sha',
      'author_type',
      'ai_assisted',
      'spec_refs',
      'source_updated_at',
    ])('rejects a row without %s', async (column) => {
      await expect(insertChange({ [column]: null })).rejects.toMatchObject({
        column,
      });
    });

    it('rejects a second change with the same pull request number', async () => {
      await insertChange();

      await expect(
        insertChange({ merge_commit_sha: 'c'.repeat(40) }),
      ).rejects.toMatchObject({ constraint: 'change_pkey' });
    });

    it('rejects a second change with the same merge commit', async () => {
      await insertChange();

      await expect(insertChange({ pr_number: 13 })).rejects.toMatchObject({
        constraint: 'change_merge_commit_sha_key',
      });
    });

    it.each([
      ['change_merged_at_idx', '(merged_at)'],
      [
        'change_first_deployment_run_number_idx',
        '(first_deployment_run_number)',
      ],
      ['change_merge_commit_sha_key', 'UNIQUE INDEX'],
    ])('has the index %s', async (name, part) => {
      const definitions = await indexDefinitions(name);

      expect(definitions).toHaveLength(1);
      expect(definitions[0]).toContain(part);
    });
  });

  describe('ai_review_round', () => {
    beforeEach(async () => {
      await insertChange();
    });

    it.each(['valid', 'missing', 'invalid'] as const)(
      'accepts a round with the result status %s',
      async (result_status) => {
        await insertRound({ result_status });

        expect(
          await database.db.selectFrom('ai_review_round').selectAll().execute(),
        ).toEqual([
          {
            ...ROUND,
            result_status,
            first_submitted_at: new Date(String(ROUND.first_submitted_at)),
          },
        ]);
      },
    );

    it('rejects a result status outside the closed set', async () => {
      await expect(
        insertRound({ result_status: 'skipped' }),
      ).rejects.toMatchObject({
        constraint: 'ai_review_round_result_status_check',
      });
    });

    it.each<keyof NewRound>([
      'pr_number',
      'commit_sha',
      'first_submitted_at',
      'result_status',
    ])('rejects a row without %s', async (column) => {
      await expect(insertRound({ [column]: null })).rejects.toMatchObject({
        column,
      });
    });

    it('rejects a second round on the same commit of a change', async () => {
      await insertRound();

      await expect(insertRound()).rejects.toMatchObject({
        constraint: 'ai_review_round_pkey',
      });
    });

    it('rejects a round of a change that is not stored', async () => {
      await expect(insertRound({ pr_number: 99 })).rejects.toMatchObject({
        constraint: 'ai_review_round_pr_number_fkey',
      });
    });

    it('deletes the rounds together with their change', async () => {
      await insertRound();

      await database.db.deleteFrom('change').execute();

      expect(
        await database.db.selectFrom('ai_review_round').selectAll().execute(),
      ).toEqual([]);
    });
  });

  describe('review_finding', () => {
    beforeEach(async () => {
      await insertChange();
      await insertRound();
    });

    it.each<[string, NewFinding]>([
      ['an AI finding with a severity', AI_FINDING],
      [
        'an AI finding without a severity or a line',
        { ...AI_FINDING, severity: null, attached_to_line: false },
      ],
      ['a human finding', HUMAN_FINDING],
      [
        'a human finding whose commit GitHub no longer reports',
        { ...HUMAN_FINDING, commit_sha: null, attached_to_line: true },
      ],
      [
        'a human finding on a commit without a round',
        { ...HUMAN_FINDING, commit_sha: 'c'.repeat(40) },
      ],
    ])('accepts %s', async (_name, finding) => {
      await insertFinding(finding);

      const rows = await database.db
        .selectFrom('review_finding')
        .selectAll()
        .execute();
      expect(rows).toEqual([
        {
          ...finding,
          id: expect.any(String),
          raised_at: new Date(String(finding.raised_at)),
        },
      ]);
    });

    it.each<['high' | 'medium' | 'low']>([['high'], ['medium'], ['low']])(
      'accepts the severity %s',
      async (severity) => {
        await insertFinding(AI_FINDING, { severity });

        const row = await database.db
          .selectFrom('review_finding')
          .select('severity')
          .executeTakeFirstOrThrow();
        expect(row.severity).toBe(severity);
      },
    );

    it('gives each finding its own generated ID', async () => {
      await insertFinding(AI_FINDING);
      await insertFinding(AI_FINDING);

      const rows = await database.db
        .selectFrom('review_finding')
        .select('id')
        .execute();
      expect(new Set(rows.map((row) => row.id)).size).toBe(2);
    });

    it('rejects an ID set by the writer', async () => {
      // 428C9 is generated_always: a value for an identity column that is
      // generated always.
      await expect(
        sql`
          insert into review_finding
            (id, pr_number, source, commit_sha, attached_to_line, raised_at)
          values (1, 12, 'ai', ${ROUND.commit_sha}, false, now())
        `.execute(database.db),
      ).rejects.toMatchObject({ code: '428C9' });
    });

    it.each<[string, NewFinding, Loose<NewFinding>, string]>([
      [
        'a source outside the closed set',
        AI_FINDING,
        { source: 'bot' },
        'review_finding_source_check',
      ],
      [
        'a severity outside the closed set',
        AI_FINDING,
        { severity: 'critical' },
        'review_finding_severity_check',
      ],
      [
        'an AI finding without a commit',
        AI_FINDING,
        { commit_sha: null },
        'review_finding_ai_commit_check',
      ],
      [
        'a human finding with a severity',
        HUMAN_FINDING,
        { severity: 'low' },
        'review_finding_human_severity_check',
      ],
      [
        'a finding of a change that is not stored',
        AI_FINDING,
        { pr_number: 99 },
        'review_finding_pr_number_fkey',
      ],
    ])('rejects %s', async (_name, base, overrides, constraint) => {
      await expect(insertFinding(base, overrides)).rejects.toMatchObject({
        constraint,
      });
    });

    it.each<keyof NewFinding>([
      'pr_number',
      'source',
      'attached_to_line',
      'raised_at',
    ])('rejects a row without %s', async (column) => {
      await expect(
        insertFinding(AI_FINDING, { [column]: null }),
      ).rejects.toMatchObject({ column });
    });

    it('deletes the findings together with their change', async () => {
      await insertFinding(AI_FINDING);
      await insertFinding(HUMAN_FINDING);

      await database.db.deleteFrom('change').execute();

      expect(
        await database.db.selectFrom('review_finding').selectAll().execute(),
      ).toEqual([]);
    });

    it('has an index on pr_number', async () => {
      const definitions = await indexDefinitions(
        'review_finding_pr_number_idx',
      );

      expect(definitions).toHaveLength(1);
      expect(definitions[0]).toContain('(pr_number)');
    });
  });

  describe('change_fix_link', () => {
    beforeEach(async () => {
      await insertChange();
    });

    it.each<[string, Partial<NewFixLink>]>([
      ['a fix of a change that is not stored', {}],
      ['a revert', { kind: 'revert' }],
    ])('accepts %s', async (_name, overrides) => {
      await insertFixLink(overrides);

      expect(
        await database.db.selectFrom('change_fix_link').selectAll().execute(),
      ).toEqual([{ ...FIX_LINK, ...overrides }]);
    });

    it('accepts a fix and a revert of the same change', async () => {
      await insertFixLink();
      await insertFixLink({ kind: 'revert' });

      expect(
        await database.db.selectFrom('change_fix_link').selectAll().execute(),
      ).toHaveLength(2);
    });

    it.each<[string, Loose<NewFixLink>, string]>([
      [
        'a kind outside the closed set',
        { kind: 'follow_up' },
        'change_fix_link_kind_check',
      ],
      [
        'a change that fixes itself',
        { fixed_pr_number: 12 },
        'change_fix_link_not_self_check',
      ],
      [
        'a fixing change that is not stored',
        { fixing_pr_number: 99 },
        'change_fix_link_fixing_pr_number_fkey',
      ],
    ])('rejects %s', async (_name, overrides, constraint) => {
      await expect(insertFixLink(overrides)).rejects.toMatchObject({
        constraint,
      });
    });

    it.each<keyof NewFixLink>(['fixing_pr_number', 'fixed_pr_number', 'kind'])(
      'rejects a row without %s',
      async (column) => {
        await expect(insertFixLink({ [column]: null })).rejects.toMatchObject({
          column,
        });
      },
    );

    it('rejects the same link twice', async () => {
      await insertFixLink();

      await expect(insertFixLink()).rejects.toMatchObject({
        constraint: 'change_fix_link_pkey',
      });
    });

    it('deletes the links together with the fixing change', async () => {
      await insertFixLink();

      await database.db.deleteFrom('change').execute();

      expect(
        await database.db.selectFrom('change_fix_link').selectAll().execute(),
      ).toEqual([]);
    });
  });
});
