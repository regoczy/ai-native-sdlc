import {
  BadRequestException,
  Controller,
  Get,
  type INestApplication,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { configureApp } from '../app';

const SECRET = 'postgres://metrics:s3cret@db:5432/metrics';

@Controller('test-errors')
class ThrowingController {
  @Get('bad-request')
  badRequest(): never {
    throw new BadRequestException('window must be 7, 30, or 90');
  }

  @Get('unexpected')
  unexpected(): never {
    throw new Error(`connect failed for ${SECRET}`);
  }

  @Get('upstream')
  upstream(): never {
    throw new ServiceUnavailableException(`upstream body: ${SECRET}`);
  }

  @Get('not-an-error')
  notAnError(): never {
    throw SECRET;
  }
}

describe('ErrorFilter', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ThrowingController],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the status and message of a client error', async () => {
    await request(app.getHttpServer())
      .get('/api/test-errors/bad-request')
      .expect(400)
      .expect('Content-Type', /application\/json/)
      .expect({
        error: { code: 'bad_request', message: 'window must be 7, 30, or 90' },
      });
  });

  it('answers an unknown route with the error shape', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/no-such-route')
      .expect(404);
    expect(response.body).toEqual({
      error: { code: 'not_found', message: expect.any(String) },
    });
  });

  it.each([
    [
      'an unexpected error',
      '/api/test-errors/unexpected',
      500,
      'internal_server_error',
      'Internal Server Error',
    ],
    [
      'a server HttpException',
      '/api/test-errors/upstream',
      503,
      'service_unavailable',
      'Service Unavailable',
    ],
    [
      'a thrown value that is not an Error',
      '/api/test-errors/not-an-error',
      500,
      'internal_server_error',
      'Internal Server Error',
    ],
  ])(
    'answers %s with the status name only, without its message or stack',
    async (_case, path, status, code, message) => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const response = await request(app.getHttpServer())
        .get(path)
        .expect(status);
      expect(response.body).toEqual({ error: { code, message } });
      expect(response.text).not.toContain('s3cret');
      expect(response.text).not.toContain('at ');
    },
  );

  it('logs a server error by class and stack frames, without its message, the query string, or the headers', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    await request(app.getHttpServer())
      .get('/api/test-errors/unexpected?code=oauth-code')
      .set('Authorization', 'Bearer token-value')
      .expect(500);
    expect(logged).toHaveBeenCalledTimes(1);
    const [message, stack] = logged.mock.calls[0] ?? [];
    expect(message).toBe('GET /api/test-errors/unexpected failed: Error');
    expect(stack).toEqual(expect.stringContaining('ThrowingController'));
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(
      /s3cret|connect failed|oauth-code|token-value/,
    );
  });

  it('logs a 503 as a warning with the class only', async () => {
    const error = vi.spyOn(Logger.prototype, 'error');
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    await request(app.getHttpServer())
      .get('/api/test-errors/upstream?code=oauth-code')
      .expect(503);
    expect(error).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([
      [
        'GET /api/test-errors/upstream is unavailable: ServiceUnavailableException',
      ],
    ]);
  });

  it('does not log a client error', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error');
    await request(app.getHttpServer())
      .get('/api/test-errors/bad-request')
      .expect(400);
    expect(logged).not.toHaveBeenCalled();
  });

  it('sends the security headers of helmet', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/test-errors/bad-request')
      .expect(400);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toBeDefined();
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
