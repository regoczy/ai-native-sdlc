import type { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ErrorFilter } from './http/error.filter';

/**
 * Applies the settings shared by the running application and the tests.
 *
 * @remarks
 * The tests call it too, so that they see the same routes, headers, and error
 * bodies as a client: the `/api` prefix, the security headers of `helmet`, the
 * cookies of the request parsed by `cookie-parser` (research.md R14), and the
 * error shape of contracts/dashboard-api.md (FR-023).
 */
export function configureApp(app: INestApplication): void {
  app.use(helmet());
  app.use(cookieParser());
  app.useGlobalFilters(new ErrorFilter(app.get(HttpAdapterHost)));
  app.setGlobalPrefix('api');
}
