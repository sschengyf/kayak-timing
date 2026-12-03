import { join } from 'node:path';
import { DateTime } from 'luxon';
import { z } from 'zod';
import {
  IsoDateSchema,
  type Logger,
  ok,
  readCacheFile,
  type Result,
  writeCacheFile,
} from '#/infra/index.js';
import { type Location, sameCoordinates } from '#/locations/index.js';
import { selectTideSource, type TideSources } from './select.js';
import { type TideExtreme, TideExtremeSchema } from './types.js';

// Tides are astronomical: one request a day covers the longest forecast_days.
const DAYS_PER_REQUEST = 7;

const TideCacheSchema = z.strictObject({
  version: z.literal(1),
  /** The day it was fetched, in the source's dayZone. */
  fetchedOn: IsoDateSchema,
  latitude: z.number(),
  longitude: z.number(),
  source: z.string(),
  datum: z.string(),
  /** UTC milliseconds: start of fetchedOn and DAYS_PER_REQUEST days later. */
  start: z.number(),
  end: z.number(),
  extremes: z.array(TideExtremeSchema),
});

type TideCache = z.output<typeof TideCacheSchema>;

export interface TideDeps {
  dataDir: string;
  log: Pick<Logger, 'warn'>;
  sources: TideSources;
}

export type TideLocation = Pick<Location, 'id' | 'latitude' | 'longitude' | 'tideSource'>;

export const tideCachePath = (dataDir: string, id: string) => join(dataDir, 'tides', `${id}.json`);

/**
 * The highs and lows from the start of today for the next week, with "today"
 * in the source's own zone (New Zealand for NIWA; for the Chatham Islands that
 * misses tides before 00:45 local, which are before sunrise anyway). Fetched at
 * most once a day; when the provider fails, an older cache still serves as long
 * as it reaches the last forecast day.
 */
export async function getTides(
  deps: TideDeps,
  location: TideLocation,
  options: { now: Date; forecastDays: number },
): Promise<Result<TideExtreme[]>> {
  const selected = selectTideSource(location, deps.sources);
  if (!selected.ok) return selected;
  const source = selected.data;

  const today = DateTime.fromJSDate(options.now, { zone: source.dayZone }).startOf('day');
  const fetchedOn = today.toISODate() ?? '';
  const path = tideCachePath(deps.dataDir, location.id);
  const cached = await readCacheFile(path, TideCacheSchema, deps.log);
  // Anything that changes the answer makes the cache useless.
  const usable =
    cached !== undefined &&
    sameCoordinates(cached, location) &&
    cached.source === source.name &&
    cached.datum === source.datum
      ? cached
      : undefined;
  if (usable?.fetchedOn === fetchedOn) return ok(usable.extremes);

  const fetched = await source.fetchTides({
    latitude: location.latitude,
    longitude: location.longitude,
    startDate: fetchedOn,
    days: DAYS_PER_REQUEST,
  });
  if (fetched.ok) {
    const cache: TideCache = {
      version: 1,
      fetchedOn,
      latitude: location.latitude,
      longitude: location.longitude,
      source: source.name,
      datum: source.datum,
      start: today.toMillis(),
      end: today.plus({ days: DAYS_PER_REQUEST }).toMillis(),
      extremes: fetched.data,
    };
    await writeCacheFile(path, cache, deps.log);
    return fetched;
  }
  const neededUntil = today.plus({ days: options.forecastDays }).toMillis();
  if (usable !== undefined && usable.end >= neededUntil) {
    deps.log.warn(`${location.id}: ${fetched.reason}; using tides fetched on ${usable.fetchedOn}`);
    return ok(usable.extremes);
  }
  return fetched;
}
