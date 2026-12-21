import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthController } from './auth.controller';
import {
  OAUTH_OPTIONS,
  type OAuthOptions,
  OAuthService,
} from './oauth.service';
import { SessionService } from './session.service';

/**
 * The maintainer sign-in, its session, and the guard of the maintainer
 * endpoints (research.md R1).
 *
 * @remarks
 * NestJS creates a guard in the module that uses it. The exports are what the
 * `MaintainerGuard` needs there.
 */
@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [
    SessionService,
    OAuthService,
    // The defaults. Tests override the provider, so that none uses the network.
    { provide: OAUTH_OPTIONS, useValue: {} satisfies OAuthOptions },
  ],
  exports: [SessionService, AuditModule],
})
export class AuthModule {}
