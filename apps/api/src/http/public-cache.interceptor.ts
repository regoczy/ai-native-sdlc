import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type Observable, tap } from 'rxjs';

/** The part of the HTTP response that the interceptor uses. */
type HeaderWriter = { setHeader(name: string, value: string): unknown };

/** The `Cache-Control` of a successful response of a public metric endpoint. */
export const PUBLIC_CACHE_CONTROL = 'public, max-age=60';

/** The `Cache-Control` of an error response of a public metric endpoint. */
export const ERROR_CACHE_CONTROL = 'no-store';

/**
 * Sets the `Cache-Control` of a public metric endpoint: public for 60 seconds
 * on success, `no-store` on an error.
 *
 * @remarks
 * Rule: contracts/dashboard-api.md "Common rules". The interceptor sets
 * `no-store` before the handler runs and replaces it only when the handler
 * has returned its value. An exception of the handler therefore leaves
 * `no-store` on the response that the error filter sends, so that neither the
 * browser nor a shared cache keeps a `400` or a `500`. Express answers a
 * matching `If-None-Match` with `304` after the handler, so the `304` keeps
 * the public value. Apply it with `@UseInterceptors` to the handlers of
 * `GET /api/v1/dashboard` and `GET /api/v1/workflow-versions` only.
 */
@Injectable()
export class PublicCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<HeaderWriter>();
    response.setHeader('Cache-Control', ERROR_CACHE_CONTROL);
    return next.handle().pipe(
      tap(() => {
        response.setHeader('Cache-Control', PUBLIC_CACHE_CONTROL);
      }),
    );
  }
}
