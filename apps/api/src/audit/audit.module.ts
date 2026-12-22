import { Module } from '@nestjs/common';
import { AuditService } from './audit.service';

/**
 * The writer of the audit records, for the modules that serve the sign-in and
 * the maintainer endpoints.
 */
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
