import { describe, expect, it } from 'vitest';
import { parseLoadOptions } from './load';
import { describeError, LoadError } from './loggable-error';

const SECRET_URL = 'postgres://metrics:s3cret@db:5432/metrics';

describe('describeError', () => {
  it('keeps the message of a LoadError', () => {
    expect(describeError(new LoadError('DATABASE_URL is not set.'))).toBe(
      'LoadError: DATABASE_URL is not set.',
    );
  });

  it('gives the options errors as LoadError', () => {
    expect(() => parseLoadOptions([], { APP_ENV: 'production' })).toThrow(
      LoadError,
    );
  });

  it('keeps the class and the code of a driver error, not its message', () => {
    const error = Object.assign(
      new Error(`password failed for ${SECRET_URL}`),
      {
        code: '28P01',
      },
    );
    expect(describeError(error)).toBe('Error (code 28P01)');
  });

  it('follows the cause chain', () => {
    const error = new LoadError('Loading failed', {
      cause: Object.assign(new Error(SECRET_URL), { code: 'ECONNREFUSED' }),
    });
    const description = describeError(error);
    expect(description).toBe(
      'LoadError: Loading failed; caused by Error (code ECONNREFUSED)',
    );
    expect(description).not.toContain('s3cret');
  });

  it('ignores a code that is not machine-readable', () => {
    const error = Object.assign(new Error('boom'), { code: SECRET_URL });
    expect(describeError(error)).toBe('Error');
  });

  it('stops at a cycle and after five errors of the chain', () => {
    const cyclic = new Error('a');
    cyclic.cause = cyclic;
    expect(describeError(cyclic)).toBe('Error');

    let deep: Error = new RangeError('bottom');
    for (let level = 0; level < 9; level += 1) {
      deep = new Error('level', { cause: deep });
    }
    expect(describeError(deep).split('; caused by ')).toEqual([
      'Error',
      'Error',
      'Error',
      'Error',
      'Error',
      '...',
    ]);
  });

  it('names only the type of a thrown value that is not an Error', () => {
    expect(describeError(SECRET_URL)).toBe('a thrown string');
  });
});
