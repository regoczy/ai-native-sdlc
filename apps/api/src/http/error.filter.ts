import { STATUS_CODES } from 'node:http';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import type { ErrorResponse } from '@ai-native-sdlc/contracts';
import { toLoggableError } from './logger';

/**
 * Turns every exception into the error shape of contracts/dashboard-api.md
 * "Common rules".
 *
 * @remarks
 * The code is the name of the HTTP status in snake case, for example
 * `not_found`. A client error keeps the message of its `HttpException`, which
 * the API itself writes. A server error, and any exception that is not an
 * `HttpException`, gets only the name of its status: its message and stack
 * can hold a credential or an upstream response body, so neither reaches the
 * client (FR-023). The log gets only what {@link toLoggableError} keeps: the
 * class and code of the error and of its causes, and its stack frames, never a
 * message that the API did not write itself. It
 * names the method and the path without the query string, which can hold an
 * OAuth code, and never the request headers (research.md R20).
 *
 * A `503` is logged as a warning without the stack frames: the API answers it
 * on purpose, for a state such as a switched-off collector, and not because its
 * code failed.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  /** @param adapterHost - The HTTP adapter, to read the request and reply. */
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.adapterHost;
    const http = host.switchToHttp();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const statusName = STATUS_CODES[status] ?? 'Error';
    const isServerError = status >= 500;

    if (isServerError) {
      const request: unknown = http.getRequest();
      const method = String(httpAdapter.getRequestMethod(request));
      const path = String(httpAdapter.getRequestUrl(request)).split('?')[0];
      const { summary, stack } = toLoggableError(exception);
      if (status === HttpStatus.SERVICE_UNAVAILABLE) {
        this.logger.warn(`${method} ${path} is unavailable: ${summary}`);
      } else {
        this.logger.error(`${method} ${path} failed: ${summary}`, stack);
      }
    }

    const body: ErrorResponse = {
      error: {
        code: toCode(statusName),
        message:
          isServerError || !(exception instanceof HttpException)
            ? statusName
            : exception.message,
      },
    };
    httpAdapter.reply(http.getResponse(), body, status);
  }
}

/** `Not Found` → `not_found`. */
function toCode(statusName: string): string {
  return statusName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}
