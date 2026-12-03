import { snakeCase } from '#/infra/index.js';
import type { Location, LocationState } from '#/locations/index.js';
import type { Settings, TimeRange } from '#/settings/index.js';

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

const ranges = (list: readonly TimeRange[]) =>
  list.length === 0
    ? 'never'
    : list.map((range) => `${clock(range.startMinute)}-${clock(range.endMinute)}`).join(', ');

export function describeSettings(settings: Settings): string {
  const extra = settings.extraRestDays.length;
  return [
    `rest days only: ${settings.restDaysOnly ? 'on' : 'off'} (from ${settings.restDaysOnlySource === 'config' ? 'config.toml' : 'runtime switch'})`,
    `holiday region: ${settings.holidayRegion}`,
    `extra rest days: ${extra === 0 ? 'none' : settings.extraRestDays.join(', ')}`,
    `available on workdays: ${ranges(settings.availability.workday)}`,
    `on rest days: ${ranges(settings.availability.restDay)}`,
  ].join('; ');
}

/** One line per location, so the user can check their config.toml at a glance. */
export function describeLocation(location: Location, state: LocationState): string {
  const overrides = location.overrides.map(
    (key) => `${snakeCase(key)}=${String(location.thresholds[key])}`,
  );
  return [
    `${location.id} "${location.name}" (${location.latitude}, ${location.longitude})`,
    state,
    `from ${location.source === 'config' ? 'config.toml' : 'locations.json'}`,
    `timezone: ${location.timezone ?? 'from coordinates'}`,
    `tides: ${location.tideSource ?? 'auto'}`,
    location.minTideM === undefined ? undefined : `min tide ${location.minTideM} m`,
    location.avoidWindFrom.length === 0
      ? undefined
      : `${location.avoidWindFrom.length} wind sector(s)`,
    overrides.length === 0 ? 'thresholds: defaults' : `overrides: ${overrides.join(', ')}`,
    location.expires === undefined ? undefined : `expires ${location.expires}`,
  ]
    .filter((part) => part !== undefined)
    .join(' | ');
}
