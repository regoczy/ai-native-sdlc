import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { SessionService } from './session.service';

/** The maintainer sign-in and its session (research.md R1). */
@Module({
  controllers: [AuthController],
  providers: [SessionService],
})
export class AuthModule {}
