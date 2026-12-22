import { NestFactory } from '@nestjs/core';
import { APP_OPTIONS } from './app';
import { AppModule } from './app.module';
import { createLogger } from './http/logger';
import { reportFailedStart, startApplication } from './start';

const PORT = 3000;

/** Creates the application and starts it (see {@link startApplication}). */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    ...APP_OPTIONS,
    logger: createLogger(),
  });
  await startApplication(app, PORT);
}

bootstrap().catch(reportFailedStart);
