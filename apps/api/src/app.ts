import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet, { type HelmetOptions } from 'helmet';
import { ErrorFilter } from './http/error.filter';

/**
 * The options with which the application is created.
 *
 * @remarks
 * No endpoint reads a request body, so none is parsed. The parser of NestJS
 * runs before the guards: it would answer a malformed body with `400` before
 * the `MaintainerGuard` could refuse and record the request (FR-025).
 */
export const APP_OPTIONS = {
  bodyParser: false,
} as const satisfies NestApplicationOptions;

/**
 * The options of `helmet`: its defaults, with a stricter content security
 * policy for the page that the API serves.
 *
 * @remarks
 * The defaults allow inline styles, and styles and fonts of every HTTPS
 * origin. The page needs neither: its build puts all scripts and styles into
 * files of its own (`inlineCritical` is off in `apps/web/project.json`). A
 * component with `styles` or `styleUrl` would need inline styles, because
 * Angular adds them as `<style>` elements; the styles of the page are in
 * `apps/web/src/styles.css`.
 */
const HELMET_OPTIONS = {
  contentSecurityPolicy: {
    directives: { styleSrc: ["'self'"], fontSrc: ["'self'"] },
  },
} as const satisfies HelmetOptions;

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
  app.use(helmet(HELMET_OPTIONS));
  app.use(cookieParser());
  app.useGlobalFilters(new ErrorFilter(app.get(HttpAdapterHost)));
  app.setGlobalPrefix('api');
}
