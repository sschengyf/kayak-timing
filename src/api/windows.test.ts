import { describe, expect, it } from 'vitest';
import { apiSetup, configLocation, START } from '../../test/api-setup.js';
import { at } from '../../test/windows-data.js';
import { daysEnd } from './windows.js';

const HOUR = 3_600_000;

const ids = (body: { locations: { windows: { id: string }[] }[] }) =>
  body.locations.flatMap((location) => location.windows.map((window) => window.id));

const SATURDAY = 'browns-bay:2026-12-04T21:14Z';
const SUNDAY = 'browns-bay:2026-12-05T22:00Z';
const FRIDAY = 'browns-bay:2026-12-03T21:30Z';

describe('GET /v1/windows', () => {
  it('returns the windows of every active location, in its timezone with the offset', async () => {
    const { call, watcher } = await apiSetup();
    await watcher.start();
    const { status, body } = await call('GET', '/v1/windows');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      generatedAt: '2026-12-03T19:00:00Z',
      days: 3,
      restDaysOnly: true,
      holidays: 'ok',
      locations: [
        {
          id: 'browns-bay',
          name: 'browns-bay',
          timezone: 'Pacific/Auckland',
          status: 'ok',
          updatedAt: '2026-12-03T19:00:00Z',
        },
      ],
    });
    expect(body.locations[0]).not.toHaveProperty('error');
    expect(ids(body)).toEqual([SATURDAY, SUNDAY]);
    const saturday = body.locations[0].windows[0];
    expect(saturday).toMatchObject({
      start: '2026-12-05T09:14:00+13:00',
      end: '2026-12-05T11:14:00+13:00',
      highTide: { time: '2026-12-05T10:14:00+13:00', heightM: 3.1 },
      day: { type: 'rest_day', reason: 'weekend' },
    });
    expect(saturday.hours[0].time).toBe('2026-12-05T09:00:00+13:00');
    expect(saturday).not.toHaveProperty('text');
  });

  it('adds the text with include=text and changes nothing else', async () => {
    const { call, watcher } = await apiSetup();
    await watcher.start();
    const plain = (await call('GET', '/v1/windows')).body;
    const withText = (await call('GET', '/v1/windows?include=text')).body;
    const saturday = withText.locations[0].windows[0];
    expect(saturday.text).toMatch(/^🛶 周六 09:14–11:14 browns-bay 适合划船\n高潮 10:14（3.1 m）/);
    const stripped = {
      ...withText,
      locations: withText.locations.map((location: { windows: object[] }) => ({
        ...location,
        windows: location.windows.map(({ text: _text, ...rest }: { text?: string }) => rest),
      })),
    };
    expect(stripped).toEqual(plain);
  });

  it('counts days as calendar days in the location timezone', async () => {
    const { call, watcher } = await apiSetup();
    await watcher.start();
    expect(ids((await call('GET', '/v1/windows?days=1')).body)).toEqual([]);
    const two = (await call('GET', '/v1/windows?days=2')).body;
    expect(two.days).toBe(2);
    expect(ids(two)).toEqual([SATURDAY]);
    expect(ids((await call('GET', '/v1/windows?days=3')).body)).toEqual([SATURDAY, SUNDAY]);
  });

  it('refuses days out of range, other include values and unknown parameters', async () => {
    const { call } = await apiSetup();
    for (const query of ['days=0', 'days=4', 'days=2.5', 'days=two', 'include=html', 'day=2']) {
      const { status, body } = await call('GET', `/v1/windows?${query}`);
      expect(status, query).toBe(400);
      expect(body.error, query).toMatch(/^invalid query: /);
    }
    expect((await call('GET', '/v1/windows?days=4')).body.error).toBe(
      'invalid query: days: at most 3 (forecast_days)',
    );
    expect((await call('GET', '/v1/windows?day=2')).body.error).toBe(
      'invalid query: unknown key "day"',
    );
  });

  it('filters by location; an unknown one is 404', async () => {
    const { call, watcher } = await apiSetup({
      configLocations: [configLocation('browns-bay'), configLocation('devonport')],
    });
    await watcher.start();
    const one = await call('GET', '/v1/windows?location=devonport');
    expect(one.body.locations.map((location: { id: string }) => location.id)).toEqual([
      'devonport',
    ]);
    const unknown = await call('GET', '/v1/windows?location=nowhere');
    expect(unknown).toMatchObject({ status: 404, body: { error: 'location "nowhere" not found' } });
  });

  it('leaves out windows that have ended since the last refresh', async () => {
    // No refresh in between, so only the API's own filter can drop the window.
    const { call, watcher, clock } = await apiSetup({ maxStaleHours: 48 });
    await watcher.start();
    clock.now = at('2026-12-05T11:14');
    expect(ids((await call('GET', '/v1/windows')).body)).toEqual([SUNDAY]);
  });

  it('marks a failing location stale with the reason, keeping its windows, and error after max_stale_hours', async () => {
    const { call, watcher, clock, failing } = await apiSetup();
    await watcher.start();
    failing.add('browns-bay');
    clock.now = START + HOUR;
    await watcher.tick();
    const stale = (await call('GET', '/v1/windows')).body.locations[0];
    expect(stale).toMatchObject({
      status: 'stale',
      error: 'weather: Open-Meteo: HTTP 503',
      updatedAt: '2026-12-03T19:00:00Z',
    });
    expect(stale.windows).toHaveLength(2);

    clock.now = START + 6 * HOUR + 1;
    const error = (await call('GET', '/v1/windows')).body.locations[0];
    expect(error).toMatchObject({ status: 'error', error: 'weather: Open-Meteo: HTTP 503' });
    expect(error.windows).toEqual([]);
  });

  it('turns to error when refreshing itself has stopped succeeding without an error recorded', async () => {
    const { call, watcher, clock } = await apiSetup();
    await watcher.start();
    clock.now = START + 7 * HOUR;
    expect((await call('GET', '/v1/windows')).body.locations[0]).toMatchObject({
      status: 'error',
      error: 'no successful refresh in over 6 hours',
      windows: [],
    });
  });

  it('shows a location not refreshed yet as an error', async () => {
    const { call } = await apiSetup();
    expect((await call('GET', '/v1/windows')).body.locations).toEqual([
      {
        id: 'browns-bay',
        name: 'browns-bay',
        timezone: null,
        status: 'error',
        updatedAt: null,
        error: 'not refreshed yet',
        windows: [],
      },
    ]);
  });

  it('shows an overseas location as an error without affecting the others', async () => {
    const { call, watcher, settle } = await apiSetup();
    await watcher.start();
    const put = await call('PUT', '/v1/locations/bondi', {
      body: { name: 'Bondi', latitude: -33.89, longitude: 151.27 },
    });
    expect(put.status).toBe(201);
    await settle();
    const { locations } = (await call('GET', '/v1/windows')).body;
    expect(locations.map((item: { id: string; status: string }) => [item.id, item.status])).toEqual(
      [
        ['browns-bay', 'ok'],
        ['bondi', 'error'],
      ],
    );
    expect(locations[1].error).toBe('tides: tides not supported at this location yet');
    expect(locations[0].windows).toHaveLength(2);
  });

  it('shows the workday windows at once after rest_days_only is switched off, without fetching', async () => {
    const { call, watcher, gathered } = await apiSetup();
    await watcher.start();
    const patched = await call('PATCH', '/v1/settings', { body: { restDaysOnly: false } });
    expect(patched).toMatchObject({
      status: 200,
      body: { restDaysOnly: false, restDaysOnlySource: 'runtime' },
    });
    const { body } = await call('GET', '/v1/windows');
    expect(body.restDaysOnly).toBe(false);
    expect(ids(body)).toEqual([FRIDAY, SATURDAY, SUNDAY]);
    expect(gathered).toEqual([['browns-bay']]);
  });
});

describe('daysEnd', () => {
  it('ends at midnight local time after the given number of days', () => {
    const now = new Date(at('2026-12-04T23:30'));
    expect(daysEnd(now, 'Pacific/Auckland', 1)).toBe(at('2026-12-05T00:00'));
    // The same instant is still 4 December in Honolulu, 23 hours behind.
    expect(daysEnd(now, 'Pacific/Honolulu', 1)).toBe(at('2026-12-05T00:00', 'Pacific/Honolulu'));
  });

  it('follows the wall clock across a daylight saving change', () => {
    // NZ daylight saving starts on Sunday 27 September 2026: that day has 23 hours.
    const now = new Date(at('2026-09-27T01:00'));
    expect(daysEnd(now, 'Pacific/Auckland', 1) - at('2026-09-27T00:00')).toBe(23 * HOUR);
    expect(daysEnd(now, 'Pacific/Auckland', 2)).toBe(at('2026-09-29T00:00'));
  });
});
