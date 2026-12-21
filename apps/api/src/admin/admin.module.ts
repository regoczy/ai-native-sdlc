import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MaintainerGuard } from '../auth/maintainer.guard';
import { CollectorModule } from '../collector/collector.module';
import { AdminController } from './admin.controller';
import { AdminRepository } from './admin.repository';

/**
 * The maintainer endpoints: the manual refresh and the lists of collection runs
 * and audit records (contracts/dashboard-api.md, "Maintainer endpoints").
 */
@Module({
  imports: [AuthModule, CollectorModule],
  controllers: [AdminController],
  providers: [AdminRepository],
})
export class AdminModule implements NestModule {
  /**
   * Applies the {@link MaintainerGuard} to every request under `/api/admin`.
   *
   * @remarks
   * It is a middleware and not a guard of the controller, because NestJS runs a
   * guard only for a request that has a handler. A request to an unknown path or
   * with an unknown method needs a session too, and it gets its `404` only after
   * the checks. The middleware also runs for the endpoints of another controller
   * under this path.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(MaintainerGuard).forRoutes('admin');
  }
}
