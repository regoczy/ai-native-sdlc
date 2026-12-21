import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import { TEST_CONFIG } from '../config/testing';
import { MaintainerGuard } from './maintainer.guard';
import { SESSION_COOKIE_NAME, SessionService } from './session.service';

// The answers and the audit records are tested in
// maintainer.guard.integration.spec.ts.
describe('MaintainerGuard', () => {
  it.each([
    ['https://metrics.example.com', 'https://metrics.example.com'],
    ['https://metrics.example.com/', 'https://metrics.example.com'],
    [
      'https://metrics.example.com/dashboard/?window=7#top',
      'https://metrics.example.com',
    ],
    // What a browser sends: lower case, and no default port.
    ['HTTPS://Metrics.Example.com:443/', 'https://metrics.example.com'],
    ['http://localhost:4200/', 'http://localhost:4200'],
  ])('with the base URL %s accepts the origin %s', async (base, origin) => {
    const sessions = new SessionService(TEST_CONFIG);
    const audit = { record: vi.fn() };
    const guard = new MaintainerGuard(
      { publicBaseUrl: base },
      sessions,
      audit as unknown as AuditService,
    );
    const request = {
      method: 'POST',
      headers: { origin },
      cookies: { [SESSION_COOKIE_NAME]: await sessions.create(2001) },
    };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ setHeader: vi.fn() }),
      }),
    } as unknown as ExecutionContext;

    expect(await guard.canActivate(context)).toBe(true);
    expect(audit.record).not.toHaveBeenCalled();
  });
});
