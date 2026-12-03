import type { Logger, Result } from '#/infra/index.js';
import type { Location } from '#/locations/index.js';
import type { Holiday } from '#/settings/index.js';
import {
  createNiwaSource,
  type Fetch,
  getHolidays,
  getTides,
  getWeather,
  readTimezones,
  recordTimezone,
  type ResolvedTimezone,
  resolveTimezone,
  type TideExtreme,
  type Weather,
  writeTimezones,
} from '#/sources/index.js';

/** What fetching needs; the service and the dry-run commands each build one. */
export interface GatherContext {
  fetch: Fetch;
  log: Logger;
  dataDir: string;
  niwaApiKey: string;
  homeTimezone: string;
  forecastDays: number;
  holidayRegion: string;
}

export interface LocationData {
  location: Location;
  timezone: ResolvedTimezone | undefined;
  weather: Result<Weather>;
  tides: Result<TideExtreme[]>;
}

export interface Gathered {
  locations: LocationData[];
  holidays: Result<Holiday[]>;
}

/**
 * Fetches weather, then tides, for each location, and the holidays, through
 * the caches; records each timezone from the coordinates.
 */
export async function gather(
  context: GatherContext,
  locations: readonly Location[],
  options: { now: Date; refreshMinutes: number },
): Promise<Gathered> {
  const { now, refreshMinutes } = options;
  const { forecastDays, log } = context;
  const deps = { fetch: context.fetch, dataDir: context.dataDir, log };
  const tideDeps = {
    ...deps,
    sources: { niwa: createNiwaSource(context.fetch, context.niwaApiKey) },
  };
  let timezones = await readTimezones(deps);
  const gathered: LocationData[] = [];
  for (const location of locations) {
    const weather = await getWeather(deps, location, { now, forecastDays, refreshMinutes });
    if (weather.ok) {
      const recorded = recordTimezone(timezones, location, weather.data.timezone);
      if (recorded.warning !== undefined) log.warn(recorded.warning);
      timezones = recorded.file;
    }
    const tides = await getTides(tideDeps, location, { now, forecastDays });
    gathered.push({ location, timezone: resolveTimezone(location, timezones), weather, tides });
  }
  await writeTimezones(deps, timezones);
  const holidays = await getHolidays(deps, {
    now,
    homeTimezone: context.homeTimezone,
    forecastDays,
    region: context.holidayRegion,
  });
  return { locations: gathered, holidays };
}
