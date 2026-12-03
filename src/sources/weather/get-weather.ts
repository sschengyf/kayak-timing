import { join } from 'node:path';
import { z } from 'zod';
import { type Logger, ok, readCacheFile, type Result, writeCacheFile } from '#/infra/index.js';
import { type Location, sameCoordinates } from '#/locations/index.js';
import type { Fetch } from '../http.js';
import { fetchForecast } from './open-meteo.js';
import { ForecastSchema } from './types.js';

/** data/weather/<id>.json: the last forecast fetched, every hour of it, for recalculating. */
const WeatherSchema = ForecastSchema.extend({
  version: z.literal(1),
  /** UTC milliseconds. */
  fetchedAt: z.number(),
  latitude: z.number(),
  longitude: z.number(),
  /** Days asked for; a larger forecast_days needs a new fetch. */
  days: z.number(),
});

export type Weather = Omit<z.output<typeof WeatherSchema>, 'version'>;

export interface WeatherDeps {
  fetch: Fetch;
  dataDir: string;
  log: Pick<Logger, 'warn'>;
}

type WeatherLocation = Pick<Location, 'id' | 'latitude' | 'longitude'>;

export const weatherCachePath = (dataDir: string, id: string) =>
  join(dataDir, 'weather', `${id}.json`);

/** The cached forecast, if it was fetched for the location's current coordinates. */
export async function readWeatherCache(
  deps: Pick<WeatherDeps, 'dataDir' | 'log'>,
  location: WeatherLocation,
): Promise<Weather | undefined> {
  const cached = await readCacheFile(
    weatherCachePath(deps.dataDir, location.id),
    WeatherSchema,
    deps.log,
  );
  if (cached === undefined || !sameCoordinates(cached, location)) return undefined;
  const { version, ...weather } = cached;
  return weather;
}

/**
 * The forecast for today (location time) and forecast_days more, so a window
 * at the end of the last day still has the next morning's hours. A cache
 * younger than refresh_minutes is used as it is. A failed fetch is a failure:
 * the watcher keeps the previous windows and marks them stale.
 */
export async function getWeather(
  deps: WeatherDeps,
  location: WeatherLocation,
  options: { now: Date; forecastDays: number; refreshMinutes: number },
): Promise<Result<Weather>> {
  const days = options.forecastDays + 1;
  const cached = await readWeatherCache(deps, location);
  const maxAgeMs = options.refreshMinutes * 60_000;
  const age = cached === undefined ? undefined : options.now.getTime() - cached.fetchedAt;
  // A fetch time in the future means the clock was wrong then: not fresh.
  const fresh = cached !== undefined && age !== undefined && age >= 0 && age < maxAgeMs;
  if (fresh && cached.days >= days) return ok(cached);
  const fetched = await fetchForecast(deps.fetch, location.latitude, location.longitude, days);
  if (!fetched.ok) return fetched;
  const weather: Weather = {
    fetchedAt: options.now.getTime(),
    latitude: location.latitude,
    longitude: location.longitude,
    days,
    ...fetched.data,
  };
  await writeCacheFile(
    weatherCachePath(deps.dataDir, location.id),
    { version: 1, ...weather },
    deps.log,
  );
  return ok(weather);
}
