import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fakeFetch,
  jsonResponse,
  makeTempDir,
  readFixture,
  recordingLogger,
} from '../../../test/helpers.js';
import { getWeather, readWeatherCache } from './get-weather.js';

const brownsBay = { id: 'browns-bay', latitude: -36.716, longitude: 174.75 };
const NOW = new Date('2026-11-30T03:00:00Z');
const options = (now: Date) => ({ now, forecastDays: 3, refreshMinutes: 60 });
const minutesLater = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

async function setup(...responses: Response[]) {
  const fetch = fakeFetch(...responses);
  const deps = { fetch, dataDir: await makeTempDir(), log: recordingLogger() };
  return { fetch, deps };
}

const forecastResponse = async () => jsonResponse(await readFixture('open-meteo-browns-bay.json'));

describe('getWeather', () => {
  it('fetches one day more than forecast_days and caches every hour', async () => {
    const { fetch, deps } = await setup(await forecastResponse());
    const result = await getWeather(deps, brownsBay, options(NOW));
    if (!result.ok) throw new Error(result.reason);
    expect(new URL(fetch.calls[0]?.url ?? '').searchParams.get('forecast_days')).toBe('4');
    expect(result.data).toMatchObject({
      fetchedAt: NOW.getTime(),
      latitude: -36.716,
      longitude: 174.75,
      timezone: 'Pacific/Auckland',
    });
    const cache = JSON.parse(
      await readFile(join(deps.dataDir, 'weather', 'browns-bay.json'), 'utf8'),
    );
    expect(cache.version).toBe(1);
    expect(cache.hourly).toHaveLength(96);
    expect(await readWeatherCache(deps, brownsBay)).toEqual(result.data);
  });

  it('uses a cache younger than refresh_minutes and fetches once it is older', async () => {
    const { fetch, deps } = await setup(await forecastResponse(), await forecastResponse());
    await getWeather(deps, brownsBay, options(NOW));
    await getWeather(deps, brownsBay, options(minutesLater(59)));
    expect(fetch.calls).toHaveLength(1);
    const later = await getWeather(deps, brownsBay, options(minutesLater(60)));
    expect(fetch.calls).toHaveLength(2);
    expect(later.ok && later.data.fetchedAt).toBe(minutesLater(60).getTime());
  });

  it('fetches again when the cache was fetched "in the future", after the clock was set back', async () => {
    const { fetch, deps } = await setup(await forecastResponse(), await forecastResponse());
    await getWeather(deps, brownsBay, options(minutesLater(24 * 60)));
    await getWeather(deps, brownsBay, options(NOW));
    expect(fetch.calls).toHaveLength(2);
  });

  it('fetches again when forecast_days grows beyond what the cache holds', async () => {
    const { fetch, deps } = await setup(await forecastResponse(), await forecastResponse());
    await getWeather(deps, brownsBay, options(NOW));
    await getWeather(deps, brownsBay, { ...options(minutesLater(1)), forecastDays: 2 });
    expect(fetch.calls).toHaveLength(1);
    await getWeather(deps, brownsBay, { ...options(minutesLater(2)), forecastDays: 5 });
    expect(fetch.calls).toHaveLength(2);
    expect(new URL(fetch.calls[1]?.url ?? '').searchParams.get('forecast_days')).toBe('6');
  });

  it('ignores the cache when the coordinates change', async () => {
    const { fetch, deps } = await setup(await forecastResponse(), await forecastResponse());
    await getWeather(deps, brownsBay, options(NOW));
    const moved = { ...brownsBay, longitude: 174.76 };
    expect(await readWeatherCache(deps, moved)).toBeUndefined();
    await getWeather(deps, moved, options(minutesLater(1)));
    expect(fetch.calls).toHaveLength(2);
  });

  it('fails when the fetch fails, keeping the old cache for recalculating', async () => {
    const { deps } = await setup(await forecastResponse(), jsonResponse('down', 503));
    await getWeather(deps, brownsBay, options(NOW));
    expect(await getWeather(deps, brownsBay, options(minutesLater(90)))).toEqual({
      ok: false,
      reason: 'Open-Meteo: HTTP 503: down',
    });
    expect((await readWeatherCache(deps, brownsBay))?.fetchedAt).toBe(NOW.getTime());
  });
});

describe('a corrupt weather cache', () => {
  it('is ignored with a warning and fetched again', async () => {
    const { fetch, deps } = await setup(await forecastResponse());
    await mkdir(join(deps.dataDir, 'weather'));
    await writeFile(join(deps.dataDir, 'weather', 'browns-bay.json'), '[');
    expect((await getWeather(deps, brownsBay, options(NOW))).ok).toBe(true);
    expect(fetch.calls).toHaveLength(1);
    expect(deps.log.lines[0]).toContain('is corrupt');
  });
});
