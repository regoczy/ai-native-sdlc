import { Inject, Injectable } from '@nestjs/common';
import type { Db } from '../db/db';
import { DB } from '../db/db.module';
import type { AuditRecordTable } from '../db/tables';

/**
 * Who did or attempted an administrative action (data-model.md
 * `audit_record.actor`).
 *
 * @remarks
 * `maintainer:<id>` is a user on the allowlist, `github:<id>` a user who signed
 * in at GitHub and is not on it, and `anonymous` everyone else. The ID is the
 * numeric GitHub user ID, never a login or a name (ADR-0005).
 *
 * The type is wider than the rule: `number` also covers `NaN`, a negative
 * number, and a fraction. The database refuses a record with such an actor.
 */
export type AuditActor =
  `maintainer:${number}` | `github:${number}` | 'anonymous';

/** An administrative action or a refused attempt to record. */
export interface AuditEntry {
  readonly action: AuditRecordTable['action'];
  readonly actor: AuditActor;
  readonly outcome: AuditRecordTable['outcome'];
  /**
   * A short reason or the ID of the run that was started (data-model.md
   * `audit_record.detail`).
   *
   * @remarks
   * The text is stored as it is and the maintainer endpoints return it, so it
   * must not hold a value of the request, a credential, or the message of an
   * error (FR-023).
   */
  readonly detail?: string;
}

/**
 * Writes the audit records (FR-025).
 *
 * @remarks
 * Records are only inserted: the service has no way to change or to delete one
 * (data-model.md `audit_record`).
 */
@Injectable()
export class AuditService {
  /** @param db - The database of the application. */
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Stores one audit record with the current time.
   *
   * @remarks
   * The promise resolves when the record is stored. A record that cannot be
   * stored is never dropped in silence: the caller gets the error.
   *
   * @param entry - What happened.
   * @throws The error of the database if the record cannot be stored.
   */
  async record({ action, actor, outcome, detail }: AuditEntry): Promise<void> {
    await this.db
      .insertInto('audit_record')
      .values({
        occurred_at: new Date(),
        action,
        actor,
        outcome,
        detail: detail ?? null,
      })
      .execute();
  }
}
