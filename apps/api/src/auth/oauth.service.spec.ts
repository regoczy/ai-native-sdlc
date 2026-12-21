import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import { TEST_CONFIG } from '../config/testing';
import { OAuthService } from './oauth.service';
import { SessionService } from './session.service';

// The sign-in itself is tested in oauth.service.integration.spec.ts.
describe('OAuthService.start', () => {
  it.each([
    'https://metrics.example.com',
    'https://metrics.example.com/',
    'https://metrics.example.com/dashboard/?window=7#top',
  ])('builds the callback URL from the origin of %s', (publicBaseUrl) => {
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new OAuthService(
      { ...TEST_CONFIG, publicBaseUrl },
      new SessionService(TEST_CONFIG),
      audit,
      {},
    );

    const { authorizationUrl } = service.start();

    expect(new URL(authorizationUrl).searchParams.get('redirect_uri')).toBe(
      'https://metrics.example.com/api/auth/callback',
    );
  });
});
