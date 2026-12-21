import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { APP_OPTIONS, configureApp } from './app';
import { AppModule } from './app.module';
import { DB } from './db/db.module';
import { migrateToLatest } from './db/migrate';
import { createLogger, toLoggableError } from './http/logger';

const PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    ...APP_OPTIONS,
    logger: createLogger(),
  });
  // The schema is brought up to date before the application initializes its
  // modules and listens, so no request and no scheduled run sees an old schema
  // (research.md R20). A failed migration stops the application.
  const applied = await migrateToLatest(app.get(DB));
  new Logger('Database').log(
    applied.length === 0
      ? 'The database is up to date'
      : `Applied migrations: ${applied.join(', ')}`,
  );
  configureApp(app);
  await app.listen(PORT);
}

bootstrap().catch((error: unknown) => {
  // A failed start is logged as JSON like every other record, then stops the
  // process. A message the API did not write can hold a credential, such as
  // the database URL, so only the class and code of the error and of its
  // causes, the messages the API writes itself, and the stack frames are
  // logged (FR-023).
  const { summary, stack } = toLoggableError(error);
  createLogger().fatal(
    `The application failed to start: ${summary}`,
    stack,
    'Bootstrap',
  );
  process.exitCode = 1;
});
