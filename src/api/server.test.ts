import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiSetup, START } from '../../test/api-setup.js';
import { isAuthorized } from './auth.js';
import { createApiServer, MAX_BODY_BYTES } from './server.js';

describe('the HTTP server', () => {
  it('needs the bearer token everywhere but /health, even for unknown paths', async () => {
    const { call } = await apiSetup();
    for (const token of [null, 'wrong', '']) {
      for (const path of ['/v1/windows', '/v1/settings', '/nowhere']) {
        expect(await call('GET', path, { token })).toMatchObject({
          status: 401,
          body: { error: 'missing or invalid bearer token' },
        });
      }
    }
    expect((await call('GET', '/health', { token: null })).status).not.toBe(401);
  });

  it('answers 404 for unknown paths and 405 with Allow for other methods', async () => {
    const { call } = await apiSetup();
    expect(await call('GET', '/v1/nowhere')).toMatchObject({
      status: 404,
      body: { error: 'no such path: /v1/nowhere' },
    });
    const wrongMethod = await call('POST', '/v1/settings');
    expect(wrongMethod).toMatchObject({ status: 405, body: { error: 'use GET, PATCH here' } });
    expect(wrongMethod.headers.get('allow')).toBe('GET, PATCH');
  });

  it('refuses query parameters where none are taken', async () => {
    const { call } = await apiSetup();
    expect(await call('GET', '/v1/locations?all=1')).toMatchObject({
      status: 400,
      body: { error: 'unknown query parameter "all"' },
    });
  });

  it('refuses a body over 16 KB with 413 and one that is not JSON with 400', async () => {
    const { call } = await apiSetup();
    const big = JSON.stringify({ restDaysOnly: true, padding: 'x'.repeat(MAX_BODY_BYTES) });
    expect(await call('PATCH', '/v1/settings', { raw: big })).toMatchObject({
      status: 413,
      body: { error: 'request body over 16 KB' },
    });
    expect(await call('PATCH', '/v1/settings', { raw: '{restDaysOnly: true' })).toMatchObject({
      status: 400,
      body: { error: 'request body is not valid JSON' },
    });
  });

  it('answers 400 for a path the URL parser refuses, without logging an error', async () => {
    const { call, log } = await apiSetup();
    expect(await call('GET', '//')).toMatchObject({
      status: 400,
      body: { error: 'malformed path' },
    });
    expect(log.lines.filter((line) => line.startsWith('error'))).toEqual([]);
  });

  it('answers 500 and logs it when data/ cannot be written', async () => {
    const { call, log, dataDir } = await apiSetup();
    // A directory where locations.json goes: replacing it fails.
    await mkdir(join(dataDir, 'locations.json'));
    const response = await call('PATCH', '/v1/locations/browns-bay', { body: { paused: true } });
    expect(response).toMatchObject({
      status: 500,
      body: { error: 'internal error; see the service log' },
    });
    expect(
      log.lines.some((line) => line.startsWith('error PATCH /v1/locations/browns-bay failed')),
    ).toBe(true);
    expect((await call('GET', '/v1/locations')).body.locations[0].state).toBe('active');
  });

  it('answers 503 for a change dropped because the service is stopping', async () => {
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { call, watcher } = await apiSetup({ gate });
    void watcher.start();
    const pending = call('PATCH', '/v1/settings', { body: { restDaysOnly: false } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const stopping = watcher.stop(1000);
    release();
    await stopping;
    expect(await pending).toMatchObject({
      status: 503,
      body: { error: 'the service is shutting down' },
    });
  });

  it('logs one line per request, without /health', async () => {
    const { call, log } = await apiSetup();
    await call('GET', '/health', { token: null });
    await call('GET', '/v1/settings?x=1');
    expect(log.lines.filter((line) => line.includes(' ms'))).toEqual([
      expect.stringMatching(/^info GET \/v1\/settings\?x=1 400 \d+ ms$/),
    ]);
  });

  it('reports a port in use', async () => {
    const { port } = await apiSetup();
    const other = createApiServer({} as Parameters<typeof createApiServer>[0]);
    expect(await other.listen(port, '127.0.0.1')).toEqual({
      ok: false,
      reason: `port ${port} is already in use; is another service running? (change [service] port in config.toml)`,
    });
  });
});

describe('GET /health', () => {
  it('is unhealthy (503) until a refresh succeeds, then healthy', async () => {
    const { call, watcher } = await apiSetup();
    expect(await call('GET', '/health', { token: null })).toMatchObject({
      status: 503,
      body: { ok: false, lastRefreshAt: null },
    });
    await watcher.start();
    expect(await call('GET', '/health', { token: null })).toMatchObject({
      status: 200,
      body: { ok: true, lastRefreshAt: '2026-12-03T19:00:00Z' },
    });
  });

  it('turns unhealthy after max_stale_hours without a success', async () => {
    const { call, watcher, clock } = await apiSetup();
    await watcher.start();
    clock.now = START + 6 * 3_600_000 + 1;
    expect((await call('GET', '/health', { token: null })).body.ok).toBe(false);
  });

  it('is healthy with no active location', async () => {
    const { call } = await apiSetup({ configLocations: [] });
    expect(await call('GET', '/health', { token: null })).toMatchObject({
      status: 200,
      body: { ok: true, lastRefreshAt: null },
    });
  });
});

describe('isAuthorized', () => {
  const token = 'a-token-long-enough-0123456789abcdef';

  it('accepts only "Bearer <token>", the scheme in any case', () => {
    expect(isAuthorized(`Bearer ${token}`, token)).toBe(true);
    expect(isAuthorized(undefined, token)).toBe(false);
    expect(isAuthorized(token, token)).toBe(false);
    expect(isAuthorized(`bearer ${token}`, token)).toBe(true);
    expect(isAuthorized(`Bearer ${token.toUpperCase()}`, token)).toBe(false);
    expect(isAuthorized(`Bearer ${token}x`, token)).toBe(false);
    expect(isAuthorized('Bearer ', token)).toBe(false);
  });
});
