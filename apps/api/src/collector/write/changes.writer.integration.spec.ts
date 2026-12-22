import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../db/testing';
import type { ChangeRow, FetchedChange } from '../fetch/changes.fetcher';
import type { IncidentRow } from '../fetch/incidents.fetcher';
import type {
  AiReviewRoundRow,
  FetchedReviews,
  ReviewFindingRow,
} from '../fetch/reviews.fetcher';
import {
  type ChangesAndIncidents,
  ReviewDataError,
  writeChangesAndIncidents,
} from './changes.writer';

/** The time of everything in the tests whose time does not matter. */
const AT = new Date('2026-12-01T12:00:00Z');

/** A later time than {@link AT}. */
const LATER = new Date('2026-12-02T12:00:00Z');

/** The merge commit of a change: its number, padded at the end. */
function mergeCommit(prNumber: number): string {
  return `${prNumber}`.padEnd(40, 'a');
}

/** A fetched change of a person, without fix links. */
function change(
  prNumber: number,
  {
    row = {},
    ...rest
  }: Partial<Omit<FetchedChange, 'row'>> & { row?: Partial<ChangeRow> } = {},
): FetchedChange {
  return {
    row: {
      pr_number: prNumber,
      opened_at: AT,
      merged_at: AT,
      first_commit_authored_at: AT,
      merge_commit_sha: mergeCommit(prNumber),
      author_type: 'person',
      ai_assisted: false,
      workflow_version: null,
      spec_refs: [],
      source_updated_at: AT,
      ...row,
    },
    fixLinks: [],
    revertedShas: [],
    ...rest,
  };
}

/** A review round with a valid result. */
function round(
  prNumber: number,
  commitSha: string,
  overrides: Partial<AiReviewRoundRow> = {},
): AiReviewRoundRow {
  return {
    pr_number: prNumber,
    commit_sha: commitSha,
    first_submitted_at: AT,
    result_status: 'valid',
    ...overrides,
  };
}

/** A finding of the AI reviewer. */
function aiFinding(
  prNumber: number,
  commitSha: string | null,
  overrides: Partial<ReviewFindingRow> = {},
): ReviewFindingRow {
  return {
    pr_number: prNumber,
    source: 'ai',
    commit_sha: commitSha,
    severity: 'high',
    attached_to_line: true,
    raised_at: AT,
    ...overrides,
  };
}

/** An open incident without a deployment. */
function incident(
  issueNumber: number,
  overrides: Partial<IncidentRow> = {},
): IncidentRow {
  return {
    issue_number: issueNumber,
    opened_at: AT,
    closed_at: null,
    caused_by_run_number: null,
    ...overrides,
  };
}

