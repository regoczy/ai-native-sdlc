import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import {
  type AddressInfo,
  createServer,
  type Server as NetServer,
} from 'node:net';
import { parseEnv } from 'node:util';
import type { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { sql } from 'kysely';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_OPTIONS } from './app';
import { AppModule } from './app.module';
import { CollectorScheduler } from './collector/collector.scheduler';
import type { CollectorConfig } from './config/config';
import { APP_CONFIG } from './config/config.module';
import { TEST_CONFIG } from './config/testing';
import { DB } from './db/db.module';
import { MIGRATIONS, MigrationError } from './db/migrate';
import { createTestDatabase, type TestDatabase } from './db/testing';
import { reportFailedStart, startApplication, stopOnSignal } from './start';

/** All migrations of the application, in the order Kysely applies them. */
const ALL_MIGRATIONS = Object.keys(MIGRATIONS).sort();

/** Whether the HTTP server of the application accepts connections. */
function isListening(app: INestApplication): boolean {
  const server: Server = app.getHttpServer();
  return server.listening;
}

/** The address the HTTP server of the application listens on. */
function listeningAddress(app: INestApplication): string {
  const server: Server = app.getHttpServer();
  return (server.address() as AddressInfo).address;
}

/** The public session secret of `.env.example`. */
function exampleSessionSecret(): string {
  const exampleFile = new URL('../../../.env.example', import.meta.url);
  const secret = parseEnv(readFileSync(exampleFile, 'utf8'))['SESSION_SECRET'];
  if (!secret) {
    throw new Error('.env.example has no SESSION_SECRET.');
  }
  return secret;
}

/** A collector that is switched on; its runs never start in these tests. */
const COLLECTOR_ENABLED: CollectorConfig = {
  enabled: true,
  githubAppId: 1,
  githubAppInstallationId: 2,
  githubAppPrivateKey: 'unused',
  agentAccountId: 3,
  aiReviewerAccountId: 4,
  deployWorkflowFile: 'deploy.yml',
  ciWorkflowFile: 'ci.yml',
};

/** What the scheduler saw when its start hook ran. */
interface SchedulerStart {
  readonly appliedMigrations: string[];
  readonly serverListening: boolean;
}

