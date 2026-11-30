import { afterEach, describe, expect, it } from 'vitest';
import { clearSecretsForTesting, registerSecrets } from '#/infra/logger.js';
import { fakeFetch, hangUntilAborted, jsonResponse } from '../../test/helpers.js';
import { getJson } from './http.js';

afterEach(() => clearSecretsForTesting());

describe('getJson', () => {
  it('returns the parsed body and sends the given headers', async () => {
    const fetch = fakeFetch(jsonResponse({ a: 1 }));
    expect(await getJson(fetch, 'https://x.test/a', { headers: { 'x-apikey': 'k' } })).toEqual({
      ok: true,
      data: { a: 1 },
    });
    expect(fetch.calls).toEqual([{ url: 'https://x.test/a', headers: { 'x-apikey': 'k' } }]);
  });

  it('reports HTTP errors with the status and a redacted body excerpt', async () => {
    registerSecrets(['secret-key-123']);
    const result = await getJson(fakeFetch(jsonResponse('bad key secret-key-123', 401)), 'u');
    expect(result).toEqual({
      ok: false,
      reason: 'HTTP 401: bad key ***',
      status: 401,
      body: 'bad key ***',
    });
  });

  it('redacts a secret even where the excerpt cuts through it', async () => {
    const secret = 's'.repeat(40);
    registerSecrets([secret]);
    const text = `${'x'.repeat(280)}${secret}`;
    const result = await getJson(fakeFetch(jsonResponse(text, 400)), 'u');
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('s'.repeat(10));
    expect(!result.ok && result.body).toBe(`${'x'.repeat(280)}***`);
  });

  it('times out instead of waiting forever', async () => {
    const result = await getJson(fakeFetch(hangUntilAborted), 'u', { timeoutMs: 20 });
    expect(result).toEqual({ ok: false, reason: 'timed out after 0.02 s' });
  });

  it('reports network errors and bodies that are not JSON', async () => {
    const offline = () =>
      Promise.reject(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }));
    expect(await getJson(fakeFetch(offline), 'u')).toEqual({
      ok: false,
      reason: 'fetch failed (ENOTFOUND)',
    });
    expect(await getJson(fakeFetch(new Response('<html>')), 'u')).toEqual({
      ok: false,
      reason: 'response is not valid JSON',
    });
  });
});
