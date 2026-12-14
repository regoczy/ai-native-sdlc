import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from './app';
import { AppModule } from './app.module';
import { DB } from './db/db.module';
import { migrateToLatest } from './db/migrate';

const PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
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

void bootstrap();
