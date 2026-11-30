import { logger, type Result } from '#/infra/index.js';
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
import { type Setup, StartupError } from './setup.js';

/** Where the dry-run commands write their output. */
export type Print = (line: string) => void;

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

/** All locations, or the ones named; an unknown id is an error listing the known ones. */
export function pickLocations(locations: readonly Location[], ids: readonly string[]): Location[] {
  if (ids.length === 0) return [...locations];
  const unknown = ids.filter((id) => !locations.some((location) => location.id === id));
  if (unknown.length > 0) {
    const known = locations.map((location) => location.id).join(', ');
    throw new StartupError(`Unknown location id: ${unknown.join(', ')}. Known: ${known}`);
  }
  return locations.filter((location) => ids.includes(location.id));
}

/**
 * Fetches weather, then tides, for each location, and the holidays, through
 * the caches; records each timezone from the coordinates. For the dry-run
 * commands now; the watcher takes this over in stage 5a.
 */
export async function gather(
  setup: Setup,
  locations: readonly Location[],
  options: { fetch: Fetch; now: Date; refreshMinutes: number },
): Promise<Gathered> {
  const { now, refreshMinutes } = options;
  const { forecastDays } = setup.config.service;
  const deps = { fetch: options.fetch, dataDir: setup.paths.dataDir, log: logger };
  const tideDeps = {
    ...deps,
    sources: { niwa: createNiwaSource(options.fetch, setup.secrets.niwaApiKey) },
  };
  let timezones = await readTimezones(deps);
  const gathered: LocationData[] = [];
  for (const location of locations) {
    const weather = await getWeather(deps, location, { now, forecastDays, refreshMinutes });
    if (weather.ok) {
      const recorded = recordTimezone(timezones, location, weather.data.timezone);
      if (recorded.warning !== undefined) logger.warn(recorded.warning);
      timezones = recorded.file;
    }
    const tides = await getTides(tideDeps, location, { now, forecastDays });
    gathered.push({ location, timezone: resolveTimezone(location, timezones), weather, tides });
  }
  await writeTimezones(deps, timezones);
  const holidays = await getHolidays(deps, {
    now,
    homeTimezone: setup.config.user.homeTimezone,
    forecastDays,
    region: setup.settings.holidayRegion,
  });
  return { locations: gathered, holidays };
}
