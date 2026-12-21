import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'kysely';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { APP_CONFIG, ConfigModule } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { DbModule } from '../db/db.module';
import { createTestDatabase, type TestDatabase } from '../db/testing';
import { AuditModule } from './audit.module';
import { type AuditEntry, AuditService } from './audit.service';

describe('AuditService', () => {
  let database: TestDatabase;
  let moduleRef: TestingModule;
  let audit: AuditService;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await sql`truncate audit_record`.execute(database.db);
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, DbModule, AuditModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...TEST_CONFIG, databaseUrl: database.url })
      .compile();
    audit = moduleRef.get(AuditService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  /** The stored records, oldest first. */
  function storedRecords() {
    return database.db
      .selectFrom('audit_record')
      .selectAll()
      .orderBy('id')
      .execute();
  }

  it.each<AuditEntry>([
    { action: 'auth.login', actor: 'maintainer:2001', outcome: 'allowed' },
    {
      action: 'auth.login',
      actor: 'github:583231',
      outcome: 'refused',
      detail: 'not_on_allowlist',
    },
    { action: 'auth.logout', actor: 'maintainer:2001', outcome: 'allowed' },
    {
      action: 'admin.access',
      actor: 'anonymous',
      outcome: 'refused',
      detail: 'no_session',
    },
    {
      action: 'collection.trigger',
      actor: 'maintainer:2001',
      outcome: 'allowed',
      detail: '17',
    },
    {
      action: 'collection.trigger',
      actor: 'maintainer:2001',
      outcome: 'refused',
      detail: 'run_already_in_progress',
    },
  ])(
    'stores $action, $outcome, by $actor with the current time',
    async (entry) => {
      const before = new Date();
      await audit.record(entry);
      const after = new Date();

      const records = await storedRecords();
      expect(records).toEqual([
        {
          id: expect.any(String),
          occurred_at: expect.any(Date),
          action: entry.action,
          actor: entry.actor,
          outcome: entry.outcome,
          detail: entry.detail ?? null,
        },
      ]);
      const [{ occurred_at: occurredAt }] = records;
      expect(occurredAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(occurredAt.getTime()).toBeLessThanOrEqual(after.getTime());
    },
  );

  it('adds a record for every call and leaves the earlier ones as they are', async () => {
    const attempt: AuditEntry = {
      action: 'admin.access',
      actor: 'anonymous',
      outcome: 'refused',
      detail: 'no_session',
    };
    await audit.record(attempt);
    const [first] = await storedRecords();

    await audit.record(attempt);

    const records = await storedRecords();
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual(first);
  });

  it('rejects when the database refuses the record, and stores nothing', async () => {
    await expect(
      audit.record({
        action: 'auth.login',
        actor: `github:${Number.NaN}`,
        outcome: 'refused',
      }),
    ).rejects.toMatchObject({ constraint: 'audit_record_actor_check' });

    expect(await storedRecords()).toEqual([]);
  });
});
