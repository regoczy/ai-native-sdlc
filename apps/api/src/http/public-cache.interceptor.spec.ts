import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import {
  ERROR_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  PublicCacheInterceptor,
} from './public-cache.interceptor';

/** An execution context whose response records the headers set on it. */
function contextWithHeaders(): {
  context: ExecutionContext;
  headers: Map<string, string>;
} {
  const headers = new Map<string, string>();
  const response = {
    setHeader: (name: string, value: string) => headers.set(name, value),
  };
  const context = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ExecutionContext;
  return { context, headers };
}

describe('PublicCacheInterceptor', () => {
  const interceptor = new PublicCacheInterceptor();

  it('marks a successful response as public for 60 seconds', async () => {
    const { context, headers } = contextWithHeaders();
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await firstValueFrom(interceptor.intercept(context, next));

    expect(headers.get('Cache-Control')).toBe(PUBLIC_CACHE_CONTROL);
  });

  it('leaves no-store on the response when the handler throws', async () => {
    const { context, headers } = contextWithHeaders();
    const next: CallHandler = {
      handle: () => throwError(() => new Error('failed')),
    };

    await expect(
      firstValueFrom(interceptor.intercept(context, next)),
    ).rejects.toThrow('failed');

    expect(headers.get('Cache-Control')).toBe(ERROR_CACHE_CONTROL);
  });
});