describe('writeChangesAndIncidents', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await database.db.deleteFrom('change').execute();
    await database.db.deleteFrom('incident').execute();
    await database.db.deleteFrom('deployment').execute();
  });

  /**
   * Writes the data in a transaction of its own. A change without an entry in
   * `reviews` gets an empty one.
   */
  async function write({
    changes = [],
    reviews = [],
    incidents = {
      incidents: [],
      unlabelledIssueNumbers: [],
      goneIssueNumbers: [],
    },
  }: Partial<ChangesAndIncidents>): Promise<void> {
    const given = new Set(reviews.map(({ prNumber }) => prNumber));
    const empty = changes
      .filter(({ row }) => !given.has(row.pr_number))
      .map(({ row }): FetchedReviews => ({
        prNumber: row.pr_number,
        rounds: [],
        findings: [],
      }));
    await writeExactly({
      changes,
      reviews: [...reviews, ...empty],
      incidents,
    });
  }

  /** Writes the data as it is, in a transaction of its own. */
  async function writeExactly(data: ChangesAndIncidents): Promise<void> {
    await database.db
      .transaction()
      .execute((trx) => writeChangesAndIncidents(trx, data));
  }

  /** The stored rows of the five tables, without generated IDs. */
  async function storedRows() {
    const { db } = database;
    return {
      changes: await db
        .selectFrom('change')
        .selectAll()
        .orderBy('pr_number')
        .execute(),
      rounds: await db
        .selectFrom('ai_review_round')
        .selectAll()
        .orderBy('pr_number')
        .orderBy('commit_sha')
        .execute(),
      findings: await db
        .selectFrom('review_finding')
        .select([
          'pr_number',
          'source',
          'commit_sha',
          'severity',
          'attached_to_line',
          'raised_at',
        ])
        .orderBy('id')
        .execute(),
      links: await storedLinks(),
      incidents: await db
        .selectFrom('incident')
        .selectAll()
        .orderBy('issue_number')
        .execute(),
    };
  }

  /** The stored fix links in a fixed order. */
  function storedLinks() {
    return database.db
      .selectFrom('change_fix_link')
      .selectAll()
      .orderBy('fixing_pr_number')
      .orderBy('fixed_pr_number')
      .orderBy('kind')
      .execute();
  }

  it('001/FR-018 writes the same rows when the same data is written again', async () => {
    const data = {
      changes: [
        change(10, { row: { spec_refs: ['001/US3', '001/FR-018'] } }),
        change(11, {
          row: {
            author_type: 'agent',
            ai_assisted: true,
            workflow_version: 'v2',
          },
          fixLinks: [{ fixedPrNumber: 10, kind: 'fixes_change' }],
          revertedShas: [mergeCommit(10)],
        }),
      ],
      reviews: [
        {
          prNumber: 11,
          rounds: [
            round(11, 'c1'),
            round(11, 'c2', { result_status: 'missing' }),
          ],
          findings: [
            aiFinding(11, 'c1'),
            aiFinding(11, 'c1', { severity: null, attached_to_line: false }),
            aiFinding(11, 'c2', { source: 'human', severity: null }),
            aiFinding(11, null, { source: 'human', severity: null }),
          ],
        },
      ],
      incidents: {
        incidents: [incident(20, { caused_by_run_number: 7 })],
        unlabelledIssueNumbers: [21],
        goneIssueNumbers: [],
      },
    } satisfies ChangesAndIncidents;

    await write(data);
    const first = await storedRows();

    expect(first).toEqual({
      changes: data.changes.map(({ row }) => ({
        ...row,
        first_deployment_run_number: null,
      })),
      rounds: data.reviews[0].rounds,
      findings: data.reviews[0].findings,
      links: [
        { fixing_pr_number: 11, fixed_pr_number: 10, kind: 'fixes_change' },
        { fixing_pr_number: 11, fixed_pr_number: 10, kind: 'revert' },
      ],
      incidents: data.incidents.incidents,
    });

    await write(data);

    expect(await storedRows()).toEqual(first);
  });

  it('updates a stored change and keeps its first deployment', async () => {
    await database.db
      .insertInto('deployment')
      .values({
        run_number: 5,
        run_id: 500,
        sha: mergeCommit(10),
        deployed_at: AT,
        record_status: 'missing',
        type: null,
        resolves_incident_number: null,
      })
      .execute();
    await write({ changes: [change(10)] });
    await database.db
      .updateTable('change')
      .set({ first_deployment_run_number: 5 })
      .execute();

    const updated: ChangeRow = {
      pr_number: 10,
      opened_at: new Date('2026-11-01T00:00:00Z'),
      merged_at: LATER,
      first_commit_authored_at: new Date('2026-10-01T00:00:00Z'),
      merge_commit_sha: mergeCommit(99),
      author_type: 'agent',
      ai_assisted: true,
      workflow_version: 'v2',
      spec_refs: ['001/US3'],
      source_updated_at: LATER,
    };
    await write({ changes: [change(10, { row: updated })] });

    expect((await storedRows()).changes).toEqual([
      { ...updated, first_deployment_run_number: 5 },
    ]);
  });

  it('replaces the child rows of the written changes only', async () => {
    const withChildren = (prNumber: number) => ({
      change: change(prNumber, {
        fixLinks: [{ fixedPrNumber: 1, kind: 'fixes_change' as const }],
      }),
      reviews: {
        prNumber,
        rounds: [round(prNumber, 'c1')],
        findings: [aiFinding(prNumber, 'c1')],
      },
    });
    const ten = withChildren(10);
    const eleven = withChildren(11);
    await write({
      changes: [ten.change, eleven.change],
      reviews: [ten.reviews, eleven.reviews],
    });

    await write({
      changes: [change(10)],
      reviews: [
        {
          prNumber: 10,
          rounds: [round(10, 'c1', { result_status: 'invalid' })],
          findings: [],
        },
      ],
    });

    const stored = await storedRows();
    expect(stored.rounds).toEqual([
      round(10, 'c1', { result_status: 'invalid' }),
      round(11, 'c1'),
    ]);
    expect(stored.findings).toEqual([aiFinding(11, 'c1')]);
    expect(stored.links).toEqual([
      { fixing_pr_number: 11, fixed_pr_number: 1, kind: 'fixes_change' },
    ]);
  });

  it('writes more rows than one statement can hold', async () => {
    const count = 11_000;
    await write({
      changes: [change(10)],
      reviews: [
        {
          prNumber: 10,
          rounds: [round(10, 'c1')],
          findings: Array.from({ length: count }, () => aiFinding(10, 'c1')),
        },
      ],
    });

    expect((await storedRows()).findings).toHaveLength(count);
  });

  describe('fix links', () => {
    it('resolves a revert named by a full or shortened commit, also of a change stored earlier', async () => {
      await write({ changes: [change(10)] });

      await write({
        changes: [
          // Listed before its target: the latest update comes first.
          change(12, {
            revertedShas: [
              mergeCommit(10).slice(0, 7),
              mergeCommit(11),
              'fffffff',
            ],
          }),
          change(11),
        ],
      });

      expect(await storedLinks()).toEqual([
        { fixing_pr_number: 12, fixed_pr_number: 10, kind: 'revert' },
        { fixing_pr_number: 12, fixed_pr_number: 11, kind: 'revert' },
      ]);
    });

    it('ignores a shortened commit that fits several changes', async () => {
      await write({
        changes: [
          change(10, { row: { merge_commit_sha: 'abcdef0'.padEnd(40, '1') } }),
          change(11, { row: { merge_commit_sha: 'abcdef0'.padEnd(40, '2') } }),
          change(12, { revertedShas: ['abcdef0'] }),
        ],
      });

      expect(await storedLinks()).toEqual([]);
    });

    it('resolves each of many reverted commits as a single comparison would', async () => {
      // 200 stored changes; changes 1 and 2 share their first 7 characters.
      const stored = Array.from({ length: 200 }, (_, index) =>
        change(index + 1, {
          row: {
            merge_commit_sha: (index < 2 ? 'abcdef0' : '')
              .concat(`${index + 1}`)
              .padEnd(40, 'b'),
          },
        }),
      );
      const mergeCommit150 = stored[149].row.merge_commit_sha;
      const shas = [
        // Every length of the merge commit of change 150: one link.
        ...Array.from({ length: 34 }, (_, index) =>
          mergeCommit150.slice(0, 7 + index),
        ),
        // The shared beginning: no link; one character more: change 2.
        'abcdef0',
        'abcdef02',
        // 20,000 commits that are no stored merge commit.
        ...Array.from({ length: 20_000 }, (_, index) =>
          `f${index.toString(16)}`.padEnd(40, 'f'),
        ),
      ];
      await write({
        changes: [...stored, change(201, { revertedShas: shas })],
      });

      expect(await storedLinks()).toEqual([
        { fixing_pr_number: 201, fixed_pr_number: 2, kind: 'revert' },
        { fixing_pr_number: 201, fixed_pr_number: 150, kind: 'revert' },
      ]);
    });

    it('stores a revert named in the description and in a commit once', async () => {
      await write({
        changes: [
          change(10),
          change(11, {
            fixLinks: [{ fixedPrNumber: 10, kind: 'revert' }],
            revertedShas: [mergeCommit(10), mergeCommit(10).slice(0, 8)],
          }),
        ],
      });

      expect(await storedLinks()).toEqual([
        { fixing_pr_number: 11, fixed_pr_number: 10, kind: 'revert' },
      ]);
    });

    it('needs a stored target for a revert, but not for a Fixes-change line', async () => {
      await write({
        changes: [
          change(11, {
            fixLinks: [
              { fixedPrNumber: 1, kind: 'fixes_change' },
              { fixedPrNumber: 2, kind: 'revert' },
            ],
          }),
        ],
      });

      expect(await storedLinks()).toEqual([
        { fixing_pr_number: 11, fixed_pr_number: 1, kind: 'fixes_change' },
      ]);
    });

    it('leaves out a link that names its own change', async () => {
      await write({
        changes: [
          change(11, {
            fixLinks: [
              { fixedPrNumber: 11, kind: 'fixes_change' },
              { fixedPrNumber: 11, kind: 'revert' },
              { fixedPrNumber: 10, kind: 'fixes_change' },
            ],
            revertedShas: [mergeCommit(11)],
          }),
        ],
      });

      expect(await storedLinks()).toEqual([
        { fixing_pr_number: 11, fixed_pr_number: 10, kind: 'fixes_change' },
      ]);
    });
  });

  describe('rules of the reviews', () => {
    it.each([
      ['no round on its commit', [round(10, 'c2')], 'c1'],
      [
        'a round without a valid result',
        [round(10, 'c1', { result_status: 'invalid' })],
        'c1',
      ],
      ['no commit', [round(10, 'c1')], null],
    ])(
      'refuses an AI finding with %s and writes nothing',
      async (_case, rounds, commitSha) => {
        const result = write({
          changes: [change(10)],
          reviews: [
            { prNumber: 10, rounds, findings: [aiFinding(10, commitSha)] },
          ],
        });

        await expect(result).rejects.toThrow(
          new ReviewDataError(
            'An AI finding of pull request 10 has no round with a valid result',
          ),
        );
        expect((await storedRows()).changes).toEqual([]);
      },
    );

    it.each([
      ['a round', [round(11, 'c1')], []],
      ['an AI finding', [round(10, 'c1')], [aiFinding(11, 'c1')]],
      [
        'a human finding',
        [],
        [aiFinding(11, 'c1', { source: 'human', severity: null })],
      ],
    ])(
      'refuses %s of another pull request and writes nothing',
      async (_case, rounds, findings) => {
        const result = write({
          // Both changes are written, so no foreign key would refuse the row.
          changes: [change(10), change(11)],
          reviews: [{ prNumber: 10, rounds, findings }],
        });

        await expect(result).rejects.toThrow(
          new ReviewDataError(
            'The reviews of pull request 10 hold a round or a finding of another one',
          ),
        );
        expect((await storedRows()).changes).toEqual([]);
      },
    );

    it('refuses a change whose reviews were not read, and keeps its stored rounds', async () => {
      await write({
        changes: [change(10)],
        reviews: [{ prNumber: 10, rounds: [round(10, 'c1')], findings: [] }],
      });

      await expect(
        writeExactly({
          changes: [change(10)],
          reviews: [],
          incidents: {
            incidents: [],
            unlabelledIssueNumbers: [],
            goneIssueNumbers: [],
          },
        }),
      ).rejects.toThrow(
        new ReviewDataError('The reviews of pull request 10 were not read'),
      );
      expect((await storedRows()).rounds).toEqual([round(10, 'c1')]);
    });

    it('refuses reviews of a pull request that is not among the changes', async () => {
      await expect(
        write({ reviews: [{ prNumber: 10, rounds: [], findings: [] }] }),
      ).rejects.toThrow(ReviewDataError);
    });
  });

  describe('incidents', () => {
    it('updates a stored incident, also when its issue is reopened', async () => {
      await write({
        incidents: {
          incidents: [incident(20), incident(21, { closed_at: LATER })],
          unlabelledIssueNumbers: [],
          goneIssueNumbers: [],
        },
      });
      const updated = [
        incident(20, { closed_at: LATER, caused_by_run_number: 7 }),
        incident(21),
      ];

      await write({
        incidents: {
          incidents: updated,
          unlabelledIssueNumbers: [],
          goneIssueNumbers: [],
        },
      });

      expect((await storedRows()).incidents).toEqual(updated);
    });

    it('deletes an incident that lost the label and keeps one outside the horizon', async () => {
      await write({
        incidents: {
          incidents: [incident(20), incident(21)],
          unlabelledIssueNumbers: [],
          goneIssueNumbers: [],
        },
      });

      await write({
        incidents: {
          incidents: [],
          unlabelledIssueNumbers: [20, 30],
          goneIssueNumbers: [],
        },
      });

      expect((await storedRows()).incidents).toEqual([incident(21)]);
    });

    it('deletes an incident whose issue is gone and keeps the others', async () => {
      await write({
        incidents: {
          incidents: [incident(20), incident(21), incident(22)],
          unlabelledIssueNumbers: [],
          goneIssueNumbers: [],
        },
      });

      await write({
        incidents: {
          incidents: [incident(22)],
          unlabelledIssueNumbers: [21],
          goneIssueNumbers: [20],
        },
      });

      expect((await storedRows()).incidents).toEqual([incident(22)]);
    });
  });
});
