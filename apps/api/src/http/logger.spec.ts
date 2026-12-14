import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger, toLoggableError } from './logger';

/** Captures what the logger writes to stdout and stderr, one parsed JSON record per line. */
function captureRecords(): () => Record<string, unknown>[] {
  const lines: string[] = [];
  const capture = (chunk: unknown): boolean => {
    lines.push(...String(chunk).split('\n').filter(Boolean));
    return true;
  };
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  return () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('createLogger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes one JSON object per line with level, context, and message', () => {
    const records = captureRecords();
    createLogger().log('The database is up to date', 'Database');
    expect(records()).toEqual([
      expect.objectContaining({
        level: 'log',
        context: 'Database',
        message: 'The database is up to date',
        timestamp: expect.any(Number),
      }),
    ]);
  });

  it('writes the stack of an error into the record', () => {
    const records = captureRecords();
    createLogger().error(
      'GET /api/x failed: boom',
      'Error: boom\n    at x',
      'ErrorFilter',
    );
    expect(records()).toEqual([
      expect.objectContaining({
        level: 'error',
        context: 'ErrorFilter',
        message: 'GET /api/x failed: boom',
        stack: 'Error: boom\n    at x',
      }),
    ]);
  });

  it('masks request headers and environment values in a structured value', () => {
    const records = captureRecords();
    createLogger().log(
      {
        request: {
          method: 'GET',
          headers: { authorization: 'Bearer token-value' },
          rawHeaders: ['Cookie', '__Host-session=session-value'],
        },
        cookie: 'state=state-value',
        env: { DATABASE_URL: 'postgres://metrics:s3cret@db/metrics' },
      },
      'Test',
    );
    const output = JSON.stringify(records());
    expect(output).toContain('"method":"GET"');
    expect(output).not.toMatch(/token-value|session-value|state-value|s3cret/);
  });
});

describe('toLoggableError', () => {
  const SECRET_URL = 'postgres://metrics:s3cret@db:5432/metrics';

  it('keeps the class and the stack frames and drops the message', () => {
    const error = new TypeError(`cannot connect to ${SECRET_URL}\nsecond line`);
    const { summary, stack } = toLoggableError(error);
    expect(summary).toBe('TypeError');
    expect(stack).toMatch(/^\s+at /);
    expect(`${summary} ${stack}`).not.toMatch(/s3cret|second line/);
  });

  it('adds a machine-readable code', () => {
    const error = Object.assign(
      new Error(`password failed for ${SECRET_URL}`),
      {
        code: '28P01',
      },
    );
    expect(toLoggableError(error).summary).toBe('Error (code 28P01)');
  });

  it('ignores a code that is not machine-readable', () => {
    const error = Object.assign(new Error('boom'), { code: SECRET_URL });
    expect(toLoggableError(error).summary).toBe('Error');
  });

  it('names only the type of a thrown value that is not an Error', () => {
    expect(toLoggableError(SECRET_URL)).toEqual({
      summary: 'a thrown string',
      stack: undefined,
    });
  });
});
