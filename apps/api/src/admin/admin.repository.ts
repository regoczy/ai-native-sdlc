import type { AuditRecord, CollectionRun } from '@ai-native-sdlc/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Db } from '../db/db';
import { DB } from '../db/db.module';

/**
 * Reads the operational tables for the maintainer endpoints (data-model.md
 * `collection_run` and `audit_record`).
 *
 * @remarks
 * Both tables get their IDs in the order in which the rows are inserted, so the
 * newest row is the one with the highest ID. The primary key serves this order,
 * also when the tables have grown: version 1 deletes no row of them.
 *
 * PostgreSQL returns a `bigint` as text; the contract has it as a number.
 */
@Injectable()
export class AdminRepository {
  /** @param db - The database of the application. */
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * The latest collection runs, a run in progress included.
   *
   * @param limit - The most runs to return.
   * @returns The runs, newest first.
   */
  async collectionRuns(limit: number): Promise<CollectionRun[]> {
    const rows = await this.db
      .selectFrom('collection_run')
      .selectAll()
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      id: Number(row.id),
      trigger: row.trigger,
      startedAt: row.started_at.toISOString(),
      finishedAt: row.finished_at?.toISOString() ?? null,
      outcome: row.outcome,
      itemCounts: row.item_counts,
      errorSummary: row.error_summary,
    }));
  }

  /**
   * The latest audit records.
   *
   * @param limit - The most records to return.
   * @returns The records, newest first.
   */
  async auditRecords(limit: number): Promise<AuditRecord[]> {
    const rows = await this.db
      .selectFrom('audit_record')
      .selectAll()
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      id: Number(row.id),
      occurredAt: row.occurred_at.toISOString(),
      action: row.action,
      actor: row.actor,
      outcome: row.outcome,
      detail: row.detail,
    }));
  }
}
