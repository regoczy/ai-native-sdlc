import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { CollectorModule } from './collector/collector.module';
import { APP_CONFIG, ConfigModule } from './config/config.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DbModule } from './db/db.module';
import { HealthController } from './health/health.controller';
import { pageOptions, WEB_ROOT } from './http/page';

/**
 * The output folder of `nx build web`, `apps/web/dist/browser`.
 *
 * @remarks
 * It is found from the place of this code and not from the working directory.
 * The path is the same from `apps/api/src` and from the bundle in
 * `apps/api/dist`, so the image keeps the two build folders in these places
 * and needs no setting (research.md R20).
 */
const DEFAULT_WEB_ROOT = join(import.meta.dirname, '../../web/dist/browser');

@Module({
  imports: [
    ConfigModule,
    DbModule,
    DashboardModule,
    CollectorModule,
    AuthModule,
    AdminModule,
    ServeStaticModule.forRootAsync({
      extraProviders: [{ provide: WEB_ROOT, useValue: DEFAULT_WEB_ROOT }],
      inject: [APP_CONFIG, WEB_ROOT],
      useFactory: pageOptions,
    }),
  ],
  controllers: [HealthController],
})
export class AppModule {}
