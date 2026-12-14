import { Test } from '@nestjs/testing';
import { Kysely } from 'kysely';
import { describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { DB } from './db.module';
import type { Db } from './db';

async function createModule() {
  return Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(TEST_CONFIG)
    .compile();
}

describe('DbModule', () => {
  it('provides a Kysely instance without connecting to the database', async () => {
    const moduleRef = await createModule();

    expect(moduleRef.get<Db>(DB)).toBeInstanceOf(Kysely);
    await moduleRef.close();
  });

  it('closes the connection pool when the application closes', async () => {
    const moduleRef = await createModule();
    const destroy = vi.spyOn(moduleRef.get<Db>(DB), 'destroy');

    await moduleRef.close();

    expect(destroy).toHaveBeenCalledOnce();
  });
});
