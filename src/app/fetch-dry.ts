import { DateTime } from 'luxon';
import type { Fetch } from '#/sources/index.js';
import { gather, type LocationData } from '#/watcher/index.js';
import { describeHoliday, describeHour, describeSun, describeTide } from './dry-format.js';
import { pickLocations, type Print } from './dry-run.js';
import { gatherContext } from './gather-context.js';
import { loadSetup } from './setup.js';

function printLocation(data: LocationData, forecastDays: number, now: Date, print: Print): void {
  const { location, timezone: resolved, weather, tides } = data;
  print(`\n${location.id} "${location.name}" (${location.latitude}, ${location.longitude})`);
  if (resolved === undefined) {
    print('  timezone: unknown');
  } else {
    const source = resolved.source === 'config' ? 'config.toml' : 'coordinates';
    print(`  timezone: ${resolved.timezone} (from ${source}); times below are local`);
  }
  const zone = resolved?.timezone;
  if (!weather.ok) print(`  weather: failed: ${weather.reason}`);
  else if (zone !== undefined) {
    print('  sun:');
    for (const sun of weather.data.daily) print(`    ${describeSun(sun, zone)}`);
  }
  if (!tides.ok) print(`  tides: failed: ${tides.reason}`);
  else if (zone === undefined)
    print('  tides: fetched, but the timezone to show them in is unknown');
  else {
    const start = DateTime.fromJSDate(now, { zone }).startOf('day');
    const end = start.plus({ days: forecastDays }).toMillis();
    print(`  tides (heights above LAT), today and the next ${forecastDays - 1} day(s):`);
    const inRange = tides.data.filter((item) => item.time >= start.toMillis() && item.time < end);
    for (const extreme of inRange) print(`    ${describeTide(extreme, zone)}`);
  }
  if (weather.ok && zone !== undefined) {
    const fromHour = now.getTime() - 60 * 60 * 1000;
    print('  weather by hour, from now:');
    for (const hour of weather.data.hourly.filter((item) => item.time > fromHour)) {
      print(`    ${describeHour(hour, zone)}`);
    }
  }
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
  const now = new Date();
  // Fresh weather every time: this is for checking the sources, not the cache.
  const gathered = await gather(
    gatherContext(setup, fetchFn),
    pickLocations(setup.store.locations(), ids),
    {
      now,
      refreshMinutes: 0,
    },
  );
  const { forecastDays } = setup.config.service;
  for (const data of gathered.locations) printLocation(data, forecastDays, now, print);

  const { holidays } = gathered;
  const region = setup.store.settings().holidayRegion;
  if (!holidays.ok) {
    print(`\nholidays: failed: ${holidays.reason}`);
    return;
  }
  const today = DateTime.fromJSDate(now, { zone: setup.config.user.homeTimezone });
  const first = today.toISODate() ?? '';
  const last = today.plus({ days: forecastDays - 1 }).toISODate() ?? '';
  const inRange = holidays.data.filter((holiday) => holiday.date >= first && holiday.date <= last);
  print(`\nholidays in ${region} from ${first} to ${last}: ${inRange.length === 0 ? 'none' : ''}`);
  for (const holiday of inRange) print(`  ${describeHoliday(holiday)}`);
  const upcoming = holidays.data.filter((holiday) => holiday.date > last).slice(0, 3);
  if (upcoming.length > 0) print(`next: ${upcoming.map(describeHoliday).join('; ')}`);
}
