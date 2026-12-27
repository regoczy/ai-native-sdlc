import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { ServeStaticModuleOptions } from '@nestjs/serve-static';
import type { AppConfig } from '../config/config';
import { SafeMessageError } from './logger';

/** Injection token of the folder that holds the production build of the page. */
export const WEB_ROOT = Symbol('WEB_ROOT');

/**
 * `/api` and every path under it. Case does not matter, as in the routes of
 * the API.
 */
const API_PATH = /^\/api(\/|$)/i;

/**
 * The page is missing in production.
 *
 * @remarks
 * The message names the place of the page from the root of the workspace, never
 * the absolute path, so it may be logged.
 */
export class PageMissingError extends SafeMessageError {
  override readonly name = 'PageMissingError';
}

/**
 * Gives the options with which `@nestjs/serve-static` serves the page.
 *
 * @remarks
 * A `GET` or `HEAD` request outside `/api` gets the file of the build that it
 * names, and `index.html` when there is none, because the router of the page
 * knows the paths of the page (research.md R16, R20). A path under `/api` that
 * no endpoint has never gets the page: it keeps the `404` of the API in the
 * shape of contracts/dashboard-api.md. A request with another method outside
 * `/api` gets a `404` too, never the page.
 *
 * Without a build, the API serves only its endpoints: in development and in
 * the tests `nx serve web` serves the page. In production nothing else serves
 * it, so the application does not start.
 *
 * @param config - The configuration of the API.
 * @param webRoot - The folder with the `index.html` of the build.
 * @returns One entry for the build, or none when there is no build.
 * @throws {@link PageMissingError} if there is no build in production.
 */
export function pageOptions(
  config: Pick<AppConfig, 'appEnv'>,
  webRoot: string,
): ServeStaticModuleOptions[] {
  if (existsSync(join(webRoot, 'index.html'))) {
    return [{ rootPath: webRoot, exclude: API_PATH }];
  }
  if (config.appEnv === 'production') {
    throw new PageMissingError(
      'The build of the page is missing: apps/web/dist/browser/index.html',
    );
  }
  new Logger('Page').log(
    'There is no build of the page, so only /api is served; "nx serve web" serves the page',
  );
  return [];
}
