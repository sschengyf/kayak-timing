import { DateTime } from 'luxon';
import { locationState } from '#/locations/index.js';
import type { Holiday } from '#/settings/index.js';
import { logger } from '#/infra/index.js';
import { type Fetch, readTimezones, resolveTimezone } from '#/sources/index.js';
import { evaluate, gather, type LocationData, usableInputs } from '#/watcher/index.js';
import { formatWindow } from '#/windows/index.js';
import { pickLocations, type Print } from './dry-run.js';
import { gatherContext } from './gather-context.js';
import { loadSetup, type Setup } from './setup.js';

function printLocation(
  setup: Setup,
  data: LocationData,
  holidays: readonly Holiday[] | undefined,
  now: Date,
  print: Print,
): void {
  const { location } = data;
  const { homeTimezone } = setup.config.user;
  print(`\n== ${location.id} "${location.name}"`);
  const inputs = usableInputs(data);
  if (!inputs.ok) {
    print(`  error: ${inputs.reason}`);
    return;
  }
  const zone = inputs.data.timezone;
  const result = evaluate(location, inputs.data, {
    holidays,
    settings: setup.store.settings(),
    now,
    forecastDays: setup.config.service.forecastDays,
  });
  if (result.windows.length === 0) print('  no good windows');
  for (const window of result.windows) {
    print('');
    print(formatWindow(window, { name: location.name, timezone: zone, homeTimezone }));
  }
  if (result.rejected.length > 0) {
    print('\n  left out:');
    for (const rejected of result.rejected) {
      const time = DateTime.fromMillis(rejected.highTide.time, { zone, locale: 'en-NZ' });
      print(`  - high tide ${time.toFormat('ccc d LLL HH:mm')}: ${rejected.reasons.join('; ')}`);
    }
  }
}

/**
 * pnpm windows:dry [id ...]: the good windows from real data, printed with the
 * template, plus every other high tide and why it was left out. Uses the
 * caches like the service; takes no lock and writes no snapshot.
 */
export async function windowsDry(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  ids: readonly string[],
  print: Print,
  fetchFn: Fetch = fetch,
): Promise<void> {
  const setup = await loadSetup(env, cwd);
  const now = new Date();
  // Paused and expired locations are not calculated, so not fetched either.
  const timezones = await readTimezones({ dataDir: setup.paths.dataDir, log: logger });
  const { homeTimezone } = setup.config.user;
  const picked = pickLocations(setup.store.locations(), ids).map((location) => {
    const timezone = resolveTimezone(location, timezones)?.timezone;
    return { location, state: locationState({ ...location, timezone }, now, homeTimezone) };
  });
  for (const { location, state } of picked.filter((entry) => entry.state !== 'active')) {
    print(`\n== ${location.id} "${location.name}": ${state}; not calculated`);
  }
  const active = picked.filter((entry) => entry.state === 'active').map((entry) => entry.location);
  const gathered = await gather(gatherContext(setup, fetchFn), active, {
    now,
    refreshMinutes: setup.config.service.refreshMinutes,
  });
  const { holidays } = gathered;
  const restDays = setup.store.settings().restDaysOnly ? 'on' : 'off';
  print(
    `rest days only: ${restDays}; holidays: ${holidays.ok ? 'ok' : `unavailable (${holidays.reason})`}`,
  );
  for (const data of gathered.locations) {
    printLocation(setup, data, holidays.ok ? holidays.data : undefined, now, print);
  }
}
