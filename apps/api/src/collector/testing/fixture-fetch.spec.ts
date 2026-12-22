import { describe, expect, it } from 'vitest';
import {
  createFixtureFetch,
  movedPermanently,
  networkError,
  ok,
  paginated,
  rateLimited,
} from './fixture-fetch';

const API = 'https://api.github.com';

describe('createFixtureFetch', () => {
  it('answers a route with JSON and records the request', async () => {
    const fixture = createFixtureFetch({
      'POST /repos/owner/name/things': ok({ id: 1 }),
    });

    const response = await fixture.fetch(`${API}/repos/owner/name/things?x=1`, {
      method: 'POST',
      headers: { authorization: 'token t' },
      body: JSON.stringify({ name: 'a' }),
    });

    expect(response.status).toBe(200);
    expect(response.url).toBe(fixture.requests[0].url.href);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ id: 1 });
    expect(fixture.requests).toHaveLength(1);
    expect(fixture.requests[0]).toMatchObject({
      method: 'POST',
      body: { name: 'a' },
    });
    expect(fixture.requests[0].url.searchParams.get('x')).toBe('1');
    expect(fixture.requests[0].headers.get('authorization')).toBe('token t');
  });

  it('answers a route that has no fixture with a 404 that names the route', async () => {
    const fixture = createFixtureFetch({});

    const response = await fixture.fetch(`${API}/repos/owner/name/issues`);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      message: 'No fixture for GET /repos/owner/name/issues',
    });
  });

  it('answers a list in order and repeats its last entry', async () => {
    const fixture = createFixtureFetch({
      'GET /a': [ok(1), ok(2)],
    });

    const bodies = [];
    for (let i = 0; i < 3; i++) {
      bodies.push(await (await fixture.fetch(`${API}/a`)).json());
    }

    expect(bodies).toEqual([1, 2, 2]);
  });

  it('rejects like fetch when the network fails', async () => {
    const fixture = createFixtureFetch({ 'GET /a': networkError() });

    await expect(fixture.fetch(`${API}/a`)).rejects.toThrow(TypeError);
  });

  it('answers a binary body as a zip archive', async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const fixture = createFixtureFetch({ 'GET /zip': ok(bytes) });

    const response = await fixture.fetch(`${API}/zip`);

    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it('answers with the headers of a used-up rate limit', async () => {
    const fixture = createFixtureFetch({ 'GET /a': rateLimited(60) });

    const response = await fixture.fetch(`${API}/a`);

    expect(response.status).toBe(403);
    expect(response.headers.get('x-ratelimit-remaining')).toBe('0');
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    expect(reset * 1000).toBeGreaterThan(Date.now());
  });

  it('serves pages with a link to the next page', async () => {
    const fixture = createFixtureFetch({
      'GET /list': paginated([[1, 2], [3]]),
    });

    const first = await fixture.fetch(`${API}/list?per_page=2`);
    const last = await fixture.fetch(`${API}/list?per_page=2&page=2`);

    expect(await first.json()).toEqual([1, 2]);
    expect(first.headers.get('link')).toBe(
      `<${API}/list?per_page=2&page=2>; rel="next"`,
    );
    expect(await last.json()).toEqual([3]);
    expect(last.headers.get('link')).toBeNull();
  });

  it('follows a redirect as fetch does, and records both requests', async () => {
    const fixture = createFixtureFetch({
      'GET /old': movedPermanently(`${API}/new`),
      'GET /new': ok({ id: 1 }),
    });

    const response = await fixture.fetch(`${API}/old`, {
      headers: { authorization: 'token t' },
    });

    expect(response.status).toBe(200);
    expect(response.url).toBe(`${API}/new`);
    expect(await response.json()).toEqual({ id: 1 });
    expect(fixture.requests.map(({ url }) => url.pathname)).toEqual([
      '/old',
      '/new',
    ]);
    expect(fixture.requests[1].headers.get('authorization')).toBe('token t');
  });

  it('answers the redirect itself when the request asks for it', async () => {
    const fixture = createFixtureFetch({
      'GET /old': movedPermanently(`${API}/new`),
    });

    const response = await fixture.fetch(`${API}/old`, {
      redirect: 'manual',
    });

    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe(`${API}/new`);
    expect(fixture.requests).toHaveLength(1);
  });
});
