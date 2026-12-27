import { NestFactory } from '@nestjs/core';
import { APP_OPTIONS } from './app';
import { AppModule } from './app.module';
import { createLogger } from './http/logger';
import { reportFailedStart, startApplication, stopOnSignal } from './start';

const PORT = 3000;

/**
 * Creates the application and starts it (see {@link startApplication}); a
 * start that fails is ended by {@link reportFailedStart}, and a stop signal by
 * {@link stopOnSignal}.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    ...APP_OPTIONS,
    logger: createLogger(),
  });
  stopOnSignal(app);
  await startApplication(app, PORT).catch((error: unknown) =>
    reportFailedStart(error, app),
  );
}

// An application that could not be created has nothing to close.
bootstrap().catch((error: unknown) => reportFailedStart(error));
