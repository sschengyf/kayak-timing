import { join } from 'node:path';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { type Logger, ok, readCacheFile, type Result, writeCacheFile } from '#/infra/index.js';
import type { Holiday } from '#/settings/index.js';
import type { Fetch } from '../http.js';
import { fetchNationalHolidays, type NationalHoliday, NationalHolidaySchema } from './nager.js';

// Governments occasionally add a one-off holiday; a monthly refetch picks it up.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** data/holidays/<country>-<year>.json: the whole country, so changing holiday_region needs no fetch. */
const HolidayCacheSchema = z.strictObject({
  version: z.literal(1),
  /** UTC milliseconds. */
  fetchedAt: z.number(),
  holidays: z.array(NationalHolidaySchema),
});

export interface HolidayDeps {
  fetch: Fetch;
  dataDir: string;
  log: Pick<Logger, 'warn'>;
}

export interface HolidayOptions {
  now: Date;
  homeTimezone: string;
  forecastDays: number;
  /** e.g. NZ-AUK; the country is its prefix. */
  region: string;
}

/** The calendar years from today to the last forecast day, in the user's timezone. */
export function yearsInRange(now: Date, homeTimezone: string, forecastDays: number): number[] {
  const today = DateTime.fromJSDate(now, { zone: homeTimezone });
  // forecast_days counts today, so the last day is forecastDays - 1 days ahead.
  const last = today.plus({ days: forecastDays - 1 });
  return last.year === today.year ? [today.year] : [today.year, last.year];
}

async function holidaysForYear(
  deps: HolidayDeps,
  country: string,
  year: number,
  now: Date,
): Promise<Result<NationalHoliday[]>> {
  const path = join(deps.dataDir, 'holidays', `${country}-${year}.json`);
  const cached = await readCacheFile(path, HolidayCacheSchema, deps.log);
  if (cached !== undefined && now.getTime() - cached.fetchedAt < MAX_AGE_MS) {
    return ok(cached.holidays);
  }
  const fetched = await fetchNationalHolidays(deps.fetch, year, country);
  if (fetched.ok) {
    const cache = { version: 1, fetchedAt: now.getTime(), holidays: fetched.data };
    await writeCacheFile(path, cache, deps.log);
    return fetched;
  }
  if (cached === undefined) return fetched;
  deps.log.warn(`${fetched.reason}; using ${country} ${year} holidays fetched earlier`);
  return ok(cached.holidays);
}

/** The user's public holidays for every year the forecast touches, filtered to their region. */
export async function getHolidays(
  deps: HolidayDeps,
  options: HolidayOptions,
): Promise<Result<Holiday[]>> {
  const country = options.region.split('-')[0] ?? options.region;
  const years = yearsInRange(options.now, options.homeTimezone, options.forecastDays);
  const holidays: Holiday[] = [];
  for (const year of years) {
    const result = await holidaysForYear(deps, country, year, options.now);
    if (!result.ok) return result;
    holidays.push(
      ...result.data
        .filter((holiday) => holiday.regions === null || holiday.regions.includes(options.region))
        .map((holiday) => ({ date: holiday.date, name: holiday.name })),
    );
  }
  return ok(holidays);
}
