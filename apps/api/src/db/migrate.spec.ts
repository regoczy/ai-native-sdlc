import type { Migration } from 'kysely/migration';
import { describe, expect, it } from 'vitest';
import { migrationsFromModules } from './migrate';

describe('migrationsFromModules', () => {
  it('names each migration after its file, without the extension', () => {
    const first: Migration = { up: async () => undefined };
    const second: Migration = { up: async () => undefined };

    expect(
      migrationsFromModules({
        './migrations/0001_first.ts': first,
        './migrations/0002_second.ts': second,
      }),
    ).toEqual({ '0001_first': first, '0002_second': second });
  });
});
