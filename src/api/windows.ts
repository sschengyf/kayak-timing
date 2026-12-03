import { DateTime } from 'luxon';
import type { Location } from '#/locations/index.js';
import { locationStatus, type Snapshot } from '#/watcher/index.js';
import { formatWindow } from '#/windows/index.js';
import { type LocationWindows, windowsQuerySchema, type WindowsResponse } from './schemas.js';
import { type ApiDeps, errorResponse, type Handler, json } from './types.js';
import { invalid, knownTimezone, stateOf, utcIso, windowView } from './views.js';

interface Options {
  days: number;
  withText: boolean;
  now: Date;
}

/** The end of the last of `days` calendar days, starting today, in the location's timezone. */
export const daysEnd = (now: Date, zone: string, days: number) =>
  DateTime.fromJSDate(now, { zone }).startOf('day').plus({ days }).toMillis();

function locationWindows(
  location: Location,
  snapshot: Snapshot,
  deps: ApiDeps,
  { days, withText, now }: Options,
): LocationWindows {
  const timezone = knownTimezone(location, snapshot)?.timezone ?? null;
  const base = { id: location.id, name: location.name, timezone };
  const entry = snapshot.locations.find((item) => item.id === location.id);
  if (entry === undefined) {
    return { ...base, status: 'error', updatedAt: null, error: 'not refreshed yet', windows: [] };
  }
  const status = locationStatus(entry, now, deps.maxStaleHours);
  const updatedAt = entry.lastSuccessAt === null ? null : utcIso(entry.lastSuccessAt);
  const error =
    status === 'ok'
      ? undefined
      : (entry.error ?? `no successful refresh in over ${deps.maxStaleHours} hours`);
  if (status === 'error' || timezone === null) {
    return { ...base, status: 'error', updatedAt, error, windows: [] };
  }
  const end = daysEnd(now, timezone, days);
  const windows = entry.windows
    // Windows belong to the day of their high tide, as when they were computed.
    .filter((window) => window.end > now.getTime() && window.highTide.time < end)
    .map((window) => {
      const view = windowView(window, timezone);
      if (!withText) return view;
      const context = { name: location.name, timezone, homeTimezone: deps.homeTimezone };
      return { ...view, text: formatWindow(window, context) };
    });
  return { ...base, status, updatedAt, ...(error === undefined ? {} : { error }), windows };
}

/** GET /v1/windows: read from the snapshot, never fetched while the caller waits. */
export const getWindows: Handler = (request, deps) => {
  const parsed = windowsQuerySchema(deps.forecastDays).safeParse(Object.fromEntries(request.query));
  if (!parsed.success) return invalid(parsed.error.issues, 'query');
  const query = parsed.data;
  const now = deps.clock();
  const locations = deps.store.locations();
  if (query.location !== undefined && !locations.some((item) => item.id === query.location)) {
    return errorResponse(404, `location "${query.location}" not found`);
  }
  const snapshot = deps.watcher.snapshot();
  const options = {
    days: query.days ?? deps.forecastDays,
    withText: query.include === 'text',
    now,
  };
  const body: WindowsResponse = {
    generatedAt: utcIso(now.getTime()),
    days: options.days,
    restDaysOnly: deps.store.settings().restDaysOnly,
    holidays: snapshot.holidays,
    locations: locations
      .filter((item) => query.location === undefined || item.id === query.location)
      .filter((item) => stateOf(item, snapshot, now, deps.homeTimezone) === 'active')
      .map((item) => locationWindows(item, snapshot, deps, options)),
  };
  return json(200, body);
};
