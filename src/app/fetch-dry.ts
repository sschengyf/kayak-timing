import { DateTime } from 'luxon';
import { logger } from '#/infra/index.js';
import type { Location } from '#/locations/index.js';
import {
  createNiwaSource,
  type Fetch,
  getHolidays,
  getTides,
  getWeather,
  readTimezones,
  recordTimezone,
  resolveTimezone,
  type TimezonesFile,
  writeTimezones,
} from '#/sources/index.js';
import { describeHoliday, describeHour, describeSun, describeTide } from './dry-format.js';
import { loadSetup, type Setup, StartupError } from './setup.js';

type Print = (line: string) => void;

function pickLocations(locations: readonly Location[], ids: readonly string[]): Location[] {
  if (ids.length === 0) return [...locations];
  const unknown = ids.filter((id) => !locations.some((location) => location.id === id));
  if (unknown.length > 0) {
    const known = locations.map((location) => location.id).join(', ');
    throw new StartupError(`Unknown location id: ${unknown.join(', ')}. Known: ${known}`);
  }
  return locations.filter((location) => ids.includes(location.id));
}

async function fetchLocation(
  setup: Setup,
  location: Location,
  timezones: TimezonesFile,
  fetchFn: Fetch,
  now: Date,
  print: Print,
): Promise<TimezonesFile> {
  const { forecastDays } = setup.config.service;
  const deps = { fetch: fetchFn, dataDir: setup.paths.dataDir, log: logger };
  print(`\n${location.id} "${location.name}" (${location.latitude}, ${location.longitude})`);

  // Fresh data every time: this is for checking the sources, not the cache.
  const weather = await getWeather(deps, location, { now, forecastDays, refreshMinutes: 0 });
  let updated = timezones;
  if (weather.ok) {
    const recorded = recordTimezone(timezones, location, weather.data.timezone);
    if (recorded.warning !== undefined) logger.warn(recorded.warning);
    updated = recorded.file;
  }
  const resolved = resolveTimezone(location, updated);
  print(
    resolved === undefined
      ? '  timezone: unknown'
      : `  timezone: ${resolved.timezone} (from ${resolved.source === 'config' ? 'config.toml' : 'coordinates'}); times below are local`,
  );
  if (!weather.ok) {
    print(`  weather: failed: ${weather.reason}`);
  } else if (resolved !== undefined) {
    print('  sun:');
    for (const sun of weather.data.daily) print(`    ${describeSun(sun, resolved.timezone)}`);
  }

  const timezone = resolved?.timezone;
  const tides = await getTides(
    { ...deps, sources: { niwa: createNiwaSource(fetchFn, setup.secrets.niwaApiKey) } },
    location,
    { now, forecastDays },
  );
  if (!tides.ok) {
    print(`  tides: failed: ${tides.reason}`);
  } else if (timezone === undefined) {
    print('  tides: fetched, but the timezone to show them in is unknown');
  } else {
    const start = DateTime.fromJSDate(now, { zone: timezone }).startOf('day');
    const end = start.plus({ days: forecastDays }).toMillis();
    print(`  tides (heights above LAT), today and the next ${forecastDays - 1} day(s):`);
    for (const extreme of tides.data.filter(
      (item) => item.time >= start.toMillis() && item.time < end,
    )) {
      print(`    ${describeTide(extreme, timezone)}`);
    }
  }

  if (weather.ok && timezone !== undefined) {
    const fromHour = now.getTime() - 60 * 60 * 1000;
    print('  weather by hour, from now:');
    for (const hour of weather.data.hourly.filter((item) => item.time > fromHour)) {
      print(`    ${describeHour(hour, timezone)}`);
    }
  }
  return updated;
}

/**
 * pnpm fetch:dry [id ...]: fetches every source for real and prints what was
 * parsed, so it can be checked against tide tables and forecasts. Writes the
 * caches and timezones.json like the service would; takes no lock.
 */
export async function fetchDry(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  ids: readonly string[],
  print: Print,
  fetchFn: Fetch = fetch,
): Promise<void> {
  const setup = await loadSetup(env, cwd);
  const locations = pickLocations(setup.locations, ids);
  const now = new Date();
  let timezones = await readTimezones({ dataDir: setup.paths.dataDir, log: logger });
  for (const location of locations) {
    timezones = await fetchLocation(setup, location, timezones, fetchFn, now, print);
  }
  await writeTimezones({ dataDir: setup.paths.dataDir, log: logger }, timezones);

  const { homeTimezone } = setup.config.user;
  const { forecastDays } = setup.config.service;
  const region = setup.settings.holidayRegion;
  const holidays = await getHolidays(
    { fetch: fetchFn, dataDir: setup.paths.dataDir, log: logger },
    { now, homeTimezone, forecastDays, region },
  );
  if (!holidays.ok) {
    print(`\nholidays: failed: ${holidays.reason}`);
    return;
  }
  const today = DateTime.fromJSDate(now, { zone: homeTimezone });
  const first = today.toISODate() ?? '';
  const last = today.plus({ days: forecastDays - 1 }).toISODate() ?? '';
  const inRange = holidays.data.filter((holiday) => holiday.date >= first && holiday.date <= last);
  print(`\nholidays in ${region} from ${first} to ${last}: ${inRange.length === 0 ? 'none' : ''}`);
  for (const holiday of inRange) print(`  ${describeHoliday(holiday)}`);
  const upcoming = holidays.data.filter((holiday) => holiday.date > last).slice(0, 3);
  if (upcoming.length > 0) {
    print(`next: ${upcoming.map(describeHoliday).join('; ')}`);
  }
}
