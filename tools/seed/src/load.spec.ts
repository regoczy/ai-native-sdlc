import { describe, expect, it } from 'vitest';
import { buildBaseDataset } from '../golden/base';
import { buildMixedDataset, buildStaleDataset } from '../golden/variants';
import { buildDataset, parseLoadOptions } from './load';

const DATABASE_URL = 'postgres://metrics:secret-value@db.example:5432/metrics';
const DEVELOPMENT = { APP_ENV: 'development', DATABASE_URL };

describe('parseLoadOptions', () => {
  it('loads base when no variant is named', () => {
    expect(parseLoadOptions([], DEVELOPMENT)).toEqual({
      variant: 'base',
      databaseUrl: DATABASE_URL,
    });
  });

  it.each(['base', 'mixed', 'stale'] as const)(
    'reads the variant %s',
    (variant) => {
      expect(
        parseLoadOptions([`--variant=${variant}`], DEVELOPMENT).variant,
      ).toBe(variant);
    },
  );

  it('refuses to run when APP_ENV is production', () => {
    expect(() =>
      parseLoadOptions([], { APP_ENV: 'production', DATABASE_URL }),
    ).toThrow('refuses to run when APP_ENV is "production"');
  });

  it('refuses to run in production even with a valid variant', () => {
    expect(() =>
      parseLoadOptions(['--variant=mixed'], {
        APP_ENV: 'production',
        DATABASE_URL,
      }),
    ).toThrow('refuses to run');
  });

  it.each([undefined, '', 'staging', 'Production'])(
    'refuses an APP_ENV of %j',
    (appEnv) => {
      expect(() =>
        parseLoadOptions([], { APP_ENV: appEnv, DATABASE_URL }),
      ).toThrow('APP_ENV must be "development" or "production"');
    },
  );

  it('refuses a missing DATABASE_URL', () => {
    expect(() => parseLoadOptions([], { APP_ENV: 'development' })).toThrow(
      'DATABASE_URL is not set',
    );
  });

  it('refuses an unknown variant', () => {
    expect(() => parseLoadOptions(['--variant=other'], DEVELOPMENT)).toThrow(
      'Unknown variant "other"',
    );
  });

  it.each(['--variant', 'mixed', '--force'])(
    'refuses the unknown argument %s',
    (arg) => {
      expect(() => parseLoadOptions([arg], DEVELOPMENT)).toThrow(
        `Unknown argument "${arg}"`,
      );
    },
  );

  it('never puts the database URL into an error message', () => {
    const messages = [
      () => parseLoadOptions([], { APP_ENV: 'production', DATABASE_URL }),
      () => parseLoadOptions([], { APP_ENV: 'staging', DATABASE_URL }),
      () => parseLoadOptions(['--variant=other'], DEVELOPMENT),
    ].map((parse) => {
      try {
        parse();
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error('expected an error');
    });

    for (const message of messages) {
      expect(message).not.toContain('secret-value');
    }
  });
});

describe('buildDataset', () => {
  const loadTime = new Date('2026-12-14T10:30:00Z');

  it.each([
    ['base', buildBaseDataset],
    ['mixed', buildMixedDataset],
    ['stale', buildStaleDataset],
  ] as const)('builds %s with its builder', (variant, build) => {
    expect(buildDataset(variant, loadTime)).toEqual(build(loadTime));
  });
});
