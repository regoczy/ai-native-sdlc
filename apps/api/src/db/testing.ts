import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';
import { TEST_CONFIG } from '../config/testing';
import { createDb, type Db } from './db';
import { MIGRATIONS, migrateToLatest } from './migrate';

/**
 * A database of its own for one integration test file.
 *
 * @remarks
 * Test files run in parallel, so they never share a database.
 */
export interface TestDatabase {
  /** A connection to the database. */
  readonly db: Db;
  /**
   * The connection URL, for code under test that opens its own connection,
   * such as the application with its `APP_CONFIG` overridden.
   */
  readonly url: string;
  /** Closes {@link TestDatabase.db} and drops the database. */
  destroy(): Promise<void>;
}

/**
 * The connection URL of the database server for integration tests.
 *
 * @remarks
 * The server of `DATABASE_URL`: `deploy/compose.dev.yml` locally, the service
 * container in CI. Its user must be allowed to create databases.
 */
export function testServerUrl(): string {
  return process.env.DATABASE_URL || TEST_CONFIG.databaseUrl;
}

/**
 * Creates an empty database and migrates it to the latest schema.
 *
 * @param migrations - The migrations to apply; the application's
 * {@link MIGRATIONS} by default.
 * @returns The database; call {@link TestDatabase.destroy} when the test file
 * is done.
 * @throws The error of the migration, after the database is dropped again.
 */
export async function createTestDatabase(
  migrations: Readonly<Record<string, Migration>> = MIGRATIONS,
): Promise<TestDatabase> {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = createDb(testServerUrl());
  try {
    await sql`create database ${sql.id(name)}`.execute(admin);
  } finally {
    await admin.destroy();
  }

  const url = new URL(testServerUrl());
  url.pathname = `/${name}`;
  const db = createDb(url.href);

  const destroy = async (): Promise<void> => {
    await db.destroy();
    const server = createDb(testServerUrl());
    try {
      await sql`drop database if exists ${sql.id(name)} with (force)`.execute(
        server,
      );
    } finally {
      await server.destroy();
    }
  };

  try {
    await migrateToLatest(db, migrations);
  } catch (error) {
    await destroy();
    throw error;
  }
  return { db, url: url.href, destroy };
}