describe('startApplication', () => {
  const databases: TestDatabase[] = [];
  const apps: INestApplication[] = [];
  const portHolders: NetServer[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(apps.splice(0).map((app) => app.close()));
    await Promise.all(
      portHolders
        .splice(0)
        .map((server) => new Promise((resolve) => server.close(resolve))),
    );
    await Promise.all(databases.splice(0).map((db) => db.destroy()));
  });

  /** An empty database: Kysely's own tables, and no migration applied. */
  async function emptyDatabase(): Promise<TestDatabase> {
    const database = await createTestDatabase({});
    databases.push(database);
    return database;
  }

  /** The names of the migrations applied to the database, in name order. */
  async function appliedMigrations(database: TestDatabase): Promise<string[]> {
    const { rows } = await sql<{
      name: string;
    }>`select name from kysely_migration order by name`.execute(database.db);
    return rows.map(({ name }) => name);
  }

  /**
   * Creates the application on the database, not yet started, and records
   * what the database and the server look like when the scheduler starts.
   */
  async function createApp(
    database: TestDatabase,
    sessionSecret = TEST_CONFIG.signIn.sessionSecret,
    collector: CollectorConfig = TEST_CONFIG.collector,
  ): Promise<{
    app: INestApplication;
    schedulerStarts: SchedulerStart[];
  }> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue({
        ...TEST_CONFIG,
        databaseUrl: database.url,
        collector,
        signIn: { ...TEST_CONFIG.signIn, sessionSecret },
      })
      .compile();
    const app = moduleRef.createNestApplication({
      ...APP_OPTIONS,
      logger: false,
    });
    apps.push(app);

    const schedulerStarts: SchedulerStart[] = [];
    const schedule = CollectorScheduler.prototype.onApplicationBootstrap;
    vi.spyOn(
      CollectorScheduler.prototype,
      'onApplicationBootstrap',
    ).mockImplementation(async function (this: CollectorScheduler) {
      // NestJS awaits the hook, so the start waits for this record.
      schedulerStarts.push({
        appliedMigrations: await appliedMigrations(database),
        serverListening: isListening(app),
      });
      schedule.call(this);
    });
    return { app, schedulerStarts };
  }

  it('migrates the database before the scheduler starts and the server listens (research.md R20)', async () => {
    const database = await emptyDatabase();
    const { app, schedulerStarts } = await createApp(database);

    await startApplication(app, 0);

    expect(schedulerStarts).toEqual([
      { appliedMigrations: ALL_MIGRATIONS, serverListening: false },
    ]);
    await request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok' });
    expect(await appliedMigrations(database)).toEqual(ALL_MIGRATIONS);
    // The tables of the migrations exist.
    await expect(
      sql`select count(*) from deployment`.execute(database.db),
    ).resolves.toBeDefined();
  });

  it('listens on every interface with a session secret of its own', async () => {
    const { app } = await createApp(await emptyDatabase());

    await startApplication(app, 0);

    expect(['::', '0.0.0.0']).toContain(listeningAddress(app));
  });

  it('listens only on the loopback interface with the session secret of .env.example', async () => {
    const { app } = await createApp(
      await emptyDatabase(),
      exampleSessionSecret(),
    );

    await startApplication(app, 0);

    expect(listeningAddress(app)).toBe('127.0.0.1');
    await request(app.getHttpServer()).get('/api/health').expect(200);
  });

  describe('with a stop signal', () => {
    /**
     * Starts the application with the collector switched on, registers the
     * handlers of the stop signals without adding them to the test process,
     * and replaces the end of the process.
     */
    async function startedApp() {
      const { app } = await createApp(
        await emptyDatabase(),
        undefined,
        COLLECTOR_ENABLED,
      );
      const once = vi.spyOn(process, 'once').mockReturnValue(process);
      stopOnSignal(app);
      const handlers = new Map(
        once.mock.calls.map(([signal, handler]) => [
          String(signal),
          handler as () => void,
        ]),
      );
      once.mockRestore();
      await startApplication(app, 0);

      const exit = vi
        .spyOn(process, 'exit')
        .mockImplementation(() => undefined as never);
      const stderr = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(() => true);
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      return { app, exit, handlers, stderr };
    }

    it.each(['SIGTERM', 'SIGINT'])(
      'closes the application and ends the process with exit code 0 on %s',
      async (signal) => {
        const { app, exit, handlers, stderr } = await startedApp();
        const registry = app.get(SchedulerRegistry);
        expect(registry.getTimeouts()).toEqual(['collection-run']);

        handlers.get(signal)?.();

        await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
        expect(exit).toHaveBeenCalledTimes(1);
        expect(isListening(app)).toBe(false);
        expect(registry.getTimeouts()).toEqual([]);
        // The connection pool is ended.
        await expect(sql`select 1`.execute(app.get(DB))).rejects.toThrow();
        expect(stderr).not.toHaveBeenCalled();
      },
    );

    it('logs a failure to close without its message and ends the process with exit code 1 (FR-023)', async () => {
      const { app, exit, handlers, stderr } = await startedApp();
      vi.spyOn(app, 'close').mockRejectedValueOnce(
        Object.assign(new Error('a message with a credential'), {
          code: 'ECLOSE',
        }),
      );

      handlers.get('SIGTERM')?.();

      await vi.waitFor(() => expect(exit).toHaveBeenCalled());
      expect(exit.mock.calls[0]).toEqual([1]);
      expect(stderr).toHaveBeenCalledTimes(1);
      const output = String(stderr.mock.calls[0][0]);
      expect(JSON.parse(output)).toMatchObject({
        level: 'fatal',
        context: 'Bootstrap',
        message:
          'The application could not be closed after a stop signal: Error (code ECLOSE)',
      });
      expect(output).not.toContain('a message with a credential');
    });
  });

  describe('with a migration that fails', () => {
    /**
     * Starts the application on a database where the first migration fails:
     * a table that it creates exists already.
     */
    async function failingStart() {
      const database = await emptyDatabase();
      await sql`create table deployment (id integer)`.execute(database.db);
      const { app, schedulerStarts } = await createApp(database);
      const error = await startApplication(app, 0).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      return { app, database, schedulerStarts, error };
    }

    it('rejects before the scheduler starts and the server listens (research.md R20)', async () => {
      const { app, database, schedulerStarts, error } = await failingStart();

      expect(error).toBeInstanceOf(MigrationError);
      expect((error as MigrationError).message).toBe(
        `Database migration ${ALL_MIGRATIONS[0]} failed`,
      );
      expect(schedulerStarts).toEqual([]);
      expect(isListening(app)).toBe(false);
      // The migrations run in one transaction, so none is applied.
      expect(await appliedMigrations(database)).toEqual([]);
    });

    it('is reported as one JSON record without the database error message, with exit code 1 (FR-023)', async () => {
      const { error } = await failingStart();
      const stderr = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(() => true);
      const stdout = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);
      const exitCode = process.exitCode;

      try {
        await reportFailedStart(error);

        expect(process.exitCode).toBe(1);
      } finally {
        process.exitCode = exitCode;
      }
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).toHaveBeenCalledTimes(1);
      const output = String(stderr.mock.calls[0][0]);
      const lines = output.trimEnd().split('\n');
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0])).toMatchObject({
        level: 'fatal',
        context: 'Bootstrap',
        message: `The application failed to start: MigrationError: Database migration ${ALL_MIGRATIONS[0]} failed; caused by error (code 42P07)`,
      });
      // The message of the database error: 'relation "deployment" already exists'.
      expect(output).not.toContain('already exists');
    });
  });

  describe('with a listen that fails and the collector switched on', () => {
    /** Listens on a free port of every interface and returns the port. */
    async function heldPort(): Promise<number> {
      const server = createServer();
      portHolders.push(server);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      return (server.address() as AddressInfo).port;
    }

    /**
     * Starts the application on a port that the test holds, so that `listen`
     * rejects after the scheduler has added its timer.
     */
    async function failingStart() {
      const port = await heldPort();
      const { app, schedulerStarts } = await createApp(
        await emptyDatabase(),
        undefined,
        COLLECTOR_ENABLED,
      );
      const error = await startApplication(app, port).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(error).toMatchObject({ code: 'EADDRINUSE' });
      expect(schedulerStarts).toHaveLength(1);
      const registry = app.get(SchedulerRegistry);
      expect(registry.getTimeouts()).toEqual(['collection-run']);
      return { app, error, registry };
    }

    /** Silences the output of the process and keeps what was written. */
    function captureOutput() {
      const stderr = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(() => true);
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      return () =>
        stderr.mock.calls.map(
          ([chunk]) => JSON.parse(String(chunk)) as Record<string, unknown>,
        );
    }

    it('closes the application, so that no timer is left and the process can end, with exit code 1', async () => {
      const { app, error, registry } = await failingStart();
      const records = captureOutput();
      const exitCode = process.exitCode;

      try {
        await reportFailedStart(error, app);

        expect(process.exitCode).toBe(1);
      } finally {
        process.exitCode = exitCode;
      }
      expect(records()).toEqual([
        expect.objectContaining({
          level: 'fatal',
          context: 'Bootstrap',
          message: expect.stringMatching(
            /^The application failed to start: .*EADDRINUSE/,
          ),
        }),
      ]);
      expect(registry.getTimeouts()).toEqual([]);
      expect(registry.getIntervals()).toEqual([]);
      // The connection pool is ended.
      await expect(sql`select 1`.execute(app.get(DB))).rejects.toThrow();
    });

    it('logs a failure to close after the failed start and ends the process with exit code 1', async () => {
      const { app, error } = await failingStart();
      vi.spyOn(app, 'close').mockRejectedValue(
        Object.assign(new Error('close failed'), { code: 'ECLOSE' }),
      );
      const exit = vi
        .spyOn(process, 'exit')
        .mockImplementation(() => undefined as never);
      const records = captureOutput();
      const exitCode = process.exitCode;

      try {
        await reportFailedStart(error, app);

        expect(process.exitCode).toBe(1);
      } finally {
        process.exitCode = exitCode;
      }
      expect(records()).toEqual([
        expect.objectContaining({
          level: 'fatal',
          message: expect.stringMatching(
            /^The application failed to start: .*EADDRINUSE/,
          ),
        }),
        expect.objectContaining({
          level: 'fatal',
          message: expect.stringMatching(
            /^The application could not be closed after the failed start: .*ECLOSE/,
          ),
        }),
      ]);
      expect(exit).toHaveBeenCalledWith(1);
    });
  });
});
