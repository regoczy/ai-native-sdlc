import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthController } from './auth.controller';
import {
  OAUTH_OPTIONS,
  type OAuthOptions,
  OAuthService,
} from './oauth.service';
import { SessionService } from './session.service';

/** The maintainer sign-in and its session (research.md R1). */
@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [
    SessionService,
    OAuthService,
    // The defaults. Tests override the provider, so that none uses the network.
    { provide: OAUTH_OPTIONS, useValue: {} satisfies OAuthOptions },
  ],
})
export class AuthModule {}
