import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { AbstractLoader, ExpressLoader } from '@nestjs/serve-static';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_OPTIONS, configureApp } from '../app';
import { AppModule } from '../app.module';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { PageMissingError, pageOptions, WEB_ROOT } from './page';

const INDEX_HTML =
  '<!doctype html><script src="main-ABC.js" type="module"></script>';
const SCRIPT = 'console.log("page");';

const WORKSPACE_ROOT = resolve(import.meta.dirname, '../../../..');

/** The part of `apps/web/project.json` that the served page depends on. */
interface WebProject {
  targets: {
    build: {
      options: { outputPath: string };
      configurations: {
        production: { optimization: { styles: { inlineCritical: boolean } } };
      };
    };
  };
}

const webBuild = (
  JSON.parse(
    readFileSync(join(WORKSPACE_ROOT, 'apps/web/project.json'), 'utf8'),
  ) as WebProject
).targets.build;

describe('the page served by the API', () => {
  let app: INestApplication;
  /** A folder that looks like the build of the page. */
  let webRoot: string;
  /** The folder that the application uses when no test replaces it. */
  let defaultWebRoot: string;

  /**
   * Creates the application of `AppModule` that serves the page from a folder.
   *
   * @remarks
   * `@nestjs/serve-static` picks its loader when the modules are created. The
   * testing module has no HTTP server then, unlike `NestFactory`, and would
   * get a loader that serves nothing. So the test names the loader.
   */
  async function createApp(root: string): Promise<INestApplication> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(TEST_CONFIG)
      .overrideProvider(WEB_ROOT)
      .useValue(root)
      .overrideProvider(AbstractLoader)
      .useClass(ExpressLoader)
      .compile();
    const created = moduleRef.createNestApplication({
      ...APP_OPTIONS,
      logger: false,
    });
    configureApp(created);
    await created.init();
    return created;
  }

  beforeAll(async () => {
    webRoot = mkdtempSync(join(tmpdir(), 'web-root-'));
    writeFileSync(join(webRoot, 'index.html'), INDEX_HTML);
    writeFileSync(join(webRoot, 'main-ABC.js'), SCRIPT);
    app = await createApp(webRoot);

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(TEST_CONFIG)
      .compile();
    defaultWebRoot = moduleRef.get<string>(WEB_ROOT, { strict: false });
    await moduleRef.close();
  });

  afterAll(async () => {
    await app.close();
    rmSync(webRoot, { recursive: true });
  });

  it.each([
    ['the root', '/'],
    ['a path of the page', '/admin?error=access_denied'],
    ['an unknown path', '/no/such/path'],
    ['a path that only starts like the prefix of the API', '/apiary'],
    // The browser refuses it as a script: the type is HTML, and nosniff is set.
    ['a file that the build does not have', '/main-OLD.js'],
  ])('answers %s with the page', async (_case, path) => {
    const response = await request(app.getHttpServer())
      .get(path)
      .expect(200)
      .expect('Content-Type', /text\/html/)
      .expect('X-Content-Type-Options', 'nosniff');
    expect(response.text).toBe(INDEX_HTML);
  });

  it('serves the files of the build', async () => {
    const response = await request(app.getHttpServer())
      .get('/main-ABC.js')
      .expect(200)
      .expect('Content-Type', /text\/javascript/);
    expect(response.text).toBe(SCRIPT);
  });

  it('serves the endpoints of the API on the same origin', async () => {
    await request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok' });
    await request(app.getHttpServer())
      .get('/api/auth/login')
      .expect(302)
      .expect('Location', /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  });

  it.each([
    ['get', '/api'],
    ['get', '/api/'],
    ['get', '/api?window=30'],
    ['get', '/api/no-such-route'],
    ['get', '/api/v1/no-such-file.js'],
    ['get', '/API/no-such-route'],
    ['post', '/api/no-such-route'],
  ] as const)(
    'keeps the JSON error of the API for %s %s',
    async (method, path) => {
      const response = await request(app.getHttpServer())
        [method](path)
        .expect(404)
        .expect('Content-Type', /application\/json/);
      expect(response.body).toEqual({
        error: { code: 'not_found', message: expect.any(String) },
      });
    },
  );

  it.each(['post', 'put', 'delete'] as const)(
    'does not answer %s with the page',
    async (method) => {
      for (const path of ['/', '/admin']) {
        const response = await request(app.getHttpServer())
          [method](path)
          .expect(404);
        expect(response.text).not.toContain(INDEX_HTML);
      }
    },
  );

  it('lets the page load its own scripts and styles only', async () => {
    const response = await request(app.getHttpServer()).get('/').expect(200);
    const policy = new Map(
      String(response.headers['content-security-policy'])
        .split(';')
        .map((directive) => {
          const [name, ...sources] = directive.trim().split(/\s+/);
          return [name, sources] as const;
        }),
    );

    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('script-src')).toEqual(["'self'"]);
    expect(policy.get('script-src-attr')).toEqual(["'none'"]);
    expect(policy.get('style-src')).toEqual(["'self'"]);
    expect(policy.get('font-src')).toEqual(["'self'"]);
    // Directives that would take the place of the ones above.
    expect(policy.has('script-src-elem')).toBe(false);
    expect(policy.has('style-src-elem')).toBe(false);
    expect(policy.has('style-src-attr')).toBe(false);
  });

  it('is built without inline styles, which the policy blocks', () => {
    expect(
      webBuild.configurations.production.optimization.styles.inlineCritical,
    ).toBe(false);
  });

  it('is looked for in the output folder of the web build', () => {
    expect(defaultWebRoot).toBe(
      join(WORKSPACE_ROOT, webBuild.options.outputPath, 'browser'),
    );
  });

  describe('without a build', () => {
    it('serves only the API in development', async () => {
      const apiOnly = await createApp(join(webRoot, 'no-build'));
      try {
        await request(apiOnly.getHttpServer()).get('/api/health').expect(200);
        await request(apiOnly.getHttpServer()).get('/').expect(404);
      } finally {
        await apiOnly.close();
      }
    });

    it('does not start in production, with a message that names no absolute path', () => {
      const root = join(webRoot, 'no-build');
      const start = () => pageOptions({ appEnv: 'production' }, root);

      expect(start).toThrow(PageMissingError);
      expect(start).toThrow(
        /^The build of the page is missing: apps\/web\/dist\/browser\/index\.html$/,
      );
    });
  });
});
