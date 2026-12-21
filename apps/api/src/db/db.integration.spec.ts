import { Logger } from '@nestjs/common';
import { sql } from 'kysely';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createDb, type Db } from './db';
import { createTestDatabase, type TestDatabase } from './testing';

// An error event without a listener is an uncaught exception, and Vitest fails
// the run for it. In production it ends the process.
describe('createDb: a lost connection', () => {
  let server: TestDatabase;
  let db: Db;
  const warn = vi.fn();

  beforeAll(async () => {
    server = await createTestDatabase();
  });

  afterAll(async () => {
    await server.destroy();
  });

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(warn);
    db = createDb(server.url);
  });

  afterEach(async () => {
    await db.destroy();
    vi.restoreAllMocks();
    warn.mockReset();
  });

  /** The process ID of the PostgreSQL backend that serves a connection. */
  async function backendPid(connection: Db): Promise<number> {
    const { rows } = await sql<{
      pid: number;
    }>`select pg_backend_pid() as pid`.execute(connection);
    return rows[0].pid;
  }

  /** Ends a connection from the server side, as a restart of it does. */
  async function terminate(pid: number): Promise<void> {
    await sql`select pg_terminate_backend(${pid})`.execute(server.db);
  }

  /** Waits until the lost connection is logged. */
  async function lossLogged(): Promise<void> {
    await vi.waitFor(() => expect(warn).toHaveBeenCalled(), 5_000);
  }

  it('is replaced when the connection was idle', async () => {
    const pid = await backendPid(db);

    await terminate(pid);
    await lossLogged();

    expect(await backendPid(db)).not.toBe(pid);
    // The code of PostgreSQL for a connection that an administrator ended, and
    // nothing of the message of the error (FR-023).
    expect(warn.mock.calls).toEqual([
      ['A database connection was lost: error (code 57P01)'],
    ]);
  });

  it('fails only its user when it was in use without a running query', async () => {
    const pid = await db.connection().execute(async (connection) => {
      const ownPid = await backendPid(connection);
      await terminate(ownPid);
      await lossLogged();
      await expect(backendPid(connection)).rejects.toThrow();
      return ownPid;
    });

    expect(await backendPid(db)).not.toBe(pid);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('fails only the query that was running on it', async () => {
    await db.connection().execute(async (connection) => {
      const pid = await backendPid(connection);
      const query = expect(
        sql`select pg_sleep(30)`.execute(connection),
      ).rejects.toMatchObject({ code: '57P01' });
      await terminate(pid);
      await query;
      await lossLogged();
    });

    expect(await backendPid(db)).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
