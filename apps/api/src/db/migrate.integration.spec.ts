import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';
import { createDb, type Db } from './db';
import { afterEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, MigrationError, migrateToLatest } from './migrate';
import {
  createTestDatabase,
  type TestDatabase,
  testServerUrl,
} from './testing';

function createTable(name: string): Migration {
  return {
    up: async (db) => {
      await db.schema.createTable(name).addColumn('id', 'integer').execute();
    },
  };
}

const FAILING: Migration = {
  up: async (db) => {
    await sql`select 1 / 0`.execute(db);
  },
};

const MIGRATOR_TABLES = ['kysely_migration', 'kysely_migration_lock'];

async function tableNames(db: Db): Promise<string[]> {
  const result = await sql<{ table_name: string }>`
    select table_name from information_schema.tables
    where table_schema = 'public'
    order by table_name
  `.execute(db);
  return result.rows.map((row) => row.table_name);
}

async function rowCount(db: Db, table: string): Promise<number> {
  const result = await sql<{ count: number }>`
    select count(*)::int as count from ${sql.table(table)}
  `.execute(db);
  return result.rows[0]?.count ?? 0;
}

async function databaseExists(name: string): Promise<boolean> {
  const server = createDb(testServerUrl());
  try {
    const result = await sql`
      select 1 from pg_database where datname = ${name}
    `.execute(server);
    return result.rows.length > 0;
  } finally {
    await server.destroy();
  }
}

// Every test creates and drops databases, which can take longer than the
// default 5 seconds while other tasks load the machine.
describe('migrateToLatest', { timeout: 20_000 }, () => {
  let database: TestDatabase | undefined;

  afterEach(async () => {
    await database?.destroy();
    database = undefined;
  });

  it('applies the pending migrations in name order, once', async () => {
    database = await createTestDatabase({});
    const migrations = {
      '0002_second': createTable('second'),
      '0001_first': createTable('first'),
    };

    expect(await migrateToLatest(database.db, migrations)).toEqual([
      '0001_first',
      '0002_second',
    ]);
    expect(await migrateToLatest(database.db, migrations)).toEqual([]);
    expect(
      await migrateToLatest(database.db, {
        ...migrations,
        '0003_third': createTable('third'),
      }),
    ).toEqual(['0003_third']);
    expect(await tableNames(database.db)).toEqual(
      expect.arrayContaining(['first', 'second', 'third']),
    );
  });

  it('applies none of the pending migrations if one of them fails', async () => {
    database = await createTestDatabase({});
    const migration = migrateToLatest(database.db, {
      '0001_first': createTable('first'),
      '0002_broken': FAILING,
    });

    await expect(migration).rejects.toThrow(MigrationError);
    await expect(migration).rejects.toThrow('0002_broken');
    expect(await tableNames(database.db)).not.toContain('first');
  });
});

// Every test creates and drops databases, which can take longer than the
// default 5 seconds while other tasks load the machine.
describe('createTestDatabase', { timeout: 20_000 }, () => {
  it('provides a database with every migration applied and no data', async () => {
    const database = await createTestDatabase();
    try {
      const applied = await sql<{ name: string }>`
        select name from kysely_migration order by name
      `.execute(database.db);
      expect(applied.rows.map((row) => row.name)).toEqual(
        Object.keys(MIGRATIONS).sort(),
      );
      for (const table of await tableNames(database.db)) {
        if (!MIGRATOR_TABLES.includes(table)) {
          expect(await rowCount(database.db, table), table).toBe(0);
        }
      }
    } finally {
      await database.destroy();
    }
  });

  it('gives every caller a database of its own and drops it afterwards', async () => {
    const first = await createTestDatabase({
      '0001_only': createTable('only'),
    });
    const second = await createTestDatabase({});
    const firstName = new URL(first.url).pathname.slice(1);
    try {
      expect(first.url).not.toBe(second.url);
      expect(await tableNames(first.db)).toContain('only');
      expect(await tableNames(second.db)).not.toContain('only');
      expect(await databaseExists(firstName)).toBe(true);
    } finally {
      await first.destroy();
      await second.destroy();
    }
    expect(await databaseExists(firstName)).toBe(false);
  });
});
