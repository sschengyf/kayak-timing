import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiSetup } from '../../test/api-setup.js';

const HAHEI = { name: 'Hahei Beach', latitude: -36.94, longitude: 175.8 };

const windowIds = async (call: Awaited<ReturnType<typeof apiSetup>>['call']) =>
  (await call('GET', '/v1/windows')).body.locations.map((location: { id: string }) => location.id);

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe('GET /v1/locations', () => {
  it('lists every location with its effective settings', async () => {
    const { call, watcher } = await apiSetup();
    await watcher.start();
    const { status, body } = await call('GET', '/v1/locations');
    expect(status).toBe(200);
    expect(body).toEqual({
      locations: [
        {
          id: 'browns-bay',
          name: 'browns-bay',
          latitude: -36.716,
          longitude: 174.75,
          timezone: 'Pacific/Auckland',
          timezoneSource: 'coordinates',
          tideSource: 'niwa',
          minTideM: null,
          avoidWindFrom: [],
          thresholds: {
            beforeMinutes: 60,
            afterMinutes: 60,
            maxWindKmh: 15,
            maxGustKmh: 25,
            maxPrecipPct: 30,
            minVisibilityM: 2000,
            minAirTempC: null,
          },
          source: 'config',
          state: 'active',
          expires: null,
        },
      ],
    });
  });
});

describe('PUT /v1/locations/<id>', () => {
  it('adds a runtime location, saves it and refreshes it in the background', async () => {
    const { call, watcher, settle, gathered, dataDir } = await apiSetup();
    await watcher.start();
    const put = await call('PUT', '/v1/locations/hahei', {
      body: { ...HAHEI, timezone: 'Pacific/Auckland', maxWindKmh: 12 },
    });
    expect(put.status).toBe(201);
    expect(put.body).toMatchObject({
      id: 'hahei',
      name: 'Hahei Beach',
      timezone: 'Pacific/Auckland',
      timezoneSource: 'config',
      source: 'runtime',
      state: 'active',
      thresholds: { maxWindKmh: 12, maxGustKmh: 25 },
    });
    await settle();
    expect(gathered).toEqual([['browns-bay'], ['hahei']]);
    expect(await windowIds(call)).toEqual(['browns-bay', 'hahei']);
    const saved = JSON.parse(await readFile(join(dataDir, 'locations.json'), 'utf8'));
    expect(saved.locations).toEqual([
      { id: 'hahei', ...HAHEI, timezone: 'Pacific/Auckland', maxWindKmh: 12, avoidWindFrom: [] },
    ]);
  });

  it('replaces an existing runtime location with 200, keeping it paused', async () => {
    const { call } = await apiSetup();
    await call('PUT', '/v1/locations/hahei', { body: HAHEI });
    await call('PATCH', '/v1/locations/hahei', { body: { paused: true } });
    const put = await call('PUT', '/v1/locations/hahei', { body: { ...HAHEI, name: 'Hahei' } });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ name: 'Hahei', state: 'paused' });
  });

  it('treats a replacement somewhere else as new: the old place is not shown if its refresh fails', async () => {
    const { call, watcher, settle } = await apiSetup();
    await watcher.start();
    await call('PUT', '/v1/locations/hahei', { body: HAHEI });
    await settle();
    const before = (await call('GET', '/v1/windows?location=hahei')).body.locations[0];
    expect(before.windows).toHaveLength(2);
    // Moved overseas: no tide source there, so its refresh fails.
    await call('PUT', '/v1/locations/hahei', {
      body: { ...HAHEI, latitude: -33.89, longitude: 151.27 },
    });
    await settle();
    expect((await call('GET', '/v1/windows?location=hahei')).body.locations[0]).toMatchObject({
      status: 'error',
      updatedAt: null,
      windows: [],
    });
  });

  it('keeps the data of a replacement in the same place, e.g. renamed', async () => {
    const { call, watcher, settle, failing } = await apiSetup();
    await watcher.start();
    await call('PUT', '/v1/locations/hahei', { body: HAHEI });
    await settle();
    failing.add('hahei');
    await call('PUT', '/v1/locations/hahei', { body: { ...HAHEI, name: 'Hahei' } });
    await settle();
    const after = (await call('GET', '/v1/windows?location=hahei')).body.locations[0];
    expect(after).toMatchObject({ name: 'Hahei', status: 'stale' });
    expect(after.windows).toHaveLength(2);
  });

  it('refuses a location from config.toml with 409', async () => {
    const { call } = await apiSetup();
    const put = await call('PUT', '/v1/locations/browns-bay', { body: HAHEI });
    expect(put).toMatchObject({
      status: 409,
      body: { error: 'location "browns-bay" is defined in config.toml; change it there instead' },
    });
  });

  it('refuses invalid input with 400, naming the field', async () => {
    const { call } = await apiSetup();
    const cases: [string, unknown, string][] = [
      ['/v1/locations/Bad_Id', HAHEI, 'invalid location id: use lowercase letters'],
      ['/v1/locations/hahei', { ...HAHEI, name: 'Hahei\nBeach' }, 'invalid body: name: no line'],
      ['/v1/locations/hahei', { ...HAHEI, latitude: 91 }, 'invalid body: latitude: '],
      ['/v1/locations/hahei', { ...HAHEI, timezone: 'NZST' }, 'invalid body: timezone: not an'],
      ['/v1/locations/hahei', { ...HAHEI, id: 'hahei' }, 'invalid body: unknown key "id"'],
      ['/v1/locations/hahei', { ...HAHEI, expires: '2026-02-30' }, 'invalid body: expires: '],
      ['/v1/locations/hahei', undefined, 'invalid body: '],
    ];
    for (const [path, body, error] of cases) {
      const response = await call('PUT', path, { body });
      expect(response.status, error).toBe(400);
      expect(response.body.error).toContain(error);
    }
    expect((await call('GET', '/v1/locations')).body.locations).toHaveLength(1);
  });

  it('keeps an expired location out of /v1/windows and does not fetch it', async () => {
    const { call, watcher, settle, gathered } = await apiSetup();
    await watcher.start();
    const put = await call('PUT', '/v1/locations/hahei', {
      body: { ...HAHEI, expires: '2026-12-03' },
    });
    expect(put.body.state).toBe('expired');
    await settle();
    expect(gathered).toEqual([['browns-bay']]);
    expect(await windowIds(call)).toEqual(['browns-bay']);
  });
});

