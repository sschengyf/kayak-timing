import { DateTime } from 'luxon';
import type { z } from 'zod';
import { formatIssues } from '#/infra/index.js';
import { type Location, locationState } from '#/locations/index.js';
import { tideSourceName } from '#/sources/index.js';
import type { Snapshot } from '#/watcher/index.js';
import type { GoodWindow } from '#/windows/index.js';
import type { LocationView, WindowView } from './schemas.js';
import { type ApiResponse, errorResponse } from './types.js';

const toSeconds = (millis: number) => Math.floor(millis / 1000) * 1000;

/** In the location's timezone with its offset, e.g. 2026-12-06T09:14:00+13:00. */
export const localIso = (millis: number, zone: string) =>
  DateTime.fromMillis(toSeconds(millis), { zone }).toISO({ suppressMilliseconds: true }) ?? '';

/** UTC, e.g. 2026-12-04T19:00:00Z. */
export const utcIso = (millis: number) => localIso(millis, 'utc');

export function windowView(window: GoodWindow, zone: string): WindowView {
  return {
    ...window,
    start: localIso(window.start, zone),
    end: localIso(window.end, zone),
    highTide: { ...window.highTide, time: localIso(window.highTide.time, zone) },
    sunrise: localIso(window.sunrise, zone),
    sunset: localIso(window.sunset, zone),
    hours: window.hours.map((hour) => ({ ...hour, time: localIso(hour.time, zone) })),
  };
}

/** The configured timezone, else the one the last refresh found from the coordinates. */
export function knownTimezone(
  location: Location,
  snapshot: Snapshot,
): { timezone: string; source: 'config' | 'coordinates' } | undefined {
  if (location.timezone !== undefined) return { timezone: location.timezone, source: 'config' };
  const found = snapshot.locations.find((entry) => entry.id === location.id)?.timezone;
  return found == null ? undefined : { timezone: found, source: 'coordinates' };
}

export function stateOf(location: Location, snapshot: Snapshot, now: Date, homeTimezone: string) {
  const timezone = knownTimezone(location, snapshot)?.timezone;
  return locationState({ ...location, timezone }, now, homeTimezone);
}

export function locationView(
  location: Location,
  snapshot: Snapshot,
  now: Date,
  homeTimezone: string,
): LocationView {
  const timezone = knownTimezone(location, snapshot);
  return {
    id: location.id,
    name: location.name,
    latitude: location.latitude,
    longitude: location.longitude,
    timezone: timezone?.timezone ?? null,
    timezoneSource: timezone?.source ?? null,
    tideSource: tideSourceName(location) ?? null,
    minTideM: location.minTideM ?? null,
    avoidWindFrom: [...location.avoidWindFrom],
    thresholds: { ...location.thresholds, minAirTempC: location.thresholds.minAirTempC ?? null },
    source: location.source,
    state: stateOf(location, snapshot, now, homeTimezone),
    expires: location.expires ?? null,
  };
}

/** 400 naming each field that failed, in the request's own (camelCase) keys. */
export function invalid(issues: readonly z.core.$ZodIssue[], what: string): ApiResponse {
  const details = formatIssues(issues, 'camel')
    .split('\n')
    .map((line) => line.replace(/^\s*- /, ''))
    .join('; ');
  return errorResponse(400, `invalid ${what}: ${details}`);
}
