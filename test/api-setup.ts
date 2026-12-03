import { onTestFinished } from 'vitest';
import { createApiServer, createStore } from '#/api/index.js';
import { fail, ok } from '#/infra/index.js';
import { type ConfigLocation, type Location, readLocationsFile } from '#/locations/index.js';
import { readSettingsFile } from '#/settings/index.js';
import { forgetLocation } from '#/sources/index.js';
import type { LocationData } from '#/watcher/gather.js';
import { createWatcher } from '#/watcher/watcher.js';
import { EMPTY_SNAPSHOT, type Snapshot } from '#/watcher/snapshot.js';
import { makeTempDir, recordingLogger } from './helpers.js';
import { AUCKLAND, at, baseInput, high } from './windows-data.js';

export const TOKEN = 'test-token-0123456789abcdef0123456789abcdef';

/** Friday 4 December 2026, 08:00 in Auckland. */
export const START = at('2026-12-04T08:00');

// Friday is a workday; Saturday and Sunday are rest days.
export const TIDES = [
  high('2026-12-04T10:30'),
  high('2026-12-05T10:14', 3.1),
  high('2026-12-06T11:00'),
];

export function configLocation(id: string, extra: Partial<ConfigLocation> = {}): ConfigLocation {
  return {
    id,
    name: id,
    latitude: -36.716,
    longitude: 174.75,
    avoidWindFrom: [],
    ...extra,
  } as ConfigLocation;
}

const isOverseas = (location: Location) => location.longitude < 160 && location.longitude > -175;

/** Good weather and tides in Auckland; overseas, no tide source, as the real gather answers. */
function fakeData(location: Location, failing: ReadonlySet<string>): LocationData {
  const { weather } = baseInput();
  const data: LocationData = {
    location,
    timezone: { timezone: AUCKLAND, source: 'coordinates' },
    weather: ok({
      hourly: [...weather.hourly],
      daily: [...weather.daily],
      timezone: AUCKLAND,
      fetchedAt: START,
      latitude: location.latitude,
      longitude: location.longitude,
      days: 4,
    }),
    tides: ok(TIDES),
  };
  if (isOverseas(location))
    return { ...data, tides: fail('tides not supported at this location yet') };
  if (failing.has(location.id)) return { ...data, weather: fail('Open-Meteo: HTTP 503') };
  return data;
}

export interface ApiSetupOptions {
  dataDir?: string;
  configLocations?: ConfigLocation[];
  restDaysOnly?: boolean;
  initial?: Snapshot;
  maxStaleHours?: number;
  /** Every fetch waits for this, e.g. to hold a refresh in progress. */
  gate?: Promise<void>;
}

/**
 * The real store, watcher and HTTP server on a free port, with a fake gather
 * (no network) and a clock the test moves. Files are read from data/ as at startup.
 */
export async function apiSetup(options: ApiSetupOptions = {}) {
  const dataDir = options.dataDir ?? (await makeTempDir());
  const clock = { now: START };
  const failing = new Set<string>();
  const gathered: string[][] = [];
  const log = recordingLogger();
  const settingsFile = await readSettingsFile(dataDir);
  const locationsFile = await readLocationsFile(dataDir);
  if (!settingsFile.ok || !locationsFile.ok) throw new Error('corrupt test data');
  const created = createStore({
    dataDir,
    configLocations: options.configLocations ?? [configLocation('browns-bay')],
    defaults: { ...baseInput().location.thresholds },
    restDays: {
      restDaysOnly: options.restDaysOnly ?? true,
      holidayRegion: 'NZ-AUK',
      extraRestDays: [],
    },
    availability: undefined,
    locationsFile: locationsFile.data,
    settingsFile: settingsFile.data,
  });
  if (!created.ok) throw new Error(created.reason);
  const store = created.data;
  const watcher = createWatcher({
    initial: options.initial ?? EMPTY_SNAPSHOT,
    gather: async (picked) => {
      gathered.push(picked.map((location) => location.id));
      await options.gate;
      return { locations: picked.map((location) => fakeData(location, failing)), holidays: ok([]) };
    },
    saveSnapshot: async () => undefined,
    locations: () => store.locations(),
    settings: () => store.settings(),
    homeTimezone: AUCKLAND,
    forecastDays: 3,
    refreshMinutes: 60,
    log,
    clock: () => new Date(clock.now),
    every: () => () => undefined,
  });
  const server = createApiServer({
    store,
    watcher,
    forgetLocation: (id) => forgetLocation({ dataDir, log }, id),
    homeTimezone: AUCKLAND,
    forecastDays: 3,
    maxStaleHours: options.maxStaleHours ?? 6,
    clock: () => new Date(clock.now),
    log,
    token: TOKEN,
  });
  const listening = await server.listen(0, '127.0.0.1');
  if (!listening.ok) throw new Error(listening.reason);
  onTestFinished(() => server.close());
  const base = `http://127.0.0.1:${listening.data.port}`;

  /** A request with the token unless another (or none: null) is given; the body is JSON unless raw. */
  async function call(
    method: string,
    path: string,
    init: { body?: unknown; raw?: string; token?: string | null } = {},
  ) {
    const token = init.token === undefined ? TOKEN : init.token;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: token === null ? {} : { authorization: `Bearer ${token}` },
      body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
    });
    const text = await response.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body: any = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, body, headers: response.headers };
  }

  /** Waits for every queued job, e.g. a refresh a request started in the background. */
  const settle = () => watcher.run(async () => undefined);

  return {
    call,
    settle,
    watcher,
    store,
    clock,
    failing,
    gathered,
    log,
    dataDir,
    port: listening.data.port,
  };
}