describe('PATCH /v1/locations/<id>', () => {
  it('pauses a location from config.toml at once and resumes it with a refresh', async () => {
    const { call, watcher, settle, gathered, dataDir } = await apiSetup();
    await watcher.start();
    const paused = await call('PATCH', '/v1/locations/browns-bay', { body: { paused: true } });
    expect(paused).toMatchObject({ status: 200, body: { state: 'paused' } });
    expect(await windowIds(call)).toEqual([]);
    expect(watcher.snapshot().locations).toEqual([]);
    const saved = JSON.parse(await readFile(join(dataDir, 'locations.json'), 'utf8'));
    expect(saved.paused).toEqual(['browns-bay']);

    const resumed = await call('PATCH', '/v1/locations/browns-bay', { body: { paused: false } });
    expect(resumed.body.state).toBe('active');
    await settle();
    expect(gathered).toEqual([['browns-bay'], ['browns-bay']]);
    expect(await windowIds(call)).toEqual(['browns-bay']);
  });

  it('answers 200 without queueing anything when nothing changes', async () => {
    const { call, watcher, gathered } = await apiSetup();
    await watcher.start();
    const response = await call('PATCH', '/v1/locations/browns-bay', { body: { paused: false } });
    expect(response.status).toBe(200);
    expect(gathered).toHaveLength(1);
  });

  it('is 404 for an unknown location and 400 for a bad body', async () => {
    const { call } = await apiSetup();
    expect((await call('PATCH', '/v1/locations/nowhere', { body: { paused: true } })).status).toBe(
      404,
    );
    const bad = await call('PATCH', '/v1/locations/browns-bay', { body: { paused: 'yes' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/^invalid body: paused: /);
  });
});

describe('DELETE /v1/locations/<id>', () => {
  it('removes a runtime location with its snapshot entry and caches', async () => {
    const { call, watcher, settle, dataDir } = await apiSetup();
    await watcher.start();
    await call('PUT', '/v1/locations/hahei', { body: HAHEI });
    await settle();
    const caches = [join(dataDir, 'tides', 'hahei.json'), join(dataDir, 'weather', 'hahei.json')];
    for (const path of caches) {
      await mkdir(join(path, '..'), { recursive: true });
      await writeFile(path, '{}');
    }
    expect(watcher.snapshot().locations.map((entry) => entry.id)).toEqual(['browns-bay', 'hahei']);

    const deleted = await call('DELETE', '/v1/locations/hahei');
    expect(deleted).toEqual(expect.objectContaining({ status: 204, body: undefined }));
    expect(watcher.snapshot().locations.map((entry) => entry.id)).toEqual(['browns-bay']);
    for (const path of caches) expect(await exists(path)).toBe(false);
    expect((await call('GET', '/v1/locations')).body.locations).toHaveLength(1);
    const saved = JSON.parse(await readFile(join(dataDir, 'locations.json'), 'utf8'));
    expect(saved).toEqual({ version: 1, locations: [], paused: [] });

    expect((await call('DELETE', '/v1/locations/hahei')).status).toBe(404);
  });

  it('refuses a location from config.toml with 409', async () => {
    const { call } = await apiSetup();
    expect(await call('DELETE', '/v1/locations/browns-bay')).toMatchObject({
      status: 409,
      body: { error: 'location "browns-bay" is defined in config.toml; remove it there instead' },
    });
  });
});

describe('runtime changes survive a restart', () => {
  it('reads the locations and settings back from data/', async () => {
    const first = await apiSetup();
    await first.call('PUT', '/v1/locations/hahei', { body: HAHEI });
    await first.call('PATCH', '/v1/locations/browns-bay', { body: { paused: true } });
    await first.call('PATCH', '/v1/settings', { body: { restDaysOnly: false } });

    const restarted = await apiSetup({ dataDir: first.dataDir });
    const { locations } = (await restarted.call('GET', '/v1/locations')).body;
    expect(locations.map((item: { id: string; state: string }) => [item.id, item.state])).toEqual([
      ['browns-bay', 'paused'],
      ['hahei', 'active'],
    ]);
    expect((await restarted.call('GET', '/v1/settings')).body).toEqual({
      restDaysOnly: false,
      restDaysOnlySource: 'runtime',
    });
  });
});
